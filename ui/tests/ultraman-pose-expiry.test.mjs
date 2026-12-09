import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'

const { UltraPoseTracker } = createJiti(import.meta.url)('../src/games/ultraman/poseTracker.ts')

test('camera silence expires the last pose once; recovery and stop leave no stale callbacks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout, clearTimeout } })
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else delete globalThis.window
  })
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
