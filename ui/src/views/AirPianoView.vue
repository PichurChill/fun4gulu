<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import CloudStage from '../games/air-piano/CloudStage.vue'
import InstrumentIcon from '../games/air-piano/InstrumentIcon.vue'
import { CloudBand } from '../games/air-piano/ensemble-audio'
import type { Step } from '../games/air-piano/music'
import { Motion } from '../games/air-piano/gesture'
import { BandGestures, type BandHandCue } from '../games/air-piano/band-gesture'
import {
  INSTRUMENTS,
  PLAYER_CODES,
  PLAYER_LABELS,
  type InstrumentId,
} from '../games/air-piano/band'
import { CameraStartError, PianoCamera, type CameraStage } from '../games/air-piano/camera'

const camera = new PianoCamera()
const gestures = new BandGestures()
const recordingUrl = import.meta.env.BASE_URL + 'audio/air-band/'
const band = new CloudBand(recordingUrl)
const waiting = new Set<number>()
const video = ref<HTMLVideoElement>()
const state = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const cameraStage = ref<CameraStage>('permission')
const previewReady = computed(
  () =>
    state.value === 'ready' ||
    (state.value === 'loading' && ['model', 'first-frame'].includes(cameraStage.value)),
)
const actionHints: Record<InstrumentId, string> = {
  piano: '弯曲再伸开手指，像按琴键',
  guitar: '单手上下扫弦，扫得越快越响亮',
  drums: '抬起手，往下敲鼓',
  guzheng: '用手指向掌心拨弦',
  erhu: '单手左右拉弓，另一只手可以拿手机',
  violin: '单手左右拉动琴弓',
  kalimba: '弯一弯拇指，轻拨琴片',
}
const cameraStatus = computed(() => {
  if (state.value !== 'ready')
    return {
      permission: '等待浏览器允许摄像头…',
      video: '正在连接摄像头画面…',
      model: '正在加载动作识别，先点乐器也能玩',
      'first-frame': '模型已加载，正在读取第一帧…',
    }[cameraStage.value]
  if (!hands.value.length)
    return duet.value ? '一左一右，每人伸出一只手' : '伸出一只手就能演奏，左右手都行'
  if (duet.value) return '一左一右，跟着节拍挥动手臂'
  const id = instruments.value[0]!
  if (['piano', 'guzheng', 'kalimba'].includes(id) && !hands.value.some((h) => h.fingers))
    return '来回挥手，或让镜头看清手指'
  return actionHints[id]
})
const hands = ref<BandHandCue[]>([])
const duet = ref(false)
const instruments = ref<InstrumentId[]>(['piano', 'drums'])
const players = computed(() => (duet.value ? [0, 1] : [0]))
const cameraNotice = ref('')
const audioNotice = ref('')
const sound = ref(true)

const help = ref<HTMLDialogElement>()
const step = shallowRef<Step>()
const heights = [0.4, 1, 1.6, 2.3, 1.4, 1, 0.45]
const pads = ['轻柔', '舒缓', '轻快', '活泼', '热烈']
const active = ref([-1, -1])
const released = [0, 0]
const pointers = new Map<
  number,
  { player: number; motion: Motion; tap?: () => void; up?: boolean }
>()
let mounted = true
let cameraAttempt = 0
let session = 0
let timer = 0
const cameraOn = computed(() => state.value === 'ready' || state.value === 'loading')
function pump() {
  step.value = band.update(duet.value ? instruments.value : instruments.value.slice(0, 1))
  if (!band.playing) {
    clearInterval(timer)
    timer = 0
  }
}
async function wakeAudio() {
  const id = session
  try {
    audioNotice.value = '正在准备乐器录音…'
    await band.wake()
    if (id !== session) return false
    audioNotice.value = ''
    return true
  } catch {
    if (id === session) audioNotice.value = '声音未能加载，请点力度键重试。'
    return false
  }
}
async function conduct(
  player: number,
  force: number,
  contour: number,
  fromCamera = false,
  pulse = true,
  bodyPeriod?: number,
) {
  active.value[player] = Math.round(force * 4)
  clearTimeout(released[player])
  released[player] = window.setTimeout(() => (active.value[player] = -1), 210)
  if (!sound.value || document.hidden) return
  if (!band.running) {
    if (fromCamera || waiting.has(player)) return
    const id = session
    const instrument = instruments.value[player]
    waiting.add(player)
    const ready = await wakeAudio()
    if (id !== session) return
    waiting.delete(player)
    if (!ready || instruments.value[player] !== instrument) return
  }
  if (!mounted || document.hidden || !sound.value) return
  band.conduct(player, force, contour, pulse, bodyPeriod)
  if (!timer) {
    timer = window.setInterval(pump, 24)
    queueMicrotask(pump)
  }
}
function tap(player: number, i: number) {
  void conduct(player, 0.1 + 0.225 * i, (i - 2) / 2)
}
function touch(event: PointerEvent, player: number, index?: number) {
  const area = event.currentTarget as HTMLElement
  const guitar = instruments.value[player] === 'guitar'
  if (event.type === 'pointerdown') {
    area.setPointerCapture(event.pointerId)
    const press = () => (index !== undefined ? tap(player, index) : void conduct(player, 0.55, 0))
    // A guitar tap plays on release. A swipe needs its direction before the first attack.
    pointers.set(event.pointerId, { player, motion: new Motion(), tap: guitar ? press : undefined })
    if (!guitar) press()
    else if (sound.value && !band.running) void wakeAudio()
  }
  const tracker = pointers.get(event.pointerId)
  if (!tracker) return
  const move = tracker.motion.update(
    { x: event.clientX, y: event.clientY, time: event.timeStamp },
    Math.min(90, area.clientWidth * 0.24),
  )
  if (!move) return
  if (guitar) {
    const up = move.contour > 0
    if (tracker.up === up) return
    tracker.up = up
    tracker.tap = undefined
  }
  void conduct(player, move.velocity, move.contour, false, guitar || move.pulse)
}
function stopMusic() {
  session++
  waiting.clear()
  audioNotice.value = ''
  clearInterval(timer)
  timer = 0
  step.value = undefined
  pointers.clear()
  released.forEach(clearTimeout)
  active.value = [-1, -1]
  band.stop()
}
function resetHands() {
  gestures.reset()
  hands.value = []
}
function changePlayers(value: boolean) {
  if (value === duet.value) return
  stopMusic()
  duet.value = value
  resetHands()
  if (sound.value && cameraOn.value) void wakeAudio()
}
function changeInstrument(player: number, id: InstrumentId) {
  if (instruments.value[player] === id) return
  for (const [pointerId, pointer] of pointers)
    if (pointer.player === player) pointers.delete(pointerId)
  band.releasePlayer(player)
  instruments.value[player] = id
  if (timer) pump()
}
function toggleSound() {
  sound.value = !sound.value
  if (sound.value) void wakeAudio()
  else stopMusic()
}
function cameraError(error: unknown) {
  camera.stop()
  gestures.reset()
  hands.value = []
  state.value = 'error'
  const name = error instanceof DOMException ? error.name : ''
  cameraNotice.value =
    name === 'NotAllowedError'
      ? '没有打开摄像头权限。可以继续点乐器，也可以允许后重试。'
      : name === 'NotFoundError'
        ? '没有找到摄像头。现在也能用手指点屏幕演奏。'
        : name === 'NotReadableError'
          ? '摄像头正忙，请关闭占用它的应用后重试。'
          : error instanceof CameraStartError
            ? error.message
            : '动作识别暂时没有准备好。点乐器继续玩，或重新开启摄像头。'
}
function stopCamera() {
  cameraAttempt++
  camera.stop()
  cameraStage.value = 'permission'
  gestures.reset()
  state.value = 'idle'
  hands.value = []
  cameraNotice.value = ''
}
async function openCamera() {
  if (state.value === 'loading' || state.value === 'ready') return
  if (sound.value) void wakeAudio()
  state.value = 'loading'
  cameraNotice.value = ''
  cameraStage.value = 'permission'
  const attempt = ++cameraAttempt
  const isCurrent = () => mounted && attempt === cameraAttempt
  try {
    const started = await camera.start(
      video.value!,
      (frame) => {
        const result = gestures.update(
          frame.hands,
          frame.time,
          instruments.value,
          duet.value,
          frame.bodies,
        )
        hands.value = result.cues
        for (const move of result.moves)
          void conduct(move.player, move.velocity, move.contour, true, move.pulse, move.bodyPeriod)
      },
      (error) => {
        if (isCurrent()) cameraError(error)
      },
      (stage) => {
        if (isCurrent()) cameraStage.value = stage
      },
    )
    if (isCurrent() && state.value === 'loading') state.value = started ? 'ready' : 'idle'
  } catch (error) {
    if (isCurrent()) cameraError(error)
  }
}

function keyboard(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || help.value?.open) return
  for (const player of players.value) {
    const index = PLAYER_CODES[player]!.findIndex((code) => event.code === code)
    if (index >= 0) {
      event.preventDefault()
      tap(player, index)
    }
  }
}
function pause() {
  stopMusic()
  if (cameraOn.value) {
    stopCamera()
    cameraNotice.value = '摄像头已暂停，点击按钮重新开启。'
  }
}
function visibility() {
  if (document.hidden) pause()
}
onMounted(() => {
  const id = session
  void band.prepare().catch(() => {
    if (id === session && sound.value) audioNotice.value = '乐器录音加载失败，请点力度键重试。'
  })
  window.addEventListener('keydown', keyboard)
  window.addEventListener('pagehide', pause)
  document.addEventListener('visibilitychange', visibility)
})
onBeforeUnmount(() => {
  mounted = false
  pause()
  window.removeEventListener('keydown', keyboard)
  window.removeEventListener('pagehide', pause)
  document.removeEventListener('visibilitychange', visibility)
})
</script>
<template>
  <div
    class="cloud-piano"
    :class="{ duet, playing: step }"
    :style="{ '--pulse': 60 / (step?.bpm ?? 100) + 's' }"
  >
    <div class="band-sky" aria-hidden="true">
      <i v-for="i in 5" :key="i"></i>
      <svg viewBox="0 0 110 110" class="sunshine">
        <g stroke="#ffcc43" stroke-width="6" stroke-linecap="round">
          <path v-for="i in 12" :key="i" d="M55 5v8" :transform="'rotate(' + i * 30 + ' 55 55)'" />
        </g>
        <circle cx="55" cy="55" r="34" fill="#ffdb57" />
        <path
          d="M40 54q4-8 8 0m14 0q4-8 8 0M50 61q5 6 10 0"
          fill="none"
          stroke="#623f32"
          stroke-width="3.3"
          stroke-linecap="round"
        />
        <path d="M35 61h5m30 0h5" stroke="#ff9f66" stroke-width="6" stroke-linecap="round" />
      </svg>
    </div>
    <div class="band-layout">
      <nav aria-label="游戏导航">
        <router-link to="/" class="round-tool home-link" aria-label="游戏大厅">
          <svg viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7" /></svg><span>游戏大厅</span>
        </router-link>
        <h1>云朵<span>小乐队</span></h1>
        <div class="tools">
          <button class="round-tool" aria-label="声音" :aria-pressed="sound" @click="toggleSound">
            <svg viewBox="0 0 24 24">
              <path d="M3 9h4l6-5v16l-6-5H3Z" fill="currentColor" />
              <path v-if="sound" d="M16 8q4 4 0 8m3-11q7 7 0 14" />
              <path v-else d="m17 9 5 6m0-6-5 6" />
            </svg>
          </button>
          <button class="round-tool" aria-label="玩法说明" @click="help?.showModal()">?</button>
        </div>
      </nav>
      <div class="band-caption" aria-live="polite">
        {{
          cameraOn
            ? cameraStatus
            : duet
              ? '一左一右，来回挥手，一起创作一首歌'
              : '来回挥挥手，乐队跟着你写歌'
        }}
      </div>
      <div class="stage-area" :class="{ watching: previewReady }">
        <CloudStage :step="step" />
        <div v-show="previewReady" class="cam-window">
          <video ref="video" muted playsinline @resize="resetHands"></video>
          <template v-if="duet"><i></i><b>左边</b><b>右边</b></template>
          <span
            v-for="hand in hands"
            :key="hand.id"
            :style="{ left: hand.x * 100 + '%', top: hand.y * 100 + '%' }"
            :class="{ second: hand.player === 1 }"
            >♪</span
          >
        </div>
        <div
          v-for="p in players"
          :key="p"
          class="stage-touch"
          aria-hidden="true"
          @pointerdown="touch($event, p)"
          @pointermove="touch($event, p)"
          @pointerup="pointers.get($event.pointerId)?.tap?.()"
          @lostpointercapture="pointers.delete($event.pointerId)"
        ></div>
      </div>
      <p v-if="cameraNotice || audioNotice" class="band-notice" role="alert">
        {{ cameraNotice || audioNotice }}
      </p>
      <div class="band-controls">
        <div class="player-mode" role="group" aria-label="演奏人数">
          <button :aria-pressed="!duet" @click="changePlayers(false)">单人</button>
          <button :aria-pressed="duet" @click="changePlayers(true)">双人</button>
        </div>
        <button
          class="camera-switch"
          :class="{ on: cameraOn }"
          @click="cameraOn ? stopCamera() : openCamera()"
        >
          <svg viewBox="0 0 24 24">
            <rect x="2" y="5" width="13" height="14" rx="3" />
            <path d="m15 10 7-4v12l-7-4Z" />
          </svg>
          {{
            state === 'loading'
              ? '取消连接'
              : state === 'ready'
                ? '关闭摄像头'
                : state === 'error'
                  ? '重试摄像头'
                  : '开启摄像头'
          }}
        </button>
        <div class="pulse-readout" role="status">
          <span>{{
            !sound ? '已静音' : step ? step.section + ' · ' + step.bpm + ' BPM' : '等你起拍'
          }}</span>
          <div><i v-for="n in 4" :key="n" :class="{ now: step?.beat === n }"></i></div>
        </div>
      </div>
      <div class="desks">
        <section
          v-for="p in players"
          :key="p"
          class="desk"
          :class="{ second: p === 1 }"
          :aria-label="duet ? (p ? '右边演奏台' : '左边演奏台') : '演奏台'"
        >
          <div class="desk-header">
            <strong>{{ duet ? (p ? '右边' : '左边') : '我的乐器' }}</strong>
            <span v-if="duet">{{ p ? '月亮队' : '太阳队' }}</span>
            <span v-else>选一件喜欢的乐器</span>
            <div class="level">
              <i v-for="i in 5" :key="i" :class="{ lit: i <= active[p]! + 1 }"></i>
            </div>
          </div>
          <div
            class="instruments"
            role="group"
            :aria-label="duet ? (p ? '右边乐器' : '左边乐器') : '选择乐器'"
          >
            <button
              v-for="instrument in INSTRUMENTS"
              :key="instrument.id"
              :aria-pressed="instruments[p] === instrument.id"
              @click="changeInstrument(p, instrument.id)"
            >
              <InstrumentIcon :name="instrument.id" />{{ instrument.name }}
            </button>
          </div>
          <div class="pad-hint">
            <span>轻</span
            ><b>{{
              instruments[p] === 'guitar' ? '上下滑动扫弦，点按弹和弦' : '点按或滑动，改变演奏力度'
            }}</b
            ><span>重</span>
          </div>
          <div
            class="pads"
            @pointermove="touch($event, p)"
            @pointerup="pointers.get($event.pointerId)?.tap?.()"
            @lostpointercapture="pointers.delete($event.pointerId)"
          >
            <button
              v-for="(name, i) in pads"
              :key="name"
              :class="{ down: active[p] === i }"
              @pointerdown="touch($event, p, i)"
              @click="$event.detail === 0 && tap(p, i)"
            >
              <svg viewBox="0 0 40 26" aria-hidden="true">
                <path
                  v-for="(height, j) in heights"
                  :key="j"
                  :d="`M${(j + 1) * 5} ${13 - (i + 1) * height}v${2 * (i + 1) * height}`"
                />
              </svg>
              {{ name }}<kbd>{{ PLAYER_LABELS[p]![i] }}</kbd>
            </button>
          </div>
        </section>
      </div>
      <dialog ref="help" class="band-help">
        <h2>怎么玩？</h2>
        <p>
          <b>挥一挥</b
          >　请大人开启摄像头。每种乐器都能单手玩，另一只手可以拿手机。试试上下扫弦、向下敲鼓、左右拉弓，或弯曲手指再松开。大幅来回挥手或画圈也能演奏。
        </p>
        <p>
          <b>带节奏</b
          >　演奏时，跟着拍子左右摇摆或上下起伏，乐曲会跟着变快变慢。挥得越快越有力。手停下来，身体还在摇也会渐渐收音。
        </p>
        <p>
          <b>一起玩</b
          >　只会听到自己演奏的乐器。双人时一左一右，一起演奏就能合奏。也能直接在舞台或彩色键上滑动，或按键盘
          A S D F G 和 J K L ; '。
        </p>
        <small
          >摄像头画面仅在本机识别，不录制、不上传。<a
            :href="recordingUrl + 'CREDITS.txt'"
            target="_blank"
            rel="noopener"
            >录音来源</a
          ></small
        >
        <button class="camera-switch" @click="help?.close()">知道了</button>
      </dialog>
    </div>
  </div>
</template>
<style scoped src="./air-piano.css"></style>
