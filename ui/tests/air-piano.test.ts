import assert from 'node:assert/strict'
import test from 'node:test'
import { PianoFingers, pianoFingerKey } from '../src/games/air-piano/piano-fingers.ts'
import { LiveComposer, type Step } from '../src/games/air-piano/music.ts'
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

function score(intervals: number[], force: number, direction: number, duet = false) {
  const composer = new LiveComposer()
  const steps: Step[] = []
  let next = 0
  let i = 0
  do {
    while ((i === 0 || next <= composer.next) && next < 28) {
      composer.conduct(0, next, force, direction)
      if (duet) composer.conduct(1, next + 0.001, force, direction)
      next += intervals[i++ % intervals.length]!
    }
    steps.push(composer.advance(duet ? ['piano', 'violin'] : ['piano']))
  } while (Number.isFinite(composer.next))
  return steps
}

test('任意密集输入只改变编曲，音符按同一十六分音符时钟前进，旋律级进且有终止式', () => {
  const steps = score([0.021, 0.11, 0.49, 0.03, 0.83, 0.07, 0.073, 0.67], 0.82, -1)
  let last = 72
  steps.forEach((step, i) => {
    if (step.backing === 0) {
      assert.equal(i, steps.length - 1)
      assert.deepEqual(step.notes, [])
      return
    }
    assert.ok(step.bpm >= (step.backing < 1 ? 49 : 76) && step.bpm <= 138)
    if (i) {
      const prior = steps[i - 1]!
      if (prior.backing === 1 && step.backing === 1) assert.ok(Math.abs(prior.bpm - step.bpm) <= 3)
      assert.ok(Math.abs(step.at - prior.at - 15 / prior.bpm) < 1e-8)
    }
    assert.ok(step.notes.filter((n) => n.player === 0).length <= 1)
    for (const n of step.notes) {
      assert.ok(Number.isInteger(n.pitch) && n.gain > 0 && n.duration > 0)
      if (n.player === 0) {
        assert.ok(Math.abs(n.pitch - last) <= 7)
        last = n.pitch
      }
    }
  })
  const fade = steps.filter((s) => s.section === '渐弱')
  assert.ok(fade.length >= 3)
  assert.equal(
    fade.flatMap((s) => s.notes.filter((n) => n.instrument === 'bass')).at(-1)!.pitch,
    36,
  )
  assert.ok(steps.at(-1)!.at < 30.8)
})

test('独立改变速度、力度和方向都会改变听到的音符', () => {
  const slow = score([0.83], 0.5, 0)
  const fast = score([0.33], 0.5, 0)
  assert.ok(slow[56]!.bpm < fast[56]!.bpm)
  const soft = score([0.6], 0.1, 0)
  const strong = score([0.6], 1, 0)
  assert.ok(
    soft[0]!.notes.find((n) => n.player === 0)!.gain <
      strong[0]!.notes.find((n) => n.player === 0)!.gain,
  )
  assert.ok(strong.some((s) => s.section === '副歌'))
  assert.ok(soft.every((s) => s.section !== '副歌'))
  const line = (direction: number) =>
    score([0.5], 0.6, direction).flatMap((s) =>
      s.notes.filter((n) => n.player === 0).map((n) => n.pitch),
    )
  assert.notDeepEqual(line(1), line(-1))
})

test('两人同步不会让速度翻倍，主旋律和回应共用一条低音线', () => {
  const solo = score([0.55], 0.64, 0)
  const duet = score([0.55], 0.64, 0, true)
  assert.deepEqual(
    duet.filter((s) => s.backing === 1).map((s) => s.bpm),
    solo.filter((s) => s.backing === 1).map((s) => s.bpm),
  )
  assert.deepEqual(
    duet.flatMap((s) => s.notes.filter((n) => n.instrument === 'bass').map((n) => n.pitch)),
    solo.flatMap((s) => s.notes.filter((n) => n.instrument === 'bass').map((n) => n.pitch)),
  )
  assert.ok(Math.abs(duet.at(-1)!.at - solo.at(-1)!.at) < 0.01)
  assert.ok(duet.some((s) => s.notes.some((n) => n.player === 1 && n.instrument === 'violin')))
})

test('单次挥手后自然减速、渐弱并彻底停下，不会继续循环', () => {
  const composer = new LiveComposer()
  composer.conduct(0, 0, 0.75, 1)
  const steps: Step[] = []
  while (Number.isFinite(composer.next) && steps.length < 40)
    steps.push(composer.advance(['drums']))
  assert.ok(steps[0]!.notes.some((n) => n.instrument === 'piano'))
  const fade = steps.filter((s) => s.section === '渐弱')
  assert.ok(fade.length >= 3 && fade[0]!.at < 1)
  assert.ok(
    fade.every((s, i) => !i || (s.backing < fade[i - 1]!.backing && s.bpm <= fade[i - 1]!.bpm)),
  )
  assert.ok(fade.every((s) => s.notes.every((n) => n.instrument !== 'drums')))
  const cadence = fade.flatMap((s) => s.notes.filter((n) => n.instrument === 'viola'))
  assert.equal(cadence.at(-1)!.pitch, 72)
  assert.equal(steps.at(-1)!.backing, 0)
  assert.ok(steps.at(-1)!.at < 2.5)
  assert.equal(composer.next, Infinity)
  composer.conduct(0, 10, 0.3, 0)
  assert.equal(composer.advance(['violin']).beat, 1)
})

test('渐弱中再次挥手会沿已有节拍继续，不叠加另一首曲子', () => {
  const composer = new LiveComposer()
  composer.conduct(0, 0, 0.7, 0)
  while (composer.next < 1.26) composer.advance(['piano'])
  const next = composer.next
  composer.conduct(0, 1.26, 0.7, 0)
  const resumed = composer.advance(['piano'])
  assert.equal(resumed.at, next)
  assert.equal(resumed.backing, 1)
  assert.notEqual(resumed.section, '渐弱')
})

test('停下的乐器独立淡出，自动伴奏不能接着代奏，另一人保持原速', () => {
  for (const instrument of ['drums', 'piano', 'guitar', 'violin'] as const) {
    const song = new LiveComposer()
    const instruments = [instrument, instrument === 'piano' ? 'drums' : 'kalimba'] as const
    const steps: Step[] = []
    song.conduct(0, 0, 1, 1)
    for (let i = 0; i < 10; i++) {
      song.conduct(1, i * 0.6, 0.6, 1)
      while (song.next < (i + 1) * 0.6) steps.push(song.advance(instruments))
    }
    assert.ok(steps.some((s) => s.levels[0]! < 1 && s.levels[0]! > 0))
    assert.ok(steps.every((s) => s.bpm === 100 && s.backing === 1))
    const alone = steps.filter((s) => s.at >= 2)
    assert.ok(
      alone.every(
        (s) =>
          s.levels[0] === 0 && s.notes.every((n) => n.instrument !== instrument && n.player !== 0),
      ),
    )
    assert.ok(alone.some((s) => s.notes.some((n) => n.player === 1)))
  }
})

test('左右两人速度分别估计，慢的一人停下后另一人接过旋律，不重开或停拍', () => {
  const song = new LiveComposer()
  const steps: Step[] = []
  for (let frame = 0; frame < 300; frame++) {
    const at = frame * 0.05
    if (frame % 16 === 0 && at < 8) song.conduct(0, at, 0.25, -1)
    if (frame % 5 === 0 && at >= 2) song.conduct(1, at, 0.9, 1)
    while (song.next <= at) steps.push(song.advance(['violin', 'kalimba']))
  }
  const together = steps.filter((s) => s.at > 5 && s.at < 8)
  assert.ok(together.some((s) => s.notes.some((n) => n.player === 1)))
  assert.ok(together.some((s) => s.notes.some((n) => n.player === 0)))
  assert.equal(together.at(-1)!.bpm, 107)
  const alone = steps.filter((s) => s.at > 10)
  assert.ok(alone.every((s) => s.notes.every((n) => n.player !== 0)))
  assert.ok(alone.some((s) => s.notes.some((n) => n.instrument === 'kalimba' && n.pitch >= 72)))
  assert.ok(alone.at(-1)!.bpm > 125)
  assert.ok(steps.every((s) => s.section !== '渐弱'))
})

test('慢弓按已有节奏保留换向空隙，快弓更早渐弱，低音和和弦负责最后的解决', () => {
  function pause(interval: number) {
    const song = new LiveComposer()
    const steps: Step[] = []
    const last = interval * 5
    for (let i = 0; i <= 5; i++) {
      song.conduct(0, i * interval, 0.72, i % 2 ? 1 : -1)
      while (song.next < (i + 1) * interval) steps.push(song.advance(['erhu']))
    }
    while (Number.isFinite(song.next)) steps.push(song.advance(['erhu']))
    const tail = steps.filter((s) => s.at > last)
    assert.ok(tail.filter((s) => s.at <= last + interval).every((s) => s.backing === 1))
    assert.ok(
      tail
        .filter((s) => s.at > last + interval + 0.62)
        .every((s) => s.notes.every((n) => n.player === null)),
    )
    return tail.find((s) => s.levels[0]! < 1)!.at - last
  }
  assert.ok(pause(1.15) - pause(0.32) > 0.55)
})

test('七种乐器按各自余韵退出，同伴可以持续演奏，已停止的鼓和拨弦不会补发', () => {
  const decay = new Set<number>()
  for (const id of ['drums', 'guitar', 'piano', 'guzheng', 'kalimba', 'erhu', 'violin'] as const) {
    const song = new LiveComposer()
    const steps: Step[] = []
    song.conduct(0, 0, 1, 1)
    for (let i = 0; i < 8; i++) {
      song.conduct(1, i * 0.5, 0.8, -1)
      while (song.next < (i + 1) * 0.5) steps.push(song.advance([id, 'piano']))
    }
    const after = steps.filter((s) => s.at > 0.62)
    if (['drums', 'guitar', 'guzheng', 'kalimba'].includes(id))
      assert.ok(after.every((s) => s.notes.every((n) => n.player !== 0)))
    const mid = after.find((s) => s.at > 1.05)!
    assert.ok(mid.levels[0]! > 0 && mid.levels[0]! < 1)
    decay.add(mid.levels[0]!)
    assert.ok(after.every((s) => s.backing === 1))
    assert.ok(after.filter((s) => s.at > 2.1).every((s) => s.levels[0] === 0))
  }
  assert.equal(decay.size, 7)
})
