import assert from 'node:assert/strict'
import test from 'node:test'
import { GuitarSweep, BandGestures, assignPlayers } from '../src/games/air-piano/band-gesture.ts'

function sweep(ys: number[]) {
  const guitar = new GuitarSweep()
  return ys.flatMap((y, i) => {
    const hit = guitar.update({ x: 0.5, y, time: i * 50 })
    return hit ? [hit] : []
  })
}
test('吉他下扫和上扫分别触发一组和弦，保持不连发', () => {
  const hits = sweep([
    0.25, 0.25, 0.35, 0.5, 0.66, 0.74, 0.85, 0.85, 0.85, 0.7, 0.55, 0.4, 0.3, 0.25, 0.25,
  ])
  assert.deepEqual(
    hits.map((hit) => hit.direction),
    [1, -1],
  )
  assert.ok(hits.every((hit) => hit.key === 2 && hit.velocity >= 0.25 && hit.velocity <= 1))
})
test('从弦中间出现或抖动不会扫弦，掉帧后重建起手', () => {
  assert.equal(sweep([0.5, 0.53, 0.6, 0.62, 0.65, 0.66]).length, 0)
  assert.equal(sweep([0.25, 0.25, 0.27, 0.25, 0.3, 0.25]).length, 0)
  const guitar = new GuitarSweep()
  guitar.update({ x: 0.2, y: 0.25, time: 0 })
  assert.equal(guitar.update({ x: 0.2, y: 0.7, time: 500 }), null)
  assert.equal(guitar.update({ x: 0.2, y: 0.7, time: 550 }), null)
})
test('双人按镜头位置分配，不依赖左右手标签；中线保持安静', () => {
  const hands = [
    { id: 'Right-0', x: 0.23, y: 0.4 },
    { id: 'Right-1', x: 0.77, y: 0.4 },
  ]
  const mapped = assignPlayers(hands, true)
  assert.deepEqual(
    mapped.map((hand) => hand.player),
    [0, 1],
  )
  assert.ok(mapped.every((hand) => Math.abs(hand.x - 0.5) < 1e-8))
  assert.equal(
    assignPlayers(
      [
        { id: 'a', x: 0.49, y: 0.7 },
        { id: 'b', x: 0.51, y: 0.7 },
      ],
      true,
    ).length,
    0,
  )
  assert.equal(
    assignPlayers(
      [
        { id: 'a', x: 0.2, y: 0.4 },
        { id: 'b', x: 0.25, y: 0.4 },
      ],
      true,
    ).length,
    1,
  )
})
test('两个玩家同拍能各弹一次，不会错配到同一人', () => {
  const gestures = new BandGestures()
  const hits = [0.35, 0.35, 0.35, 0.55, 0.72, 0.8, 0.8, 0.8].flatMap(
    (y, i) =>
      gestures.update(
        [
          { id: 'same', x: 0.23, y },
          { id: 'same', x: 0.77, y },
        ],
        i * 50,
        ['piano', 'drums'],
        true,
      ).strikes,
  )
  assert.deepEqual(
    hits.map((hit) => [hit.player, hit.key]),
    [
      [0, 2],
      [1, 2],
    ],
  )
})
test('丢手、越过中线和换乐器后都需要重新起手', () => {
  const gestures = new BandGestures()
  gestures.update([{ id: 'a', x: 0.23, y: 0.35 }], 0, ['piano', 'drums'], true)
  gestures.update([{ id: 'a', x: 0.23, y: 0.35 }], 50, ['piano', 'drums'], true)
  gestures.update([{ id: 'a', x: 0.5, y: 0.5 }], 100, ['piano', 'drums'], true)
  assert.equal(
    gestures.update([{ id: 'a', x: 0.23, y: 0.8 }], 150, ['piano', 'drums'], true).strikes.length,
    0,
  )
  assert.equal(
    gestures.update([{ id: 'a', x: 0.23, y: 0.8 }], 200, ['guitar', 'drums'], true).strikes.length,
    0,
  )
  gestures.reset()
  assert.equal(
    gestures.update([{ id: 'a', x: 0.23, y: 0.8 }], 250, ['piano', 'drums'], true).strikes.length,
    0,
  )
})
test('合奏左右各自选乐器：钢琴点击与吉他扫弦独立', () => {
  const gestures = new BandGestures()
  const hits = [0.25, 0.25, 0.3, 0.5, 0.68, 0.72, 0.85, 0.85].flatMap(
    (y, i) =>
      gestures.update(
        [
          { id: 'left', x: 0.23, y },
          { id: 'right', x: 0.77, y },
        ],
        i * 50,
        ['piano', 'guitar'],
        true,
      ).strikes,
  )
  assert.deepEqual(hits.map((hit) => hit.player).sort(), [0, 1])
})
