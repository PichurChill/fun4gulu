import test from 'node:test'
import assert from 'node:assert/strict'
import { steer, course, target, hit, flightSpace } from '../src/games/super-wings/flight.ts'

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
