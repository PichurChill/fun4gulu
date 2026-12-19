import assert from 'node:assert/strict'
import test from 'node:test'
import { PianoFingers, pianoFingerKey } from '../src/games/air-piano/piano-fingers.ts'
import { LiveComposer, PIANO_KEYS, HARMONIES, pianoMidi } from '../src/games/air-piano/music.ts'
import { handFixture } from './air-hand-fixture.ts'

const curls = (finger: number, amount: number) =>
  Array.from({ length: 5 }, (_, i) => (i === finger ? amount : 0))

function trace(
  finger: number,
  values: readonly number[],
  options: Parameters<typeof handFixture> = ['Right'],
) {
  const tracker = new PianoFingers()
  const [hand, , x, y, zoom, roll, tilt] = options
  return values.flatMap((amount, frame) =>
    tracker.update(handFixture(hand, curls(finger, amount), x, y, zoom, roll, tilt), frame * 46),
  )
}

test('两只手的十根手指各对应不同音，五指可独立触发', () => {
  const keys: number[] = []
  for (const hand of ['Left', 'Right'] as const) {
    for (let finger = 0; finger < 5; finger++) {
      const hits = trace(finger, [0, 0, 0.08, 0.22, 0.32, 0.32, 0.32], [hand])
      assert.deepEqual(
        hits.map((hit) => hit.finger),
        [finger],
      )
      keys.push(pianoFingerKey(finger, hand, hand === 'Left'))
    }
  }
  assert.deepEqual(keys, [9, 8, 7, 6, 5, 0, 1, 2, 3, 4])
})

test('位置、大小和朝向不决定琴音，手指动作才决定', () => {
  const cue = [0, 0, 0.09, 0.25, 0.33, 0.33]
  const center = trace(2, cue)
  assert.equal(center.length, 1)
  for (const transform of [
    ['Right', undefined, 0.17, 0.33, 0.7, -0.38, 0.22],
    ['Right', undefined, 0.78, 0.81, 1.2, 0.52, -0.45],
  ] as Parameters<typeof handFixture>[]) {
    const moved = trace(2, cue, transform)
    assert.equal(moved[0]?.finger, center[0]?.finger)
    assert.ok(Math.abs(moved[0]!.velocity - center[0]!.velocity) < 1e-6)
  }
})

test('整手逐帧快速平移、旋转和缩放都不触发琴音', () => {
  const tracker = new PianoFingers()
  for (let i = 0; i < 35; i++) {
    const hand = handFixture(
      'Right',
      curls(2, 0),
      0.5 + Math.sin(i) * 0.22,
      0.55 + Math.cos(i) * 0.2,
      1 + Math.sin(i) * 0.25,
      i * 0.25,
      0.5 * Math.cos(i),
    )
    assert.deepEqual(tracker.update(hand, i * 46), [])
  }
})

test('手指按住不连发，松开回弹能再按，速度改变力度', () => {
  const fast = trace(1, [0, 0, 0.31, 0.31, 0.31, 0.31, 0, 0, 0, 0.31, 0.31, 0.31])
  const soft = trace(1, [0, 0, 0.065, 0.13, 0.195, 0.26, 0.3, 0.3])
  assert.equal(fast.length, 2)
  assert.equal(soft.length, 1)
  assert.ok(fast[0]!.velocity > soft[0]!.velocity)
})

test('抖动、一个跳点、模型重见不误触，但同时独立和弦可弹', () => {
  assert.deepEqual(trace(3, [0, 0, 0.025, -0.025, 0.035, -0.03, 0.4, 0, 0, 0]), [])
  const tracker = new PianoFingers()
  assert.deepEqual(tracker.update(handFixture('Right'), 0), [])
  assert.deepEqual(tracker.update(handFixture('Right', [0.3, 0, 0.3, 0, 0.3]), 600), [])
  tracker.reset()
  tracker.update(handFixture('Right'), 0)
  tracker.update(handFixture('Right'), 46)
  tracker.update(handFixture('Right', [0.32, 0, 0.32, 0, 0.32]), 92)
  const hits = tracker.update(handFixture('Right', [0.32, 0, 0.32, 0, 0.32]), 138)
  assert.deepEqual(
    hits.map((hit) => hit.finger),
    [0, 2, 4],
  )
})

test('乐句归主和弦，忙时减伴奏不加速乐句，同时输入共用一拍', () => {
  const composer = new LiveComposer()
  assert.equal(composer.hit(0, 72).harmony.name, HARMONIES[0].name)
  assert.equal(composer.hit(20, 76).newBeat, false)
  assert.equal(composer.hit(50, 79).support.length, 0)
  const phrase = [500, 1000, 1500, 2000].map((time, i) => composer.hit(time, [76, 81, 74, 72][i]))
  assert.deepEqual(
    phrase.map((event) => event.phase),
    [2, 3, 4, 1],
  )
  assert.equal(phrase[0]!.harmony.name, HARMONIES[0].name)
  assert.notEqual(phrase[1]!.harmony.name, HARMONIES[0].name)
  assert.equal(phrase[2]!.harmony.name, HARMONIES[3].name)
  assert.equal(phrase[3]!.harmony.name, HARMONIES[0].name)
  assert.equal(composer.tempo, 120)
})

test('快速、慢速和乱节奏都产出有界的乐句，快弹不会变成连续和弦堆叠', () => {
  const check = (intervals: number[]) => {
    const composer = new LiveComposer()
    let time = 0
    let previousPulse = -Infinity
    let previousCounter = 62
    const support: number[] = []
    let plans = 0
    for (const [i, interval] of intervals.entries()) {
      const midi = pianoMidi(i % 10)
      const result = composer.hit((time += interval), midi)
      if (result.newBeat) {
        assert.ok(time - previousPulse >= 228)
        previousPulse = time
        plans++
      } else assert.equal(result.support.length, 0)
      assert.ok(result.support.length <= 2)
      for (const note of result.support) {
        assert.ok(note.delay + note.duration < 0.95)
        assert.ok(note.gain < 0.07)
        assert.ok(result.harmony.notes.some((tone) => tone % 12 === note.midi % 12))
        if (note.midi > 52) {
          assert.ok(Math.abs(note.midi - previousCounter) <= 7)
          const distance = Math.abs((note.midi % 12) - (midi % 12))
          assert.ok(distance !== 1 && distance !== 11)
          previousCounter = note.midi
        }
        support.push(note.midi)
      }
    }
    assert.ok(new Set(support).size >= 4)
    return { plans, support: support.length }
  }
  const slow = check(Array.from({ length: 48 }, () => 750))
  const fast = check(Array.from({ length: 48 }, () => 75))
  const mixed = check(
    Array.from({ length: 56 }, (_, i) => [82, 900, 130, 400, 210, 610, 75][i % 7]!),
  )
  assert.equal(slow.plans, 48)
  assert.ok(fast.plans < 16 && fast.support <= fast.plans + 2)
  assert.ok(mixed.plans > fast.plans && mixed.plans < 48)
})

test('输入的旋律参与色彩选择，停奏后从主和弦重新开句', () => {
  const expressive = (midi: number) => {
    const composer = new LiveComposer()
    composer.hit(0, midi)
    composer.hit(500, midi)
    return composer.hit(1000, midi).harmony.name
  }
  assert.notEqual(expressive(76), expressive(79))
  const composer = new LiveComposer()
  for (let i = 0; i < 6; i++) composer.hit(i * 500, 74)
  assert.equal(composer.beats, 6)
  assert.equal(composer.hit(7000, 72).harmony.name, '阳光')
  assert.equal(composer.beats, 1)
  assert.equal(composer.tempo, null)
})
test('五个琴键始终是 C 大调五声音阶', () => {
  assert.deepEqual(
    PIANO_KEYS.map((key) => key.note),
    [72, 74, 76, 79, 81],
  )
})
