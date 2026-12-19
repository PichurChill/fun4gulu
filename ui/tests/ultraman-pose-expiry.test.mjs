import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'

const { UltraPoseTracker } = createJiti(import.meta.url)('../src/games/ultraman/poseTracker.ts')

function mockCameraTimers(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout, clearTimeout } })
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else delete globalThis.window
  })
}

test('camera silence expires the last pose once; recovery and stop leave no stale callbacks', (t) => {
  mockCameraTimers(t)
  const tracker = new UltraPoseTracker()
  const video = { videoWidth: 640, videoHeight: 480 }
  const pose = Array.from({ length: 33 }, (_, i) => ({ x: 0.2 + i * 0.015, y: 0.45, z: 0, visibility: 1 }))
  tracker.landmarker = { detectForVideo: () => ({ landmarks: [pose] }), close() {} }
  const events = []
  tracker.onPoses = poses => events.push(poses.length)

  tracker.detectOnce(video)
  t.mock.timers.tick(100)
  tracker.detectOnce(video)
  t.mock.timers.tick(179)
  assert.deepEqual(events, [1, 1])
  t.mock.timers.tick(1)
  t.mock.timers.tick(500)
  assert.deepEqual(events, [1, 1, 0])

  tracker.detectOnce(video)
  tracker.stop(null)
  t.mock.timers.tick(500)
  assert.deepEqual(events, [1, 1, 0, 1])
})

test('转屏首帧不混入旧关节位置，新画面无人时立即清空骨架', (t) => {
  mockCameraTimers(t)
  const tracker = new UltraPoseTracker()
  const video = { videoWidth: 480, videoHeight: 640 }
  const pose = x => Array.from({ length: 33 }, () => ({ x, y: 0.45, z: 0, visibility: 1 }))
  const frames = [[pose(0.65)], [pose(0.5)], []]
  tracker.landmarker = { detectForVideo: () => ({ landmarks: frames.shift() }), close() {} }
  const events = []
  tracker.onPoses = poses => events.push(poses[0]?.landmarks[11].x)
  tracker.detectOnce(video)
  tracker.detectOnce({ videoWidth: 640, videoHeight: 480 })
  tracker.detectOnce(video)
  assert.deepEqual(events, [0.65, 0.5, undefined])
  t.mock.timers.tick(200)
  assert.equal(events.length, 3)
  tracker.stop(null)
})
