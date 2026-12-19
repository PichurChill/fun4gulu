import assert from 'node:assert/strict'
import test from 'node:test'
import { PointerStrum, BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { handFixture } from './air-hand-fixture.ts'

function sweep(ys: number[]) {
  const guitar = new PointerStrum()
  return ys.flatMap((y, i) => {
    const hit = guitar.update({ x: 0.5, y, time: i * 50 })
    return hit ? [hit] : []
  })
}
const curl = [0, 0.33, 0, 0, 0]

test('保留触屏、鼠标向上和向下扫弦备用玩法', () => {
  const hits = sweep([
    0.25, 0.25, 0.35, 0.5, 0.66, 0.74, 0.85, 0.85, 0.85, 0.7, 0.55, 0.4, 0.3, 0.25, 0.25,
  ])
  assert.deepEqual(
    hits.map((hit) => hit.direction),
    [1, -1],
  )
  assert.ok(hits.every((hit) => hit.key === 2 && hit.velocity >= 0.25 && hit.velocity <= 1))
  assert.equal(sweep([0.5, 0.53, 0.6, 0.62, 0.65, 0.66]).length, 0)
})

test('同一只手在任意位置做相同动作，声部与音高不变', () => {
  for (const [x, y] of [
    [0.15, 0.27],
    [0.51, 0.85],
    [0.85, 0.49],
  ] as const) {
    const game = new BandGestures()
    game.update([handFixture('Right', undefined, x, y)], 0, ['piano'], false)
    game.update([handFixture('Right', undefined, x, y)], 46, ['piano'], false)
    game.update([handFixture('Right', curl, x, y)], 92, ['piano'], false)
    const { strikes } = game.update([handFixture('Right', curl, x, y)], 138, ['piano'], false)
    assert.deepEqual(
      strikes.map(({ player, key, finger }) => ({ player, key, finger })),
      [{ player: 0, key: 1, finger: 1 }],
    )
  }
})

test('MediaPipe交换左右手结果顺序时仍能同时弹奏不同音高', () => {
  const game = new BandGestures()
  const initial = [handFixture('Left', undefined, 0.35), handFixture('Right', undefined, 0.65)]
  const first = game.update(initial, 0, ['piano'], false).cues
  const opposite = game.update(initial.toReversed(), 46, ['piano'], false).cues
  assert.deepEqual(
    opposite.map((cue) => cue.id),
    first.map((cue) => cue.id).reverse(),
  )
  game.update(
    initial.map((hand) => handFixture(hand.handedness, curl, hand.points[0]!.x)),
    92,
    ['piano'],
    false,
  )
  const result = game.update(
    [handFixture('Right', curl, 0.65), handFixture('Left', curl, 0.35)],
    138,
    ['piano'],
    false,
  )
  assert.deepEqual(result.strikes.map((hit) => hit.key).sort(), [1, 8])
})

test('双人模式镜头左右各一只手，不以左右手标签区分两个人', () => {
  const game = new BandGestures()
  const get = (time: number, curled = false) =>
    game.update(
      [
        handFixture('Right', curled ? curl : undefined, 0.32),
        handFixture('Right', curled ? curl : undefined, 0.63),
      ],
      time,
      ['piano', 'piano'],
      true,
    )
  assert.deepEqual(
    get(0).cues.map((cue) => cue.player),
    [0, 1],
  )
  get(46)
  get(92, true)
  assert.deepEqual(
    get(138, true).strikes.map((hit) => [hit.player, hit.key]),
    [
      [0, 6],
      [1, 1],
    ],
  )
  assert.equal(
    game.update([handFixture('Right', curl, 0.5)], 184, ['piano', 'piano'], true).cues.length,
    0,
  )
})

test('退出视野与相机停帧都不会带回旧动作', () => {
  const game = new BandGestures()
  game.update([handFixture('Right')], 0, ['piano'], false)
  game.update([handFixture('Right')], 46, ['piano'], false)
  const pending = game.update([handFixture('Right', curl)], 92, ['piano'], false)
  assert.equal(pending.strikes.length, 0)
  game.update([], 138, ['piano'], false)
  assert.equal(game.update([handFixture('Right', curl)], 184, ['piano'], false).strikes.length, 0)
  assert.equal(game.update([handFixture('Right', curl)], 500, ['piano'], false).strikes.length, 0)
})

test('同一玩家左右手共享鼓组，抬手无声并可同时敲左右上镲', () => {
  const game = new BandGestures()
  const frame = (time: number, left: number, right: number, y: number) =>
    game.update(
      [handFixture('Left', undefined, left, y), handFixture('Right', undefined, right, y)],
      time,
      ['drums'],
      false,
    )
  assert.equal(frame(0, 0.45, 0.55, 0.55).strikes.length, 0)
  assert.equal(frame(35, 0.42, 0.58, 0.48).strikes.length, 0)
  assert.equal(frame(70, 0.42, 0.58, 0.46).strikes.length, 0)
  const hits = frame(100, 0.42, 0.58, 0.493).strikes
  assert.deepEqual(
    hits.map(({ key, player }) => [key, player]),
    [
      [2, 0],
      [5, 0],
    ],
  )
  assert.notEqual(hits[0]!.handId, hits[1]!.handId)
  assert.equal(frame(135, 0.42, 0.58, 0.46).strikes.length, 0)
})

test('双人鼓组各有坐标原点，丢跟踪恢复后鼓位不漂移', () => {
  const game = new BandGestures()
  const frame = (time: number, dx: number, y: number) =>
    game.update(
      [
        handFixture('Right', undefined, 0.25 + dx, y),
        handFixture('Right', undefined, 0.75 + dx, y),
      ],
      time,
      ['drums', 'drums'],
      true,
    )
  assert.equal(frame(0, 0, 0.57).strikes.length, 0)
  assert.equal(frame(33, -0.076, 0.47).strikes.length, 0)
  assert.equal(game.update([], 66, ['drums', 'drums'], true).strikes.length, 0)
  assert.equal(frame(99, -0.076, 0.47).strikes.length, 0)
  const hits = frame(132, -0.076, 0.506).strikes
  assert.deepEqual(
    hits.map(({ key, player }) => [key, player]),
    [
      [2, 0],
      [2, 1],
    ],
  )
})

test('双人快速吉他和鼓互不节流，30 FPS 逐帧保留快速下拍', () => {
  const game = new BandGestures()
  let guitar = 0
  let drums = 0
  for (let i = 0; i <= 60; i++) {
    const time = (i * 1000) / 30
    const y = (cycles: number) =>
      0.54 + (0.053 * (1 - Math.cos((time / 1000) * 2 * Math.PI * cycles))) / 2
    const { strikes } = game.update(
      [handFixture('Right', undefined, 0.25, y(6)), handFixture('Right', undefined, 0.75, y(7))],
      time,
      ['guitar', 'drums'],
      true,
    )
    for (const hit of strikes) {
      if (hit.player === 0) guitar++
      else {
        drums++
        assert.equal(hit.direction, 1)
      }
    }
  }
  assert.equal(guitar, 24)
  assert.equal(drums, 14)
})
