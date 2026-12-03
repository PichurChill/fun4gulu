import assert from 'node:assert/strict'
import { test } from 'node:test'
import { UltraGestureRecognizer } from '../src/games/ultraman/gesture.ts'
import type { PoseLandmark } from '../src/games/ultraman/types'

function pose(mirrored: boolean, joined: boolean): PoseLandmark[] {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.7, z: 0, visibility: 0 }))
  const set = (index: number, x: number, y: number) => {
    points[index] = { x: mirrored ? 1 - x : x, y, z: 0, visibility: 1 }
  }
  set(0, 0.5, 0.28)
  set(11, 0.4, 0.4)
  set(12, 0.6, 0.4)
  set(13, 0.25, 0.55)
  set(15, joined ? 0.68 : 0.35, 0.55)
  set(14, 0.5, 0.53)
  set(16, 0.5, 0.35)
  return points
}

function recognize(points: PoseLandmark[], allowSpecials = true) {
  const recognizer = new UltraGestureRecognizer()
  return Array.from({ length: 12 }, (_, frame) =>
    recognizer.update(points, frame * 60, 1000, 1000, null, false, undefined, null, allowSpecials),
  )
}

test('L 型两前臂相接时，无论左右手均可蓄力并触发一次', () => {
  for (const mirrored of [false, true]) {
    const frames = recognize(pose(mirrored, true))
    assert.equal(frames.filter((frame) => frame.beamTrigger).length, 1)
    assert.equal(frames.at(-1)?.beamCharge, 1)
  }
})

test('前臂分离或禁用特殊招式时不会触发光线', () => {
  assert.equal(recognize(pose(false, false)).some((frame) => frame.beamTrigger), false)
  assert.equal(recognize(pose(false, true), false).some((frame) => frame.beamTrigger), false)
})

test('识别丢失时停止移动和防御输入', () => {
  const recognizer = new UltraGestureRecognizer()
  const moved = recognizer.update(pose(false, true), 0, 1000, 1000, null, false, 0.75)
  assert.notEqual(moved.lean, 0)
  const lost = recognizer.update(null, 60, 1000, 1000, null, false, 0.75)
  assert.equal(lost.tracking, false)
  assert.equal(lost.lean, 0)
  assert.equal(lost.guard, false)
  assert.equal(lost.beamHolding, false)
})
