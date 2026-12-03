import assert from 'node:assert/strict'
import test from 'node:test'
import { PalmPat } from '../src/games/bounce-tap/pat.ts'

function strikes(frames: [number, number, boolean][], interval = 50) {
  const pat = new PalmPat()
  return frames.flatMap(([scale, y, over], i) =>
    pat.update({ time: i * interval, scale, y }, over) ? [i] : [])
}

test('起手在按钮外，向前轻拍落到按钮时只命中一次', () => {
  assert.deepEqual(strikes([
    [100, .5, false], [100, .5, false], [106, .5, false], [112, .5, false],
    [113, .5, true], [114, .5, true], [114, .5, true],
  ]), [4])
})

test('下拍落到按钮后保持，再抬手拍第二次', () => {
  const path = [.3,.3,.34,.39,.44,.44,.44,.35,.33,.36,.4,.45,.45]
  assert.deepEqual(strikes(path.map(y => [100, y, y >= .44])), [4, 12])
})

test('悬停、单帧误差和缓慢向下移动不计分', () => {
  assert.deepEqual(strikes([100,100,120,100,100,100].map(s => [s, .5, true])), [])
  assert.deepEqual(strikes(Array.from({ length: 40 }, (_, i) => [100, .3 + i * .005, true])), [])
})
