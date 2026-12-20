import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { selectRecording } from '../src/games/air-piano/recordings.ts'
import { drum, type Note } from '../src/games/air-piano/music.ts'
import { createJiti } from 'jiti'
const { CloudBand } = createJiti(import.meta.url)(
  '../src/games/air-piano/ensemble-audio.ts',
) as typeof import('../src/games/air-piano/ensemble-audio.ts')

function rig() {
  const decoded: string[] = []
  const originalFetch = globalThis.fetch
  const offline = Object.getOwnPropertyDescriptor(globalThis, 'OfflineAudioContext')
  globalThis.fetch = async (url) => {
    const data = await readFile(new URL(String(url)))
    assert.equal(data.subarray(0, 3).toString(), 'ID3')
    return new Response(data)
  }
  class Decoder {
    async decodeAudioData(data: ArrayBuffer) {
      const id = String(data.byteLength)
      decoded.push(id)
      return { id, duration: 90 }
    }
  }
  Object.defineProperty(globalThis, 'OfflineAudioContext', { configurable: true, value: Decoder })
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
    ramps: { level: number; at: number }[] = []
    gain = Object.assign(parameter(), {
      setValueAtTime() {},
      linearRampToValueAtTime: (level: number, at: number) => this.ramps.push({ level, at }),
    })
  }
  class Source extends Node {
    buffer?: { id: string; duration: number }
    offset = 0
    playbackRate = parameter()
    starts: number[] = []
    stops: number[] = []
    onended: (() => void) | null = null
    start(at: number, offset: number) {
      this.offset = offset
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
    createStereoPanner() {
      return Object.assign(new Node(), { pan: parameter() })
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
    createBufferSource() {
      const source = new Source()
      this.sources.push(source)
      return source
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeContext })
  return {
    band: new CloudBand(new URL('../public/audio/air-band/', import.meta.url).href),
    decoded,
    contexts,
    restore() {
      globalThis.fetch = originalFetch
      if (offline) Object.defineProperty(globalThis, 'OfflineAudioContext', offline)
      else Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
      if (original) Object.defineProperty(globalThis, 'AudioContext', original)
      else Reflect.deleteProperty(globalThis, 'AudioContext')
    },
  }
}

test('用户开启前、静音后无输出，停止时释放已排程的声源和时钟', async () => {
  const r = rig()
  try {
    r.band.conduct(0, 1, 1)
    assert.equal(r.contexts.length, 0)
    await Promise.all([r.band.wake(), r.band.wake()])
    const ctx = r.contexts[0]!
    assert.equal(r.contexts.length, 1)
    assert.equal(ctx.sources.length, 0)
    r.band.conduct(0, 0.6, 0)
    assert.equal(ctx.sources.length, 0)
    assert.equal(r.band.update(['piano']), undefined)
    assert.equal(ctx.sources.length, 1)
    assert.ok(ctx.sources.every((s) => s.starts[0] === 2.075))
    ctx.currentTime += 0.08
    assert.equal(r.band.update(['piano'])!.beat, 1)
    r.band.stop()
    assert.equal(ctx.state, 'closed')
    assert.equal(r.band.playing, false)
    assert.ok(ctx.sources.every((s) => s.stops.at(-1) === 0))
    r.band.conduct(0, 1, 1)
    assert.equal(r.band.playing, false)
    await r.band.wake()
    assert.equal(r.contexts.length, 2)
    assert.equal(r.decoded.length, 7)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('两个鼓手共用鼓组，一个负责底鼓一个负责镲，卡帧不补发过期音符', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    for (let i = 0; i < 100; i++) r.band.conduct(i % 2, 1, 1)
    r.band.update(['drums', 'drums'])
    const sources = ctx.sources.slice()
    const pans = sources.map(
      (s) => (s.connections[0]!.connections[0] as { pan: { value: number } }).pan.value,
    )
    assert.ok(pans.includes(-0.36) && pans.includes(0.36))
    assert.ok(sources.length < 12)
    ctx.currentTime += 1.25
    r.band.update(['drums', 'drums'])
    assert.ok(ctx.sources.slice(sources.length).every((s) => s.starts[0]! >= ctx.currentTime))
    ctx.currentTime += 9
    r.band.update(['drums', 'drums'])
    assert.equal(r.band.playing, false)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('七种乐器各解码一次，快速双人合奏复用录音且并发声部有限', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    const instruments = [
      'piano',
      'erhu',
      'guzheng',
      'guitar',
      'kalimba',
      'violin',
      'drums',
    ] as const
    let peakVoices = 0
    for (let frame = 0; frame < 1000; frame++) {
      ctx.currentTime = 2 + frame * 0.02
      if (frame % 7 === 0) r.band.conduct(0, 1, frame % 2 ? 1 : -1)
      if (frame % 13 === 0) r.band.conduct(1, 0.95, -1)
      r.band.update([instruments[Math.floor(frame / 145)]!, 'drums'])
      for (const s of ctx.sources) if (s.stops.at(-1)! <= ctx.currentTime) s.finish()
      peakVoices = Math.max(peakVoices, ctx.sources.filter((s) => !s.disconnected).length)
    }
    assert.ok(peakVoices < 32, 'peak voices ' + peakVoices)
    assert.equal(r.decoded.length, 7)
    assert.equal(new Set(ctx.sources.map((s) => s.buffer)).size, 7)
    for (const s of ctx.sources) {
      const rate = s.playbackRate.value
      assert.ok(Number.isFinite(rate) && rate > 0)
      assert.ok(
        s.offset >= 0 && s.offset + (s.stops[0]! - s.starts[0]!) * rate <= s.buffer!.duration,
      )
    }
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('单人弓弦只有一个演奏通道，停手后不再排程', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.conduct(0, 0.8, 1)
    for (let i = 0; i < 120; i++) {
      ctx.currentTime = 2 + i * 0.02
      r.band.update(['violin'])
    }
    const channels = new Set(
      ctx.sources.map((s) => s.connections[0]!.connections[0]!.connections[0]!),
    )
    assert.equal(channels.size, 1)
    for (const node of channels) {
      const gain = ctx.gains.find((g) => g === node)!
      assert.equal(gain.ramps[0]!.level, 1)
      assert.ok(gain.ramps.some((r) => r.level > 0 && r.level < 1))
      assert.equal(gain.ramps.at(-1)!.level, 0)
      assert.ok(gain.ramps.at(-1)!.at < 4.5)
    }
    assert.equal(r.band.playing, false)
    const voices = ctx.sources.length
    ctx.currentTime += 10
    assert.equal(r.band.update(['violin']), undefined)
    assert.equal(ctx.sources.length, voices)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('录音准备期间不发声，静音后完成加载也不会重启时钟', async () => {
  const r = rig()
  try {
    const preparing = r.band.prepare()
    const waking = r.band.wake()
    assert.equal(r.band.running, false)
    r.band.conduct(0, 1, 1)
    assert.equal(r.band.playing, false)
    r.band.stop()
    await Promise.all([preparing, waking])
    assert.equal(r.band.running, false)
    assert.equal(r.decoded.length, 7)
    assert.equal(r.contexts[0]!.sources.length, 0)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('音源缺失时明确失败，重新开启可以重试', async () => {
  const r = rig()
  const fetchFile = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 })
    await assert.rejects(r.band.wake(), /无法读取乐器录音/)
    assert.equal(r.band.running, false)
    globalThis.fetch = fetchFile
    await r.band.wake()
    assert.equal(r.band.running, true)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('钢琴同音轻中重分层取样，鼓组原速轮换敲击并在下一拍收住开镲', () => {
  const n: Note = {
    instrument: 'piano',
    pitch: 60,
    velocity: 0.1,
    duration: 0.25,
    gain: 0.2,
    player: 0,
  }
  for (const [i, velocity] of [0.1, 0.5, 1].entries()) {
    const clip = selectRecording({ ...n, velocity }, [])
    assert.equal(clip.rate, 1)
    assert.equal(clip.offset, 5 + i * 27.5)
  }
  for (let pitch = 55; pitch <= 84; pitch++) {
    const clip = selectRecording({ ...n, pitch, duration: 4 }, [])
    assert.ok(Math.abs(12 * Math.log2(clip.rate)) <= 1.001)
    assert.ok(clip.length * clip.rate < 2.5)
  }
  for (const pitch of Object.values(drum)) {
    const takes: number[] = []
    const hit = () => selectRecording({ ...n, instrument: 'drums', pitch, velocity: 1 }, takes)
    const first = hit()
    assert.equal(first.rate, 1)
    assert.notEqual(first.offset, hit().offset)
    if (pitch === drum.hat || pitch === drum.ride) hit()
    assert.equal(first.offset, hit().offset)
    if (pitch === drum.openHat) assert.equal(first.length, n.duration)
    assert.ok(first.offset + first.length <= 34.7)
  }
})

test('停手后已淡出的强音镲即使重新起奏也不会复响', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.conduct(0, 1, 0)
    r.band.update(['drums'])
    const crash = ctx.sources.find((s) => s.offset === 19.2)!
    assert.ok(crash.stops[0]! > 5)
    for (let frame = 1; frame < 100; frame++) {
      ctx.currentTime = 2 + frame * 0.02
      r.band.update(['drums'])
    }
    assert.ok(crash.stops.at(-1)! < 4)
    r.band.conduct(0, 1, 0)
    r.band.update(['drums'])
    assert.ok(crash.stops.at(-1)! < 4)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('切换乐器撤销旧琴的在响音和预排音，保留同伴的鼓声，等新动作再发声', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.conduct(0, 1, 0)
    r.band.conduct(1, 1, 0)
    r.band.update(['piano', 'drums'])
    ctx.currentTime += 0.26
    r.band.update(['piano', 'drums'])
    const piano = ctx.sources[0]!.buffer
    const keys = ctx.sources.filter((s) => s.buffer === piano)
    const kit = ctx.sources.filter((s) => s.buffer !== piano)
    assert.ok(keys.some((s) => s.starts[0]! > ctx.currentTime))
    assert.ok(keys.some((s) => s.starts[0]! < ctx.currentTime))
    r.band.releasePlayer(0)
    assert.ok(keys.every((s) => s.stops.at(-1) === 0))
    assert.ok(kit.length && kit.every((s) => s.stops.at(-1)! > 0))
    const start = ctx.sources.length
    for (let frame = 0; frame < 60; frame++) {
      ctx.currentTime += 0.02
      if (frame % 15 === 0) r.band.conduct(1, 1, 0)
      const step = r.band.update(['guitar', 'drums'])
      assert.ok(step!.notes.every((n) => n.instrument === 'drums'))
    }
    assert.ok(ctx.sources.length > start)
    assert.ok(ctx.sources.slice(start).every((s) => s.buffer === kit[0]!.buffer))
    r.band.conduct(0, 1, 0)
    for (let frame = 0; frame < 30; frame++) {
      ctx.currentTime += 0.02
      r.band.update(['guitar', 'drums'])
    }
    assert.ok(
      ctx.sources.slice(start).some((s) => s.buffer !== kit[0]!.buffer && s.buffer !== piano),
    )
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('单人换乐器后不沿用上一次动作，下一次动作从新乐器第一拍开始', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.conduct(0, 1, 0)
    r.band.update(['guitar'])
    r.band.releasePlayer(0)
    assert.equal(r.band.playing, false)
    assert.equal(r.band.update(['piano']), undefined)
    assert.equal(ctx.sources.length, 5)
    assert.ok(ctx.sources.every((s) => s.stops.at(-1) === 0))
    r.band.conduct(0, 0.2, 0)
    r.band.update(['piano'])
    assert.equal(ctx.sources.length, 6)
    assert.notEqual(ctx.sources[0]!.buffer, ctx.sources.at(-1)!.buffer)
  } finally {
    r.band.stop()
    r.restore()
  }
})

test('吉他逐弦排程，再扫只收住本人的同一根弦，换乐器撤销尚未起音的弦', async () => {
  const r = rig()
  try {
    await r.band.wake()
    const ctx = r.contexts[0]!
    r.band.conduct(0, 1, -1)
    r.band.conduct(1, 1, 1)
    r.band.update(['guitar', 'guitar'])
    const left = ctx.sources.slice(0, 5)
    const right = ctx.sources.slice(5)
    assert.equal(right.length, 5)
    assert.deepEqual(
      left.map((s) => s.offset),
      right.map((s) => s.offset).reverse(),
    )
    assert.ok(left.slice(1).every((s, i) => s.starts[0]! > left[i]!.starts[0]!))
    ctx.currentTime += 0.16
    r.band.conduct(0, 0.1, 1)
    r.band.update(['guitar', 'guitar'])
    assert.equal(ctx.sources.length, 12)
    assert.ok(right.every((s) => s.stops.length === 1))
    assert.ok(left.slice(0, 3).every((s) => s.stops.length === 1))
    for (const [i, string] of left.slice(-2).reverse().entries()) {
      assert.equal(string.stops.length, 2)
      assert.ok(Math.abs(string.stops[1]! - ctx.sources[10 + i]!.starts[0]! - 0.012) < 1e-6)
    }
    r.band.releasePlayer(0)
    assert.ok(ctx.sources.slice(10).every((s) => s.stops.at(-1) === 0))
    assert.ok(right.every((s) => s.stops.length === 1))
  } finally {
    r.band.stop()
    r.restore()
  }
})
