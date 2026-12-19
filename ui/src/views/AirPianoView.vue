<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { PIANO_KEYS, PianoRhythm } from '../games/air-piano/music'
import { CloudBand } from '../games/air-piano/ensemble-audio'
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
  PLAYER_CODES,
  PLAYER_LABELS,
  type InstrumentId,
} from '../games/air-piano/band'

const camera = new PianoCamera()
const gestures = new BandGestures()
const band = new CloudBand()
const rhythm = new PianoRhythm()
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
  { id: number; player: number; position: number; color: string; symbol: string }[]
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
  duet.value ? '你弹旋律，我来打鼓。一起就是小乐队！' : '钢琴、吉他、架子鼓，今天你想弹什么？',
)
const instrumentInfo = (player: number) =>
  INSTRUMENTS.find((item) => item.id === instruments.value[player])!
const keyName = (player: number, key: number) =>
  instruments.value[player] === 'piano'
    ? PIANO_KEYS[key]!.syllable
    : instruments.value[player] === 'drums'
      ? DRUM_NAMES[key]!
      : GUITAR_NAMES[key]!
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
  if (now - (keyTimes.get(idKey) ?? -Infinity) < 95) return
  keyTimes.set(idKey, now)
  const instrument = instruments.value[player]!
  const result = rhythm.hit(now)
  const accompany = result.newBeat && withBand.value
  if (result.newBeat) {
    played.value++
    beat.value = ((rhythm.beats - 1) % 4) + 1
    chord.value = result.harmony.name
    tempo.value = rhythm.tempo
  }
  playerHits.value[player] = (playerHits.value[player] ?? 0) + 1
  clearTimeout(silenceTimer)
  silenceTimer = window.setTimeout(() => {
    beat.value = 0
    tempo.value = null
  }, 2400)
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
    if (mounted && sound.value && !document.hidden && performance.now() - now < 300)
      band.play(instrument, index, velocity, result.harmony.notes, accompany, direction)
  }
}
function changeInstrument(player: number, id: InstrumentId) {
  instruments.value[player] = id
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
  let index = (PLAYER_CODES[0] as readonly string[]).indexOf(event.code)
  if (index < 0 && duet.value) {
    player = 1
    index = (PLAYER_CODES[1] as readonly string[]).indexOf(event.code)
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
                beat ? chord + '小和弦' : duet ? '同一拍，同一个好听的和弦' : '没有倒计时，没有错音'
              }}
            </p>
          </div>
        </div>
        <div class="beat-block" aria-label="乐句节拍">
          <span v-for="n in 4" :key="n" :class="{ filled: beat >= n }">{{
            n === beat ? '♪' : '·'
          }}</span
          ><small>{{ tempo ? tempo + ' 拍 / 分' : '跟着你的节奏' }}</small>
        </div>
        <button class="band-toggle" :aria-pressed="withBand" @click="withBand = !withBand">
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
                    ? instrumentInfo(player).hint + '，不用瞄准'
                    : '把整只手放进镜头，不用对准屏幕'
                  : instrumentInfo(player).touch
              }}
            </div>
            <div
              v-if="state !== 'ready' && instruments[player] !== 'guitar'"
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
              v-if="state === 'ready' && instruments[player] === 'piano'"
              class="air-hand-display"
              aria-label="手指发声反馈，不是按键"
            >
              <div
                v-for="hand in hands
                  .filter((hand) => hand.player === player)
                  .sort((a, b) => Number(b.low) - Number(a.low))"
                :key="hand.id"
                class="air-hand"
                :class="{ 'left-hand': hand.handedness === 'Left' }"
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
              v-if="state === 'ready' && instruments[player] === 'drums'"
              class="air-drum-display"
              aria-hidden="true"
            >
              <b :class="{ hit: notes.some((note) => note.player === player) }">◉</b
              ><span>手腕敲击 · 回弹</span>
            </div>
            <div
              v-if="state !== 'ready' && instruments[player] !== 'guitar'"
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
          <footer v-if="duet" class="player-footer">
            <span>{{
              playerHits[player] ? '♪ 已奏响 ' + playerHits[player] + ' 次' : '等你加入！'
            }}</span
            ><span>{{ PLAYER_LABELS[player]!.join('  ') }}</span>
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
          ><small>{{ duet ? '同一个镜头最多识别两只手' : '钢琴用十指，扫弦和敲鼓用手腕' }}</small>
        </p>
        <span class="step-number">2</span>
        <p>
          <strong>{{ duet ? '各选乐器，一起玩 ♪' : '像真的一样弹，不用瞄准' }}</strong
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
        钢琴：手掌自然放平，让十根手指像弹钢琴一样落下、抬起。左手低音、右手高音；手掌整只移动不会当成弹奏。吉他：像握拨片一样，用手腕往返扫过想象中的琴弦。鼓：像握鼓槌一样，用手腕下敲、回弹。体感不用瞄准屏幕。
      </p>
      <p>
        双人合作：两个人站在镜头左右两边，各露出一只手（共两只手），中间留一点空隙。每个人各选乐器，也能用触屏或键盘一起玩。
      </p>
      <p>
        不想开摄像头，可以点下面的大按钮，或用键盘：太阳用 A S D F G；月亮用 J K L ;
        '。按住不连发，松开再按。两人同一拍可以一起发声，和弦只前进一拍。每四拍换和弦，停下来乐队也会停。
      </p>
      <p>请大人帮忙开启摄像头，保持周围空旷，双手光线充足。没有摄像头也能一起点屏幕玩。</p>
    </section>
  </div>
</template>
<style src="./air-piano.css"></style>
