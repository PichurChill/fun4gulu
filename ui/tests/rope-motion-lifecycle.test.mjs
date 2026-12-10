import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'

const { startRopeCamera } = createJiti(import.meta.url)('../src/games/ultraman-rope/motion.ts')

function setGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

test('camera: abort while permission is pending settles immediately; late stream stops without detaching a newer session', async (t) => {
  const waiting = Promise.withResolvers()
  const requested = Promise.withResolvers()
  let stops = 0
  setGlobal(t, 'window', { innerWidth: 640, innerHeight: 480 })
  setGlobal(t, 'navigator', {
    mediaDevices: {
      getUserMedia(constraints) {
        assert.equal(constraints.audio, false)
        requested.resolve()
        return waiting.promise
      },
    },
  })
  const controller = new AbortController()
  const video = { srcObject: null }
  const statuses = []
  const opening = startRopeCamera(video, {
    players: 2,
    style: 'quiet',
    onJump() {},
    onStatus: (status) => statuses.push(status),
    signal: controller.signal,
  })
  await requested.promise
  controller.abort()
  await assert.rejects(opening, { name: 'AbortError' })
  video.srcObject = { newer: true }
  waiting.resolve({
    getTracks: () => [
      {
        stop() {
          stops++
        },
      },
    ],
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(stops, 1)
  assert.deepEqual(video.srcObject, { newer: true })
  assert.deepEqual(statuses, ['calibrating'])
})

test('camera: permission denied reports one actionable failure and never starts pose inference', async (t) => {
  setGlobal(t, 'window', { innerWidth: 640, innerHeight: 480 })
  const denied = new DOMException('Denied', 'NotAllowedError')
  setGlobal(t, 'navigator', { mediaDevices: { getUserMedia: () => Promise.reject(denied) } })
  const statuses = []
  await assert.rejects(
    startRopeCamera(
      { srcObject: null },
      { players: 1, style: 'jump', onJump() {}, onStatus: (s) => statuses.push(s) },
    ),
    { name: 'NotAllowedError' },
  )
  assert.deepEqual(statuses, ['calibrating', 'error'])
})
