import assert from 'node:assert/strict'
import test from 'node:test'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { BodyRhythm, readBody } from '../src/games/air-piano/body.ts'
import type { InstrumentId } from '../src/games/air-piano/band.ts'
import { LiveComposer } from '../src/games/air-piano/music.ts'
import { handFixture } from './air-hand-fixture.ts'

function pose(x = 0.5, y = 0.35, dx = 0, dy = 0) {
  const joint = (x: number, y: number) => ({ x: 1 - x, y, z: 0, visibility: 1 })
  const points = Array.from({ length: 33 }, () => ({ ...joint(0, 0), visibility: 0 }))
  points[11] = joint(x - 0.15, y)
  points[12] = joint(x + 0.15, y)
  points[14] = joint(x + 0.1 + dx, y + 0.15 + dy)
  points[16] = joint(x + dx, y + 0.2 + dy)
  return points
}
const body = (...args: Parameters<typeof pose>) => readBody(pose(...args), 1)!

test('按画幅还原肩宽和镜像腕位，遮挡肩、肘、腕时不臆测手臂', () => {
  const points = pose(0.28)
  const player = readBody(points, 0.75)!
  assert.ok(Math.abs(player.width - 0.225) < 1e-6)
  assert.equal(player.arms[0]!.wrist.x, 0.28)
  for (const i of [14, 16]) {
    points[i]!.visibility = 0.2
    assert.deepEqual(readBody(points, 1)?.arms, [])
    points[i]!.visibility = 1
  }
  points[16]!.x = -0.1
  assert.deepEqual(readBody(points, 1)?.arms, [])
  points[16]!.x = 0.72
  points[11]!.visibility = 0.2
  assert.equal(readBody(points, 1), undefined)
})

test('首个完整扫弦、下击或拉弓直接起奏，抬鼓棒、单帧跳点与静止无声', () => {
  function stroke(id: InstrumentId, dx: number, dy: number, dt = 40, trace = [0, 0.5, 1, 1, 1]) {
    const game = new BandGestures()
    return trace.flatMap(
      (d, i) => game.update([], i * dt, [id], false, [body(0.5, 0.35, dx * d, dy * d)]).moves,
    )
  }
  for (const id of ['guitar', 'drums', 'violin', 'erhu'] as const) {
    const vertical = id === 'guitar' || id === 'drums'
    const x = vertical ? 0 : 0.05,
      y = vertical ? 0.05 : 0
    const fast = stroke(id, x, y)
    assert.equal(fast.length, 1, id)
    assert.equal(fast[0]!.pulse, true)
    assert.ok(fast[0]!.velocity > stroke(id, x, y, 110)[0]!.velocity)
    assert.deepEqual(stroke(id, x, y, 40, [0, 1, 0, 0]), [])
    assert.deepEqual(stroke(id, x, y, 40, [0, 1, 1, 1]), [])
  }
  assert.deepEqual(stroke('drums', 0, -0.05), [])
  assert.equal(stroke('guitar', 0, -0.05).length, 1)
  assert.deepEqual(stroke('piano', 0, 0.05), [])
})

test('肩膀节拍能换方向、停止后失效，左右每次换重心算一拍', () => {
  const rhythm = new BodyRhythm()
  let period: number | undefined
  for (let t = 0; t <= 4000; t += 40) {
    const y = t === 0 ? 0.3 : 0.35
    const x = t < 1200 ? 0.5 : 0.5 + 0.06 * Math.sin(((t - 1200) * Math.PI) / 600)
    period = rhythm.update(body(x, y), t)
  }
  assert.ok(period && Math.abs(period - 0.6) < 0.03)
  for (let t = 4040; t <= 5600; t += 40) period = rhythm.update(body(0.55), t)
  assert.equal(period, undefined)
})

test('只有身体起伏不能起奏或续奏，演奏时由身体控制拍速，手掌和前臂不重复触发', () => {
  for (const withHand of [true, false]) {
    const game = new BandGestures()
    const composer = new LiveComposer()
    const tempos: number[] = []
    for (let t = 0; t <= 12000; t += 25) {
      const y = 0.35 + 0.04 * Math.sin((t * 2 * Math.PI) / 500)
      const dy = t >= 2000 && t < 8000 ? 0.07 * Math.sin(((t - 2000) * Math.PI) / 375) : 0
      const b = body(0.5, y, 0, dy)
      const hands = withHand ? [handFixture('Right', undefined, 0.5, y + 0.2 + dy)] : []
      const { moves, cues } = game.update(hands, t, ['guitar'], false, [b])
      assert.equal(cues.length, 1)
      assert.ok(moves.length <= 1)
      if (t < 2000 || t >= 8000) assert.deepEqual(moves, [])
      for (const m of moves) {
        assert.ok(m.bodyPeriod && Math.abs(m.bodyPeriod - 0.5) < 0.03)
        composer.conduct(m.player, t / 1000, m.velocity, m.contour, m.pulse, m.bodyPeriod)
      }
      while (composer.next <= t / 1000) {
        const step = composer.advance(['guitar'])
        if (t < 8000) tempos.push(step.bpm)
        assert.ok(step.notes.every((n) => n.instrument === 'guitar'))
        if (t > 9100) assert.deepEqual(step.notes, [])
      }
    }
    assert.equal(tempos.at(-1), 120)
    assert.equal(composer.next, Infinity)
  }
})

test('双人按肩膀归属，手跨中线仍能独立弹指，姿态顺序不影响各自拍速', () => {
  const game = new BandGestures()
  const events = []
  for (let t = 0; t <= 3200; t += 40) {
    const left = body(0.26, 0.35 + 0.05 * Math.sin((t * 2 * Math.PI) / 480), 0.35)
    const right = body(0.74, 0.35 + 0.05 * Math.sin((t * 2 * Math.PI) / 720), -0.35)
    const hands = [left, right].map((b, i) => {
      const w = b.arms[0]!.wrist
      return handFixture('Right', t >= 2800 + i * 200 ? [0, 0.47, 0, 0, 0] : undefined, w.x, w.y)
    })
    const { moves, cues } = game.update(
      hands,
      t,
      ['piano', 'guzheng'],
      true,
      t % 80 ? [left, right] : [right, left],
    )
    assert.equal(cues.length, 2)
    assert.ok(cues.every((c) => c.fingers && (c.player === 0 ? c.x > 0.5 : c.x < 0.5)))
    events.push(...moves)
  }
  assert.deepEqual(
    events.map((m) => m.player),
    [0, 1],
  )
  assert.ok(Math.abs(events[0]!.bodyPeriod! - 0.48) < 0.03)
  assert.ok(Math.abs(events[1]!.bodyPeriod! - 0.72) < 0.03)
})

test('手部、前臂、近景切换和丢帧不会拼接成跨坐标系的动作', () => {
  const game = new BandGestures()
  const hand = handFixture('Right')
  for (const t of [0, 40, 80, 120, 160, 200, 480]) {
    const { moves } = game.update(
      t === 80 ? [] : [hand],
      t,
      ['violin'],
      false,
      t === 160 ? [] : [body()],
    )
    assert.deepEqual(moves, [])
  }
  assert.throws(() => new LiveComposer().conduct(0, 0, 1, 0, true, NaN), TypeError)
})

test('准备姿势停顿后第一次下击按实际速度起奏，手指短暂遮挡不切断挥臂', () => {
  const game = new BandGestures()
  const moves = []
  const ids = new Set<number>()
  for (let t = 0; t <= 560; t += 40) {
    const dy = Math.max(0, t - 480) / 1600
    const hands = t === 520 ? [] : [handFixture('Right', undefined, 0.5, 0.55 + dy)]
    const frame = game.update(hands, t, ['drums'], false, [body(0.5, 0.35, 0, dy)])
    ids.add(frame.cues[0]!.id)
    moves.push(...frame.moves)
  }
  assert.equal(ids.size, 1)
  assert.equal(moves.length, 1)
  assert.ok(moves[0]!.velocity > 0.6)
})
