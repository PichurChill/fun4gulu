import type { Landmark } from './piano-fingers'

interface HandResult {
  landmarks: Landmark[][]
  handedness: { categoryName: string; score: number }[][]
  worldLandmarks?: Landmark[][]
}
export type Joint = Landmark & { visibility: number }
interface Detector<T> {
  detectForVideo(video: HTMLVideoElement, timestamp: number): T
  close(): void
}
export type BandDetector = Detector<HandResult & { poses: Joint[][] }>
interface Task<T> {
  createFromOptions(fileset: unknown, options: Record<string, unknown>): Promise<Detector<T>>
}
interface VisionModule {
  FilesetResolver: { forVisionTasks(path: string): Promise<unknown> }
  HandLandmarker: Task<HandResult>
  PoseLandmarker: Task<{ landmarks: Joint[][] }>
}

// The SDK uses a shared ModuleFactory while creating each WASM instance.
let factoryIdle: Promise<void> = Promise.resolve()

async function readModel(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
    throw new Error(`无法读取动作识别模型（HTTP ${response.status}）。`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!bytes.length) throw new Error('动作识别模型文件为空。')
  return bytes
}

/** Download in parallel, initialize serially, and give both tasks the same camera frame. */
export async function createBandTracker(signal: AbortSignal): Promise<BandDetector> {
  const root = new URL(import.meta.env.BASE_URL, location.href)
  const wasm = new URL('models/pose-landmarker/', root)
  const entry = new URL('vision_bundle.mjs', wasm).href
  const [fileset, handModel, poseModel] = await Promise.all([
    import(/* @vite-ignore */ entry).then(async (vision: VisionModule) => ({
      vision,
      files: await vision.FilesetResolver.forVisionTasks(wasm.href.replace(/\/$/, '')),
    })),
    readModel(new URL('models/hand-landmarker/hand-landmarker-v1.task', root), signal),
    readModel(new URL('pose-landmarker-lite-v1.task', wasm), signal),
  ])
  const factory = factoryIdle.then(async (): Promise<BandDetector> => {
    signal.throwIfAborted()
    const { vision, files } = fileset
    const hands = await vision.HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: handModel, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 2,
    })
    try {
      signal.throwIfAborted()
      const pose = await vision.PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: poseModel, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 2,
      })
      return {
        detectForVideo(video, time) {
          const poses = pose.detectForVideo(video, time).landmarks
          return { ...hands.detectForVideo(video, time), poses }
        },
        close() {
          pose.close()
          hands.close()
        },
      }
    } catch (error) {
      hands.close()
      throw error
    }
  })
  factoryIdle = factory.then(
    () => undefined,
    () => undefined,
  )
  return factory
}
