import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RopeMotionCounter, startRopeCamera } from '../src/games/ultraman-rope/motion.ts'
import type { PoseLandmark } from '../src/games/ultraman/types'

/** 左右站位均为镜像视频中的坐标；上下位移按固定身高生成。 */
function pose(x = 0.5, rise = 0, bend = 0) {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 1 - x,
    y: 0.5,
    visibility: 0,
  }))
  for (const [i, y] of [
    [11, 0.28],
    [12, 0.28],
    [23, 0.54],
    [24, 0.54],
    [25, 0.7],
    [26, 0.7],
    [27, 0.9],
    [28, 0.9],
  ] as const) {
    points[i] = {
      x: 1 - x + (i % 2 ? -0.03 : 0.03),
      y: y - rise + (i <= 24 ? bend : i <= 26 ? bend / 2 : 0),
      visibility: 1,
    }
  }
  return { mirroredCenterX: x, landmarks: points }
}
function setup(players: 1 | 2 = 1, style: 'jump' | 'quiet' = 'jump') {
  let now = 0
  const jumps: number[] = []
  const statuses: string[] = []
  const counter = new RopeMotionCounter({
    players,
    style,
    onJump: (p) => jumps.push(p),
    onStatus: (s) => statuses.push(s),
  })
  const frames = (poses: ReturnType<typeof pose>[], n = 1) => {
    for (let i = 0; i < n; i++) counter.frame(poses, (now += 40))
  }
  return { frames, jumps, statuses }
}

test('camera: settle on full-body before counting; held poses, one-frame spikes and one raised foot do not repeat', () => {
  const { frames, jumps, statuses } = setup()
  frames([pose()], 16)
  assert.deepEqual(statuses, ['calibrating', 'ready'])
  frames([pose(0.5, 0.045)])
  frames([pose()], 5)
  const oneFoot = pose(0.5, 0.045)
  oneFoot.landmarks[28]!.y = 0.9
  frames([oneFoot], 7)
  frames([pose()], 5)
  frames([pose(0.5, 0, 0.06)], 6)
  frames([pose()], 5)
  assert.equal(jumps.length, 0)
  frames([pose(0.5, 0.045)], 15)
  assert.deepEqual(jumps, [0])
  frames([pose()], 4)
  frames([pose(0.5, 0.045)], 3)
  assert.deepEqual(jumps, [0, 0])
})

test('quiet camera: counts a bend on returning upright, not at the bottom, without requiring a jump', () => {
  const { frames, jumps } = setup(1, 'quiet')
  frames([pose()], 16)
  frames([pose(0.5, 0.055)], 5)
  frames([pose()], 5)
  frames([pose(0.5, 0, 0.003)], 5)
  assert.deepEqual(jumps, [])
  frames([pose(0.5, 0, 0.06)], 17)
  assert.deepEqual(jumps, [])
  frames([pose()], 8)
  assert.deepEqual(jumps, [0])
  frames([pose(0.5, 0, 0.09)], 3)
  frames([pose()], 3)
  assert.deepEqual(jumps, [0, 0])
})

test('camera: dropping a player does not credit their partner, and camera loss cancels a pending rep', () => {
  const { frames, jumps, statuses } = setup(2, 'quiet')
  frames([pose(0.7), pose(0.28)], 16)
  frames([pose(0.28, 0, 0.07), pose(0.7)], 4)
  frames([pose(0.7, 0, 0.07)], 8)
  frames([pose(0.7)], 4)
  assert.deepEqual(jumps, [1])
  assert.ok(statuses.includes('lost'))
  frames([pose(0.7), pose(0.28)], 16)
  assert.equal(statuses.at(-1), 'ready')
  frames([pose(0.28, 0, 0.07), pose(0.7, 0, 0.07)], 4)
  frames([], 1)
  frames([pose(0.7), pose(0.28)], 17)
  assert.deepEqual(jumps, [1])
  frames([pose(0.28, 0, 0.07), pose(0.7, 0, 0.07)], 4)
  frames([pose(0.7), pose(0.28)], 3)
  assert.deepEqual(jumps, [1, 0, 1])
})

test('camera: cropped/low-confidence ankles and ambiguous two-person lanes never score', () => {
  const { frames, jumps, statuses } = setup(2)
  frames([pose(0.28), pose(0.72)], 16)
  const partial = pose(0.28, 0.055)
  partial.landmarks[27]!.visibility = 0.25
  const cropped = pose(0.72, 0.055)
  cropped.landmarks[28]!.y = 1.01
  frames([partial, cropped], 8)
  assert.ok(statuses.includes('lost'))
  frames([pose(0.28), pose(0.72)], 16)
  frames([pose(0.28, 0.06), pose(0.34, 0.06)], 4)
  frames([pose(0.5, 0.06)], 5)
  assert.deepEqual(jumps, [])
})

test('camera: pre-aborted initialization never touches navigator, the video or pose assets', async () => {
  const controller = new AbortController()
  controller.abort()
  const video = {} as HTMLVideoElement
  await assert.rejects(
    startRopeCamera(video, { players: 1, style: 'jump', onJump() {}, signal: controller.signal }),
    { name: 'AbortError' },
  )
  assert.equal(video.srcObject, undefined)
})
