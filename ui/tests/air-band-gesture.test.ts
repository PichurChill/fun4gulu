import assert from 'node:assert/strict'
import test from 'node:test'
import { Motion } from '../src/games/air-piano/gesture.ts'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { handFixture } from './air-hand-fixture.ts'

const curl = [0, 0.33, 0, 0, 0]

test('自由滑动以转向计拍，长划不倍速，速度决定力度', () => {
  const move = new Motion()
  const y = (y: number, time: number) => move.update({ x: 0, y, time }, 100)
  assert.equal(y(0, 0), undefined)
  assert.equal(y(4, 30), undefined)
  const first = y(60, 160)!
  assert.equal(first.contour, -1)
  assert.equal(first.pulse, true)
  assert.equal(y(125, 200)!.pulse, false)
  const up = y(60, 240)!
  assert.equal(up.contour, 1)
  assert.ok(up.pulse && up.velocity > first.velocity)
  assert.equal(y(150, 800), undefined)
})

test('不做特定指法也能同时挥手，静止、抖动、重入不触发', () => {
  const game = new BandGestures()
  const frame = (t: number, d: number) =>
    game.update(
      [handFixture('Right', undefined, 0.25 + d), handFixture('Right', undefined, 0.75 - d)],
      t,
      ['piano', 'kalimba'],
      true,
    ).moves
  assert.deepEqual(frame(0, 0), [])
  for (let i = 1; i < 21; i++) assert.deepEqual(frame(i * 40, Math.sin(i) * 0.003), [])
  assert.deepEqual(frame(840, 0.04), [])
  assert.deepEqual(frame(880, 0.08), [])
  assert.deepEqual(
    frame(920, 0.02).map((m) => [m.player, m.contour]),
    [
      [0, -1],
      [1, 1],
    ],
  )
  assert.deepEqual(frame(1200, 0), [])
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

test('单向调整姿势、慢速漂移和单帧跳点都不会启动演奏，乐器检测不能绕过确认', () => {
  for (const id of ['piano', 'guitar', 'drums', 'guzheng', 'erhu', 'violin', 'kalimba'] as const) {
    const game = new BandGestures()
    const frame = (t: number, d: number) =>
      game.update([handFixture('Right', undefined, 0.35 + d, 0.4 + d)], t, [id], false).moves
    for (let i = 0; i < 50; i++) assert.deepEqual(frame(i * 45, Math.min(i, 8) * 0.02), [], id)
    for (let i = 50; i < 120; i++) assert.deepEqual(frame(i * 45, 0.16 - (i - 50) * 0.0004), [], id)
    game.reset()
    for (const [i, d] of [0, 0, 0.08, 0, 0, 0].entries()) assert.deepEqual(frame(i * 45, d), [], id)
  }
})

test('任意乐器可通过来回挥手、画圈起奏，一只手每帧最多一条演奏输入', () => {
  for (const id of ['piano', 'guitar', 'drums', 'guzheng', 'erhu', 'violin', 'kalimba'] as const) {
    const game = new BandGestures()
    for (const circle of [false, true]) {
      game.reset()
      let pulses = 0
      for (let i = 0; i < 60; i++) {
        const angle = (i * Math.PI) / 10
        const hand = handFixture(
          'Right',
          undefined,
          0.5 + 0.09 * Math.sin(angle),
          circle ? 0.5 + 0.09 * Math.cos(angle) : 0.5,
        )
        const { moves } = game.update([hand], i * 45, [id], false)
        assert.ok(moves.length <= 1)
        if (moves[0]?.pulse) pulses++
      }
      assert.ok(pulses >= 3, id + ' ' + circle + ' ' + pulses)
    }
  }
})

test('弹指直接起奏，手指保持原姿势不续奏，识别丢失后不会继承上次挥手', () => {
  const game = new BandGestures()
  const moves = [false, false, true, true, true, true, true, true].flatMap(
    (pressed, i) =>
      game.update([handFixture('Right', pressed ? curl : undefined)], i * 45, ['piano'], false)
        .moves,
  )
  assert.equal(moves.length, 1)
  assert.equal(moves[0]!.pulse, true)
  game.reset()
  const wave = (t: number, x: number) =>
    game.update([handFixture('Right', undefined, x)], t, ['piano'], false).moves
  wave(0, 0.45)
  wave(45, 0.49)
  wave(90, 0.55)
  assert.equal(wave(135, 0.45).length, 1)
  game.update([], 180, ['piano'], false)
  assert.deepEqual(wave(225, 0.4), [])
  assert.deepEqual(wave(270, 0.47), [])
  assert.deepEqual(wave(315, 0.53), [])
})
