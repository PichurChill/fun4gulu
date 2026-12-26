<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { UltraPoseTracker } from '@/games/ultraman/poseTracker'
import { steer, hit, target, course, interval, type Point } from '@/games/super-wings/flight'
import { createScene } from '@/games/super-wings/scene'

const canvas = ref<HTMLCanvasElement>(),
  video = ref<HTMLVideoElement>()
const phase = ref<'menu' | 'loading' | 'ready' | 'play' | 'done' | 'error'>('menu')
const pilots = ['乐迪', '小爱']
const solo = ref(-1),
  scores = ref([0, 0]),
  present = ref([false, false])
const round = ref(0),
  feedback = ref<string[]>([]),
  notice = ref('')
let scene: ReturnType<typeof createScene>, tracker: UltraPoseTracker | undefined
let raf = 0,
  last = 0,
  elapsed = 0,
  steady = 0,
  missing = 0
let controls: (Point | null)[] = [],
  players: Point[] = []
function stop() {
  tracker?.stop(video.value ?? null)
  tracker = undefined
}
function menu() {
  stop()
  phase.value = 'menu'
  players = []
  elapsed = 0
  notice.value = ''
}
function error(err: unknown) {
  stop()
  players = []
  phase.value = 'error'
  notice.value =
    err instanceof DOMException && err.name === 'NotAllowedError'
      ? '请允许使用摄像头，再重新起飞'
      : '摄像头或动作识别启动失败，请检查设备后重试'
  console.error(err)
}
async function start(id: number) {
  solo.value = id
  phase.value = 'loading'
  scores.value = [0, 0]
  round.value = 0
  feedback.value = []
  elapsed = steady = missing = 0
  players = Array.from({ length: id < 0 ? 2 : 1 }, () => ({ x: 0, y: 0 }))
  controls = players.map(() => null)
  present.value = players.map(() => false)
  const session = new UltraPoseTracker()
  tracker = session
  session.onError = error
  session.onPoses = (poses, _, w, h) => {
    controls = players.map((_, i) => {
      const pose = id < 0 ? poses.find((p) => (p.mirroredCenterX < 0.5 ? 0 : 1) === i) : poses[0]
      return pose ? steer(pose.landmarks, w / h) : null
    })
    present.value = controls.map(Boolean)
  }
  try {
    await session.start(video.value!, id < 0 ? 2 : 1, false)
    if (session === tracker) phase.value = 'ready'
  } catch (e) {
    if (session === tracker) error(e)
  }
}
function tick(time: number) {
  const dt = Math.min(0.1, (time - last) / 1000)
  last = time
  const state = phase.value
  if (state === 'ready' || state === 'play') {
    const ready = controls.every(Boolean)
    missing = ready ? 0 : missing + dt
    controls.forEach((p, i) => {
      if (!p) return
      const plane = players[i]!
      const amount = 1 - Math.exp(-dt * 10)
      plane.x += (p.x - plane.x) * amount
      plane.y += (p.y - plane.y) * amount
    })
    if (state === 'ready') {
      steady = ready ? steady + dt : 0
      if (steady >= 1) {
        phase.value = 'play'
        notice.value = ''
      } else
        notice.value = ready
          ? '准备起飞！'
          : solo.value < 0
            ? '左右各站一人，张开双臂'
            : '面向镜头，张开双臂'
    } else if (missing > 0.4 || document.hidden) {
      phase.value = 'ready'
      steady = 0
    } else if (ready) {
      elapsed += dt
      if (elapsed >= (round.value + 1) * interval) {
        feedback.value = players.map((p, i) => {
          if (!hit(p, target(round.value, i), scene.aspect(), solo.value < 0)) return '错过了'
          scores.value[i]!++
          return '★ +1'
        })
        if (round.value === course.length - 1) {
          stop()
          phase.value = 'done'
          players = []
        } else round.value++
      } else if (elapsed % interval > 0.8) feedback.value = []
    }
  }
  scene.draw(
    time / 1000,
    players,
    solo.value,
    round.value,
    (elapsed % interval) / interval,
    elapsed,
  )
  raf = requestAnimationFrame(tick)
}
onMounted(() => {
  scene = createScene(canvas.value!)
  raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  stop()
  scene?.dispose()
})
</script>
<template>
  <main class="sky">
    <canvas ref="canvas" />
    <router-link v-if="phase === 'menu'" class="back" to="/" aria-label="返回大厅">‹</router-link>
    <button v-else class="back" aria-label="退出飞行" @click="menu">‹</button>
    <template v-if="phase === 'menu'">
      <h1><span>超级</span><span>飞侠</span></h1>
      <div class="subtitle">★　星 环 大 冒 险　★</div>
      <button
        v-for="(pilot, i) in pilots"
        :key="pilot"
        class="pilot"
        :class="{ pink: i }"
        @click="start(i)"
      >
        <b>{{ pilot }}</b> 单人飞行 ›
      </button>
      <div class="launch">
        <button class="go" @click="start(-1)">
          <svg viewBox="0 0 48 34" fill="currentColor" aria-hidden="true">
            <circle cx="15" cy="9" r="8" />
            <circle cx="35" cy="10" r="7" />
            <path d="M0 33a15 15 0 0 1 30 0M33 33q0-8-5-12 16-8 20 12" /></svg
          >双人起飞
        </button>
        <p>张开双臂左右倾斜转向，抬高手臂上升，压低手臂下降</p>
      </div>
    </template>
    <template v-else-if="phase === 'ready' || phase === 'play' || phase === 'loading'">
      <div class="hud">{{ round + 1 }} / {{ course.length }}</div>
      <div
        v-for="(_, i) in present"
        :key="i"
        class="score"
        :class="{ right: i, pink: (solo === -1 ? i : solo) === 1 }"
      >
        {{ pilots[solo === -1 ? i : solo] }}　★ {{ scores[i] }}
        <small>{{ phase === 'play' ? feedback[i] : present[i] ? '已就位' : '请展臂' }}</small>
      </div>
      <div v-if="phase !== 'play'" class="hint">
        {{ phase === 'loading' ? '正在开启摄像头…' : notice
        }}<small>倾斜转向 · 双手抬高上升，压低下降 · 穿过星环</small>
      </div>
    </template>
    <div v-else class="results">
      <h2>{{ phase === 'done' ? '飞行完成！' : notice }}</h2>
      <p v-if="phase === 'done'">
        <template v-for="(name, i) in pilots" :key="name"
          ><span v-if="solo < 0 || solo === i"
            >{{ name }} ★ {{ scores[solo < 0 ? i : 0] }} / {{ course.length }}</span
          ></template
        >
      </p>
      <button class="go" @click="start(solo)">{{ phase === 'done' ? '再飞一次' : '重试' }}</button>
      <button class="return" @click="menu">重新选角</button>
    </div>
    <video
      v-show="phase === 'ready' || phase === 'play'"
      ref="video"
      muted
      playsinline
      :class="{ large: phase === 'ready' }"
    />
  </main>
</template>
<style scoped src="./super-wings.css"></style>
