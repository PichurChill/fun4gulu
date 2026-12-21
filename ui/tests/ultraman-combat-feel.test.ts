import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DeadzoneArmFollower,
  extractPunchAimBias,
  loadCombatFeelMode,
  resolveResponsivePunchSpec,
  ResponsiveStrikeBuffer,
} from '../src/games/ultraman/combatFeel.ts'
import { UltraGestureRecognizer } from '../src/games/ultraman/gesture.ts'
import { CAMERA_STRIKE_PHASE, STRIKE_TIMING } from '../src/games/ultraman/strikeTiming.ts'
import type { LiveBodyPose, PoseLandmark } from '../src/games/ultraman/types'

function makePose(
  upperR: { x: number; y: number; z: number },
  lowerR: { x: number; y: number; z: number },
  torsoYaw = 0,
): LiveBodyPose {
  return {
    active: true,
    coverage: 'upper',
    torsoPitch: 0,
    torsoRoll: 0,
    torsoYaw,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    jumpHeight: 0,
    crouchDepth: 0,
    upperArmL: { x: -0.35, y: -0.65, z: -0.65 },
    lowerArmL: { x: 0.2, y: 0.35, z: -0.9 },
    handL: { x: 0.2, y: 0.35, z: -0.9 },
    upperArmR: upperR,
    lowerArmR: lowerR,
    handR: lowerR,
    thighL: null,
    shinL: null,
    thighR: null,
    shinR: null,
    beamArmSide: 'right',
  }
}

function makePunchFrame(rwX: number, rwY: number, rwZ: number): {
  pts: PoseLandmark[]
  world: PoseLandmark[]
} {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.7, z: 0, visibility: 0 }))
  const set = (idx: number, x: number, y: number, z = 0) => {
    pts[idx] = { x, y, z, visibility: 1 }
  }
  set(0, 0.5, 0.28)
  set(11, 0.4, 0.4)
  set(12, 0.6, 0.4)
  set(13, 0.44, 0.55)
  set(15, 0.42, 0.42)
  set(14, 0.58, 0.52, rwZ * 0.45)
  set(16, rwX, rwY, rwZ)

  const world = pts.map((p) => ({
    x: (p.x - 0.5) * 1.8,
    y: (p.y - 0.4) * 1.8,
    z: p.z ?? 0,
    visibility: p.visibility,
  }))
  return { pts, world }
}

test('默认体感手感模式在无存储时始终回退经典模式', () => {
  assert.equal(loadCombatFeelMode(), 'classic')
})

test('死区跟随器完全吞掉静止微颤，并在主动大幅抬手后顺滑解锁跟随、停稳后重新上锁', () => {
  const follower = new DeadzoneArmFollower()
  const baseUpper = { x: 0.35, y: -0.65, z: -0.65 }
  const baseLower = { x: -0.15, y: 0.35, z: -0.92 }

  // 静止叠加 ±3° 微抖 15 帧，死区应完全锁死（活跃度保持 0）
  for (let i = 0; i < 15; i++) {
    const jitter = (i % 2 === 0 ? 1 : -1) * 0.03
    follower.feed(
      makePose(
        { x: baseUpper.x + jitter, y: baseUpper.y - jitter, z: baseUpper.z },
        { x: baseLower.x + jitter, y: baseLower.y + jitter, z: baseLower.z },
      ),
      i * 33,
    )
    const sample = follower.sample(i * 33)
    assert.ok(sample)
    assert.equal(sample.weightR, 0)
  }

  // 主动明显抬手护头（超过激活死区角），应平滑解除锁定并上升权重
  const raisedUpper = { x: 0.42, y: 0.32, z: -0.84 }
  const raisedLower = { x: -0.18, y: 0.84, z: -0.51 }
  let t = 500
  for (let i = 0; i < 12; i++) {
    t += 33
    follower.feed(makePose(raisedUpper, raisedLower, 0.3), t)
  }
  const active = follower.sample(t)
  assert.ok(active)
  assert.ok(active.weightR > 0.25, `主动抬手后应产生有效跟手权重，当前 ${active.weightR}`)
  assert.ok(active.lowerR && active.lowerR[1] > 0.5, '抬手后前臂方向应明显上扬')

  // 保持新姿势停稳超过 250ms 后重新锁锚，后续微抖不再拉扯锚点
  for (let i = 0; i < 12; i++) {
    t += 33
    follower.feed(makePose(raisedUpper, raisedLower, 0.3), t)
  }
  const settled = follower.sample(t)
  assert.ok(settled?.lowerR)
  const lockedY = settled.lowerR[1]

  for (let i = 0; i < 6; i++) {
    t += 33
    const jitter = (i % 2 === 0 ? 1 : -1) * 0.025
    follower.feed(
      makePose(raisedUpper, { x: raisedLower.x + jitter, y: raisedLower.y + jitter, z: raisedLower.z }, 0.3),
      t,
    )
  }
  const afterJitter = follower.sample(t)
  assert.ok(afterJitter?.lowerR)
  assert.ok(Math.abs(afterJitter.lowerR[1] - lockedY) < 1e-4, '重新锁锚后微抖不应拉动手臂')
})

test('连续三维出拳方向提取能区分斜上挑、斜下劈与左右偏角，并随力量加速', () => {
  const highRight = extractPunchAimBias(
    'right',
    'jab',
    { x2: 0.1, y2: 0.25, x3: 0.1, y3: 0.2, z3: 0 },
    { x2: -0.22, y2: -0.35, x3: -0.2, y3: -0.3, z3: -0.35 },
    1,
    0.95,
  )
  const lowRight = extractPunchAimBias(
    'right',
    'chop',
    { x2: 0.15, y2: -0.25, x3: 0.15, y3: -0.2, z3: 0 },
    { x2: 0.38, y2: 0.42, x3: 0.35, y3: 0.4, z3: -0.22 },
    1,
    0.6,
  )

  assert.ok(highRight.elevation > 0.2, '向高位挥拳应给出正仰角')
  assert.ok(lowRight.elevation < -0.15, '向低位斜劈应给出负仰角')
  assert.ok(highRight.yaw > lowRight.yaw, '向左侧斜打与向右侧斜劈的水平偏角应明显区分')
  assert.ok(highRight.speedMul > lowRight.speedMul, '更高爆发力应带来更快的出拳节奏倍率')
})

test('跟手模式打断窗口严格晚于发力峰值且支持高速左右连打，输入缓冲过期自动清理', () => {
  const jabSpec = resolveResponsivePunchSpec(STRIKE_TIMING['punch-right'].camera, false, 1.2)
  const peakTime = jabSpec.duration * CAMERA_STRIKE_PHASE.peak
  assert.ok(jabSpec.crossHandCancelAt > peakTime, '左右换手打断必须晚于发力峰值，绝不吞上一拳伤害')
  assert.ok(jabSpec.crossHandCancelAt < 0.11, `跟手换手锁定期应足够短，当前 ${jabSpec.crossHandCancelAt}`)
  assert.ok(jabSpec.sameHandCancelAt > jabSpec.crossHandCancelAt, '同手连打应略晚于换手连打')

  const buffer = new ResponsiveStrikeBuffer()
  buffer.push({ side: 'left', style: 'jab', power: 0.8, height: 'mid', aimBias: null, expiresAt: 1.16 })
  buffer.push({ side: 'right', style: 'hook', power: 0.9, height: 'high', aimBias: null, expiresAt: 1.20 })
  assert.equal(buffer.peek(1.10)?.side, 'right', '输入缓冲只保留最新一次出拳意图')
  assert.equal(buffer.consume(1.12)?.style, 'hook')
  assert.equal(buffer.peek(1.13), null, '消费后缓冲应清空')

  buffer.push({ side: 'left', style: 'jab', power: 0.7, height: 'mid', aimBias: null, expiresAt: 1.50 })
  assert.equal(buffer.consume(1.55), null, '过期缓冲不得滞后吐出陈旧出拳')
})

test('跟手模式放宽单手快拳回撤并输出 punchAimBias，经典模式行为保持完全不变', () => {
  // 构造：抱架 -> 第 1 次右横摆 -> 小幅回撤约 35%（达不到经典 50%）-> 第 2 次快速右横摆
  const seq = [
    makePunchFrame(0.60, 0.42, 0),
    makePunchFrame(0.58, 0.42, 0),
    makePunchFrame(0.46, 0.40, -0.05),
    makePunchFrame(0.32, 0.38, -0.08), // 第 1 次横摆峰值（横向位移 0.28 / scale 0.2 = 1.4）
    makePunchFrame(0.42, 0.40, -0.04), // 仅回撤 ~35%
    makePunchFrame(0.31, 0.34, -0.08), // 第 2 次快速横摆
    makePunchFrame(0.28, 0.32, -0.10),
  ]

  const classic = new UltraGestureRecognizer({ responsiveMode: false })
  const responsive = new UltraGestureRecognizer({ responsiveMode: true })

  const classicPunches = []
  const responsivePunches = []

  for (let i = 0; i < seq.length; i++) {
    const f = seq[i]!
    const now = i * 42
    const cSnap = classic.update(f.pts, now, 1000, 1000, f.world, false)
    const rSnap = responsive.update(f.pts, now, 1000, 1000, f.world, false)
    if (cSnap.punch) classicPunches.push(cSnap)
    if (rSnap.punch) responsivePunches.push(rSnap)
  }

  assert.equal(classicPunches.length, 1, '经典模式下 35% 小回撤不得触发第二拳，保持旧版防误触')
  assert.equal(classicPunches[0]?.punchAimBias ?? null, null, '经典模式不输出 punchAimBias')
  assert.ok(responsivePunches.length >= 2, `跟手模式下高频小回撤连打应连续识别，实际 ${responsivePunches.length}`)
  assert.ok(responsivePunches[0]?.punchAimBias, '跟手模式出拳应携带连续三维方向偏置')
})
