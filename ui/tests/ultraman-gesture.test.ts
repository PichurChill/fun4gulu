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

/** 与 2D 姿势对应的世界坐标（肩宽 0.36m），手腕深度逐帧正负跳 depthJitter，模拟追踪抖动 */
function worldLandmarks(
  points: PoseLandmark[],
  frame: number,
  depthJitter: number,
): PoseLandmark[] {
  const wristJitter = depthJitter > 0 ? (frame % 2 ? depthJitter : -depthJitter) : 0
  return points.map((point, index) => ({
    x: (point.x - 0.5) * 1.8,
    y: (point.y - 0.4) * 1.8,
    z: index === 15 || index === 16 ? wristJitter : 0,
    visibility: point.visibility,
  }))
}

function recognizeFrames(frames: PoseLandmark[][], allowSpecials = true, depthJitter = 0) {
  const recognizer = new UltraGestureRecognizer()
  return frames.map((points, frame) =>
    recognizer.update(
      points,
      frame * 60,
      1000,
      1000,
      worldLandmarks(points, frame, depthJitter),
      false,
      undefined,
      null,
      allowSpecials,
    ),
  )
}

function recognize(points: PoseLandmark[], allowSpecials = true, depthJitter = 0) {
  return recognizeFrames(Array.from({ length: 12 }, () => points), allowSpecials, depthJitter)
}

/** 护颌抱架为基准，传入左右肘腕坐标覆盖成出拳瞬间的姿势 */
function guardPose(
  arms: Partial<Record<'le' | 'lw' | 're' | 'rw', [number, number]>> = {},
): PoseLandmark[] {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.7, z: 0, visibility: 0 }))
  const set = (index: number, [x, y]: [number, number]) => {
    points[index] = { x, y, z: 0, visibility: 1 }
  }
  set(0, [0.5, 0.28])
  set(11, [0.4, 0.4])
  set(12, [0.6, 0.4])
  set(13, arms.le ?? [0.45, 0.55])
  set(15, arms.lw ?? [0.4, 0.41])
  set(14, arms.re ?? [0.55, 0.55])
  set(16, arms.rw ?? [0.6, 0.41])
  return points
}

function blend(a: PoseLandmark[], b: PoseLandmark[], t: number): PoseLandmark[] {
  return a.map((point, index) => ({
    ...point,
    x: point.x + (b[index]!.x - point.x) * t,
    y: point.y + (b[index]!.y - point.y) * t,
  }))
}

/** 抱架 → 左摆拳横扫到右护臂前 → 收 → 右摆拳横扫到左护臂前 → 收，随后抱架站定 */
function hookComboFrames(): PoseLandmark[][] {
  const guard = guardPose()
  const hookLeft = guardPose({ le: [0.4, 0.54], lw: [0.64, 0.42] })
  const hookRight = guardPose({ re: [0.6, 0.54], rw: [0.36, 0.42] })
  const sweep = (target: PoseLandmark[]) =>
    [1 / 3, 2 / 3, 1, 2 / 3, 1 / 3].map((t) => blend(guard, target, t))
  return [
    guard,
    guard,
    guard,
    ...sweep(hookLeft),
    guard,
    ...sweep(hookRight),
    ...Array.from({ length: 8 }, () => guard),
  ]
}

test('L 型两前臂相接时，无论左右手均可蓄力并触发一次', () => {
  for (const mirrored of [false, true]) {
    const frames = recognize(pose(mirrored, true))
    assert.equal(frames.filter((frame) => frame.beamTrigger).length, 1)
    assert.equal(frames.at(-1)?.beamCharge, 1)
  }
})

test('横屏画面中倾斜的直角前臂仍然能触发 L 型光线', () => {
  const points = pose(false, true)
  const center = points[14]!
  const angle = Math.PI / 5
  for (const index of [13, 15, 16]) {
    const point = points[index]!
    const dx = point.x - center.x
    const dy = point.y - center.y
    point.x = center.x + dx * Math.cos(angle) - dy * Math.sin(angle)
    point.y = center.y + dx * Math.sin(angle) + dy * Math.cos(angle)
  }
  const recognizer = new UltraGestureRecognizer()
  const landscapePoints = points.map((point) => ({ ...point, x: 0.5 + (point.x - 0.5) * 9 / 16 }))
  const frames = Array.from({ length: 12 }, (_, frame) =>
    recognizer.update(landscapePoints, frame * 60, 1280, 720, null, false),
  )
  assert.equal(frames.filter((frame) => frame.beamTrigger).length, 1)
})

test('横臂横过胸前且竖臂稍靠外时，手腕抖动也能完成蓄力', () => {
  for (const side of ['left', 'right'] as const) {
    const arms: Parameters<typeof guardPose>[0] = side === 'right'
      ? { le: [0.3, 0.66], lw: [0.54, 0.67], re: [0.69, 0.59], rw: [0.65, 0.34] }
      : { re: [0.7, 0.66], rw: [0.46, 0.67], le: [0.31, 0.59], lw: [0.35, 0.34] }
    const points = guardPose(arms)
    const recognizer = new UltraGestureRecognizer()
    const frames = Array.from({ length: 21 }, (_, frame) => {
      const wristJitter = frame % 2 ? 0.012 : -0.012
      const landmarks = points.map((point, index) => ({
        ...point,
        x: 0.5 + (point.x - 0.5) * 0.75 + (index === 15 || index === 16 ? wristJitter : 0),
      }))
      return recognizer.update(landmarks, frame * 33, 640, 480, null, false)
    })
    const fired = frames.filter((frame) => frame.beamTrigger)
    assert.equal(fired.length, 1)
    assert.equal(fired[0]?.beamArmSide, side)
  }
})

test('横臂朝身体外侧伸出时不会触发光线', () => {
  const outward = guardPose({ le: [0.5, 0.55], lw: [0.29, 0.55], re: [0.51, 0.56], rw: [0.51, 0.34] })
  assert.equal(recognize(outward).some((frame) => frame.beamTrigger), false)
})

test('满蓄力期间保持姿势，在战斗允许出招时只触发一次', () => {
  const points = pose(false, true)
  const recognizer = new UltraGestureRecognizer()
  const frames = Array.from({ length: 18 }, (_, frame) =>
    recognizer.update(points, frame * 60, 1000, 1000, null, false, undefined, null, true, frame >= 12),
  )
  assert.equal(frames[11]?.beamCharge, 1)
  assert.deepEqual(frames.flatMap((frame, index) => frame.beamTrigger ? [index] : []), [12])
})

test('接触时单帧遮住手腕不重置累积蓄力，也不会在遮挡帧发射', () => {
  const points = pose(false, true)
  const occluded = points.map((point, index) => index === 15 ? { ...point, visibility: 0.1 } : point)
  const frames = recognizeFrames(Array.from({ length: 18 }, (_, frame) => frame % 4 === 3 ? occluded : points))
  const fired = frames.flatMap((frame, index) => frame.beamTrigger ? [index] : [])
  assert.equal(fired.length, 1)
  assert.notEqual(fired[0]! % 4, 3)
})

test('手腕静止但世界坐标深度抖动时，光线与展翼蓄力不受影响', () => {
  const beam = recognize(pose(false, true), true, 0.06)
  assert.equal(beam.filter((frame) => frame.beamTrigger).length, 1)
  const spreadPose = guardPose({ le: [0.23, 0.4], lw: [0.1, 0.4], re: [0.77, 0.4], rw: [0.9, 0.4] })
  const spread = recognize(spreadPose, true, 0.06)
  assert.equal(spread.at(-1)?.isSpreading, true)
  assert.equal(spread.at(-1)?.spreadProgress, 1)
})

test('护颌抱架下连续摆拳不会误触光线', () => {
  const frames = recognizeFrames(hookComboFrames())
  assert.equal(frames.some((frame) => frame.punch), true)
  assert.equal(frames.some((frame) => frame.beamTrigger), false)
})

test('另一只手保持抱架时，横过胸前的左右摆拳均能出招', () => {
  const elbows = { le: [0.4, 0.55], re: [0.6, 0.55] } satisfies Parameters<typeof guardPose>[0]
  const guard = guardPose(elbows)
  const leftSweep = [0.45, 0.45, 0.47, 0.56, 0.58, 0.46].map((x) =>
    guardPose({ ...elbows, lw: [x, 0.53] }),
  )
  const rightSweep = [0.45, 0.47, 0.56, 0.58].map((x) =>
    guardPose({ ...elbows, rw: [1 - x, 0.53] }),
  )
  const frames = recognizeFrames([...leftSweep, guard, ...rightSweep])
  const strikes = frames.filter((frame) => frame.punch).map((frame) => [frame.punch, frame.punchStyle])
  assert.deepEqual(strikes, [['left', 'hook'], ['right', 'hook']])
  assert.equal(frames.some((frame) => frame.beamTrigger), false)
})

test('横臂未到胸前中线或禁用特殊招式时不会触发光线', () => {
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

test('躯干抬高但双脚不同时离地，不误判起跳；双脚真实升起只起跳一次', () => {
  function jumpTrial(feet: 'hidden' | 'planted' | 'one' | 'both') {
    const rec = new UltraGestureRecognizer()
    return [0, 0, 0, 0.015, 0.055, 0.075, 0.07, 0.04, 0].map((dy, i) => {
      const lm = guardPose().map(p => ({ ...p, y: p.y - dy }))
      for (const k of [27, 28]) lm[k] = {
        x: k === 27 ? 0.43 : 0.57,
        y: 0.88 - (feet === 'both' || (k === 27 && feet === 'one') ? dy : 0),
        z: 0, visibility: feet === 'hidden' ? 0 : 1,
      }
      return rec.update(lm, i * 45, 1000, 1000)
    })
  }
  for (const feet of ['hidden', 'planted', 'one'] as const)
    assert.equal(jumpTrial(feet).filter(f => f.jumping || f.jumpTrigger).length, 0)
  assert.equal(jumpTrial('both').filter(f => f.jumpTrigger).length, 1)
})

test('转屏后按新画面重新定心，不把尺寸变化识别为闪避或起跳', () => {
  const recognizer = new UltraGestureRecognizer()
  const portrait = pose(false, false).map(p => ({ ...p, x: p.x + 0.15 }))
  for (let t = 0; t <= 400; t += 40) recognizer.update(portrait, t, 480, 640)
  const landscape = pose(false, false)
  const first = recognizer.update(landscape, 440, 640, 480)
  assert.equal(first.tracking, true)
  assert.equal(first.lean, 0)
  assert.equal(first.lateralVelocity, 0)
  assert.equal(first.jumpTrigger, false)
  for (let t = 480; t <= 800; t += 40) recognizer.update(landscape, t, 640, 480)
  assert.ok(recognizer.update(portrait, 840, 640, 480).lean < 0)
})

function legTrial(style: 'frontKick' | 'roundhouse' | 'knee', right: boolean, mirrored: boolean, lost = false) {
  const rec = new UltraGestureRecognizer({ distinguishKicks: true })
  return Array.from({ length: 18 }, (_, frame) => {
    const points = guardPose()
    for (const offset of [0, 1]) {
      const x = offset ? 0.57 : 0.43
      const active = offset === Number(right) && frame >= 3
      const extended = active && frame >= 5 && style !== 'knee'
      const sweep = style === 'roundhouse' && active && !extended
      const dx = sweep ? (right ? 0.11 : -0.11) : 0
      points[23 + offset] = { x, y: 0.59, z: 0, visibility: 1 }
      points[25 + offset] = { x: x + dx, y: active ? 0.58 : 0.76, z: active ? -0.17 : 0, visibility: 1 }
      points[27 + offset] = {
        x: x + dx, y: extended ? 0.57 : active ? 0.75 : 0.94,
        z: extended ? -0.35 : active ? -0.13 : 0, visibility: 1,
      }
      points[31 + offset] = { ...points[27 + offset]!, visibility: lost && frame === 4 ? 0 : 1 }
    }
    if (mirrored) for (const p of points) p.x = 1 - p.x
    return rec.update(points, frame * 50, 1000, 1000, points, false)
  }).filter(f => f.kick).map(f => [f.kick, f.kickStyle])
}

test('单人腿法按屈膝、向前伸展与横扫轨迹区分，左右镜像和持续抬腿只触发一次', () => {
  for (const style of ['frontKick', 'roundhouse', 'knee'] as const) {
    for (const right of [false, true]) for (const mirrored of [false, true]) {
      assert.deepEqual(legTrial(style, right, mirrored), [[right ? 'right' : 'left', style]])
    }
    assert.deepEqual(legTrial(style, true, false, true), [])
  }
})
