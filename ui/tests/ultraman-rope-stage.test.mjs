import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'

const { ropeBeat } = createJiti(import.meta.url)('../src/games/ultraman-rope/stage.ts')

for (const double of [false, true]) {
  test(`rope: ${double ? 'two rotations' : 'one rotation'} within one grounded takeoff/landing`, () => {
    const start = ropeBeat(0, double),
      end = ropeBeat(1, double)
    assert.equal(start.lift, 0)
    assert.equal(end.lift, 0)
    assert.equal(start.taut, 0)
    assert.equal(end.taut, 0)
    assert.equal((end.angle - start.angle) / (2 * Math.PI), double ? 2 : 1)
    for (const underside of double ? [0.125, 0.625] : [0.25]) {
      const pose = ropeBeat(underside, double)
      assert.ok(Math.cos(pose.angle) < -0.999 && pose.taut > 0.99 && pose.lift > 0.05)
    }
  })
}
