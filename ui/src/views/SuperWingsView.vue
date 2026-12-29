<script setup lang="ts">
import { gesture, neutral, type Command } from '@/games/super-wings/controls'
import { drivers } from '@/games/super-wings/drivers'
import { mission, sectors, type Battle } from '@/games/super-wings/combat'
import { tiltSupported } from '@/games/super-wings/joy'
import { shallowRef, triggerRef } from 'vue'
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { UltraPoseTracker } from '@/games/ultraman/poseTracker'
import {
  steer,
  delivery,
  manifest,
  objective,
  destination,
  destinations,
  instructions,
  hit,
  award,
  newRecord,
  target,
  course,
  route,
  duration,
  stages,
  type Point,
} from '@/games/super-wings/flight'
import { createScene } from '@/games/super-wings/scene'
import { Effects } from '@/games/super-wings/effects'

const canvas = ref<HTMLCanvasElement>(),
  video = ref<HTMLVideoElement>()
const phase = ref<
  'setup' | 'menu' | 'loading' | 'ready' | 'play' | 'paused' | 'finish' | 'done' | 'error'
>('menu')
const mode = ref<'battle' | 'express' | 'star'>('battle')
const express = computed(() => mode.value === 'express'),
  battle = computed(() => mode.value === 'battle')
const level = ref(0),
  game = shallowRef<Battle>()
const { kinds, hints, cameras, available, disabled, reset, select, poll, close } = drivers()
const choices = ['camera', 'stick', 'tilt'] as const
let seen = 0
let commands: Command[] = []
function setup(id: number) {
  stop()
  solo.value = id
  game.value = undefined
  players = []
  reset(id < 0 ? 2 : 1)
  phase.value = 'setup'
}
function advance() {
  level.value++
  void start(solo.value)
}

const cargo = ref([manifest()])
const pilots = ['乐迪', '小爱']
const solo = ref(-1),
  records = ref([newRecord()]),
  present = ref<boolean[]>([])
const round = ref(0),
  feedback = ref<string[]>([]),
  notice = ref(''),
  countdown = ref(0)
const sound = ref(true),
  effects = new Effects()
const flying = computed(() =>
  ['ready', 'loading', 'play', 'paused', 'finish'].includes(phase.value),
)
const stage = computed(() => (flying.value ? route(round.value) : 0))
const task = computed(() => objective(round.value, express.value))
const paired = computed(() => solo.value < 0)
const label = (i: number) => pilots[paired.value ? i : solo.value]
let scene: ReturnType<typeof createScene>, tracker: UltraPoseTracker | undefined
let raf = 0,
  last = 0,
  elapsed = 0,
  steady = 0,
  disconnected = 0,
  travel = 0
let controls: (Command | null)[] = [],
  players: Point[] = []
function audio() {
  sound.value = !sound.value
  effects.enabled = sound.value
  effects.unlock()
  effects.play('hit')
}
function stop() {
  close()
  tracker?.stop(video.value ?? null)
  tracker = undefined
}
function menu() {
  stop()
  phase.value = 'menu'
  game.value = undefined
  players = []
  elapsed = travel = 0
  notice.value = ''
}
function error(err: unknown) {
  menu()
  phase.value = 'error'
  notice.value =
    err instanceof DOMException && err.name === 'NotAllowedError'
      ? '请允许使用摄像头，再重新起飞'
      : '摄像头或动作识别启动失败，请检查设备后重试'
  console.error(err)
}
function prepare() {
  phase.value = 'ready'
  steady = countdown.value = 0
  notice.value = !cameras.value
    ? '手柄就绪'
    : cameras.value === 2
      ? '左右各站一人，张开双臂'
      : '面向镜头，张开双臂'
}
function pause() {
  if (phase.value === 'play' || phase.value === 'ready') phase.value = 'paused'
}
function visibility() {
  if (document.hidden) pause()
}
async function start(id: number) {
  effects.unlock()
  solo.value = id
  phase.value = 'loading'
  round.value = 0
  feedback.value = []
  elapsed = steady = disconnected = travel = 0
  players = Array.from({ length: id < 0 ? 2 : 1 }, () => ({ x: 0, y: 0 }))
  records.value = players.map(newRecord)
  cargo.value = players.map(manifest)
  controls = players.map(() => null)
  present.value = players.map(() => false)
  game.value = battle.value
    ? mission(level.value, id < 0 ? [0, 1] : [id], (e) => effects.play(e))
    : undefined
  commands = players.map(neutral)
  if (!cameras.value) {
    prepare()
    return
  }
  const session = new UltraPoseTracker()
  tracker = session
  session.onError = error
  session.onPoses = (poses, _, w, h) => {
    if (session !== tracker) return
    seen = performance.now()
    players.forEach((_, i) => {
      if (kinds.value[i] !== 'camera') return
      const pose =
        cameras.value === 2 ? poses.find((p) => (p.mirroredCenterX < 0.5 ? 0 : 1) === i) : poses[0]
      const p =
        pose &&
        (battle.value && phase.value === 'play'
          ? gesture(pose.landmarks, w / h, commands[i]!)
          : steer(pose.landmarks, w / h, phase.value !== 'play'))
      controls[i] = p ? { ...neutral(), ...p } : null
    })
  }
  try {
    await session.start(video.value!, cameras.value === 2 ? 2 : 1, false)
    if (session === tracker) prepare()
  } catch (e) {
    if (session === tracker) error(e)
  }
}
function passGate() {
  let highest = 0
  feedback.value = players.map((p, i) => {
    const score = records.value[i]!
    if (task.value !== 'star') {
      const goal = destination(round.value, i, 1, true)
      const { points, message } = delivery(
        cargo.value[i]!,
        task.value,
        hit(p, goal, scene.aspect(), paired.value),
      )
      score.points += points
      scene.flash(p, i, solo.value, points)
      highest = Math.max(highest, points)
      return points ? message + ' +' + points : message
    }
    const before = score.perfect
    const points = award(score, p, target(round.value, i), scene.aspect(), paired.value)
    scene.flash(p, i, solo.value, points)
    highest = Math.max(highest, points)
    if (!points) return '再试一次'
    const text =
      score.combo % 3 === 0 ? score.combo + ' 连击' : score.perfect > before ? '正中星心' : '穿环'
    return text + ' +' + points
  })
  effects.play(highest >= 150 ? 'bonus' : highest ? 'hit' : 'miss')
  elapsed -= duration(round.value)
  if (round.value === course.length - 1) {
    stop()
    phase.value = 'finish'
  } else round.value++
}
function tick(time: number) {
  const dt = Math.min(0.1, (time - last) / 1000)
  last = time
  const state = phase.value
  if (
    ['setup', 'loading', 'ready', 'play', 'paused'].includes(state) ||
    (state === 'done' && game.value)
  ) {
    kinds.value.forEach((kind, i) => {
      if (kind !== 'camera') controls[i] = poll(i)
      else if (time - seen > 500) controls[i] = null
    })
  }
  if (state === 'finish') {
    elapsed += dt
    if (elapsed >= 1) {
      phase.value = 'done'
      players = []
      travel = 0
      effects.play('finish')
    }
  } else if (state === 'ready' || state === 'play') {
    const next = controls.map(Boolean)
    if (next.some((v, i) => v !== present.value[i])) present.value = next
    const ready = next.every(Boolean)
    const padMissing = controls.some((p, i) => !p && kinds.value[i] !== 'camera')
    disconnected = padMissing ? disconnected + dt : 0
    controls.forEach((p, i) => {
      const plane = players[i]!
      if (!p) {
        // 丢点只清空动作，飞机停在最后的位置，恢复识别后直接接管。
        const previous = commands[i]!
        previous.x = plane.x
        previous.y = plane.y
        previous.fire = previous.special = previous.turbo = false
        return
      }
      commands[i] = p
      const amount = 1 - Math.exp(-dt * 12)
      plane.x += (p.x - plane.x) * amount
      plane.y += (p.y - plane.y) * amount
    })
    if (state === 'ready') {
      steady = ready ? steady + dt : 0
      countdown.value = ready ? Math.ceil(2 - steady) : 0
      if (steady >= 2) {
        phase.value = 'play'
        effects.play('launch')
      }
    } else if (padMissing) {
      if (disconnected > 0.4) prepare()
    } else if (game.value) {
      const g = game.value
      g.step(dt, players, commands)
      triggerRef(game)
      travel += dt * (g.crew.some((p) => p.boost > 0) ? 15 : 5)
      if (g.result) {
        tracker?.stop(video.value ?? null)
        tracker = undefined
        phase.value = 'done'
        players = []
        travel = 0
        effects.play(g.result === 'won' ? 'finish' : 'miss')
      }
    } else {
      elapsed += dt
      travel += dt * (4.4 + route(round.value) * 1.25)
      if (elapsed >= duration(round.value)) passGate()
      else if (elapsed > 0.92 && feedback.value.length) feedback.value = []
    }
  }
  scene.draw(
    time / 1000,
    dt,
    players,
    solo.value,
    round.value,
    elapsed / duration(round.value),
    travel,
    phase.value === 'play',
    phase.value === 'finish',
    express.value || !!(flying.value && game.value && [0, 3].includes(level.value)),
    flying.value ? game.value : undefined,
  )
  raf = requestAnimationFrame(tick)
}
onMounted(() => {
  scene = createScene(canvas.value!)
  document.addEventListener('visibilitychange', visibility)
  raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', visibility)
  cancelAnimationFrame(raf)
  stop()
  effects.close()
  scene?.dispose()
})
</script>
<template>
  <main
    class="sky"
    :class="['stage-' + stage, { paired, express }, game && flying ? 'sector-' + level : '']"
  >
    <canvas ref="canvas" />
    <router-link v-if="phase === 'menu'" class="back" to="/" aria-label="返回大厅">‹</router-link>
    <button v-else class="back" aria-label="退出飞行" @click="menu">‹</button>
    <button class="sound" :aria-label="sound ? '关闭音效' : '开启音效'" @click="audio">
      <svg viewBox="0 0 32 32" fill="currentColor">
        <path d="M4 12H10L18 5V27L10 20H4Z" />
        <path
          :d="sound ? 'M22 11Q26 16 22 21 M25 7Q33 16 25 25' : 'M22 12L30 20M22 20L30 12'"
          fill="none"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-width="2.5"
        />
      </svg>
    </button>
    <template v-if="phase === 'menu'">
      <h1><span>超级</span><span>飞侠</span></h1>
      <nav class="subtitle" aria-label="选择航线">
        <button :aria-pressed="battle" @click="mode = 'battle'">⚡ 空中冒险</button>
        <button :aria-pressed="express" @click="mode = 'express'">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
          >
            <path d="M2 7L12 2L22 7V17L12 22L2 17Z M2 7L12 12L22 7M12 12V22 M7 4L17 9V14" /></svg
          >环球速递
        </button>
        <button :aria-pressed="mode === 'star'" @click="mode = 'star'">
          <span>★</span> 星环大冒险
        </button>
      </nav>
      <button
        v-for="(pilot, i) in pilots"
        :key="pilot"
        class="pilot"
        :class="{ pink: i }"
        @click="setup(i)"
      >
        <b>{{ pilot }}</b> 单人飞行 <strong>›</strong>
      </button>
      <div class="launch">
        <button class="go" @click="setup(-1)">
          <svg viewBox="0 0 48 34" fill="currentColor" aria-hidden="true">
            <circle cx="15" cy="9" r="8" />
            <circle cx="35" cy="10" r="7" />
            <path d="M0 33a15 15 0 0 1 30 0M33 33q0-8-5-12 16-8 20 12" /></svg
          >双人起飞
        </button>
        <div class="moves">
          <span
            v-for="(move, i) in battle
              ? ['抬手上升', '压手下降', '交叉连射']
              : ['倾斜转向', '抬手上升', '压低下降']"
            :key="move"
          >
            <svg
              viewBox="0 0 40 30"
              stroke="currentColor"
              stroke-width="3.8"
              stroke-linecap="round"
              fill="none"
            >
              <circle cx="20" cy="6" r="3" fill="currentColor" />
              <path d="M20 14V26" />
              <path
                :d="
                  (battle
                    ? ['M6 3L20 15L34 3', 'M6 26L20 14L34 26', 'M10 14L28 25M30 14L12 25']
                    : ['M3 6L20 14L37 22', 'M4 3L20 15L36 3', 'M3 24L20 13L37 24'])[i]
                "
              /></svg
            >{{ move }}
          </span>
        </div>
      </div>
    </template>
    <section v-else-if="phase === 'setup'" class="brief">
      <h2>{{ battle ? '选择任务' : '准备起飞' }}</h2>
      <div v-if="battle" class="destinations">
        <button
          v-for="(sector, i) in sectors"
          :key="sector"
          :aria-pressed="i === level"
          @click="level = i"
        >
          <svg viewBox="0 0 100 60" fill="currentColor" aria-hidden="true">
            <circle cx="70" cy="18" r="11" opacity=".48" />
            <path
              :d="
                [
                  'M8 48V29H21V39H30V20H40V10H43V20H52V45H59V32H76V40H92V52H8Z',
                  'M4 51L37 20H54L70 37L80 30L98 51ZM43 14L34 4L44 8L51 2L51 14Z',
                  'M8 30Q35 3 65 30L85 16V45L65 34Q32 58 8 30M18 13A4 4 0 1 1 18 5A4 4 0 1 1 18 13',
                  'M1 52L26 22L35 34L54 6L93 52ZM42 30L54 21L66 30L54 12Z',
                  'M15 43L27 12L40 23H60L73 12L85 43L63 53H37ZM30 31L37 40H47L41 34ZM70 31L59 34L53 40H63Z',
                ][i]
              "
              fill-rule="evenodd"
            /></svg
          >{{ sector }}
        </button>
      </div>
      <div v-for="(kind, i) in kinds" :key="i" class="driver">
        <b>{{ label(i) }}</b>
        <button
          v-for="(k, j) in choices"
          :key="k"
          :disabled="disabled(i, k)"
          :aria-pressed="kind === k"
          @click="select(i, k)"
        >
          {{ ['摄像头', 'Joy-Con 摇杆', 'Joy-Con 倾斜'][j] }}
        </button>
        <small
          >{{ hints[i] }} ·
          {{
            kind === 'camera'
              ? battle
                ? '上举上升，下压下降，胸前交叉连射，头顶交叉大招，后展加速'
                : '倾斜转向，抬手上升，压手下降'
              : '前推俯冲，后拉爬升' + (battle ? '，L/R 连射，ZL/ZR 加速，面键大招' : '')
          }}</small
        >
      </div>
      <small v-if="!tiltSupported()">倾斜驾驶需要支持 WebHID 的桌面浏览器</small>
      <button class="go" :disabled="!available" @click="start(solo)">
        {{ available ? '出发' : '等待手柄就绪' }}
      </button>
    </section>
    <template v-else-if="flying">
      <template v-if="game">
        <div class="hud combat">
          {{ sectors[level] }}　{{ Math.max(1, game.wave) }} / {{ game.total }}
        </div>
        <div
          class="gauge"
          v-for="(f, i) in game.crew"
          :key="i"
          :class="{ right: i, charged: f.energy === 100 }"
        >
          <b>{{ label(i) }}　★ {{ f.points }}</b>
          <div>
            {{ '♥'.repeat(f.hp) }} <span v-if="f.combo > 1">× {{ f.combo }}</span>
          </div>
          <i :style="{ width: f.energy + '%' }"></i>
          <small>{{
            f.energy === 100
              ? kinds[i] === 'camera'
                ? '头顶交叉！'
                : '发动大招！'
              : f.boost > 0
                ? '冲刺'
                : f.shield > 0
                  ? '护盾'
                  : f.cool > 0
                    ? '加速冷却'
                    : ''
          }}</small>
        </div>
        <template v-if="phase === 'play'">
          <div
            v-for="(e, i) in game.enemies"
            :key="i"
            class="aim"
            :class="{ locked: game.crew.some((f) => f.lock === i), boss: e.boss }"
            :style="{
              opacity: game.arrival,
              left: (1 + e.x) * 50 + '%',
              top: (1 + e.y) * 50 + '%',
            }"
          >
            <i :style="{ width: (100 * e.hp) / e.max + '%' }"></i>
          </div>
          <div
            v-for="d in game.danger"
            :key="d.owner"
            class="warning"
            :style="{ left: (1 + d.x) * 50 + '%', top: (1 + d.y) * 50 + '%' }"
          >
            <i :style="{ transform: 'scale(' + (1 - d.age / d.duration) + ')' }"></i>快躲开！
          </div>
          <div v-if="game.time < 5 || game.danger.length" class="battle-tip">
            {{
              game.danger.length
                ? '飞出红圈或加速闪避'
                : cameras
                  ? '胸前交叉连射 · 倾斜肩膀瞄准'
                  : '按住 L 或 R 连射 · 左右瞄准'
            }}
          </div>
        </template>
      </template>
      <div v-else class="hud">
        <b>{{ (express ? destinations : stages)[stage] }}</b> {{ round + 1 }} / {{ course.length }}
        <div class="track">
          <i
            v-for="n in course.length"
            :key="n"
            :class="{ filled: n <= round || phase === 'finish', current: n === round + 1 }"
          />
        </div>
      </div>
      <button v-if="phase === 'play'" class="pause" aria-label="暂停" @click="pause">Ⅱ</button>
      <div
        v-for="(record, i) in game ? [] : records"
        :key="i"
        class="score"
        :class="{ right: i, pink: (paired ? i : solo) === 1 }"
      >
        {{ label(i) }} <em>★</em> {{ record.points }}
        <span v-if="express" class="cargo" :aria-label="'载货 ' + cargo[i]!.cargo + ' 件'"
          >▣ {{ cargo[i]!.cargo }}</span
        >
        <small v-if="phase === 'play' || phase === 'finish'" :key="round + '-' + feedback[i]">{{
          feedback[i] || (record.combo > 1 ? record.combo + ' 连击' : '')
        }}</small>
        <small v-else>{{
          present[i] ? '已就位' : kinds[i] === 'camera' ? '请展臂' : '手柄断开'
        }}</small>
      </div>
      <div v-if="phase === 'ready' || phase === 'loading'" class="hint">
        {{
          phase === 'loading'
            ? '正在开启摄像头…'
            : !available
              ? '手柄断开'
              : countdown
                ? '准备起飞　' + countdown
                : notice
        }}
        <small>{{
          battle
            ? '消灭无人机 · 飞出红圈躲避攻击'
            : !cameras
              ? '前推俯冲 · 后拉爬升'
              : express
                ? '接包裹 · 躲雷云 · 送到小屋'
                : '倾斜转向 · 抬手上升 · 压低下降'
        }}</small>
      </div>
      <button v-if="!available" class="repair" @click="setup(solo)">重新连接手柄并重开</button>
      <div v-if="phase === 'paused'" class="results">
        <h2>飞行暂停</h2>
        <button class="go" @click="prepare">继续飞行</button
        ><button class="return" @click="menu">重新选角</button>
      </div>
      <div v-if="phase === 'play' && !battle && (express || round < 2)" class="tip" :class="task">
        {{ instructions[task] }}
      </div>
    </template>
    <div v-else-if="game" class="results">
      <h2>{{ game.result === 'won' ? '任务完成！' : '护盾耗尽' }}</h2>
      <div class="totals">
        <section v-for="(f, i) in game.crew" :key="i">
          <b>{{ label(i) }}</b
          ><strong>★ {{ f.points }}</strong
          >最高连击 {{ f.best }}
        </section>
      </div>
      <button v-if="available && game.result === 'won' && level < 4" class="go" @click="advance">
        下一关
      </button>
      <button v-else class="go" @click="available ? start(solo) : setup(solo)">
        {{ available ? '再战一次' : '重新连接' }}
      </button>
      <button class="return" @click="setup(solo)">选择任务</button>
    </div>
    <div v-else class="results">
      <h2>{{ phase === 'done' ? '飞行完成！' : notice }}</h2>
      <div v-if="phase === 'done'" class="totals">
        <section v-for="(record, i) in records" :key="i">
          <b>{{ label(i) }}</b
          ><strong>★ {{ record.points }}</strong>
          <template v-if="express">
            <div>送达 {{ cargo[i]!.delivered }} / 9 件</div>
            <div>躲避雷云 {{ cargo[i]!.avoided }} / 6</div>
            <div>丢失 {{ cargo[i]!.lost }} · 未送 {{ cargo[i]!.cargo }}</div> </template
          ><template v-else>
            <div>穿环 {{ record.rings }} / {{ course.length }}</div>
            <div>正中星心 {{ record.perfect }}</div>
            <div>最高连击 {{ record.best }}</div></template
          >
        </section>
      </div>
      <button class="go" @click="setup(solo)">{{ phase === 'done' ? '再飞一次' : '重试' }}</button>
      <button class="return" @click="menu">重新选角</button>
    </div>
    <div
      v-show="cameras && (phase === 'ready' || (phase === 'play' && !game))"
      class="preview"
      :class="{ aligning: phase === 'ready', split: cameras === 2 }"
    >
      <video ref="video" muted playsinline />
      <template v-if="cameras === 2 && phase === 'ready'"
        ><span v-for="(pilot, i) in pilots" :key="pilot" :class="{ detected: present[i] }">{{
          pilot
        }}</span></template
      >
    </div>
  </main>
</template>
<style scoped src="./super-wings.css"></style>
