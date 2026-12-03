<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { createHandTracker } from '../games/ultraman/poseTracker'
import { GardenMusic } from '../games/bounce-tap/music'
import { label, limit, makeRound, type Mode } from '../games/bounce-tap/round'

import { measurePalm, PalmPat, touchedTarget } from '../games/bounce-tap/pat'

const themes = ['garden', 'ginger', 'reef'] as const
const themeIndex = ref(Math.floor(Math.random() * themes.length))
const themeImages = computed(() => {
  const path = import.meta.env.BASE_URL + 'images/bounce-tap/' + themes[themeIndex.value]
  return { '--landscape': 'url("' + path + '.webp")', '--portrait': 'url("' + path + '-portrait.webp")' }
})
function returnToMenu() {
  themeIndex.value = (themeIndex.value + 1 + Math.floor(Math.random() * (themes.length - 1))) % themes.length
  phase.value = 'menu'
}

const garden = ref<HTMLElement>()
const camera = ref<HTMLVideoElement>()
const phase = ref<'menu' | 'play' | 'done'>('menu')
const mode = ref<Mode>('numbers')
const next = ref(1)
const targets = ref<ReturnType<typeof makeRound>>([])
const cameraState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const notice = ref('')
const music = new GardenMusic()
const sound = ref(true)
const soundStarted = ref(false)
const hands = ref<{ x: number; y: number; left: boolean; target?: string }[]>([])
const gloves = ref<HTMLImageElement[]>([])
const targetButtons = ref<HTMLButtonElement[]>([])
const holding = ref('')
const fill = ref(0)
const tip = computed(() => cameraState.value === 'ready'
  ? hands.value.length ? '把小手放到卡片上，停一停就开始' : '举起小手，让花园看见你'
  : '点「开启摄像头」，再举起一只或两只手')
const glove = import.meta.env.BASE_URL + 'images/bounce-tap/glove.svg'
let stream: MediaStream | undefined
let detector: Awaited<ReturnType<typeof createHandTracker>> | undefined
let frame = 0
let disposed = false
let lastTime = -1
let holdStart = 0
const pats = new Map<string, PalmPat>()
let locked = ''
const sparkle = ref<{ x: number; y: number; key: number }>()
const wrong = ref(0)
let feedbackTimer = 0

async function startMusic() {
  if (!sound.value || soundStarted.value) return
  soundStarted.value = true
  try { await music.start() }
  catch { soundStarted.value = false; sound.value = false }
}
function toggleSound() {
  sound.value = !sound.value
  if (sound.value) void startMusic()
  else { music.stop(); soundStarted.value = false }
}
function start(chosen: Mode) {
  void startMusic()
  mode.value = chosen
  pats.clear()
  next.value = 1
  targets.value = makeRound(chosen, 1)
  phase.value = 'play'
  wrong.value = 0
  sparkle.value = undefined
}
function hit(value: number, el: HTMLElement) {
  if (phase.value !== 'play' || value < next.value) return
  if (value !== next.value) {
    wrong.value = value
    clearTimeout(feedbackTimer)
    feedbackTimer = window.setTimeout(() => { wrong.value = 0 }, 450)
    return
  }
  const rect = el.getBoundingClientRect()
  sparkle.value = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, key: value }
  if (sound.value) music.hit(value, value === limit(mode.value))
  next.value++
  if (value === limit(mode.value)) phase.value = 'done'
  else if (value === targets.value[targets.value.length - 1]!.value) targets.value = makeRound(mode.value, next.value)
}
function clearHover() {
  holding.value = ''
  fill.value = 0
  locked = ''
  pats.clear()
}
function interact(now: number, strikes: Map<string, HTMLElement>) {
  const touched = new Map<string, HTMLElement>()
  for (const hand of hands.value) {
    const el = document.elementFromPoint(hand.x, hand.y)?.closest<HTMLElement>('[data-hand]')
    if (!el || !garden.value?.contains(el)) continue
    const id = el.dataset.hand!
    touched.set(id, el)
  }
  const expected = String(next.value)
  if (phase.value === 'play') {
    const id = strikes.has(expected) ? expected : strikes.keys().next().value
    if (id) hit(Number(id), strikes.get(id)!)
  }
  if (locked && !touched.has(locked)) locked = ''
  const controls = [...touched.keys()].filter(id => !/^\d+$/.test(id))
  const id = controls.includes(holding.value) ? holding.value : controls[0] || ''
  if (id !== holding.value) { holding.value = id; holdStart = now; fill.value = 0 }
  if (!id || locked === id) return
  fill.value = Math.min(1, (now - holdStart) / 750)
  if (fill.value === 1) { locked = id; touched.get(id)!.click() }
}
function releaseCamera() {
  cancelAnimationFrame(frame)
  stream?.getTracks().forEach(track => { track.onended = null; track.stop() })
  stream = undefined
  if (camera.value) camera.value.srcObject = null
  detector?.close()
  detector = undefined
  hands.value = []
  clearHover()
}
function failCamera(error: unknown) {
  releaseCamera()
  cameraState.value = 'error'
  const name = error instanceof DOMException ? error.name : ''
  notice.value = name === 'NotAllowedError' ? '请允许摄像头权限，再试一次。'
    : name === 'NotFoundError' ? '没有找到摄像头，连接后可以重试。'
    : '手部识别未能启动，请检查摄像头和网络后重试。'
}
function detect(now: number) {
  const video = camera.value!
  try {
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime
      const result = detector!.detectForVideo(video, now)
      const rect = garden.value!.getBoundingClientRect()
      const sides = result.handedness.map(categories => categories[0]?.categoryName)
      const buttons = targetButtons.value.map(el => {
        const box = el.getBoundingClientRect()
        return { el, x: box.left + box.width / 2, y: box.top + box.height / 2, radius: box.width / 2 }
      })
      const gloveRadius = (gloves.value[0]?.getBoundingClientRect().width ?? 0) / 2
      const strikes = new Map<string, HTMLElement>()
      hands.value = result.landmarks.map((points, index) => {
        const palm = points[9]!
        const x = rect.left + (1 - palm.x) * rect.width
        const y = rect.top + palm.y * rect.height
        const side = sides[index]
        const button = touchedTarget(x, y, gloveRadius, buttons)
        const target = button?.el.dataset.hand
        if (phase.value === 'play' && side && sides.indexOf(side) === sides.lastIndexOf(side)) {
          const tracker = pats.get(side) ?? new PalmPat()
          pats.set(side, tracker)
          const palmLength = measurePalm(points, video.videoWidth / video.videoHeight)
          if (tracker.update({ time: now, y: palm.y, palmLength }, target) && button && target) {
            strikes.set(target, button.el)
          }
        }
        return { x, y, target, left: side === 'Left' }
      })
      interact(now, strikes)
    }
    frame = requestAnimationFrame(detect)
  } catch (err) { failCamera(err) }
}
async function openCamera() {
  if (cameraState.value === 'loading' || cameraState.value === 'ready') return
  void startMusic()
  cameraState.value = 'loading'
  notice.value = ''
  try {
    const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false })
    if (disposed) { media.getTracks().forEach(track => track.stop()); return }
    stream = media
    const video = camera.value!
    video.srcObject = media
    await video.play()
    if (disposed) return
    const model = await createHandTracker()
    if (disposed) { model.close(); return }
    detector = model
    if (media.getVideoTracks()[0]?.readyState !== 'live') throw new Error('摄像头已断开')
    media.getVideoTracks()[0]!.onended = () => failCamera(new Error('摄像头已断开'))
    cameraState.value = 'ready'
    lastTime = -1
    frame = requestAnimationFrame(detect)
  } catch (err) { if (!disposed) failCamera(err) }
}
function resetHandSpace() {
  hands.value = []
  clearHover()
}
const viewportObserver = new ResizeObserver(resetHandSpace)
onMounted(() => viewportObserver.observe(garden.value!))
onBeforeUnmount(() => { viewportObserver.disconnect(); disposed = true; releaseCamera(); music.stop(); clearTimeout(feedbackTimer) })
</script>

<template>
  <div ref="garden" class="garden" :style="{ ...themeImages, '--hold': fill }">
    <video ref="camera" @resize="resetHandSpace" muted playsinline class="sensor"></video>
    <nav>
      <router-link class="pill" to="/" data-hand="exit" :class="{ dwell: holding === 'exit' }">‹ 游戏大厅</router-link>
      <div class="tools">
        <button class="pill" :disabled="cameraState === 'loading' || cameraState === 'ready'" @click="openCamera">
          <i :class="{ live: cameraState === 'ready' }"></i>{{ { idle: '开启摄像头', loading: '正在连接…', ready: hands.length + ' 只小手', error: '重试摄像头' }[cameraState] }}
        </button>
        <button class="pill sound" data-hand="sound" :class="{ dwell: holding === 'sound' }" :aria-pressed="sound" @click="toggleSound">♫ {{ sound ? '声音开' : '声音关' }}</button>
      </div>
    </nav>
    <p v-if="notice" class="notice" role="alert">{{ notice }}</p>
    <main v-if="phase === 'menu'" class="menu">
      <h1 aria-label="蹦蹦跳碰碰"><span v-for="(c,i) in '蹦蹦跳碰碰'" :key="i" aria-hidden="true">{{ c }}</span></h1>
      <p class="instruction">{{ tip }}</p>
      <div class="cards">
        <button v-for="m in (['numbers','letters'] as const)" :key="m" :data-hand="m" class="patch" :class="[m, { dwell: holding === m }]" @click="start(m)">
          <strong aria-hidden="true">{{ m === 'numbers' ? '123' : 'abc' }}</strong>
          <b>{{ m === 'numbers' ? '数字花园' : '字母花园' }}</b>
          <small>{{ m === 'numbers' ? '1 — 100' : 'a — z' }}</small>
        </button>
      </div>
    </main>
    <template v-else-if="phase === 'play'">
      <header class="play-head"><button class="pill" data-hand="menu" :class="{ dwell: holding === 'menu' }" @click="returnToMenu">‹ 选模式</button>
        <div class="cue"><h2>拍拍 <em>{{ label(mode, next) }}</em></h2><small>朝镜头拍，或抬手向下拍</small></div><span>{{ next - 1 }} / {{ limit(mode) }}</span>
      </header>
      <div class="field">
        <button v-for="t in targets.filter(t => t.value >= next)" :key="t.value" ref="targetButtons" class="target" :class="{ wiggle: wrong === t.value, aimed: hands.some(hand => hand.target === String(t.value)) }" :data-hand="t.value"
          :style="{ gridArea: 'slot' + t.cell, '--color': ['#ffb79c','#ffe18b','#b8dad3'][t.value % 3] }"
          @click="hit(t.value, $event.currentTarget as HTMLElement)">{{ label(mode,t.value) }}</button>
      </div>
      <span v-if="sparkle" :key="sparkle.key" class="sparkle" :style="{ left: sparkle.x+'px', top: sparkle.y+'px' }">✦</span>
    </template>
    <main v-else class="menu finish"><strong>✦</strong><h2>全部碰到了！</h2><p>你收集了 {{ limit(mode) }} 个{{ mode === 'numbers' ? '数字' : '字母' }}</p>
      <button class="pill" data-hand="again" :class="{ dwell: holding === 'again' }" @click="returnToMenu">再玩一次</button>
    </main>
    <img v-for="(hand,i) in hands" :key="i" ref="gloves" alt="" class="glove" :src="glove" :style="{ left: hand.x+'px', top: hand.y+'px', scale: hand.left ? '-1 1' : '1 1' }" />
  </div>
</template>

<style scoped src="./bounce-tap.css"></style>
