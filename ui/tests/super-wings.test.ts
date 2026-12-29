import test from 'node:test'
import assert from 'node:assert/strict'
import {
  steer,
  delivery,
  manifest,
  destination,
  objective,
  course,
  target,
  hit,
  flightSpace,
  gateProjection,
  award,
  newRecord,
  duration,
  route,
  gatePosition,
} from '../src/games/super-wings/flight.ts'

function pose(left: number, right: number) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
  p[11]!.x = 0.6
  p[12]!.x = 0.4
  p[15] = { x: 0.86, y: left, visibility: 1 }
  p[16] = { x: 0.14, y: right, visibility: 1 }
  return p
}
test('按镜像画面倾斜和升降，水平展臂保持中心', () => {
  assert.equal(Math.abs(steer(pose(0.5, 0.5), 1)!.x), 0)
  assert.equal(steer(pose(0.5, 0.5), 1)!.y, 0)
  assert.equal(steer(pose(0.35, 0.65), 1)!.x, 1)
  assert.equal(steer(pose(0.65, 0.35), 1)!.x, -1)
  assert.equal(steer(pose(0.35, 0.35), 1)!.y, -1)
  assert.equal(steer(pose(0.65, 0.65), 1)!.y, 1)
})
test('双手同向升降不要求维持展臂宽度，准备阶段仍要展臂', () => {
  for (const y of [0.2, 0.8]) {
    const p = pose(y, y)
    p[15]!.x = 0.6
    p[16]!.x = 0.4
    assert.equal(steer(p, 1)?.y, Math.sign(y - 0.5))
    assert.equal(steer(p, 1, true), null)
  }
})
test('收臂、丢点或手腕不可见时取消就位', () => {
  const p = pose(0.5, 0.5)
  p[15]!.visibility = 0.1
  assert.equal(steer(p, 1), null)
  p[15]!.visibility = 1
  p[15]!.x = 0.25
  assert.equal(steer(p, 1), null)
  assert.equal(steer([], 1), null)
})
test('双人目标左右对称，横竖屏判分均与实际环内沿一致', () => {
  for (const i of course.keys()) {
    const a = target(i, 0),
      b = target(i, 1)
    assert.equal(a.x, -b.x)
    assert.equal(a.y, b.y)
    for (const aspect of [16 / 9, 9 / 16, 4 / 3])
      for (const dual of [true, false]) {
        const { radius, dx, dy } = flightSpace(aspect, dual)
        assert.ok(hit(a, a, aspect, dual))
        assert.ok(hit({ ...a, x: a.x + (0.9 * radius) / dx }, a, aspect, dual))
        assert.ok(!hit({ ...a, y: a.y + (0.93 * radius) / dy }, a, aspect, dual))
      }
  }
})

test('星环在靠近时指向同一判分位置，双人左右航道不交叉', () => {
  for (const aspect of [16 / 9, 9 / 16, 4 / 3]) {
    for (const i of course.keys())
      for (const lane of [0, 1]) {
        const p = gatePosition(target(i, lane), aspect, lane, true)
        for (const progress of [0, 0.5, 1]) {
          const q = gateProjection(p, progress)
          assert.ok(Math.abs((q.x * 10) / (10 - q.z) - p.x) < 1e-8)
          assert.ok(Math.abs((q.y * 10) / (10 - q.z) - p.y) < 1e-8)
          assert.equal(Math.sign(q.x), lane ? 1 : -1)
        }
      }
  }
})
test('航段逐步提速，每段有六环，最后一段在有效操控范围内移动', () => {
  assert.equal(course.length, 18)
  assert.ok(duration(0) > duration(6) && duration(6) > duration(12))
  for (const i of course.keys()) {
    assert.equal(route(i), Math.floor(i / 6))
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const a = target(i, 0, progress),
        b = target(i, 1, progress)
      assert.ok(Math.max(Math.abs(a.x), Math.abs(a.y)) <= 1)
      assert.equal(a.x, -b.x)
    }
  }
  assert.notDeepEqual(target(12, 0, 0), target(12, 0, 0.5))
})
test('完美穿环、连击奖励和中断独立结算', () => {
  const a = newRecord(),
    b = newRecord()
  const center = { x: 0, y: 0 }
  for (let i = 0; i < 3; i++) award(a, center, center, 16 / 9, true)
  assert.deepEqual(a, { rings: 3, points: 500, combo: 3, best: 3, perfect: 3 })
  assert.equal(award(a, { x: 1, y: 1 }, center, 16 / 9, true), 0)
  assert.equal(a.combo, 0)
  assert.equal(a.best, 3)
  assert.equal(award(b, { x: 0.39, y: 0 }, center, 16 / 9, true), 100)
  assert.equal(b.perfect, 0)
})
test('竖屏双人俯仰允许和横屏接近的姿态偏差', () => {
  const neutral = { x: 0, y: 0 }
  for (const aspect of [16 / 9, 9 / 16]) {
    assert.ok(hit(neutral, { x: 0, y: 0.46 }, aspect, true))
    assert.ok(!hit(neutral, { x: 0, y: 0.62 }, aspect, true))
  }
})
test('速递三站独立结算，雷云紧随取件位置，星环模式不受影响', () => {
  const state = manifest()
  let points = 0
  for (const i of course.keys()) {
    const kind = objective(i, true)
    assert.notEqual(kind, 'star')
    assert.equal(objective(i, false), 'star')
    assert.deepEqual(destination(i, 0, 0.42, false), target(i, 0, 0.42))
    if (kind === 'storm')
      for (const lane of [0, 1]) {
        assert.deepEqual(destination(i, lane, 0.6, true), destination(i - 1, lane, 1, true))
      }
    if (kind !== 'star') points += delivery(state, kind, kind !== 'storm').points
  }
  assert.deepEqual(state, { delivered: 9, lost: 0, avoided: 6, cargo: 0 })
  assert.equal(points, 2700)
})
test('各自载货，错过投递点可续送，雷云只损失一件，不会出现负库存或重复得分', () => {
  const a = manifest(),
    b = manifest()
  delivery(a, 'parcel', true)
  delivery(a, 'parcel', true)
  delivery(a, 'drop', false)
  assert.equal(a.cargo, 2)
  assert.equal(delivery(a, 'storm', true).points, 0)
  assert.equal(a.lost, 1)
  assert.equal(delivery(a, 'drop', true).points, 200)
  assert.equal(delivery(a, 'drop', true).points, 0)
  delivery(b, 'parcel', false)
  delivery(b, 'storm', true)
  assert.deepEqual(b, manifest())
  assert.equal(a.delivered, 1)
})
