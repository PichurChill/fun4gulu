import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export interface AssetPreloadSnapshot {
  loaded: number
  total: number
  done: boolean
}

type IdlePreloadListener = (snap: AssetPreloadSnapshot) => void

const bufferPromises = new Map<string, Promise<ArrayBuffer>>()
const settledUrls = new Set<string>()
const registeredUrls = new Set<string>()
const listeners = new Set<IdlePreloadListener>()
const idleQueue: string[] = []
let idleWorkerRunning = false
let idlePreloadPaused = false

function notifyPreloadListeners() {
  const snap = getAssetPreloadSnapshot()
  for (const fn of listeners) {
    fn(snap)
  }
}

/** 抓取并持久化缓存 GLB 原始二进制（同 URL 全生命周期单飞请求、绝不重复下载） */
export function fetchGlbBuffer(url: string): Promise<ArrayBuffer> {
  registeredUrls.add(url)
  let pending = bufferPromises.get(url)
  if (!pending) {
    pending = fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`[UltraAssetCache] 模型资源加载失败 (${res.status}): ${url}`)
        }
        return res.arrayBuffer()
      })
      .then((buf) => {
        settledUrls.add(url)
        notifyPreloadListeners()
        return buf
      })
      .catch((err) => {
        bufferPromises.delete(url)
        throw err
      })
    bufferPromises.set(url, pending)
  }
  return pending
}

/**
 * 基于二进制内存缓存解析 GLB，确保：
 * 1. 首次拉取后切回同英雄/怪兽/场景零网络等待；
 * 2. 每次调用通过 slice(0) 独立解析出干净的骨骼与材质实例，互不污染。
 */
export async function loadGltfCached(loader: GLTFLoader, url: string): Promise<GLTF> {
  const buffer = await fetchGlbBuffer(url)
  const dirSlash = url.lastIndexOf('/')
  const resourcePath = dirSlash >= 0 ? url.slice(0, dirSlash + 1) : ''
  return loader.parseAsync(buffer.slice(0), resourcePath)
}

export function isAssetCached(url: string): boolean {
  return settledUrls.has(url)
}

export function getAssetPreloadSnapshot(): AssetPreloadSnapshot {
  const total = registeredUrls.size
  let loaded = 0
  for (const url of registeredUrls) {
    if (settledUrls.has(url)) loaded++
  }
  return {
    loaded,
    total,
    done: total > 0 && loaded >= total,
  }
}

export function subscribeAssetPreload(listener: IdlePreloadListener): () => void {
  listeners.add(listener)
  listener(getAssetPreloadSnapshot())
  return () => {
    listeners.delete(listener)
  }
}

function scheduleNextIdle(fn: () => void) {
  if (typeof window === 'undefined') return
  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    }
  ).requestIdleCallback
  if (typeof ric === 'function') {
    ric(fn, { timeout: 1400 })
  } else {
    window.setTimeout(fn, 240)
  }
}

function pumpIdleQueue() {
  if (idleWorkerRunning || idlePreloadPaused) return
  idleWorkerRunning = true

  const step = () => {
    if (idlePreloadPaused) {
      idleWorkerRunning = false
      return
    }
    while (idleQueue.length > 0 && settledUrls.has(idleQueue[0]!)) {
      idleQueue.shift()
    }
    const nextUrl = idleQueue.shift()
    if (!nextUrl) {
      idleWorkerRunning = false
      notifyPreloadListeners()
      return
    }
    // 后台低优先级串行预热：单飞拉取一个资源后等待下一个浏览器空闲切片，避免抢占首屏帧率
    void fetchGlbBuffer(nextUrl)
      .catch(() => {
        // 后台预热单文件失败不影响主流程；用户真正点选时会再次拉取并按常规暴露错误
      })
      .finally(() => {
        if (idlePreloadPaused) {
          idleWorkerRunning = false
          return
        }
        scheduleNextIdle(step)
      })
  }

  scheduleNextIdle(step)
}

/** 实战战斗期间暂停后台预热，彻底避免大体积 ArrayBuffer 分配引发主线程 GC 停顿 */
export function setIdlePreloadPaused(paused: boolean) {
  idlePreloadPaused = paused
  if (!paused) {
    pumpIdleQueue()
  }
}

/**
 * 登记后台空闲预加载清单：
 * 在首屏默认资源就绪后调用，静默把其余英雄、怪兽与场景模型拉入内存缓存。
 */
export function enqueueIdlePreload(urls: readonly string[]) {
  for (const url of urls) {
    registeredUrls.add(url)
    if (!settledUrls.has(url) && !idleQueue.includes(url)) {
      idleQueue.push(url)
    }
  }
  notifyPreloadListeners()
  pumpIdleQueue()
}
