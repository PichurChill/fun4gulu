<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { PIANO_KEYS, PHRASE_IDLE_MS, LiveComposer, pianoMidi } from '../games/air-piano/music'
import { CloudBand } from '../games/air-piano/ensemble-audio'
import {
  extraMidi,
  isBowedInstrument,
  isExtraInstrument,
} from '../games/air-piano/extra-instruments'
import { CameraStartError, PianoCamera, type CameraStage } from '../games/air-piano/camera'
import {
  BandGestures,
  PointerStrum,
  type BandHandCue,
  type BandStrike,
} from '../games/air-piano/band-gesture'
import { FINGER_NAMES } from '../games/air-piano/piano-fingers'
import {
  INSTRUMENTS,
  DRUM_NAMES,
  GUITAR_NAMES,
  STRING_NAMES,
  DRUM_PAD_ORDER,
  DRUM_CODES,
  DRUM_LABELS,
  PLAYER_CODES,
  PLAYER_LABELS,
  type InstrumentId,
} from '../games/air-piano/band'

const camera = new PianoCamera()
const gestures = new BandGestures()
const band = new CloudBand()
const rhythm = new LiveComposer()
const video = ref<HTMLVideoElement>()
const state = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const cameraStage = ref<CameraStage>('permission')
const previewReady = computed(
  () =>
    state.value === 'ready' ||
    (state.value === 'loading' && ['model', 'first-frame'].includes(cameraStage.value)),
)
const cameraStatus = computed(() =>
  state.value === 'ready'
    ? '已开启 · 看到 ' + hands.value.length + ' 只小手'
    : {
        permission: '等待浏览器允许摄像头…',
        video: '正在连接摄像头画面…',
        model: '正在加载手部识别，先点乐器也能玩',
        'first-frame': '模型已加载，正在读取第一帧…',
      }[cameraStage.value],
)
const hands = ref<BandHandCue[]>([])
const duet = ref(false)
const instruments = ref<InstrumentId[]>(['piano', 'drums'])
const players = computed(() => (duet.value ? [0, 1] : [0]))
const cameraNotice = ref('')
const audioNotice = ref('')
const sound = ref(true)
const withBand = ref(true)
const played = ref(0)
const playerHits = ref([0, 0])
const beat = ref(0)
const chord = ref('阳光')
const tempo = ref<number | null>(null)
const active = ref<string[]>([])
const fingerLights = ref<string[]>([])
const notes = ref<
  { id: number; player: number; position: number; color: string; symbol: string; key: number }[]
>([])
const help = ref(false)
let mounted = true
let cameraAttempt = 0
let silenceTimer = 0
let sequence = 0
const timers = new Set<ReturnType<typeof setTimeout>>()
const keyTimes = new Map<string, number>()
const heldKeys = new Set<string>()
const pointerSweeps = new Map<number, PointerStrum>()
const mood = computed(() =>
  duet.value ? '一人选一样乐器，试试把两种声音放在一起！' : '挑一件乐器，弹一弹、拨一拨、拉一拉',
)
const instrumentInfo = (player: number) =>
  INSTRUMENTS.find((item) => item.id === instruments.value[player])!
function keyName(player: number, key: number) {
  const instrument = instruments.value[player]!
  if (instrument === 'piano') return PIANO_KEYS[key]!.syllable
  if (instrument === 'drums') return DRUM_NAMES[key]!
  if (instrument === 'guitar') return GUITAR_NAMES[key]!
  return STRING_NAMES[instrument][key]!
}
const codesFor = (player: number) =>
  instruments.value[player] === 'drums'
    ? [...PLAYER_CODES[player]!, DRUM_CODES[player]!]
    : PLAYER_CODES[player]!
const labelsFor = (player: number) =>
  instruments.value[player] === 'drums'
    ? [...PLAYER_LABELS[player]!, DRUM_LABELS[player]!]
    : PLAYER_LABELS[player]!
const recentlyPlayed = (player: number, key?: number) =>
  notes.value.some((note) => note.player === player && (key === undefined || note.key === key))
function later(callback: () => void, time: number) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    if (mounted) callback()
  }, time)
  timers.add(timer)
}
async function wakeAudio() {
  if (!sound.value) return false
  try {
    await band.wake()
    if (mounted && sound.value && !document.hidden) {
      for (const player of players.value) band.prime(instruments.value[player]!)
    }
    audioNotice.value = ''
    return true
  } catch {
    audioNotice.value = '声音还没有开启，再点一次乐器试试。'
    return false
  }
}
async function play(
  player: number,
  index: number,
  velocity = 0.65,
  direction: 1 | -1 = 1,
  gesture?: BandStrike,
) {
  if (player === 1 && !duet.value) return
  const now = performance.now()
  const idKey = gesture
    ? 'hand-' + gesture.handId + '-' + (gesture.finger ?? 'wrist')
    : player + '-' + index
  const face = PIANO_KEYS[index % 5]!.face
  // Camera recognizers already suppress duplicate motions; do not drop their rapid strokes.
  if (!gesture && now - (keyTimes.get(idKey) ?? -Infinity) < 95) return
  keyTimes.set(idKey, now)
  const instrument = instruments.value[player]!
  const midi =
    instrument === 'piano'
      ? pianoMidi(index)
      : isExtraInstrument(instrument)
        ? extraMidi(instrument, index)
        : undefined
  const result = rhythm.hit(now, midi, velocity)
  if (result.newBeat) {
    played.value++
    beat.value = result.phase
    chord.value = result.harmony.name
    tempo.value = rhythm.tempo
  }
  playerHits.value[player] = (playerHits.value[player] ?? 0) + 1
  clearTimeout(silenceTimer)
  silenceTimer = window.setTimeout(() => {
    beat.value = 0
    tempo.value = null
  }, PHRASE_IDLE_MS)
  const lights = gesture ? fingerLights : active
  lights.value = [...new Set([...lights.value, idKey])]
  later(() => {
    if (keyTimes.get(idKey) === now) {
      lights.value = lights.value.filter((key) => key !== idKey)
      keyTimes.delete(idKey)
    }
  }, 220)
  const id = sequence++
  notes.value = [
    ...notes.value.slice(-15),
    {
      id,
      player,
      key: index,
      position: gesture
        ? instrument === 'piano'
          ? (index < 5 ? 5 + index : index - 5) * 10 + 5
          : 50
        : (index + 0.5) * 20,
      color: PIANO_KEYS[index % 5]!.color,
      symbol: instrument === 'guitar' ? (direction === 1 ? '↓♫' : '↑♫') : face,
    },
  ]
  later(() => {
    notes.value = notes.value.filter((note) => note.id !== id)
  }, 1400)
  if (gesture ? sound.value : await wakeAudio()) {
    if (mounted && sound.value && !document.hidden && performance.now() - now < 300) {
      band.play(instrument, index, velocity, result.harmony.notes, direction, result.pressure)
      if (withBand.value) band.accompany(result.support)
    }
  }
}
function changeInstrument(player: number, id: InstrumentId) {
  instruments.value[player] = id
  band.prime(id)
  gestures.reset()
  hands.value = []
  fingerLights.value = []
  pointerSweeps.clear()
  active.value = []
}
function changePlayers(value: boolean) {
  duet.value = value
  gestures.reset()
  hands.value = []
  fingerLights.value = []
  pointerSweeps.clear()
  active.value = []
  heldKeys.clear()
}
function toggleBand() {
  withBand.value = !withBand.value
  if (!withBand.value) band.clearSupport()
}
function toggleSound() {
  sound.value = !sound.value
  if (!sound.value) band.stop()
  else void wakeAudio()
}
function cameraError(error: unknown) {
  camera.stop()
  gestures.reset()
  hands.value = []
  fingerLights.value = []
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
            : '手部识别暂时没有准备好。点乐器继续玩，或重新开启摄像头。'
}
function stopCamera() {
  cameraAttempt++
  camera.stop()
  cameraStage.value = 'permission'
  gestures.reset()
  state.value = 'idle'
  hands.value = []
  fingerLights.value = []
  cameraNotice.value = ''
}
async function openCamera() {
  if (state.value === 'loading' || state.value === 'ready') return
  void wakeAudio()
  state.value = 'loading'
  cameraNotice.value = ''
  cameraStage.value = 'permission'
  const attempt = ++cameraAttempt
  const isCurrent = () => mounted && attempt === cameraAttempt
  try {
    const started = await camera.start(
      video.value!,
      (frame) => {
        const result = gestures.update(frame.hands, frame.time, instruments.value, duet.value)
        hands.value = result.cues
        result.strikes.forEach(
          (strike) =>
            void play(strike.player, strike.key, strike.velocity, strike.direction, strike),
        )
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
  if (
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))
  )
    return
  let player = 0
  let index = codesFor(0).findIndex((code) => code === event.code)
  if (index < 0 && duet.value) {
    player = 1
    index = codesFor(1).findIndex((code) => code === event.code)
  }
  if (index < 0) return
  event.preventDefault()
  if (event.repeat || heldKeys.has(event.code)) return
  heldKeys.add(event.code)
  void play(player, index, 0.65, event.shiftKey ? -1 : 1)
}
function keyup(event: KeyboardEvent) {
  heldKeys.delete(event.code)
}
function blur() {
  heldKeys.clear()
  pointerSweeps.clear()
}
function strum(event: PointerEvent, player: number, starting = false) {
  if (instruments.value[player] !== 'guitar') return
  const element = event.currentTarget as HTMLElement
  if (starting) {
    element.setPointerCapture(event.pointerId)
    pointerSweeps.set(event.pointerId, new PointerStrum())
    void wakeAudio()
  }
  const tracker = pointerSweeps.get(event.pointerId)
  if (!tracker) return
  event.preventDefault()
  const rect = element.getBoundingClientRect()
  const hit = tracker.update({
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
    time: performance.now(),
  })
  if (hit) void play(player, hit.key, hit.velocity, hit.direction)
}
function releasePointer(event: PointerEvent) {
  pointerSweeps.delete(event.pointerId)
}
function pause() {
  blur()
  active.value = []
  band.stop()
  if (state.value === 'ready' || state.value === 'loading') {
    stopCamera()
    cameraNotice.value = '已暂停摄像头。回来后由大人重新开启即可。'
  }
}
function visibility() {
  if (document.hidden) pause()
}
function resize() {
  gestures.reset()
  hands.value = []
  fingerLights.value = []
  pointerSweeps.clear()
}
onMounted(() => {
  window.addEventListener('keydown', keyboard)
  window.addEventListener('keyup', keyup)
  window.addEventListener('blur', blur)
  window.addEventListener('pagehide', pause)
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', visibility)
})
onBeforeUnmount(() => {
  mounted = false
  camera.stop()
  band.stop()
  timers.forEach(clearTimeout)
  clearTimeout(silenceTimer)
  window.removeEventListener('keydown', keyboard)
  window.removeEventListener('keyup', keyup)
  window.removeEventListener('blur', blur)
  window.removeEventListener('pagehide', pause)
  window.removeEventListener('resize', resize)
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<template>
  <div class="cloud-piano" :class="{ 'duet-mode': duet }">
    <div class="sky-doodles" aria-hidden="true">
      <span class="sky-sun">☀</span><span class="doodle d1">♪</span><span class="doodle d2">♫</span
      ><span class="doodle d3">✦</span><span class="puff p1"></span><span class="puff p2"></span>
    </div>
    <nav class="piano-nav" aria-label="游戏导航">
      <router-link class="piano-pill back" to="/">‹ 游戏大厅</router-link>
      <div class="piano-tools">
        <button class="piano-pill" :aria-pressed="sound" @click="toggleSound">
          {{ sound ? '♫ 声音开' : '♫ 声音关' }}</button
        ><button
          class="piano-pill help-button"
          aria-label="玩法说明"
          :aria-expanded="help"
          @click="help = !help"
        >
          ?
        </button>
      </div>
    </nav>
    <header class="piano-title">
      <span class="eyebrow">LITTLE CLOUD ORCHESTRA</span>
      <h1>云朵<span>小乐队</span><i aria-hidden="true">♪</i></h1>
      <p>{{ mood }}</p>
      <div class="piano-start">
        <div class="player-toggle" role="group" aria-label="演奏人数">
          <button :aria-pressed="!duet" @click="changePlayers(false)">一个人玩</button
          ><button :aria-pressed="duet" @click="changePlayers(true)">两个人合奏</button>
        </div>
        <div class="piano-camera-action">
          <button
            v-if="state === 'loading' || state === 'ready'"
            class="camera-button stop"
            @click="stopCamera"
          >
            {{ state === 'loading' ? '取消连接' : '关闭摄像头' }}</button
          ><button v-else class="camera-button" @click="openCamera">
            {{ state === 'error' ? '重试摄像头' : '请大人开启摄像头' }}
          </button>
        </div>
      </div>
      <div v-show="state === 'loading' || state === 'ready'" class="camera-box">
        <div class="camera-preview" :class="{ live: previewReady }">
          <video ref="video" muted playsinline @resize="resize"></video>
          <span v-if="!previewReady" aria-hidden="true">☝</span>
          <i v-else-if="duet" class="preview-divider"></i>
        </div>
        <div class="camera-controls" role="status" aria-live="polite">
          <small>{{ cameraStatus }}</small>
        </div>
      </div>
    </header>
    <p v-if="cameraNotice || audioNotice" class="piano-notice" role="alert">
      {{ cameraNotice || audioNotice }}
    </p>
    <section class="piano-shell" aria-label="云朵小乐队演奏台">
      <div class="orchestra">
        <div class="band-card">
          <div class="band-cloud" :class="{ dancing: beat > 0 }" aria-hidden="true">
            <span class="cloud-eyes">• •</span><span class="cloud-mouth">◡</span><i>♫</i>
          </div>
          <div>
            <strong>{{
              duet ? '一起玩，才是小乐队' : withBand ? '云朵乐队陪你弹' : '听听自己的演奏'
            }}</strong>
            <p>
              {{
                beat && withBand
                  ? chord + ' · 跟拍小乐句'
                  : duet
                    ? '你们的声音，合成一首歌'
                    : '没有倒计时，没有错音'
              }}
            </p>
          </div>
        </div>
        <div class="beat-block" aria-label="乐句进度">
          <span v-for="n in 4" :key="n" :class="{ filled: beat >= n }">{{
            n === beat ? '♪' : '·'
          }}</span
          ><small>{{ tempo ? tempo + ' 拍 / 分' : '跟着你的节奏' }}</small>
        </div>
        <button class="band-toggle" :aria-pressed="withBand" @click="toggleBand">
          伴奏 {{ withBand ? '开' : '关' }}
        </button>
      </div>
      <div class="players-grid" :class="{ duet }">
        <section
          v-for="player in players"
          :key="player"
          class="player-panel"
          :class="['player-' + player, instruments[player]]"
          :aria-label="(player === 0 ? '太阳' : '月亮') + '演奏区'"
        >
          <header class="player-head">
            <div class="player-name">
              <b>{{ player === 0 ? '☀' : '☾' }}</b
              ><span>{{
                duet
                  ? player === 0
                    ? '太阳 · 左边的小朋友'
                    : '月亮 · 右边的小朋友'
                  : '今天，我是小音乐家'
              }}</span>
            </div>
            <div
              class="instrument-picks"
              role="group"
              :aria-label="'玩家' + (player + 1) + '的乐器'"
            >
              <button
                v-for="item in INSTRUMENTS"
                :key="item.id"
                :data-instrument="player + '-' + item.id"
                :aria-pressed="instruments[player] === item.id"
                @click="changeInstrument(player, item.id)"
              >
                <span aria-hidden="true">{{ item.icon }}</span
                >{{ item.name }}
              </button>
            </div>
          </header>
          <div
            class="piano-stage"
            :class="{
              'camera-on': state === 'ready',
              'strum-stage': instruments[player] === 'guitar',
            }"
            :data-stage="player"
            @pointerdown="strum($event, player, true)"
            @pointermove="strum($event, player)"
            @pointerup="releasePointer"
            @pointercancel="releasePointer"
            @lostpointercapture="releasePointer"
          >
            <div class="stage-message" role="status">
              <span class="little-star">✦</span
              >{{
                state === 'ready'
                  ? hands.some((hand) => hand.player === player)
                    ? instrumentInfo(player).hint
                    : '把整只手放进镜头'
                  : instrumentInfo(player).touch
              }}
            </div>
            <div
              v-if="state !== 'ready' && instruments[player] === 'piano'"
              class="key-lanes"
              aria-hidden="true"
            >
              <div
                v-for="(key, i) in PIANO_KEYS"
                :key="key.key"
                :style="{ '--key-color': key.color }"
                :class="{ lit: active.includes(player + '-' + i) }"
              >
                <span>{{ key.face }}</span>
              </div>
            </div>
            <template v-if="instruments[player] === 'guitar'"
              ><div class="guitar-body" aria-hidden="true">
                <div class="guitar-hole"></div>
                <div class="guitar-strings">
                  <i
                    v-for="n in 6"
                    :key="n"
                    :class="{ ringing: notes.some((note) => note.player === player) }"
                  ></i>
                </div>
                <span>↑ 上扫 · 下扫 ↓</span>
              </div></template
            >
            <div
              v-if="
                state === 'ready' && ['piano', 'guzheng', 'kalimba'].includes(instruments[player]!)
              "
              class="air-hand-display"
              aria-label="手指发声反馈，不是按键"
            >
              <div
                v-for="hand in hands
                  .filter((hand) => hand.player === player)
                  .sort((a, b) => Number(b.low) - Number(a.low))"
                :key="hand.id"
                class="air-hand"
                :class="{
                  'left-hand': hand.handedness === 'Left',
                  'thumb-only': instruments[player] === 'kalimba',
                }"
              >
                <div class="air-hand-fingers">
                  <span
                    v-for="(name, finger) in FINGER_NAMES"
                    :key="name"
                    :data-finger="name"
                    :aria-label="name"
                    :class="{ struck: fingerLights.includes('hand-' + hand.id + '-' + finger) }"
                    :style="{ '--finger-ink': PIANO_KEYS[finger]!.color }"
                    >{{ PIANO_KEYS[finger]!.face }}</span
                  >
                </div>
                <small
                  >{{ hand.handedness === 'Left' ? '左手' : '右手' }} ·
                  {{ hand.low ? '低音' : '高音' }}</small
                >
              </div>
            </div>
            <div
              v-if="instruments[player] === 'drums'"
              class="drum-stage-caption"
              aria-hidden="true"
            >
              <b>✧</b> 左上踩镲 · 右上吊镲 <b>✧</b>
              <small>鼓在身前，抬手再下敲</small>
            </div>
            <div
              v-if="
                isBowedInstrument(instruments[player]!) ||
                (state !== 'ready' && ['guzheng', 'kalimba'].includes(instruments[player]!))
              "
              class="wood-instrument"
              :class="{ singing: recentlyPlayed(player) }"
              aria-hidden="true"
            >
              <svg v-if="instruments[player] === 'guzheng'" viewBox="0 0 300 100">
                <path
                  d="M27 12 L274 24 Q299 25 288 50 L271 78 Q267 89 250 88 L16 76 Q4 75 8 63 L16 21 Q18 12 27 12Z"
                  fill="#9c563f"
                />
                <path
                  d="M29 17 L272 29 Q286 29 282 40 L263 77 Q260 82 247 82 L16 70 L24 24Z"
                  fill="#e6ae6b"
                  stroke="#c38750"
                  stroke-width="2"
                />
                <path
                  d="M59 51 l9 -13 l9 13 Z M105 56 l9 -13 l9 13 Z M154 62 l9 -13 l9 13 Z M201 65 l9 -13 l9 13 Z M237 72 l9 -13 l9 13 Z"
                  fill="#925740"
                />
                <path
                  class="wood-strings"
                  d="M27 27 L275 36 M25 35 L272 44 M23 43 L267 53 M21 51 L263 62 M19 60 L258 71"
                />
                <path
                  d="M30 68 l-4 11 M240 81 l-6 10"
                  stroke="#804b38"
                  stroke-width="9"
                  stroke-linecap="round"
                />
              </svg>
              <svg v-else-if="instruments[player] === 'kalimba'" viewBox="0 0 240 150">
                <rect x="49" y="16" width="142" height="122" rx="26" fill="#925637" />
                <rect
                  x="49"
                  y="11"
                  width="142"
                  height="120"
                  rx="26"
                  fill="#e3a96c"
                  stroke="#bc8054"
                  stroke-width="2"
                />
                <circle cx="120" cy="90" r="23" fill="#ae7046" stroke="#f7cd8d" stroke-width="4" />
                <path
                  d="M70 34 H170 M70 44 H170"
                  stroke="#754e3d"
                  stroke-width="6"
                  stroke-linecap="round"
                />
                <path
                  class="wood-strings"
                  d="M79 27 V65 M100 25 V77 M120 24 V88 M140 25 V77 M161 27 V65"
                />
                <path d="M82 111 l6 3 l-6 3 l-6 -3Z M158 111 l6 3 l-6 3 l-6 -3Z" fill="#fff2c7" />
              </svg>
              <svg v-else-if="instruments[player] === 'erhu'" viewBox="0 0 270 125">
                <path d="M65 90 L195 21" stroke="#75493a" stroke-width="9" stroke-linecap="round" />
                <path
                  d="M180 31 l0 -14 M193 25 l3 -12"
                  stroke="#593f39"
                  stroke-width="10"
                  stroke-linecap="round"
                />
                <path
                  d="M48 75 L89 77 L103 93 L87 112 L48 107 L33 92Z"
                  fill="#9b5639"
                  stroke="#744330"
                  stroke-width="3"
                />
                <path
                  d="M33 92 L48 75 L64 83 L64 101 L48 107Z"
                  fill="#f1bb74"
                  stroke="#817152"
                  stroke-width="2"
                />
                <path d="M48 92 L182 21 M52 98 L195 16" class="wood-strings" />
                <path
                  class="bow-stick"
                  d="M80 34 Q145 65 220 90 M82 39 L217 94"
                  stroke="#9a653d"
                  stroke-width="4"
                  stroke-linecap="round"
                />
              </svg>
              <svg v-else viewBox="0 0 270 125">
                <path
                  d="M116 57 L216 26"
                  stroke="#8c5537"
                  stroke-width="11"
                  stroke-linecap="round"
                />
                <path
                  d="M217 25 l17 -6 M225 19 l-3 14"
                  stroke="#6a4034"
                  stroke-width="8"
                  stroke-linecap="round"
                />
                <path
                  d="M97 26 Q120 20 131 35 Q138 43 125 53 Q118 60 136 65 Q149 70 144 83 Q139 101 106 109 Q72 118 53 101 Q40 87 54 74 Q66 65 58 58 Q45 49 57 41 Q70 30 97 26Z"
                  fill="#d88347"
                  stroke="#925539"
                  stroke-width="4"
                />
                <path d="M83 88 L138 56 L225 24 M88 95 L138 61 L225 28" class="wood-strings" />
                <path
                  d="M92 59 q-12 8 -9 13 M115 83 q13 -4 10 -13"
                  fill="none"
                  stroke="#743b31"
                  stroke-width="3"
                  stroke-linecap="round"
                />
                <path
                  class="bow-stick"
                  d="M112 22 Q150 68 190 106 M109 26 L187 109"
                  stroke="#a77343"
                  stroke-width="4"
                  stroke-linecap="round"
                />
              </svg>
              <small v-if="isBowedInstrument(instruments[player]!)">← 慢慢拉弓 →</small>
            </div>
            <div
              v-if="state !== 'ready' && instruments[player] === 'piano'"
              class="demo-finger"
              aria-hidden="true"
            >
              <span>♪</span>
            </div>
            <span
              v-for="note in notes.filter((note) => note.player === player)"
              :key="note.id"
              class="flying-note"
              :style="{ left: note.position + '%', color: note.color }"
              aria-hidden="true"
              >{{ note.symbol }}<i>♪</i></span
            >
          </div>
          <small v-if="state === 'ready'" class="manual-label">手动演奏 · 可以点按钮或用键盘</small>
          <div
            v-if="instruments[player] !== 'drums'"
            class="piano-keybed"
            role="group"
            :aria-label="'玩家' + (player + 1) + instrumentInfo(player).name"
          >
            <button
              v-for="(key, index) in PIANO_KEYS"
              :key="key.key"
              class="piano-key"
              :class="{ pressed: active.includes(player + '-' + index) }"
              :style="{ '--key-color': key.color }"
              :aria-label="
                '玩家' +
                (player + 1) +
                ' ' +
                keyName(player, index) +
                '，键盘 ' +
                PLAYER_LABELS[player]![index]
              "
              :data-piano-key="player + '-' + index"
              @pointerdown.prevent="play(player, index)"
              @click="($event as MouseEvent).detail === 0 && play(player, index)"
            >
              <span class="key-character" aria-hidden="true"
                ><i>{{ key.face }}</i
                ><b>• •</b><em>◡</em></span
              ><strong>{{ keyName(player, index) }}</strong
              ><kbd>{{ PLAYER_LABELS[player]![index] }}</kbd>
            </button>
          </div>
          <div
            v-else
            class="drum-pad-kit"
            role="group"
            :aria-label="'玩家' + (player + 1) + '架子鼓'"
          >
            <button
              v-for="key in DRUM_PAD_ORDER"
              :key="key"
              class="drum-pad"
              :class="[
                'drum-pad-' + key,
                { cymbal: key === 2 || key === 5, ringing: recentlyPlayed(player, key) },
              ]"
              :data-piano-key="player + '-' + key"
              :aria-label="
                '玩家' +
                (player + 1) +
                ' ' +
                keyName(player, key) +
                '，键盘 ' +
                labelsFor(player)[key]
              "
              @pointerdown.prevent="play(player, key)"
              @click="($event as MouseEvent).detail === 0 && play(player, key)"
            >
              <i aria-hidden="true">{{ key === 2 || key === 5 ? '✦' : '●' }}</i>
              <strong>{{ keyName(player, key) }}</strong>
              <kbd>{{ labelsFor(player)[key] }}</kbd>
            </button>
          </div>
          <footer v-if="duet" class="player-footer">
            <span>{{
              playerHits[player] ? '♪ 已奏响 ' + playerHits[player] + ' 次' : '等你加入！'
            }}</span
            ><span>{{ labelsFor(player).join('  ') }}</span>
          </footer>
        </section>
      </div>
      <footer class="piano-base">
        <span>✦ {{ played ? '一起创造了 ' + played + ' 拍音乐' : '每一拍，都是你的作品' }}</span
        ><span>{{ duet ? '同屏双人 · 一起合作' : '小小音乐家 · 自由演奏' }}</span>
      </footer>
    </section>
    <section class="piano-bottom">
      <div class="how-to">
        <span class="step-number">1</span>
        <p>
          <strong>{{ duet ? '左右站好，各露出一只手' : '选择乐器，双手在空中演奏' }}</strong
          ><small>{{ duet ? '同一个镜头最多识别两只手' : '钢琴用手指，拨弦和拉弓也能玩' }}</small>
        </p>
        <span class="step-number">2</span>
        <p>
          <strong>{{ duet ? '各选乐器，一起玩 ♪' : '手指轻拨，手腕轻拉' }}</strong
          ><small>{{
            duet ? '也能多人同时点屏幕 / 两套键位' : '不用摄像头，也能直接点乐器'
          }}</small>
        </p>
      </div>
    </section>
    <p class="privacy-note">
      仅在这台设备上识别手指，不录制、不上传画面、不使用麦克风。离开或切到后台会关闭摄像头。双人是同一台设备上的合作，不是联网房间。
    </p>
    <section v-if="help" class="piano-help" aria-label="玩法说明">
      <button class="piano-pill" @click="help = false">收起 ×</button>
      <h2>今天，我们组一个小乐队</h2>
      <p>
        钢琴：手掌自然放平，让十根手指像弹钢琴一样落下、抬起。左手低音、右手高音；手掌整只移动不会当成弹奏。吉他：像握拨片一样，用手腕往返扫过想象中的琴弦。古筝：一指一弦，轻轻拨。卡林巴：只用拇指拨。二胡、小提琴：手腕左右拉弓，不用对准屏幕。
      </p>
      <p>架子鼓：在身前下敲不同鼓面，敲完把手抬起来。左上是踩镲，右上是吊镲。也可以直接点鼓垫。</p>
      <p>
        双人合作：两个人站在镜头左右两边，各露出一只手（共两只手），中间留一点空隙。每个人各选乐器，也能用触屏或键盘一起玩。
      </p>
      <p>
        不想开摄像头，可以点下面的大按钮，或用键盘：太阳用 A S D F G；月亮用 J K L ;
        '。架子鼓还可以用 H / [
        敲吊镲。按住不连发，松开再按。两个小朋友可以同时弹。伴奏会听你们弹得快还是慢，轻轻接一句；越快越给你们留出空间。停下来，乐队也会停。
      </p>
      <p>请大人帮忙开启摄像头，保持周围空旷，双手光线充足。没有摄像头也能一起点屏幕玩。</p>
    </section>
  </div>
</template>
<style src="./air-piano.css"></style>
