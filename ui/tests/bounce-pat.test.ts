import assert from 'node:assert/strict'
import test from 'node:test'
import { PalmPat, touchedTarget } from '../src/games/bounce-tap/pat.ts'

function strikes(frames: [number, number, boolean][], interval = 50) {
  const pat = new PalmPat()
  return frames.flatMap(([scale, y, over], i) =>
    pat.update({ time: i * interval, y, palmLength: .12 * scale / 100 }, over ? '1' : undefined) ? [i] : [])
}

test('起手在按钮外，向前轻拍落到按钮时只命中一次', () => {
  assert.deepEqual(strikes([
    [100, .5, false], [100, .5, false], [106, .5, false], [112, .5, false],
    [113, .5, true], [114, .5, true], [114, .5, true],
  ]), [4])
})

test('下拍落到按钮后保持，再抬手拍第二次', () => {
  const path = [.3,.3,.34,.39,.44,.44,.44,.35,.33,.36,.4,.45,.45]
  assert.deepEqual(strikes(path.map(y => [100, y, y >= .44])), [4, 11])
})

test('悬停、单帧误差和缓慢向下移动不计分', () => {
  assert.deepEqual(strikes([100,100,120,100,100,100].map(s => [s, .5, true])), [])
  assert.deepEqual(strikes(Array.from({ length: 40 }, (_, i) => [100, .3 + i * .005, true])), [])
})

test('低帧率下三次观测可识别轻拍，伸手保持只计一次', () => {
  assert.deepEqual(strikes([100,103,107,107,107].map(s => [s, .5, true]), 150), [2])
  assert.deepEqual(strikes([.50,.52,.54,.54].map(y => [100, y, true]), 140), [2])
  assert.deepEqual(strikes([100,100,85,100,100].map(s => [s, .5, true])), [])
})

test('手套边缘与目标接触即可瞄准，重叠时选最近的目标', () => {
  const a = { x: 0, y: 0, radius: 40 }
  const b = { x: 100, y: 0, radius: 40 }
  assert.equal(touchedTarget(52, 0, 15, [a, b]), b)
  assert.equal(touchedTarget(-55, 0, 15, [a, b]), a)
  assert.equal(touchedTarget(-56, 0, 15, [a, b]), undefined)
})

test('换到新目标可直接开始下一拍，持续伸手移过去不会得分', () => {
  const tracker = new PalmPat()
  const heights = [.50, .52, .55, .55, .55, .57, .60]
  const hits = heights.flatMap((y, i) => tracker.update(
    { time: i * 60, palmLength: .12, y }, i < 3 ? '1' : '2',
  ) ? [i] : [])
  assert.deepEqual(hits, [2, 6])
})
