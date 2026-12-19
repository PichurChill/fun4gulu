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
