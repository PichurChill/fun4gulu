import test from 'node:test'
import assert from 'node:assert/strict'
import { readRopeIMU, createRopeWrist } from '../src/games/ultraman-rope/joycon.ts'
test('Bluetooth full reports: exclude report ID, 3 signed samples at 5ms', () => {
  const d = new DataView(new ArrayBuffer(48))
  for (const o of [12, 24, 36]) {
    d.setInt16(o, -4096, true)
    d.setInt16(o + 8, 1400, true)
  }
  assert.deepEqual(
    readRopeIMU(d).map((x) => [x.a[0], Math.round(x.g[1])]),
    [
      [-1, 85],
      [-1, 85],
      [-1, 85],
    ],
  )
  assert.deepEqual(readRopeIMU(new DataView(new ArrayBuffer(47))), [])
})
test('stationary calibration, linear shaking and isolated flick never score; reciprocal wrist cycles do', () => {
  const w = createRopeWrist()
  const s = (speed: number, acc = 1) => w.sample([0, 0, acc], [0, speed, 0])
  for (let i = 0; i < 100; i++) s(90)
  assert.equal(w.ready, false)
  for (let i = 0; i < 60; i++) s(2)
  assert.equal(w.ready, true)
  for (let i = 0; i < 60; i++) assert.equal(s(2, i % 2 ? 3 : 0.2), false)
  for (let i = 0; i < 45; i++) assert.equal(s(180), false)
  w.reset()
  let count = 0
  for (let j = 0; j < 3; j++)
    for (const speed of [180, -180]) for (let i = 0; i < 36; i++) if (s(speed)) count++
  assert.equal(count, 3)
})
import {
  startRopeJoyCon,
  createRopeTurnBatch,
  ROPE_JOYCON_DOUBLE_MS,
} from '../src/games/ultraman-rope/joycon.ts'
test('two granted real controller IDs: initialize IMU, require bilateral action or credit each side, release on abort', async () => {
  class Pad extends EventTarget {
    vendorId = 0x057e
    opened = false
    productId: number
    tick = 0
    sent: number[] = []
    constructor(id: number) {
      super()
      this.productId = id
    }
    async open() {
      this.opened = true
    }
    async close() {
      this.opened = false
    }
    async sendReport(id: number, data: Uint8Array) {
      assert.equal(id, 1)
      this.sent.push(data[9]!)
    }
    frame(speed: number) {
      const data = new DataView(new ArrayBuffer(48))
      data.setUint8(0, ++this.tick)
      for (const i of [12, 24, 36]) {
        data.setInt16(i + 4, 4096, true)
        data.setInt16(i + 8, Math.round(speed / 0.06103), true)
      }
      this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0x30, data }))
    }
    stroke() {
      for (const n of [180, -180]) for (let i = 0; i < 12; i++) this.frame(n)
    }
  }
  const l = new Pad(0x2006),
    r = new Pad(0x2007)
  const prev = Object.getOwnPropertyDescriptor(navigator, 'hid')
  Object.defineProperty(navigator, 'hid', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      requestDevice: async () => [l],
      getDevices: async () => [l, r],
    }),
  })
  try {
    for (const players of [1, 2] as const) {
      const jump: number[] = [],
        status: string[] = [],
        ac = new AbortController()
      const stop = await startRopeJoyCon({
        players,
        signal: ac.signal,
        onStatus: (s) => status.push(s),
        onJump: (p) => jump.push(p),
      })
      assert.deepEqual(l.sent.slice(-2), [0x40, 3])
      for (let i = 0; i < 20; i++) {
        l.frame(0)
        r.frame(0)
      }
      l.stroke()
      assert.deepEqual(jump, [])
      r.stroke()
      await new Promise((r) => setTimeout(r, ROPE_JOYCON_DOUBLE_MS + 15))
      assert.deepEqual(jump, players === 1 ? [0] : [0, 1])
      assert.deepEqual(status, ['calibrating', 'ready'])
      ac.abort()
      stop()
      assert.ok(!l.opened && !r.opened)
    }
  } finally {
    if (prev) Object.defineProperty(navigator, 'hid', prev)
    else Reflect.deleteProperty(navigator, 'hid')
  }
})

test('two measured cycles score once as double; no duplicate scores or emissions after reset', async () => {
  const events: number[] = []
  const b = createRopeTurnBatch((n) => events.push(n))
  b.turn(0)
  b.turn(15)
  assert.deepEqual(events, [])
  b.turn(190)
  assert.deepEqual(events, [2])
  b.turn(700)
  b.turn(1200)
  assert.deepEqual(events, [2, 1])
  b.reset()
  await new Promise((r) => setTimeout(r, ROPE_JOYCON_DOUBLE_MS + 15))
  assert.deepEqual(events, [2, 1])
})

test('quiet arm-only play accepts gravity-aligned reciprocal motion, not sideways shakes or impacts', () => {
  const w = createRopeWrist()
  const samples = (y: number, z: number, count: number) =>
    Array.from({ length: count }, () => w.sample([0, y, z], [0, 0, 0])).filter(Boolean).length
  assert.equal(samples(1, 0, 60), 0)
  assert.equal(samples(1, 0.8, 25) + samples(1, -0.8, 25), 0)
  assert.equal(samples(2.6, 0, 2) + samples(0.4, 0, 3) + samples(1, 0, 120), 0)
  assert.equal(samples(1.32, 0, 20) + samples(0.68, 0, 20), 1)
  assert.equal(samples(1, 0, 120), 0)
})
