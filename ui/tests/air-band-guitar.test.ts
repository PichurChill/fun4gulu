import assert from 'node:assert/strict'
import test from 'node:test'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { LiveComposer, type Note } from '../src/games/air-piano/music.ts'
import { selectRecording } from '../src/games/air-piano/recordings.ts'
import { handFixture } from './air-hand-fixture.ts'

function sweep(force: number, direction: number) {
  const song = new LiveComposer()
  song.conduct(0, 0, force, direction)
  return song.advance(['guitar']).notes
}

test('C 和弦下扫从五弦到一弦，上扫反向，轻扫只触及两三根弦', () => {
  const down = sweep(1, -1)
  const up = sweep(1, 1)
  assert.deepEqual(
    down.map((n) => n.pitch),
    [48, 52, 55, 60, 64],
  )
  assert.deepEqual(
    up.map((n) => n.pitch),
    [64, 60, 55, 52, 48],
  )
  assert.deepEqual(
    down.map((n) => n.strum!.string),
    [5, 4, 3, 2, 1],
  )
  assert.deepEqual(
    up.map((n) => n.strum!.string),
    [1, 2, 3, 4, 5],
  )
  const light = sweep(0.1, 1)
  assert.deepEqual(
    light.map((n) => n.pitch),
    [64, 60],
  )
  assert.deepEqual(
    sweep(0.3, -1).map((n) => n.pitch),
    [55, 60, 64],
  )
  assert.ok(light[1]!.strum!.delay > up[1]!.strum!.delay)
  assert.ok(light[0]!.gain < up[0]!.gain)
  assert.ok(up[0]!.gain < down[0]!.gain)
})

test('单手上下连续扫动每个方向只起奏一次，停手后只有余音', () => {
  const game = new BandGestures()
  const song = new LiveComposer()
  const attacks: Note[][] = []
  const trace = [0, 0, 0.024, 0.06, 0.1, 0.14, 0.18, 0.2, 0.16, 0.12, 0.08, 0.04, 0, 0, 0]
  for (let i = 0; i < 100; i++) {
    const t = i * 40
    const { moves } = game.update(
      [handFixture('Right', undefined, 0.5, 0.35 + (trace[i] ?? 0))],
      t,
      ['guitar'],
      false,
    )
    for (const m of moves)
      song.conduct(m.player, t / 1000, m.velocity, m.contour, m.pulse, m.bodyPeriod)
    while (song.next <= t / 1000) {
      const step = song.advance(['guitar'])
      if (step.notes.length) attacks.push(step.notes)
    }
  }
  assert.equal(attacks.length, 2)
  assert.ok(attacks[0]![0]!.pitch < attacks[0]!.at(-1)!.pitch)
  assert.ok(attacks[1]![0]!.pitch > attacks[1]!.at(-1)!.pitch)
  assert.equal(song.next, Infinity)
})

test('同一拍内快速换向保留两次扫弦，延时递增且不越过下一格', () => {
  const song = new LiveComposer()
  song.conduct(0, 0, 1, -1)
  song.conduct(0, 0.06, 1, 1)
  const step = song.advance(['guitar'])
  assert.deepEqual(
    step.notes.map((n) => n.strum!.string),
    [5, 4, 3, 2, 1, 1, 2, 3, 4, 5],
  )
  const delays = step.notes.map((n) => n.strum!.delay)
  assert.equal(delays[0], 0)
  assert.ok(delays.slice(1).every((t, i) => t > delays[i]!))
  assert.ok(delays.at(-1)! < song.next - step.at)
  song.conduct(0, 0.1, 1, -1, false)
  assert.deepEqual(song.advance(['guitar']).notes, [])
})

test('双吉他共享和弦走向，按各自力度和方向弹奏，每根弦都有对应的实录音高', () => {
  const song = new LiveComposer()
  const chords = new Map<string, number[]>()
  for (let i = 0; i < 16 * 16; i++) {
    const t = i === 0 ? 0 : song.next - 0.04
    if (i % 4 === 0) {
      song.conduct(0, t, 1, -1)
      song.conduct(1, t, 0.1, 1)
    }
    const step = song.advance(['guitar', 'guitar'])
    if (i % 4 !== 0) {
      assert.deepEqual(step.notes, [])
      continue
    }
    const a = step.notes.filter((n) => n.player === 0)
    const b = step.notes.filter((n) => n.player === 1)
    assert.equal(b.length, 2)
    assert.ok(step.notes.every((n) => n.strum!.chord === a[0]!.strum!.chord))
    assert.ok(step.notes.every((n) => selectRecording(n, []).rate === 1))
    assert.deepEqual(
      b.map((n) => n.pitch),
      a
        .slice(-2)
        .reverse()
        .map((n) => n.pitch),
    )
    chords.set(
      a[0]!.strum!.chord,
      a.map((n) => n.pitch),
    )
  }
  assert.deepEqual(Object.fromEntries(chords), {
    C: [48, 52, 55, 60, 64],
    Am: [45, 52, 57, 60, 64],
    F: [41, 48, 53, 57, 60, 65],
    G: [43, 47, 50, 55, 59, 67],
    Em: [40, 47, 52, 55, 59, 64],
    Dm: [50, 57, 62, 65],
  })
})
