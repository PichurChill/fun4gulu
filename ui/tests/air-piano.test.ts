import assert from 'node:assert/strict'
import test from 'node:test'
import { FingerTap, fingerPosition, keyAt } from '../src/games/air-piano/gesture.ts'
import { PianoRhythm, PIANO_KEYS, HARMONIES } from '../src/games/air-piano/music.ts'

function trace(ys: number[], x = 0.5, frameMs = 50) {
  const finger = new FingerTap()
  return ys.flatMap((y, i) => {
    const hit = finger.update({ x, y, time: i * frameMs })
    return hit ? [{ i, ...hit }] : []
  })
}
test('镜像食指覆盖五键，屏幕外不弹', () => {
  assert.equal(keyAt(fingerPosition({ x: 0.92, y: 0.3 }).x), 0)
  assert.equal(keyAt(fingerPosition({ x: 0.08, y: 0.3 }).x), 4)
  assert.equal(keyAt(-0.01), null)
  assert.equal(keyAt(1.01), null)
  assert.deepEqual([0.1, 0.3, 0.5, 0.7, 0.9].map(keyAt), [0, 1, 2, 3, 4])
})
test('举起、下点只弹一音；保持不连发，抬起可再弹', () => {
  const hits = trace([0.4, 0.4, 0.4, 0.55, 0.7, 0.75, 0.75, 0.75, 0.4, 0.4, 0.4, 0.6, 0.75, 0.75])
  assert.equal(hits.length, 2)
  assert.ok(hits.every((hit) => hit.key === 2 && hit.velocity >= 0.25 && hit.velocity <= 1))
})
test('首次出现在线下、抖动、越出边界不误弹', () => {
  assert.equal(trace([0.7, 0.7, 0.7, 0.66, 0.65, 0.67, 0.65]).length, 0)
  assert.equal(
    trace(Array.from({ length: 40 }, (_, i) => 0.5 + (i % 2 ? 0.006 : -0.006))).length,
    0,
  )
  assert.equal(trace([0.4, 0.4, 0.4, 0.6, 0.7, 0.7], -1).length, 0)
})
test('丢手或长停帧后重新出现必须再次抬手', () => {
  const finger = new FingerTap()
  finger.update({ x: 0.3, y: 0.4, time: 0 })
  finger.update({ x: 0.3, y: 0.4, time: 50 })
  assert.equal(finger.update({ x: 0.3, y: 0.8, time: 500 }), null)
  assert.equal(finger.update({ x: 0.3, y: 0.8, time: 550 }), null)
  finger.reset()
  assert.equal(finger.update({ x: 0.3, y: 0.8, time: 600 }), null)
})
test('一个孤立低点不会成为完整击键', () => {
  // Two high observations arm the finger, but a single noisy downward point should not cross the smoothed line.
  assert.equal(trace([0.4, 0.4, 0.4, 0.7, 0.4, 0.4]).length, 0)
})
test('和弦按实际四拍前进，多指同拍不加速', () => {
  const rhythm = new PianoRhythm()
  assert.equal(rhythm.hit(0).harmony.name, HARMONIES[0]!.name)
  assert.equal(rhythm.hit(50).newBeat, false)
  for (let i = 1; i < 4; i++) assert.equal(rhythm.hit(i * 500).harmony.name, HARMONIES[0]!.name)
  assert.equal(rhythm.hit(2000).harmony.name, HARMONIES[1]!.name)
  assert.equal(rhythm.beats, 5)
  assert.equal(rhythm.tempo, 120)
})
test('停顿后从温和主和弦重新开始，不推算虚构拍点', () => {
  const rhythm = new PianoRhythm()
  for (let i = 0; i < 6; i++) rhythm.hit(i * 500)
  assert.equal(rhythm.beats, 6)
  assert.equal(rhythm.hit(7000).harmony.name, '阳光')
  assert.equal(rhythm.beats, 1)
  assert.equal(rhythm.tempo, null)
})
test('五个琴键始终是 C 大调五声音阶', () => {
  assert.deepEqual(
    PIANO_KEYS.map((key) => key.note),
    [72, 74, 76, 79, 81],
  )
})
