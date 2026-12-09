import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
const { UltraAudio } = createJiti(import.meta.url)('../src/games/ultraman/audio.ts')

// A recording scheduler probe: validate cast time, not frame-dependent oscillator samples.
// The actual patch is also renderable in a browser's native OfflineAudioContext.
function rig() {
  const sources = [],
    oscillators = []
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  })
  const node = () => ({
    connect(v) {
      return v
    },
    disconnect() {},
  })
  const source = () => ({
    ...node(),
    starts: [],
    stops: [],
    start(...v) {
      this.starts.push(v)
    },
    stop(v) {
      this.stops.push(v)
    },
  })
  const ctx = {
    state: 'running',
    currentTime: 2,
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator() {
      const v = { ...source(), frequency: param() }
      oscillators.push(v)
      return v
    },
    createBufferSource() {
      const v = source()
      sources.push(v)
      return v
    },
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
  }
  const audio = new UltraAudio()
  audio.ctx = ctx
  audio.compressor = node()
  return { audio, ctx, sources, oscillators }
}
test('resume seeks original signature, and an interrupted cast releases within 50 ms', () => {
  const { audio, ctx, sources, oscillators } = rig()
  audio.buffers.set('beam-super', { duration: 2.3 })
  audio.startHeroBeam(true, 0.72, 0.56)
  assert.deepEqual(sources[0].starts, [[2, 0.56]])
  assert.ok(Math.abs(sources[0].stops[0] - 2.72) < 1e-6)
  ctx.currentTime += 0.18
  audio.stopHeroBeam()
  for (const s of [...sources, ...oscillators]) assert.ok(s.stops.at(-1) <= ctx.currentTime + 0.051)
})
test('decoding cannot play a stale cast after cancellation, late current casts seek forward', async () => {
  const { audio, ctx, sources } = rig()
  let complete
  audio.loadSample = () =>
    new Promise((resolve) => {
      complete = resolve
    })
  audio.startHeroBeam(false, 0.9)
  audio.stopHeroBeam()
  complete({ duration: 2 })
  await Promise.resolve()
  assert.equal(sources.length, 0)
  audio.startHeroBeam(false, 0.9)
  ctx.currentTime += 0.4
  complete({ duration: 2 })
  await Promise.resolve()
  assert.ok(Math.abs(sources[0].starts[0][1] - 0.4) < 1e-6)
  assert.ok(Math.abs(sources[0].stops[0] - 2.9) < 1e-6)
})
test('contact sparks are throttled; muted rays allocate no new sources', () => {
  const { audio, ctx, oscillators } = rig()
  audio.playHeroBeamContact(true)
  const count = oscillators.length
  assert.ok(count > 0)
  ctx.currentTime += 0.03
  audio.playHeroBeamContact(true)
  assert.equal(oscillators.length, count)
  ctx.currentTime += 0.2
  audio.playHeroBeamContact(true)
  assert.equal(oscillators.length, 2 * count)
  audio.muted = true
  audio.playHeroBeamPrime(true)
  audio.startHeroBeam(true, 0.8)
  audio.playHeroBeamContact(true)
  assert.equal(oscillators.length, 2 * count)
})
