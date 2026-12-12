<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { HERO_IDS, type HeroId } from '@/games/ultraman/heroes'
import {
  ROPE_THEMES as themes,
  RopeStage,
  type RopeTheme as Theme,
} from '@/games/ultraman-rope/stage'
import { ropeCopy, type RopeWord } from '@/games/ultraman-rope/copy'
import type { Framing } from '@/games/ultraman-rope/motion'
import { drawTacticalSkeleton } from '@/games/ultraman/poseTracker'
import {
  DEFAULT_GOAL,
  CYCLE_DAYS,
  GOALS,
  addPractice,
  cycleDay,
  cleanCycles,
  combinedBook,
  trainingDates,
  loadJournal,
  roundClock,
  dayKey,
  emptyDay,
  freshRun,
  parseBook,
  recordHop,
  total,
  validGoal,
  type Slot,
} from '@/games/ultraman-rope/record'

type Phase = 'ready' | 'live' | 'paused' | 'done'
type Options = {
  players: 1 | 2
  heroes: [HeroId, HeroId]
  theme: Theme | 'daily'
  goal: number
  sound: boolean
}
const { locale, t } = useI18n()
const word = (k: RopeWord) => ropeCopy(locale.value, k)
const heroName = (id: HeroId) => t('message.ultramanView.heroNames.' + id)
const defaults: Options = {
  players: 1,
  heroes: ['tiga', 'zero'],
  theme: 'daily',
  goal: DEFAULT_GOAL,
  sound: true,
}
const storageError = ref(false)
const storageKey = 'fun4gulu.ultra-rope.v1.'
function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(storageKey + key)
    return raw ? JSON.parse(raw) : null
  } catch {
    storageError.value = true
    return null
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(storageKey + key, JSON.stringify(value))
  } catch {
    storageError.value = true
  }
}
function loadOptions(): Options {
  const raw = read('options')
  if (!raw || typeof raw !== 'object') return defaults
  const o = raw as Partial<Options>
  return {
    players: o.players === 2 ? 2 : 1,
    heroes: [0, 1].map((i) =>
      o.heroes && HERO_IDS.includes(o.heroes[i]!) ? o.heroes[i] : defaults.heroes[i],
    ) as Options['heroes'],
    theme: o.theme && o.theme !== 'daily' && themes.includes(o.theme) ? o.theme : 'daily',
    goal: validGoal(o.goal) ? o.goal : DEFAULT_GOAL,
    sound: o.sound !== false,
  }
}
const opts = reactive(loadOptions())
const today = ref(dayKey(new Date()))
const legacyBook = parseBook(read('book'))
const cycles = ref(
  loadJournal(
    read('journal'),
    legacyBook,
    cleanCycles(read('cycles'), Object.keys(legacyBook).sort()[0] ?? today.value),
    today.value,
  ),
)
const book = computed(() => cycles.value.at(-1)!.book)
const saveJournal = () => save('journal', cycles.value)
const run = ref(freshRun()),
  phase = ref<Phase>('ready'),
  stageHost = ref<HTMLElement>(),
  video = ref<HTMLVideoElement>()
const dialog = ref<HTMLDialogElement>(),
  panel = ref<'setup' | 'log'>('setup'),
  openPanel = ref(false)
const stageReady = ref(false)
const busy = ref(true),
  sceneProblem = ref(false),
  camProblem = ref(false)
const heroFeedback = ref('')
const lastDouble = ref<[boolean, boolean]>([false, false])
let heroTimer = 0
type TrackingStatus = 'calibrating' | 'ready' | 'lost' | 'error'
const tracking = ref<TrackingStatus>('calibrating')
const preview = ref<HTMLCanvasElement>()
const framing = reactive<[Framing, Framing]>(['missing', 'missing'])
const cameraReady = ref(false)
const framingHint = computed(() => {
  if (!cameraReady.value) return word('starting')
  const slot = participants.value.find((index) => framing[index] !== 'full')
  if (slot === undefined) return word(tracking.value)
  return (opts.players === 2 ? `P${slot + 1} · ` : '') + word(framing[slot])
})
const showGoalChoice = ref(false)
const todayStats = computed(() => book.value[today.value] ?? emptyDay(opts.goal))
const dailyCount = computed(() => todayStats.value.points),
  progress = computed(() => Math.min(100, (dailyCount.value / opts.goal) * 100))
const activeTheme = computed<Theme>(() => {
  if (opts.theme !== 'daily') return opts.theme
  const dailyIndex = cycleDay('2020-01-01', today.value)
  const unlocked = dailyCount.value >= opts.goal ? 1 : 0
  return themes[(dailyIndex + unlocked) % themes.length]!
})
function cycleTheme() {
  opts.theme = themes[(themes.indexOf(activeTheme.value) + 1) % themes.length]!
}
const practiced = computed(() => trainingDates(book.value))
const cycleNumber = computed(
  () => practiced.value.length + (practiced.value.includes(today.value) ? 0 : 1),
)
const cycleReady = computed(() => practiced.value.length >= CYCLE_DAYS)
const logScope = ref(-1)
const selectedBook = computed(() =>
  logScope.value < 0 ? combinedBook(cycles.value) : cycles.value[logScope.value]!.book,
)
const dates = computed(() => trainingDates(selectedBook.value).reverse())
const logTotal = computed(() =>
  dates.value.reduce((n, key) => n + selectedBook.value[key]!.points, 0),
)
const review = computed(() => {
  if (logScope.value < 0) return []
  const keys = trainingDates(selectedBook.value)
  return Array.from({ length: CYCLE_DAYS }, (_, i) => {
    const key = keys[i]
    const d = key ? selectedBook.value[key] : undefined
    return { key: key ?? '', jumps: d?.points ?? 0, achieved: !!d && d.points >= d.goal }
  })
})
function restartCycle() {
  if (!cycleReady.value) return
  finish()
  cycles.value.push({ start: today.value, book: {} })
  saveJournal()
  logScope.value = cycles.value.length - 1
  run.value = freshRun()
  elapsed.value = 0
  phase.value = 'ready'
}

const participants = computed(() => (opts.players === 2 ? [0, 1] : [0]) as Slot[])
const titleId = 'rope-sheet-title'
let stage: RopeStage | undefined,
  configureSerial = 0,
  camSerial = 0,
  releaseCamera: (() => void) | undefined,
  cameraAbort: AbortController | undefined
let midnightTimer = 0,
  alive = true,
  audio: AudioContext | undefined
const refreshDate = () => {
  today.value = dayKey(new Date())
}
const elapsed = ref(0)
let clockTick = 0
let stamp = 0
let sessionPending = true
function updateClock(running: boolean) {
  const now = Date.now()
  if (stamp && now > stamp) {
    // Bound interrupted/suspended ticks to avoid crediting an idle laptop overnight.
    const end = Math.min(now, stamp + 2000)
    elapsed.value += end - stamp
    addPractice(book.value, stamp, end, opts.goal, false)
    saveJournal()
    refreshDate()
  }
  stamp = running ? now : 0
}
const cameraActive = computed(() => phase.value === 'live')
watch(opts, () => save('options', opts), { deep: true })
watch(
  () => opts.goal,
  (next) => {
    const d = book.value[dayKey(new Date())]
    if (d) {
      d.goal = next
      saveJournal()
    }
  },
)
watch(
  () => [activeTheme.value, opts.players, ...opts.heroes],
  () => {
    if (stage) void prepareStage()
  },
)
function selectGoal(e: Event) {
  const field = e.target as HTMLInputElement
  const value = field.valueAsNumber
  if (validGoal(value)) opts.goal = value
  field.value = String(opts.goal)
}
function adjustGoal(direction: -1 | 1) {
  opts.goal =
    (direction === 1
      ? GOALS.find((g) => g > opts.goal)
      : GOALS.slice()
          .reverse()
          .find((g) => g < opts.goal)) ?? (direction === 1 ? 3000 : 1)
}
async function prepareStage() {
  if (!stageHost.value) return
  const seq = ++configureSerial
  busy.value = true
  sceneProblem.value = false
  try {
    stage ??= new RopeStage(stageHost.value)
    await stage.configure(opts.heroes.slice(0, opts.players), activeTheme.value)
    if (alive && seq === configureSerial) stageReady.value = true
  } catch {
    if (alive && seq === configureSerial) sceneProblem.value = true
  } finally {
    if (alive && seq === configureSerial) busy.value = false
  }
}
function unlockSound() {
  if (!opts.sound) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
  } catch {
    /* audio is optional */
  }
}
function toggleSound() {
  opts.sound = !opts.sound
  unlockSound()
}
function tone(slot: Slot, goal: boolean) {
  if (!opts.sound || !audio || audio.state !== 'running') return
  const ctx = audio,
    time = ctx.currentTime
  const pitch = [330, 294, 392, 349, 277, 415, 370][themes.indexOf(activeTheme.value)] ?? 330
  for (const [i, freq] of (goal
    ? [523.25, 659.25, 783.99]
    : [slot === 0 ? pitch : (pitch * 4) / 3]
  ).entries()) {
    const at = time + i * 0.095,
      osc = ctx.createOscillator(),
      gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, at)
    osc.frequency.exponentialRampToValueAtTime(goal ? freq * 1.01 : freq * 0.65, at + 0.09)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.06, at + 0.009)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.13)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.14)
    osc.onended = () => {
      osc.disconnect()
      gain.disconnect()
    }
  }
}
function jump(slot: Slot, turns: 1 | 2, now: number) {
  if (
    phase.value !== 'live' ||
    showGoalChoice.value ||
    openPanel.value ||
    sceneProblem.value ||
    slot >= opts.players
  )
    return
  refreshDate()
  const key = today.value,
    d = book.value[key] ?? emptyDay(opts.goal),
    before = d.points
  if (!recordHop(run.value, d, slot, now, turns === 2)) return
  if (sessionPending) {
    d.sessions++
    sessionPending = false
  }
  lastDouble.value[slot] = turns === 2
  d.goal = opts.goal
  book.value[key] = d
  saveJournal()
  if (!stamp) updateClock(true)
  const reached = before < opts.goal && d.points >= opts.goal

  if (reached) {
    // Both lanes deliver their results in this camera frame. Freeze after both
    // have contributed, even when the first player crosses the daily goal.
    queueMicrotask(() => {
      if (phase.value !== 'live') return
      updateClock(false)
      stage?.setPaused(true)
      showGoalChoice.value = true
    })
  }
  tone(slot, reached)
}
function continueTraining() {
  showGoalChoice.value = false
  stage?.setPaused(false)
}
function nextHero(slot: Slot) {
  if (phase.value !== 'live' || showGoalChoice.value || slot >= opts.players) return
  opts.heroes[slot] = HERO_IDS[(HERO_IDS.indexOf(opts.heroes[slot]) + 1) % HERO_IDS.length]!
  heroFeedback.value = 'P' + (slot + 1) + ' · ' + heroName(opts.heroes[slot])
  window.clearTimeout(heroTimer)
  heroTimer = window.setTimeout(() => {
    heroFeedback.value = ''
  }, 1800)
}
function stopCamera() {
  ++camSerial
  cameraAbort?.abort()
  cameraAbort = undefined
  releaseCamera?.()
  releaseCamera = undefined
}
async function activateMotion() {
  stopCamera()
  const seq = camSerial,
    ctl = new AbortController()
  cameraAbort = ctl
  tracking.value = 'calibrating'
  cameraReady.value = false
  framing.fill('missing')
  camProblem.value = false
  const onJump = (p: Slot, turns: 1 | 2, now: number) => {
    if (seq === camSerial) jump(p, turns, now)
  }
  const onStatus = (s: TrackingStatus, tracked = false) => {
    if (seq !== camSerial) return
    updateClock(tracked && run.value.points > 0 && !showGoalChoice.value)
    tracking.value = s
    if (s === 'error') {
      camProblem.value = true
      pause()
    }
  }
  try {
    await nextTick()
    const { startRopeCamera } = await import('@/games/ultraman-rope/motion')
    if (!alive || seq !== camSerial || !video.value) return
    const stop = await startRopeCamera(video.value, {
      players: opts.players,
      signal: ctl.signal,
      suspended: () => showGoalChoice.value,
      onJump,
      onStatus,
      onFraming(first, second) {
        framing[0] = first
        framing[1] = second
      },
      onPreview(poses, width, height) {
        const canvas = preview.value
        if (!canvas || seq !== camSerial) return
        const context = canvas.getContext('2d')
        if (!context) return
        const scaledHeight = Math.round(240 * height / width)
        if (canvas.height !== scaledHeight) canvas.height = scaledHeight
        const lanes = opts.players === 1 ? [poses[0]?.landmarks] :
          [poses.find(p => p.mirroredCenterX < 0.5)?.landmarks, poses.find(p => p.mirroredCenterX >= 0.5)?.landmarks]
        drawTacticalSkeleton(context, canvas.width, canvas.height, lanes, true, opts.players === 2)
      },
      onMotion: (slot, pose) => {
        if (seq === camSerial && !showGoalChoice.value) stage?.setMotion(slot, pose)
      },
      onHeroGesture: (p) => {
        if (seq === camSerial) nextHero(p)
      },
    })
    if (!alive || camSerial !== seq) stop()
    else {
      releaseCamera = stop
      cameraReady.value = true
    }
  } catch {
    if (seq === camSerial && alive) {
      camProblem.value = true
      pause()
    }
  }
}
async function start() {
  if (busy.value || sceneProblem.value || phase.value === 'live' || openPanel.value) return
  if (phase.value !== 'paused') {
    run.value = freshRun()
    lastDouble.value = [false, false]
    elapsed.value = 0
    sessionPending = true
  } else {
    run.value.last = [-Infinity, -Infinity]
    run.value.streaks = [0, 0]
  }
  unlockSound()
  refreshDate()
  phase.value = 'live'
  camProblem.value = false
  stage?.setPaused(false)
  await activateMotion()
}
function pause() {
  if (phase.value !== 'live') return
  updateClock(false)
  phase.value = 'paused'
  stage?.setPaused(true)
  stopCamera()
}
function finish() {
  if (phase.value !== 'live' && phase.value !== 'paused') return
  stopCamera()
  updateClock(false)
  stage?.setPaused(false)
  phase.value = 'done'
  camProblem.value = false
  showGoalChoice.value = false
  if (cycleReady.value && !openPanel.value) {
    logScope.value = cycles.value.length - 1
    showSheet('log')
  }
}
function toggleCoop() {
  const resume = phase.value === 'live'
  if (resume) pause()
  opts.players = opts.players === 1 ? 2 : 1
  if (resume)
    void nextTick(async () => {
      await prepareStage()
      if (alive && phase.value === 'paused') await start()
    })
}
function showSheet(type: 'setup' | 'log') {
  if (phase.value === 'live') pause()
  if (type === 'log' && cycleReady.value) logScope.value = cycles.value.length - 1
  panel.value = type
  openPanel.value = true
  dialog.value?.showModal()
}
function closeSheet() {
  dialog.value?.close()
  openPanel.value = false
}
function keyDown(e: KeyboardEvent) {
  if (
    e.isComposing ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    openPanel.value ||
    phase.value !== 'live'
  )
    return
  if (e.code === 'Escape') {
    e.preventDefault()
    pause()
    return
  }
}
function visibility() {
  if (document.hidden) pause()
  else refreshDate()
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('pagehide', pause)
  clockTick = window.setInterval(() => {
    if (stamp) updateClock(true)
  }, 1000)
  midnightTimer = window.setInterval(refreshDate, 30000)
  void prepareStage()
})
onBeforeUnmount(() => {
  updateClock(false)
  window.clearInterval(clockTick)
  window.removeEventListener('pagehide', pause)
  alive = false
  ++configureSerial
  stopCamera()
  stage?.dispose()
  stage = undefined
  if (audio) void audio.close().catch(() => {})
  window.clearInterval(midnightTimer)
  window.clearTimeout(heroTimer)
  window.removeEventListener('keydown', keyDown)
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<template>
  <main class="rope" :class="'phase-' + phase" data-testid="rope-mode">
    <header class="rope-header">
      <router-link class="rope-back" :to="{ name: 'ultraman' }">‹ {{ word('menu') }}</router-link>
      <h1>{{ word('title') }}</h1>
      <nav>
        <button type="button" data-testid="rope-history" @click="showSheet('log')">
          {{ word('record') }}
        </button>
        <button type="button" data-testid="rope-setup" @click="showSheet('setup')">
          {{ word('settings') }}
        </button>
      </nav>
    </header>

    <section class="rope-play" :aria-label="word('scene')">
      <div class="rope-stage" ref="stageHost"></div>
      <span class="rope-clock" :aria-label="word('elapsed')" data-testid="rope-clock"
        >◷ {{ roundClock(elapsed) }}</span
      >
      <div class="rope-today">
        <span>DAY {{ Math.min(CYCLE_DAYS, cycleNumber) }} · {{ word('today') }}</span>
        <div>
          <strong data-testid="daily-count">{{ dailyCount }}</strong
          ><em>/ {{ opts.goal }}</em>
        </div>
      </div>
      <button
        class="rope-tag"
        type="button"
        data-testid="rope-cycle-background"
        :aria-label="word('cycleBackground')"
        @click="cycleTheme"
      >
        {{ word(activeTheme) }} ↻
      </button>
      <div
        class="rope-energy"
        :class="{ blooming: progress >= 100 }"
        role="progressbar"
        :aria-label="word('goal')"
        :aria-valuemin="0"
        :aria-valuemax="opts.goal"
        :aria-valuenow="Math.min(dailyCount, opts.goal)"
      >
        <span>✦</span><i :style="{ '--fill': progress + '%' }"></i><b></b>
      </div>
      <div
        v-if="cameraActive"
        class="rope-camera"
        :class="{ ready: tracking === 'ready' }"
        data-testid="rope-camera"
      >
        <div class="rope-camera-frame">
          <video ref="video" autoplay muted playsinline />
          <canvas ref="preview" width="240" aria-hidden="true" />
          <div v-if="opts.players === 2" class="rope-lanes">
            <span v-for="slot in participants" :key="slot" :class="{ framed: framing[slot] === 'full' }">P{{ slot + 1 }}</span>
          </div>
        </div>
        <strong role="status" data-testid="rope-tracking">{{ framingHint }}</strong>
      </div>
      <output v-if="heroFeedback" class="rope-feedback" data-testid="rope-hero-gesture">{{
        heroFeedback
      }}</output>
      <div v-if="(busy && !stageReady) || sceneProblem" class="rope-overlay" role="status">
        <b>{{ word(sceneProblem ? 'noWebgl' : 'loading') }}</b>
        <button v-if="sceneProblem" @click="prepareStage">{{ word('retry') }}</button>
      </div>
      <div
        v-else-if="showGoalChoice && phase === 'live'"
        class="rope-overlay goal"
        data-testid="rope-goal-choice"
      >
        <span class="bloom" aria-hidden="true">✿</span>
        <h2>{{ word('reached') }}</h2>
        <b class="result-count" data-testid="rope-goal-total">{{ dailyCount }}</b>
        <div>
          <button type="button" @click="finish">{{ word('finish') }}</button>
          <button type="button" class="primary" @click="continueTraining">
            {{ word('keepGoing') }}
          </button>
        </div>
      </div>
      <div v-else-if="phase === 'done'" class="rope-overlay report">
        <h2>{{ word('finished') }}</h2>
        <span>{{ word('passes') }}</span>
        <b class="result-count" data-testid="round-points">{{ run.points }}</b>
        <div class="result-details">
          <span
            >{{ word('session') }} <b data-testid="round-count">{{ total(run.jumps) }}</b></span
          >
          <span
            >{{ word('elapsed') }} <b>{{ roundClock(elapsed) }}</b></span
          >
          <span
            >{{ word('best') }} <b>{{ run.best }}</b></span
          >
        </div>
        <button @click="showSheet('log')">{{ word('record') }} ↗</button>
      </div>
      <div v-else-if="phase === 'paused'" class="rope-overlay">
        <h2>{{ word(camProblem ? 'camera' : 'pause') }}</h2>
        <p v-if="camProblem" role="alert">{{ word('error') }}</p>
      </div>
    </section>

    <footer class="rope-deck">
      <div
        class="rope-instructions"
        v-if="phase === 'ready' || (cameraActive && tracking !== 'ready')"
      >
        <b>{{ word(opts.players === 2 ? 'sides' : 'frameHint') }}</b>
        <p>{{ word('motionHint') }}</p>
      </div>
      <div v-else class="rope-players">
        <div v-for="p in participants" :key="p" class="rope-player" :class="{ p2: p === 1 }">
          <i>P{{ p + 1 }}</i
          ><span>{{ heroName(opts.heroes[p]) }}</span
          ><b :data-testid="'player-count-' + (p + 1)">{{ run.jumps[p] }}</b>
          <small v-if="lastDouble[p]">{{ word('doubleUnder') }}</small>
        </div>
      </div>
      <div class="rope-deck-actions">
        <button
          type="button"
          data-testid="rope-toggle-coop"
          :aria-label="word(opts.players === 1 ? 'coop' : 'solo')"
          @click="toggleCoop"
        >
          {{ opts.players }}P ⇄
        </button>
        <template v-if="phase === 'live'">
          <button type="button" data-testid="rope-pause" @click="pause">{{ word('pause') }}</button>
          <button type="button" data-testid="rope-finish" @click="finish">
            {{ word('finish') }}
          </button>
        </template>
        <template v-else>
          <button v-if="phase === 'paused'" @click="finish">{{ word('finish') }}</button>
          <button
            class="primary"
            type="button"
            data-testid="rope-start"
            :disabled="busy || sceneProblem"
            @click="start"
          >
            {{
              word(
                camProblem
                  ? 'retry'
                  : phase === 'paused'
                    ? 'resume'
                    : phase === 'done'
                      ? 'next'
                      : 'start',
              )
            }}
          </button>
        </template>
      </div>
      <p v-if="phase === 'ready'" class="rope-gesture">{{ word('heroGesture') }}</p>
    </footer>
    <p v-if="storageError" class="rope-notice" role="alert">{{ word('storage') }}</p>
    <dialog
      ref="dialog"
      class="rope-dialog"
      :aria-labelledby="titleId"
      @cancel="openPanel = false"
      @close="openPanel = false"
      @click="$event.target === dialog && closeSheet()"
    >
      <section>
        <header>
          <div>
            <h2 :id="titleId">{{ word(panel === 'setup' ? 'settings' : 'record') }}</h2>
          </div>
          <button type="button" :aria-label="word('close')" @click="closeSheet">×</button>
        </header>
        <template v-if="panel === 'setup'">
          <div class="rope-option-row">
            <button
              v-for="n in [1, 2] as const"
              :key="n"
              :aria-pressed="opts.players === n"
              :data-testid="'setup-players-' + n"
              @click="opts.players = n"
            >
              {{ word(n === 2 ? 'coop' : 'solo') }}
            </button>
          </div>
          <div class="rope-form-grid">
            <label v-for="p in participants" :key="p"
              >P{{ p + 1 }} · {{ word('hero')
              }}<select v-model="opts.heroes[p]" :data-testid="'setup-hero-' + (p + 1)">
                <option v-for="id in HERO_IDS" :key="id" :value="id">{{ heroName(id) }}</option>
              </select></label
            >
            <label
              >{{ word('scene')
              }}<select v-model="opts.theme" data-testid="setup-theme">
                <option value="daily">{{ word('dailyBackground') }}</option>
                <option v-for="theme in themes" :value="theme" :key="theme">
                  {{ word(theme) }}
                </option>
              </select></label
            >
            <label
              >{{ word('goal') }}
              <div class="rope-goal-stepper">
                <button
                  type="button"
                  :aria-label="word('lessGoal')"
                  :disabled="opts.goal <= 1"
                  @click="adjustGoal(-1)"
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  max="3000"
                  step="1"
                  :value="opts.goal"
                  data-testid="setup-goal"
                  @change="selectGoal"
                />
                <button
                  type="button"
                  :aria-label="word('moreGoal')"
                  :disabled="opts.goal >= 3000"
                  @click="adjustGoal(1)"
                >
                  +
                </button>
              </div>
            </label>
            <label
              >{{ word('sound') }}
              <button type="button" :aria-pressed="opts.sound" @click="toggleSound">
                {{ opts.sound ? 'ON' : 'OFF' }}
              </button>
            </label>
          </div>
          <p class="rope-sheet-hint">
            {{ word('motionHint') }} {{ word('doubleHint') }} {{ word('heroGesture') }}
          </p>
        </template>
        <template v-else>
          <div class="rope-log-summary">
            <div>
              <small>{{ word('days') }}</small
              ><b>{{ dates.length }}</b>
            </div>
            <div>
              <small>{{ word('lifetime') }}</small
              ><b>{{ logTotal }}</b>
            </div>
          </div>
          <div class="rope-option-row rope-cycle">
            <label
              >{{ word('cycle') }}
              <select v-model="logScope" data-testid="rope-cycle-select">
                <option :value="-1">{{ word('allHistory') }}</option>
                <option v-for="(cycle, i) in cycles" :key="i" :value="i">
                  {{ i + 1 }} · {{ cycle.start }}
                </option>
              </select>
            </label>
            <button
              v-if="cycleReady"
              type="button"
              data-testid="rope-cycle-restart"
              @click="restartCycle"
            >
              {{ word('restartCycle') }}
            </button>
          </div>
          <ol v-if="review.length" class="rope-cycle-grid" data-testid="rope-cycle-grid">
            <li
              v-for="({ key, jumps, achieved }, i) in review"
              :key="i"
              :class="{ practiced: jumps > 0, achieved }"
              :title="key + ' · ' + jumps"
              :aria-label="key + ' · ' + jumps"
            >
              {{ i + 1 }}
            </li>
          </ol>
          <p v-if="!dates.length" class="rope-sheet-hint">{{ word('historyEmpty') }}</p>
          <table v-else class="rope-history-table">
            <thead>
              <tr>
                <th>{{ word('date') }}</th>
                <th>{{ word('today') }}</th>
                <th>{{ word('session') }}</th>
                <th>{{ word('elapsed') }}</th>
                <th>{{ word('sessions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="date in dates" :key="date">
                <td>{{ date }}</td>
                <td>{{ selectedBook[date]!.points }} / {{ selectedBook[date]!.goal }}</td>
                <td>{{ total(selectedBook[date]!.jumps) }}</td>
                <td>{{ roundClock(selectedBook[date]!.elapsed) }}</td>
                <td>{{ selectedBook[date]!.sessions || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </template>
        <button
          class="rope-action rope-sheet-done"
          type="button"
          data-testid="rope-sheet-done"
          @click="closeSheet"
        >
          {{ word('done') }} ✓
        </button>
      </section>
    </dialog>
  </main>
</template>
<style scoped src="./ultraman-rope.css"></style>
