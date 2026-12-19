import assert from 'node:assert/strict'
import test from 'node:test'
import { WristBow } from '../src/games/air-piano/bow-gesture.ts'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import {
  extraMidi,
  makeExtraSample,
  type ExtraInstrumentId,
} from '../src/games/air-piano/extra-instruments.ts'
import { handFixture } from './air-hand-fixture.ts'

const INDEX = [0, 0.47, 0, 0, 0]
const THUMB = [0.65, 0, 0, 0, 0]
function pluck(instrument: ExtraInstrumentId, curl: number[], x = 0.5) {
  const band = new BandGestures()
  return [false, false, true, true, true, true, false, false].flatMap(
    (playing, frame) =>
      band.update(
        [handFixture('Right', playing ? curl : undefined, x)],
        frame * 46,
        [instrument],
        false,
      ).strikes,
  )
}
test('古筝各指独立拨弦，卡林巴只用拇指；不靠屏幕位置选音', () => {
  assert.deepEqual(
    pluck('guzheng', INDEX).map((hit) => hit.key),
    [1],
  )
  assert.deepEqual(
    pluck('guzheng', INDEX, 0.76).map((hit) => hit.key),
    [1],
  )
  assert.deepEqual(pluck('kalimba', INDEX), [])
  assert.deepEqual(
    pluck('kalimba', THUMB).map((hit) => hit.key),
    [0],
  )
  assert.notEqual(extraMidi('guzheng', 1), extraMidi('kalimba', 1))
  assert.equal(extraMidi('kalimba', 0) - extraMidi('kalimba', 5), 12)
})

test('拉弓认水平位移、力度和方向；不需屏幕位置，停住不连发', () => {
  const trace = [0, 0, 0.009, 0.023, 0.04, 0.061, 0.065, 0.065, 0.065, 0.05, 0.032, 0.014, 0]
  const bow = (x0: number, y0: number, axis: 'x' | 'y') => {
    const detector = new WristBow()
    return trace.flatMap((d, i) => {
      const hand = handFixture(
        'Right',
        undefined,
        x0 + (axis === 'x' ? d : 0),
        y0 + (axis === 'y' ? d : 0),
      )
      const hit = detector.update({ ...hand, time: i * 46 })
      return hit ? [hit] : []
    })
  }
  const first = bow(0.2, 0.55, 'x')
  const second = bow(0.67, 0.28, 'x')
  assert.deepEqual(
    first.map((hit) => hit.direction),
    [1, -1],
  )
  assert.notEqual(first[0]!.key, first[1]!.key)
  assert.deepEqual(
    first.map((hit) => hit.key),
    second.map((hit) => hit.key),
  )
  assert.deepEqual(bow(0.2, 0.55, 'y'), [])
})

test('同屏合奏同时拨古筝和拉二胡，停帧及重新入镜不会误响', () => {
  const band = new BandGestures()
  const strikes = [0, 0, 0.014, 0.035, 0.05, 0.05].flatMap(
    (dx, i) =>
      band.update(
        [
          handFixture('Right', i >= 2 ? INDEX : undefined, 0.3),
          handFixture('Left', undefined, 0.64 + dx),
        ],
        i * 46,
        ['guzheng', 'erhu'],
        true,
      ).strikes,
  )
  assert.deepEqual(strikes.map((hit) => hit.player).sort(), [0, 1])
  assert.equal(band.update([], 290, ['guzheng', 'erhu'], true).strikes.length, 0)
  assert.equal(
    band.update([handFixture('Left', undefined, 0.81)], 620, ['guzheng', 'erhu'], true).strikes
      .length,
    0,
  )
})

const SAMPLE_RATE = 44100
const fakeContext = {
  sampleRate: SAMPLE_RATE,
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length)
    return { getChannelData: () => data }
  },
} as unknown as AudioContext
const rms = (data: Float32Array, from: number, to: number) => {
  const sub = data.subarray(Math.floor(from * SAMPLE_RATE), Math.floor(to * SAMPLE_RATE))
  return Math.sqrt(sub.reduce((sum, value) => sum + value ** 2, 0) / sub.length)
}
test('四种合成乐器的波形不重复；拨弦衰减，拉弓平滑维持后收尾', () => {
  const ids = ['guzheng', 'erhu', 'violin', 'kalimba'] as const
  const sounds = ids.map((id) => makeExtraSample(fakeContext, id, 67).getChannelData(0))
  assert.equal(new Set(sounds.map((data) => data.slice(4000, 4020).join(','))).size, ids.length)
  for (const [i, data] of sounds.entries()) {
    let peak = 0
    assert.ok(1 < data.length / SAMPLE_RATE && data.length / SAMPLE_RATE <= 1.36)
    for (const sample of data) {
      assert.ok(Number.isFinite(sample))
      peak = Math.max(peak, Math.abs(sample))
    }
    assert.ok(peak >= 0.8 && peak <= 0.83)
    assert.ok(Math.abs(data.at(-1)!) < 1e-7)
    if (i === 1 || i === 2) {
      assert.ok(rms(data, 0.35, 0.65) > rms(data, 0, 0.035) * 2.6)
      assert.ok(rms(data, 0.99, 1.05) < rms(data, 0.35, 0.65) * 0.26)
    } else {
      assert.ok(rms(data, 0.5, 0.65) < rms(data, 0.01, 0.15) * 0.25)
    }
  }
})
