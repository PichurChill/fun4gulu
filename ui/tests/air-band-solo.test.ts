import test from 'node:test'
import assert from 'node:assert/strict'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { INSTRUMENTS, type InstrumentId } from '../src/games/air-piano/band.ts'
import type { Body } from '../src/games/air-piano/body.ts'
import { LiveComposer } from '../src/games/air-piano/music.ts'
import { handFixture } from './air-hand-fixture.ts'

function singleArm(x: number, y: number, aspect: number, shift = 0): Body {
  return {
    center: { x: 0.5 + shift, y: 0.35 },
    width: 0.36,
    aspect,
    arms: [{ side: 'Right', wrist: { x, y }, position: { x: 0.1, y: 0.5 } }],
  }
}

function play(id: InstrumentId, d: number, side: 'Left' | 'Right', shift = 0) {
  const thumb = id === 'kalimba'
  const tap = id === 'piano' || id === 'guzheng'
  const vertical = id === 'drums' || id === 'guitar'
  const bow = id === 'erhu' || id === 'violin'
  const x = 0.5 + shift + (bow ? d * 0.09 : 0)
  const y = 0.55 + (vertical ? d * 0.067 : 0)
  const hand = handFixture(side, [thumb ? d * 0.6 : 0, tap ? d * 0.35 : 0, 0, 0, 0], x, y)
  return { ...hand, aspect: 0.65 }
}

test('七种乐器单手都能起奏，近景不需要肩膀，手腕动作不受静止前臂和肩膀出入镜限制', () => {
  for (const { id } of INSTRUMENTS)
    for (const side of ['Left', 'Right'] as const)
      for (const mode of ['hand', 'arm', 'partial']) {
        const game = new BandGestures()
        const composer = new LiveComposer()
        const actions = []
        const notes = []
        for (let i = 0; i < 100; i++) {
          const d = i < 3 ? 0 : i === 3 ? 0.5 : 1
          const hand = play(id, d, side)
          const wrist = hand.points[0]!
          const body = singleArm(wrist.x, wrist.y, hand.aspect)
          body.arms[0]!.side = side
          const bodies = mode === 'hand' || (mode === 'partial' && i % 2 === 0) ? [] : [body]
          const frame = game.update([hand], i * 40, [id], false, bodies)
          for (const move of frame.moves) {
            actions.push(i)
            composer.conduct(0, i * 0.04, move.velocity, move.contour, move.pulse, move.bodyPeriod)
          }
          while (composer.next <= i * 0.04) notes.push(...composer.advance([id]).notes)
        }
        const label = [id, side, mode].join(' ')
        assert.equal(actions.length, 1, label)
        assert.ok(notes.length > 0 && notes.every((n) => n.instrument === id), label)
        assert.equal(composer.next, Infinity, label)
      }
})

test('七种乐器在手机轻晃、关节估计波动时保持安静，停手后不被小动作续奏', () => {
  for (const { id } of INSTRUMENTS)
    for (const withBody of [false, true]) {
      const game = new BandGestures()
      const moves = []
      for (let i = 0; i < 280; i++) {
        const d = i < 120 ? 0 : i === 120 ? 0.5 : 1
        const shift = Math.sin(i * 0.48) * 0.012
        const hand = play(id, d, 'Right', shift)
        const wrist = hand.points[0]!
        // A small coherent drift of the estimated finger depth changes fingertip pitch.
        const points = hand.points.map((point, index) => ({
          ...point,
          z: point.z + (index === 0 ? 0 : ((index - 1) % 4) * 0.004 * Math.sin(i * 0.55)),
        }))
        const body = singleArm(wrist.x, wrist.y, hand.aspect, shift)
        body.arms[0]!.position.x += 0.085 * Math.sin(i * 0.43)
        const result = game.update(
          [{ ...hand, points }],
          i * 40,
          [id],
          false,
          withBody ? [body] : [],
        )
        if (result.moves.length) moves.push(i)
      }
      assert.ok(
        moves.length === 1 && moves[0]! >= 120 && moves[0]! <= 124,
        id + ' ' + withBody + ' ' + moves.slice(0, 8),
      )
    }
})

test('单手拉弓能换向，手持手机带来的整体平移不产生弓击', () => {
  for (const id of ['erhu', 'violin'] as const) {
    const game = new BandGestures()
    const pulses = []
    for (let i = 0; i < 80; i++) {
      const shift = 0.07 * Math.sin(i / 3)
      const d = i < 20 ? 0 : i < 25 ? (i - 20) / 5 : i < 35 ? 1 : i < 40 ? (40 - i) / 5 : 0
      const hand = play(id, d, 'Right', shift)
      const wrist = hand.points[0]!
      const result = game.update([hand], i * 40, [id], false, [
        singleArm(wrist.x, wrist.y, hand.aspect, shift),
      ])
      for (const move of result.moves) if (move.pulse) pulses.push(Math.sign(move.contour))
    }
    assert.deepEqual(pulses, [1, -1])
  }
})

test('七种乐器在静止后任意一帧起奏都保留第一下动作，完全退出画面后不继承旧动作', () => {
  for (const { id } of INSTRUMENTS)
    for (const start of [15, 16, 17, 18, 19, 70]) {
      const game = new BandGestures()
      const moves = []
      for (let i = 0; i < start + 12; i++) {
        const d = i < start ? 0 : i === start ? 0.5 : 1
        const hands = i === start + 5 ? [] : [play(id, d, 'Left')]
        moves.push(...game.update(hands, i * 40, [id], false).moves)
      }
      assert.equal(moves.length, 1, id + ' ' + start)
    }
})

test('钢琴、古筝和卡林巴在真实尺寸坐标中不会把轻微弯指或按住当作持续拨奏', () => {
  for (const id of ['piano', 'guzheng', 'kalimba'] as const) {
    const game = new BandGestures()
    const hits = []
    for (let i = 0; i < 180; i++) {
      const amount = i >= 90 && i < 140 ? 1 : 0.21 * Math.sin(i / 2)
      const hand = play(id, amount, 'Left')
      const world = hand.points.map((p) => ({ x: p.x * hand.aspect, y: p.y, z: p.z * hand.aspect }))
      const result = game.update([{ ...hand, world }], i * 40, [id], false)
      if (result.moves.length) hits.push(i)
    }
    assert.deepEqual(hits, [91], id)
  }
})

test('架子鼓单手只在下击起奏，抬手和持棒静止不续奏', () => {
  const game = new BandGestures()
  const actions = []
  const trace = [1, 1, 0.5, 0, 0, 0.5, 1, 1, 0.5, 0, 0, 0.5, 1, 1, 1]
  for (const [i, d] of trace.entries()) {
    const { moves } = game.update([play('drums', d, 'Left')], i * 40, ['drums'], false)
    if (moves.length) actions.push(i)
  }
  assert.equal(actions.length, 2)
  assert.ok(actions[0]! >= 5 && actions[0]! <= 6)
  assert.ok(actions[1]! >= 11 && actions[1]! <= 12)
})
