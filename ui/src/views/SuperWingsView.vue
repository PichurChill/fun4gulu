<script setup lang="ts">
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
const phase = ref<'menu' | 'loading' | 'ready' | 'play' | 'paused' | 'finish' | 'done' | 'error'>(
  'menu',
)
const express = ref(true)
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
  missing = 0,
  travel = 0
let controls: (Point | null)[] = [],
  players: Point[] = []
function audio() {
  sound.value = !sound.value
  effects.enabled = sound.value
  effects.unlock()
  effects.play('hit')
}
function stop() {
  tracker?.stop(video.value ?? null)
  tracker = undefined
}
function menu() {
  stop()
  phase.value = 'menu'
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
  notice.value = paired.value ? '左右各站一人，张开双臂' : '面向镜头，张开双臂'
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
  elapsed = steady = missing = travel = 0
  players = Array.from({ length: id < 0 ? 2 : 1 }, () => ({ x: 0, y: 0 }))
  records.value = players.map(newRecord)
  cargo.value = players.map(manifest)
  controls = players.map(() => null)
  present.value = players.map(() => false)
  const session = new UltraPoseTracker()
  tracker = session
  session.onError = error
  session.onPoses = (poses, _, w, h) => {
    if (session !== tracker) return
    controls = players.map((_, i) => {
      const pose = id < 0 ? poses.find((p) => (p.mirroredCenterX < 0.5 ? 0 : 1) === i) : poses[0]
      return pose ? steer(pose.landmarks, w / h) : null
    })
    const next = controls.map(Boolean)
    if (next.some((value, i) => value !== present.value[i])) present.value = next
  }
  try {
    await session.start(video.value!, id < 0 ? 2 : 1, false)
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
  if (state === 'finish') {
    elapsed += dt
    if (elapsed >= 1) {
      phase.value = 'done'
      players = []
      travel = 0
      effects.play('finish')
    }
  } else if (state === 'ready' || state === 'play') {
    const ready = controls.every(Boolean)
    missing = ready ? 0 : missing + dt
    controls.forEach((p, i) => {
      if (!p) return
      const plane = players[i]!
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
    } else if (missing > 0.4) prepare()
    else if (ready) {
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
    express.value,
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
  <main class="sky" :class="['stage-' + stage, { paired, express }]">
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
        <button :aria-pressed="express" @click="express = true">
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
        <button :aria-pressed="!express" @click="express = false"><span>★</span> 星环大冒险</button>
      </nav>
      <button
        v-for="(pilot, i) in pilots"
        :key="pilot"
        class="pilot"
        :class="{ pink: i }"
        @click="start(i)"
      >
        <b>{{ pilot }}</b> 单人飞行 <strong>›</strong>
      </button>
      <div class="launch">
        <button class="go" @click="start(-1)">
          <svg viewBox="0 0 48 34" fill="currentColor" aria-hidden="true">
            <circle cx="15" cy="9" r="8" />
            <circle cx="35" cy="10" r="7" />
            <path d="M0 33a15 15 0 0 1 30 0M33 33q0-8-5-12 16-8 20 12" /></svg
          >双人起飞
        </button>
        <div class="moves">
          <span v-for="(move, i) in ['倾斜转向', '抬手上升', '压低下降']" :key="move">
            <svg
              viewBox="0 0 40 30"
              stroke="currentColor"
              stroke-width="3.8"
              stroke-linecap="round"
              fill="none"
            >
              <circle cx="20" cy="6" r="3" fill="currentColor" />
              <path d="M20 14V26" />
              <path :d="['M3 6L20 14L37 22', 'M4 3L20 15L36 3', 'M3 24L20 13L37 24'][i]" /></svg
            >{{ move }}
          </span>
        </div>
      </div>
    </template>
    <template v-else-if="flying">
      <div class="hud">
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
        v-for="(record, i) in records"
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
        <small v-else>{{ present[i] ? '已就位' : '请展臂' }}</small>
      </div>
      <div v-if="phase === 'ready' || phase === 'loading'" class="hint">
        {{
          phase === 'loading' ? '正在开启摄像头…' : countdown ? '准备起飞　' + countdown : notice
        }}
        <small>{{
          express ? '接包裹 · 躲雷云 · 送到小屋' : '倾斜转向 · 抬手上升 · 压低下降'
        }}</small>
      </div>
      <div v-if="phase === 'paused'" class="results">
        <h2>飞行暂停</h2>
        <button class="go" @click="prepare">继续飞行</button
        ><button class="return" @click="menu">重新选角</button>
      </div>
      <div v-if="phase === 'play' && (express || round < 2)" class="tip" :class="task">
        {{ instructions[task] }}
      </div>
    </template>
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
      <button class="go" @click="start(solo)">{{ phase === 'done' ? '再飞一次' : '重试' }}</button>
      <button class="return" @click="menu">重新选角</button>
    </div>
    <div
      v-show="phase === 'ready' || phase === 'play'"
      class="preview"
      :class="{ large: phase === 'ready' }"
    >
      <video ref="video" muted playsinline />
      <template v-if="paired && phase === 'ready'"><span>乐迪</span><span>小爱</span></template>
    </div>
  </main>
</template>
<style scoped src="./super-wings.css"></style>
