<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { HERO_IDS, type HeroId } from '@/games/ultraman/heroes'
import { isRopeJoyConAvailable, startRopeJoyCon } from '@/games/ultraman-rope/joycon'
import {
  ROPE_THEMES as themes,
  RopeStage,
  type RopeTheme as Theme,
} from '@/games/ultraman-rope/stage'
import { ropeCopy, type RopeWord } from '@/games/ultraman-rope/copy'
import {
  DEFAULT_GOAL,
  CYCLE_DAYS,
  GOALS,
  addPractice,
  cycleDay,
  cleanCycles,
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
  style: 'jump' | 'quiet'
  sound: boolean
}
const { locale, t } = useI18n()
const word = (k: RopeWord) => ropeCopy(locale.value, k)
const heroName = (id: HeroId) => t('message.ultramanView.heroNames.' + id)
const joyAvailable = isRopeJoyConAvailable()
const input = ref<'camera' | 'joycon'>('camera')
const defaults: Options = {
  players: 1,
  heroes: ['tiga', 'zero'],
  theme: 'daily',
  goal: DEFAULT_GOAL,
  style: 'jump',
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
    style: o.style === 'quiet' ? 'quiet' : 'jump',
    sound: o.sound !== false,
  }
}
const opts = reactive(loadOptions()),
  book = ref(parseBook(read('book'))),
  today = ref(dayKey(new Date()))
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
  camProblem = ref(false),
  milestone = ref(false)
const heroFeedback = ref('')
let heroTimer = 0
type TrackingStatus = 'calibrating' | 'ready' | 'lost' | 'error'
const tracking = ref<TrackingStatus>('calibrating')
const activeTheme = computed<Theme>(() => {
  if (opts.theme !== 'daily') return opts.theme
  return themes[cycleDay('2020-01-01', today.value) % themes.length] ?? themes[0]
})
function cycleTheme() {
  opts.theme = themes[(themes.indexOf(activeTheme.value) + 1) % themes.length]!
}
const showGoalChoice = ref(false)
const todayStats = computed(() => book.value[today.value] ?? emptyDay(opts.goal))
const dailyCount = computed(() => total(todayStats.value.jumps)),
  progress = computed(() => Math.min(100, (dailyCount.value / opts.goal) * 100))
const cycles = ref(cleanCycles(read('cycles'), Object.keys(book.value).sort()[0] ?? today.value))
const cycleStart = computed(() => cycles.value.at(-1) ?? today.value)
const cycleNumber = computed(() => Math.max(1, cycleDay(cycleStart.value, today.value)))
const cycleReady = computed(() => cycleNumber.value > CYCLE_DAYS)
const logScope = ref('all')
const dates = computed(() =>
  Object.keys(book.value)
    .sort()
    .reverse()
    .filter(
      (date) =>
        logScope.value === 'all' ||
        (cycleDay(logScope.value, date) >= 1 && cycleDay(logScope.value, date) <= CYCLE_DAYS),
    ),
)
const logTotal = computed(() =>
  dates.value.reduce((n, key) => n + total(book.value[key]!.jumps), 0),
)
const review = computed(() => {
  if (logScope.value === 'all') return []
  const [year, month, day] = logScope.value.split('-').map(Number)
  return Array.from({ length: CYCLE_DAYS }, (_, index) => {
    const key = dayKey(new Date(year!, month! - 1, day! + index, 12))
    const record = book.value[key]
    const jumps = record ? total(record.jumps) : 0
    return { key, jumps, achieved: !!record && jumps >= record.goal }
  })
})
function restartCycle() {
  if (!cycleReady.value) return
  cycles.value = [...cycles.value, today.value]
  save('cycles', cycles.value)
  logScope.value = cycleStart.value
}

const participants = computed(() => (opts.players === 2 ? [0, 1] : [0]) as Slot[])
const titleId = 'rope-sheet-title'
let stage: RopeStage | undefined,
  configureSerial = 0,
  camSerial = 0,
  releaseCamera: (() => void) | undefined,
  cameraAbort: AbortController | undefined
let milestoneTimer = 0,
  midnightTimer = 0,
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
    addPractice(book.value, stamp, end, opts.goal, sessionPending)
    sessionPending = false
    save('book', book.value)
    refreshDate()
  }
  stamp = running ? now : 0
}
const cameraActive = computed(() => phase.value === 'live' && input.value === 'camera')
const hint = computed(() => word(opts.style === 'quiet' ? 'quietHint' : 'jumpHint'))
watch(opts, () => save('options', opts), { deep: true })
watch(
  () => opts.goal,
  (next) => {
    const d = book.value[dayKey(new Date())]
    if (d) {
      d.goal = next
      save('book', book.value)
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
function jump(slot: Slot, turns: 1 | 2) {
  if (phase.value !== 'live' || openPanel.value || sceneProblem.value || slot >= opts.players)
    return
  refreshDate()
  const key = today.value,
    d = book.value[key] ?? emptyDay(opts.goal),
    before = total(d.jumps)
  if (!recordHop(run.value, d, slot, performance.now(), turns === 2)) return
  d.goal = opts.goal
  book.value[key] = d
  save('book', book.value)
  stage?.jump(slot, turns === 2)
  const reached = before < opts.goal && total(d.jumps) >= opts.goal
  if (!reached && showGoalChoice.value) showGoalChoice.value = false
  if (reached) {
    milestone.value = true
    showGoalChoice.value = true
    window.clearTimeout(milestoneTimer)
    milestoneTimer = window.setTimeout(() => {
      milestone.value = false
    }, 2400)
  }
  tone(slot, reached)
}
function nextHero(slot: Slot) {
  if (phase.value !== 'live' || slot >= opts.players) return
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
  camProblem.value = false
  const onJump = (p: Slot, turns: 1 | 2 = 1) => {
    if (seq === camSerial) jump(p, turns)
  }
  const onStatus = (s: TrackingStatus) => {
    if (seq !== camSerial) return
    updateClock(s === 'ready')
    tracking.value = s
    if (s === 'error') {
      camProblem.value = true
      pause()
    }
  }
  try {
    const stop =
      input.value === 'joycon'
        ? await startRopeJoyCon({ players: opts.players, signal: ctl.signal, onJump, onStatus })
        : await (async () => {
            await nextTick()
            const { startRopeCamera } = await import('@/games/ultraman-rope/motion')
            if (!alive || seq !== camSerial || !video.value) return () => {}
            return startRopeCamera(video.value, {
              players: opts.players,
              style: opts.style,
              signal: ctl.signal,
              onJump,
              onStatus,
              onHeroGesture: (p) => {
                if (seq === camSerial) nextHero(p)
              },
            })
          })()
    if (!alive || camSerial !== seq) stop()
    else releaseCamera = stop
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
  milestone.value = false
  showGoalChoice.value = false
}
function toggleCoop() {
  if (phase.value === 'live') pause()
  opts.players = opts.players === 1 ? 2 : 1
}
function showSheet(type: 'setup' | 'log') {
  if (phase.value === 'live') pause()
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
  window.clearTimeout(milestoneTimer)
  window.clearTimeout(heroTimer)
  window.removeEventListener('keydown', keyDown)
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<template>
  <main class="rope" :class="'theme-' + activeTheme" data-testid="rope-mode">
    <header class="rope-header">
      <router-link class="rope-back" :to="{ name: 'ultraman' }"
        >‹ <span>{{ word('menu') }}</span></router-link
      >
      <div class="rope-header-brand">
        <i aria-hidden="true">✦</i> ULTRA ATHLETICS <span>/ TRAINING DIVISION</span>
      </div>
      <button type="button" data-testid="rope-history" @click="showSheet('log')">
        {{ word('record') }} ↗
      </button>
    </header>
    <div class="rope-board" :class="{ 'with-camera': cameraActive }">
      <aside class="rope-score">
        <div class="rope-overline"><b>FIELD PROGRAM</b><span>NO. 07</span></div>
        <h1><small>ULTRA JUMP CLUB</small>{{ word('title') }}</h1>
        <p class="rope-info" :class="{ intro: phase === 'ready' }">
          {{ phase === 'ready' ? word('setupHint') : phase === 'done' ? word('saved') : hint }}
          <template v-if="phase === 'live' && opts.players === 2">{{ word('sides') }}</template>
        </p>
        <div class="rope-side-tools">
          <button
            type="button"
            :aria-label="word(opts.players === 1 ? 'coop' : 'solo')"
            :aria-pressed="opts.players === 2"
            data-testid="rope-toggle-coop"
            @click="toggleCoop"
          >
            {{ opts.players }}P ⇄
          </button>
          <button type="button" data-testid="rope-setup" @click="showSheet('setup')">
            {{ word('settings') }} <b>↗</b>
          </button>
          <button
            type="button"
            :aria-label="word('sound')"
            :aria-pressed="opts.sound"
            class="rope-sound"
            @click="toggleSound"
          >
            {{ word('sound') }} <b>{{ opts.sound ? 'ON' : 'OFF' }}</b>
          </button>
        </div>
      </aside>
      <section class="rope-play" :aria-label="word('scene')">
        <div class="rope-clock" :aria-label="word('elapsed')" data-testid="rope-clock">
          {{ roundClock(elapsed) }}
        </div>
        <div class="rope-stage" ref="stageHost"></div>
        <div
          class="rope-energy"
          :class="{ charged: progress >= 100, blooming: milestone }"
          :style="{ '--charge': progress / 100 }"
          aria-hidden="true"
        >
          <span class="rope-energy-flower">✦</span>
          <div class="rope-energy-column"><i /></div>
          <b>◇</b>
        </div>
        <Transition name="rope-pop"
          ><output
            v-if="heroFeedback"
            class="rope-hero-feedback"
            role="status"
            data-testid="rope-hero-gesture"
            >{{ heroFeedback }}</output
          ></Transition
        >
        <div class="rope-today">
          <span>{{ word('today') }} · DAY {{ Math.min(CYCLE_DAYS, cycleNumber) }}</span>
          <div>
            <strong data-testid="daily-count">{{ dailyCount }}</strong
            ><em>/ {{ opts.goal }}</em>
          </div>
          <div
            class="rope-track"
            role="progressbar"
            :aria-label="word('goal')"
            :aria-valuemax="opts.goal"
            :aria-valuenow="Math.min(dailyCount, opts.goal)"
            aria-valuemin="0"
          >
            <i :style="{ width: progress + '%' }" />
          </div>
        </div>

        <button
          type="button"
          class="rope-tag"
          data-testid="rope-cycle-background"
          :aria-label="word('cycleBackground') + ' · ' + word(activeTheme)"
          @click="cycleTheme"
        >
          <i /> <span>{{ word(activeTheme) }} ↻</span><b>／ {{ opts.players }}P</b>
        </button>
        <div v-if="phase === 'live' && input === 'joycon'" class="rope-joy-status">
          <strong role="status" data-testid="rope-tracking">{{ word(tracking) }}</strong>
          <p>{{ word('joyHint') }}</p>
        </div>
        <div v-if="(busy && !stageReady) || sceneProblem" class="rope-screen-message" role="status">
          <span>{{ word(sceneProblem ? 'noWebgl' : 'loading') }}</span
          ><button v-if="sceneProblem" @click="prepareStage">{{ word('retry') }}</button>
        </div>
        <div v-else-if="phase === 'paused' || phase === 'done'" class="rope-announcement">
          <small>{{ phase === 'done' ? 'REPORT / 07' : 'HOLD / 07' }}</small
          ><b>{{ word(phase === 'done' ? 'finished' : 'pause') }}</b>
        </div>
        <div
          v-if="showGoalChoice && phase === 'live'"
          class="rope-goal-choice"
          data-testid="rope-goal-choice"
        >
          <strong role="status">{{ word('reached') }}</strong>
          <b class="rope-goal-total" data-testid="rope-goal-total">{{ dailyCount }}</b>
          <button type="button" @click="showGoalChoice = false">{{ word('keepGoing') }}</button>
          <button type="button" @click="finish">{{ word('finish') }}</button>
        </div>
      </section>
      <section
        v-if="cameraActive"
        class="rope-camera"
        :class="{ 'is-ready': tracking === 'ready' }"
        aria-label="Camera"
        data-testid="rope-camera"
      >
        <div class="rope-camera-frame">
          <video ref="video" autoplay muted playsinline />
          <div class="rope-framing" :class="{ split: opts.players === 2 }" aria-hidden="true">
            <i>P1</i><i v-if="opts.players === 2">P2</i>
          </div>
        </div>
        <div class="rope-camera-copy">
          <strong role="status" data-testid="rope-tracking">{{ word(tracking) }}</strong>
          <p>{{ hint }}</p>
          <p>{{ word('heroGesture') }}</p>
          <p v-if="opts.players === 2">{{ word('sides') }}</p>
        </div>
      </section>
      <footer class="rope-deck">
        <div class="rope-players">
          <div v-for="p in participants" :key="p" class="rope-player" :class="{ p2: p === 1 }">
            <i>P{{ p + 1 }}</i
            ><span>{{ heroName(opts.heroes[p]) }}</span
            ><b :data-testid="'player-count-' + (p + 1)">{{ run.jumps[p] }}</b>
          </div>
        </div>
        <div class="rope-stats">
          <div>
            <span>{{ word('session') }}</span
            ><b data-testid="round-count">{{ total(run.jumps) }}</b>
          </div>
          <div>
            <span>{{ word('points') }}</span
            ><b data-testid="round-points">{{ run.points }}</b>
          </div>
          <div>
            <span>{{ word('best') }}</span
            ><b>{{ run.best }}</b>
          </div>
        </div>
        <div class="rope-deck-actions">
          <template v-if="phase === 'live'">
            <button type="button" class="rope-plain" data-testid="rope-pause" @click="pause">
              {{ word('pause') }}
            </button>
            <button type="button" class="rope-plain" data-testid="rope-finish" @click="finish">
              {{ word('finish') }}
            </button>
          </template>
          <template v-else>
            <button v-if="phase === 'paused'" type="button" class="rope-plain" @click="finish">
              {{ word('finish') }}
            </button>
            <button
              type="button"
              class="rope-action"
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
                        : input === 'joycon'
                          ? 'joyStart'
                          : 'start',
                )
              }}
              <b>↗</b>
            </button>
          </template>
        </div>
      </footer>
    </div>
    <p v-if="camProblem || storageError" class="rope-notice" role="alert">
      {{ camProblem ? word(input === 'joycon' ? 'joyError' : 'error') : word('storage') }}
    </p>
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
            <small>ULTRA ATHLETICS / {{ panel === 'setup' ? 'EQUIPMENT' : 'LOGBOOK' }}</small>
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
            <label>
              {{ word('input')
              }}<select v-model="input" data-testid="rope-input">
                <option value="camera">{{ word('camera') }}</option>
                <option value="joycon" :disabled="!joyAvailable">
                  Joy-Con{{ joyAvailable ? '' : ' · ' + word('unsupported') }}
                </option>
              </select>
            </label>
            <label v-if="input === 'camera'"
              >{{ word('movement')
              }}<select v-model="opts.style">
                <option value="jump">{{ word('jumpStyle') }}</option>
                <option value="quiet">{{ word('quiet') }}</option>
              </select></label
            >
          </div>
          <p class="rope-sheet-hint">
            {{ input === 'joycon' ? word('joyHint') : hint }}
            {{ input === 'camera' && opts.players === 2 ? word('sides') : '' }}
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
                <option value="all">{{ word('allHistory') }}</option>
                <option v-for="(date, i) in cycles" :key="date" :value="date">
                  {{ i + 1 }} · {{ date }}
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
              :key="key"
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
                <th>{{ word('points') }}</th>
                <th>{{ word('elapsed') }}</th>
                <th>{{ word('sessions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="date in dates" :key="date">
                <td>{{ date }}</td>
                <td>{{ total(book[date]!.jumps) }} / {{ book[date]!.goal }}</td>
                <td>{{ book[date]!.points }}</td>
                <td>{{ roundClock(book[date]!.elapsed) }}</td>
                <td>{{ book[date]!.sessions || '—' }}</td>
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
