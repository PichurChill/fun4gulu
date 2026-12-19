import assert from 'node:assert/strict'
import test from 'node:test'
import { createJiti } from 'jiti'
const { CloudBand } = createJiti(import.meta.url)(
  '../src/games/air-piano/ensemble-audio.ts',
) as typeof import('../src/games/air-piano/ensemble-audio.ts')

function rig() {
  const contexts: FakeContext[] = []
  const parameter = () => ({ value: 0 })
  class Node {
    disconnected = false
    connections: Node[] = []
    connect(node: Node) {
      this.connections.push(node)
      return node
    }
    disconnect() {
      this.disconnected = true
    }
  }
  class Gain extends Node {
    gain = parameter()
  }
  class Source extends Node {
    buffer?: { data: Float32Array; duration: number }
    starts: number[] = []
    stops: number[] = []
    onended: (() => void) | null = null
    start(at: number) {
      this.starts.push(at)
    }
    stop(at = 0) {
      this.stops.push(at)
    }
    finish() {
      this.onended?.()
    }
  }
  class FakeContext {
    state = 'suspended'
    sampleRate = 44100
    currentTime = 2
    destination = new Node()
    sources: Source[] = []
    gains: Gain[] = []
    buffers: { data: Float32Array; duration: number }[] = []
    constructor() {
      contexts.push(this)
    }
    async resume() {
      this.state = 'running'
    }
    async close() {
      this.state = 'closed'
    }
    createGain() {
      const gain = new Gain()
      this.gains.push(gain)
      return gain
    }
    createDynamicsCompressor() {
      return Object.assign(new Node(), {
        threshold: parameter(),
        knee: parameter(),
        ratio: parameter(),
        attack: parameter(),
        release: parameter(),
      })
    }
    createBuffer(_channels: number, length: number, rate: number) {
      const data = new Float32Array(length)
      const buffer = { data, duration: length / rate, getChannelData: () => data }
      this.buffers.push(buffer)
      return buffer
    }
    createBufferSource() {
      const source = new Source()
      this.sources.push(source)
      return source
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeContext })
  return {
    band: new CloudBand(),
    contexts,
    restore() {
      if (original) Object.defineProperty(globalThis, 'AudioContext', original)
      else Reflect.deleteProperty(globalThis, 'AudioContext')
    },
  }
}

const C = [48, 55, 64, 69]
const rms = (data: Float32Array, start = 0, end = data.length) =>
  Math.sqrt(
    data.slice(start, end).reduce((sum, sample) => sum + sample * sample, 0) / (end - start),
  )

// These probes render the exact finite PCM used at runtime, without playing hardware audio.
test('audio is inert before gesture unlock, stop releases every node, and wake creates a fresh session', async () => {
  const r = rig()
  try {
    r.band.play('piano', 0, 1, C, true)
    assert.equal(r.contexts.length, 0)
    await Promise.all([r.band.wake(), r.band.wake()])
    assert.equal(r.contexts.length, 1)
    const ctx = r.contexts[0]!
    r.band.play('guitar', 0, 1, C, true)
    assert.equal(ctx.sources.length, 10)
    r.band.stop()
    assert.equal(ctx.state, 'closed')
    assert.ok(
      ctx.sources.every(
        (source) => source.disconnected && source.onended === null && source.stops.at(-1) === 0,
      ),
    )
    assert.ok(ctx.gains.every((gain) => gain.disconnected))
    r.band.play('drums', 0, 1, C, false)
    assert.equal(ctx.sources.length, 10)
    await r.band.wake()
    r.band.play('piano', 1, 0.5, C, false)
    assert.equal(r.contexts.length, 2)
    assert.equal(r.contexts[1]!.sources.length, 1)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('accompaniment is explicit; simultaneous children make two parts, not two chord beds', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.play('piano', 0, 0.8, C, true)
    r.band.play('drums', 1, 0.8, C, false)
    assert.equal(ctx.sources.length, 6)
    assert.equal(ctx.sources[0]!.starts[0], ctx.sources[5]!.starts[0])
    assert.ok(ctx.sources.every((source) => source.stops[0]! <= ctx.currentTime + 1.11))
    assert.equal(ctx.gains[0]!.gain.value, 0.5)
    for (const source of ctx.sources) source.finish()
    assert.ok(ctx.sources.every((source) => source.disconnected))
    const count = ctx.sources.length
    r.band.play('piano', -1, 1, C, true)
    r.band.play('piano', 1.5, 1, C, true)
    r.band.play('piano', 10, 1, C, true)
    r.band.play('piano', 0, 0, C, true)
    r.band.play('piano', 0, NaN, C, true)
    assert.equal(ctx.sources.length, count)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('ten fingers play distinct PCM notes across two consonant octaves', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    for (let key = 0; key < 10; key++) r.band.play('piano', key, 0.7, C, false)
    assert.equal(new Set(ctx.sources.map((source) => source.buffer)).size, 10)
    const crossings = (data: Float32Array) =>
      data
        .slice(1, 4410)
        .reduce((count, sample, i) => count + Number(sample > 0 && data[i]! <= 0), 0)
    for (let key = 0; key < 5; key++) {
      const high = crossings(ctx.sources[key]!.buffer!.data)
      const low = crossings(ctx.sources[key + 5]!.buffer!.data)
      assert.ok(Math.abs(high - low * 2) <= 2)
    }
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('guitar strums the same six voiced strings in reverse order with a distinct lighter upstroke', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.play('guitar', 0, 1, C, false, 1)
    const down = ctx.sources.slice()
    r.band.play('guitar', 0, 1, C, false, -1)
    const up = ctx.sources.slice(6)
    assert.equal(down.length, 6)
    assert.deepEqual(
      up.map((source) => source.buffer),
      down.map((source) => source.buffer).reverse(),
    )
    assert.ok(down[5]!.starts[0]! - down[0]!.starts[0]! > up[5]!.starts[0]! - up[0]!.starts[0]!)
    assert.ok(
      (up[0]!.connections[0] as { gain: { value: number } }).gain.value <
        (down[0]!.connections[0] as { gain: { value: number } }).gain.value,
    )
    const shapes = [down.map((source) => source.buffer)]
    for (let key = 1; key < 5; key++) {
      r.band.play('guitar', key, 1, C, false)
      shapes.push(ctx.sources.slice(-6).map((source) => source.buffer))
    }
    assert.equal(
      new Set(shapes.map((shape) => shape.map((buffer) => ctx.buffers.indexOf(buffer!)).join(',')))
        .size,
      5,
    )
    // A new incoming harmony must change the guitar's actual generated note buffers.
    r.band.play('guitar', 0, 1, [45, 55, 60, 64], false)
    assert.notDeepEqual(
      ctx.sources.slice(-6).map((source) => source.buffer),
      shapes[0],
    )
    r.band.play('guitar', 0, 1, [43, 55, 60, 62], false)
    assert.notDeepEqual(
      ctx.sources.slice(-6).map((source) => source.buffer),
      shapes[0],
    )
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('PCM has transient headroom, distinct drum voices and finite near-silent tails', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.play('piano', 0, 1, C, false)
    r.band.play('guitar', 0, 1, C, false)
    const piano = ctx.sources[0]!.buffer!.data
    const guitar = ctx.sources[1]!.buffer!.data
    assert.notDeepEqual(piano, guitar)
    for (let key = 0; key < 5; key++) r.band.play('drums', key, 1, C, false)
    const drums = ctx.sources.slice(-5).map((source) => source.buffer!)
    assert.deepEqual(
      drums.map((buffer) => Math.round(buffer.duration * 100)),
      [42, 26, 12, 50, 32],
    )
    assert.equal(
      new Set(drums.map((buffer) => Array.from(buffer.data.slice(100, 110)).join(','))).size,
      5,
    )
    for (const { data } of ctx.buffers) {
      assert.equal(Math.abs(data[0]!), 0)
      assert.equal(Math.abs(data.at(-1)!), 0)
      let peak = 0
      for (const sample of data) {
        assert.ok(Number.isFinite(sample))
        peak = Math.max(peak, Math.abs(sample))
      }
      assert.ok(peak > 0.8 && peak < 0.83)
      assert.ok(rms(data, data.length - 441, data.length) < rms(data, 0, 4410) * 0.06)
    }
    const zeroCrossings = (data: Float32Array) =>
      data.slice(1, 4410).reduce((n, sample, i) => n + (sample * data[i]! < 0 ? 1 : 0), 0)
    assert.ok(zeroCrossings(drums[2]!.data) > zeroCrossings(drums[0]!.data) * 10)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('rapid alternating players cannot accumulate more than 32 live sources or regenerate cached samples', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    for (let i = 0; i < 100; i++) r.band.play('guitar', 0, 1, C, i % 2 === 0)
    assert.equal(ctx.sources.filter((source) => !source.disconnected).length, 32)
    assert.equal(ctx.buffers.length, 10)
    assert.ok(
      ctx.sources
        .filter((source) => source.disconnected)
        .every((source) => source.onended === null),
    )
    const live = ctx.sources.filter((source) => !source.disconnected)
    for (const source of live) source.finish()
    assert.equal(ctx.sources.filter((source) => !source.disconnected).length, 0)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('all guitar positions use only the received chord, with MIDI range appropriate for six strings', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const samples = (r.band as unknown as { samples: Map<string, unknown> }).samples
    for (const harmony of [C, [45, 55, 60, 64], [41, 57, 60, 67], [43, 55, 60, 62]]) {
      samples.clear()
      for (let key = 0; key < 5; key++) r.band.play('guitar', key, 1, harmony, false)
      const allowed = new Set(harmony.map((midi) => midi % 12))
      for (const id of samples.keys()) {
        const [instrument, midi] = id.split(':')
        assert.equal(instrument, 'guitar')
        assert.ok(allowed.has(Number(midi) % 12))
        assert.ok(Number(midi) >= 40 && Number(midi) <= 88)
      }
    }
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('two players at full velocity have clean mixed PCM headroom even before the compressor', async () => {
  for (const first of ['piano', 'guitar', 'drums'] as const) {
    for (const second of ['piano', 'guitar', 'drums'] as const) {
      const r = rig()
      try {
        await r.band.wake()
        const ctx = r.contexts[0]!
        r.band.play(first, 0, 1, C, true)
        r.band.play(second, 0, 1, C, false)
        const mix = new Float32Array(44100 * 2)
        for (const source of ctx.sources) {
          const gain = (source.connections[0] as { gain: { value: number } }).gain.value
          const start = Math.round((source.starts[0]! - ctx.currentTime) * 44100)
          source.buffer!.data.forEach((sample, i) => {
            mix[start + i] = mix[start + i]! + sample * gain * 0.5
          })
        }
        let peak = 0
        for (const sample of mix) peak = Math.max(peak, Math.abs(sample))
        assert.ok(peak > 0.03 && peak < 0.65, `${first}+${second} peak=${peak}`)
        assert.equal(rms(mix, 60000), 0)
      } finally {
        r.band.stop()
        r.restore()
      }
    }
  }
})
