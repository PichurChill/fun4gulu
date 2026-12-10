<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { HERO_IDS, type HeroId } from '@/games/ultraman/heroes'
import { RopeStage } from '@/games/ultraman-rope/stage'
import { ropeCopy, type RopeWord } from '@/games/ultraman-rope/copy'
import {
  DEFAULT_GOAL,
  dayKey,
  emptyDay,
  freshRun,
  parseBook,
  recordHop,
  total,
  validGoal,
  type Slot,
} from '@/games/ultraman-rope/record'

type Theme = 'harbor' | 'city' | 'nebula'
type Phase = 'ready' | 'live' | 'paused' | 'done'
type Options = {
  players: 1 | 2
  heroes: [HeroId, HeroId]
  theme: Theme
  goal: number
  double: boolean
  input: 'manual' | 'camera'
  style: 'jump' | 'quiet'
  sound: boolean
}
const { locale, t } = useI18n()
const word = (k: RopeWord) => ropeCopy(locale.value, k)
const heroName = (id: HeroId) => t('message.ultramanView.heroNames.' + id)
const themes: Theme[] = ['harbor', 'city', 'nebula']
const defaults: Options = {
  players: 1,
  heroes: ['tiga', 'zero'],
  theme: 'harbor',
  goal: DEFAULT_GOAL,
  double: false,
  input: 'manual',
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
    theme: themes.includes(o.theme!) ? o.theme! : 'harbor',
    goal: validGoal(o.goal) ? o.goal : DEFAULT_GOAL,
    double: o.double === true,
    input: o.input === 'camera' ? 'camera' : 'manual',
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
const busy = ref(true),
  sceneProblem = ref(false),
  camProblem = ref(false),
  milestone = ref(false)
const tracking = ref<'calibrating' | 'ready' | 'lost' | 'error'>('calibrating')
const todayStats = computed(() => book.value[today.value] ?? emptyDay(opts.goal))
const dailyCount = computed(() => total(todayStats.value.jumps)),
  progress = computed(() => Math.min(100, (dailyCount.value / opts.goal) * 100))
const dates = computed(() => Object.keys(book.value).sort().reverse())
const allJumps = computed(() => Object.values(book.value).reduce((n, d) => n + total(d.jumps), 0))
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
const cameraActive = computed(() => opts.input === 'camera' && phase.value === 'live')
const hint = computed(() =>
  word(opts.input === 'manual' ? 'manualHint' : opts.style === 'quiet' ? 'quietHint' : 'jumpHint'),
)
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
  () => [opts.theme, opts.players, ...opts.heroes],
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
async function prepareStage() {
  if (!stageHost.value) return
  const seq = ++configureSerial
  busy.value = true
  sceneProblem.value = false
  try {
    stage ??= new RopeStage(stageHost.value)
    await stage.configure(opts.heroes.slice(0, opts.players), opts.theme)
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
  for (const [i, freq] of (goal ? [523.25, 659.25, 783.99] : [slot === 0 ? 330 : 440]).entries()) {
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
function jump(slot: Slot, source: 'manual' | 'camera') {
  if (
    phase.value !== 'live' ||
    openPanel.value ||
    busy.value ||
    sceneProblem.value ||
    source !== opts.input ||
    slot >= opts.players
  )
    return
  refreshDate()
  const key = today.value,
    d = book.value[key] ?? emptyDay(opts.goal),
    before = total(d.jumps)
  if (!recordHop(run.value, d, slot, performance.now(), opts.double)) return
  d.goal = opts.goal
  book.value[key] = d
  save('book', book.value)
  stage?.jump(slot, opts.double)
  const reached = before < opts.goal && total(d.jumps) >= opts.goal
  if (reached) {
    milestone.value = true
    window.clearTimeout(milestoneTimer)
    milestoneTimer = window.setTimeout(() => {
      milestone.value = false
    }, 2400)
  }
  tone(slot, reached)
}
function stopCamera() {
  ++camSerial
  cameraAbort?.abort()
  cameraAbort = undefined
  releaseCamera?.()
  releaseCamera = undefined
}
async function activateCamera() {
  stopCamera()
  const seq = camSerial,
    ctl = new AbortController()
  cameraAbort = ctl
  tracking.value = 'calibrating'
  camProblem.value = false
  try {
    await nextTick()
    const { startRopeCamera } = await import('@/games/ultraman-rope/motion')
    if (!alive || seq !== camSerial || !video.value) return
    const stop = await startRopeCamera(video.value, {
      players: opts.players,
      style: opts.style,
      signal: ctl.signal,
      onJump: (p) => {
        if (seq === camSerial) jump(p, 'camera')
      },
      onStatus: (s) => {
        if (seq !== camSerial) return
        tracking.value = s
        if (s === 'error') {
          camProblem.value = true
          pause()
        }
      },
    })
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
  if (phase.value !== 'paused') run.value = freshRun()
  else {
    run.value.last = [-Infinity, -Infinity]
    run.value.streaks = [0, 0]
  }
  unlockSound()
  refreshDate()
  phase.value = 'live'
  camProblem.value = false
  stage?.setPaused(false)
  if (opts.input === 'camera') await activateCamera()
}
function pause() {
  if (phase.value !== 'live') return
  phase.value = 'paused'
  stage?.setPaused(true)
  stopCamera()
}
function finish() {
  if (phase.value !== 'live' && phase.value !== 'paused') return
  stopCamera()
  stage?.setPaused(false)
  phase.value = 'done'
  camProblem.value = false
  milestone.value = false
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
  if (opts.input !== 'manual') return
  const slot = e.code === 'Space' ? 0 : e.code === 'ArrowUp' && opts.players === 2 ? 1 : undefined
  if (slot === undefined) return
  e.preventDefault()
  if (!e.repeat) jump(slot, 'manual')
}
function visibility() {
  if (document.hidden) pause()
  else refreshDate()
}
function pointerHop(slot: Slot, e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  jump(slot, 'manual')
}
function activateButton(slot: Slot, e: MouseEvent) {
  if (e.detail === 0) jump(slot, 'manual')
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('keydown', keyDown)
  midnightTimer = window.setInterval(refreshDate, 30000)
  void prepareStage()
})
onBeforeUnmount(() => {
  alive = false
  ++configureSerial
  stopCamera()
  stage?.dispose()
  stage = undefined
  if (audio) void audio.close().catch(() => {})
  window.clearInterval(midnightTimer)
  window.clearTimeout(milestoneTimer)
  window.removeEventListener('keydown', keyDown)
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<template>
  <main class="rope" :class="'theme-' + opts.theme" data-testid="rope-mode">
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
    <div class="rope-board">
      <aside class="rope-score">
        <div class="rope-overline"><b>FIELD PROGRAM</b><span>NO. 07</span></div>
        <h1><small>ULTRA JUMP CLUB</small>{{ word('title') }}</h1>
        <div class="rope-today">
          <span>{{ word('today') }}</span>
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
        <p class="rope-info">
          {{ phase === 'ready' ? word('setupHint') : phase === 'done' ? word('saved') : hint }}
          <template v-if="phase === 'live' && opts.input === 'camera' && opts.players === 2">{{
            word('sides')
          }}</template>
        </p>
        <div class="rope-side-tools">
          <button
            v-if="phase !== 'live'"
            type="button"
            data-testid="rope-setup"
            @click="showSheet('setup')"
          >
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
        <div class="rope-stage" ref="stageHost"></div>
        <div class="rope-tag">
          <i /> <span>{{ word(opts.theme) }}</span
          ><b>／ {{ opts.players }}P</b>
        </div>
        <div v-if="cameraActive" class="rope-camera">
          <video ref="video" autoplay muted playsinline /><span>{{ word(tracking) }}</span>
        </div>
        <div v-if="busy || sceneProblem" class="rope-screen-message" role="status">
          <span>{{ word(sceneProblem ? 'noWebgl' : 'loading') }}</span
          ><button v-if="sceneProblem" @click="prepareStage">{{ word('retry') }}</button>
        </div>
        <div v-else-if="phase === 'paused' || phase === 'done'" class="rope-announcement">
          <small>{{ phase === 'done' ? 'REPORT / 07' : 'HOLD / 07' }}</small
          ><b>{{ word(phase === 'done' ? 'finished' : 'pause') }}</b>
        </div>
        <Transition name="rope-pop"
          ><div v-if="milestone && phase === 'live'" class="rope-medal" role="status">
            ✦ {{ word('reached') }}
          </div></Transition
        >
      </section>
      <footer class="rope-deck">
        <div class="rope-players">
          <div v-for="p in participants" :key="p" class="rope-player" :class="{ p2: p === 1 }">
            <i>P{{ p + 1 }}</i
            ><span>{{ heroName(opts.heroes[p]) }}</span
            ><b :data-testid="'player-count-' + (p + 1)">{{ run.jumps[p] }}</b>
          </div>
        </div>
        <div class="rope-deck-actions">
          <template v-if="phase === 'live'">
            <template v-if="opts.input === 'manual'"
              ><button
                v-for="p in participants"
                :key="p"
                type="button"
                class="rope-action jump"
                :data-testid="'jump-action-' + (p + 1)"
                @pointerdown="pointerHop(p, $event)"
                @click="activateButton(p, $event)"
              >
                P{{ p + 1 }} · {{ word('jump') }} <kbd>{{ p === 0 ? '␣' : '↑' }}</kbd>
              </button></template
            >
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
              {{ word(phase === 'paused' ? 'resume' : phase === 'done' ? 'next' : 'start') }}
              <b>↗</b>
            </button>
          </template>
        </div>
      </footer>
    </div>
    <p v-if="camProblem || storageError" class="rope-notice" role="alert">
      {{ camProblem ? word('error') : word('storage') }}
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
                <option v-for="theme in themes" :value="theme" :key="theme">
                  {{ word(theme) }}
                </option>
              </select></label
            >
            <label
              >{{ word('goal')
              }}<input
                type="number"
                min="1"
                max="3000"
                step="1"
                :value="opts.goal"
                data-testid="setup-goal"
                @change="selectGoal"
            /></label>
            <label
              >{{ word('turn')
              }}<select v-model="opts.double" data-testid="setup-turn">
                <option :value="false">{{ word('single') }}</option>
                <option :value="true">{{ word('double') }}</option>
              </select></label
            >
            <label
              >{{ word('input')
              }}<select v-model="opts.input" data-testid="setup-input">
                <option value="manual">{{ word('manual') }}</option>
                <option value="camera">{{ word('camera') }}</option>
              </select></label
            >
            <label v-if="opts.input === 'camera'"
              >{{ word('movement')
              }}<select v-model="opts.style">
                <option value="jump">{{ word('jumpStyle') }}</option>
                <option value="quiet">{{ word('quiet') }}</option>
              </select></label
            >
          </div>
          <p class="rope-sheet-hint">
            {{ hint }} {{ opts.input === 'camera' && opts.players === 2 ? word('sides') : '' }}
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
              ><b>{{ allJumps }}</b>
            </div>
          </div>
          <p v-if="!dates.length" class="rope-sheet-hint">{{ word('historyEmpty') }}</p>
          <table v-else class="rope-history-table">
            <thead>
              <tr>
                <th>{{ word('date') }}</th>
                <th>{{ word('today') }}</th>
                <th>{{ word('points') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="date in dates" :key="date">
                <td>{{ date }}</td>
                <td>{{ total(book[date]!.jumps) }} / {{ book[date]!.goal }}</td>
                <td>{{ book[date]!.points }}</td>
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
