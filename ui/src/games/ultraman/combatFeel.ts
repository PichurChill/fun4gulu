import type { LiveBodyPose, PunchStyle, StrikeHeight, Vec3Like } from './types'

export type CombatFeelMode = 'classic' | 'responsive'
export const COMBAT_FEEL_MODES: readonly CombatFeelMode[] = ['classic', 'responsive']

const COMBAT_FEEL_STORAGE_KEY = 'fun4gulu:ultraman-combat-feel'

/** 跟手模式下从真实挥拳轨迹提取的三维方向与速度偏置 */
export interface PunchAimBias {
  /** 水平偏角（弧度，正=向左斜挥，负=向右斜挥） */
  yaw: number
  /** 垂直仰角（弧度，正=向上斜挑，负=向下斜砸） */
  elevation: number
  /** 前臂/手刀斜倾滚转角（弧度） */
  roll: number
  /** 出拳节奏倍率 [1.0, 1.38] */
  speedMul: number
}

export interface PunchTrajectorySample {
  x2: number
  y2: number
  x3: number
  y3: number
  z3: number
}

export interface ResponsiveArmOffset {
  upperL: [number, number, number] | null
  lowerL: [number, number, number] | null
  weightL: number
  upperR: [number, number, number] | null
  lowerR: [number, number, number] | null
  weightR: number
  spineYaw: number
  spineRoll: number
}

export interface BufferedResponsiveStrike {
  side: 'left' | 'right'
  style: PunchStyle
  power: number
  height: StrikeHeight
  aimBias: PunchAimBias | null
  expiresAt: number
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function loadCombatFeelMode(): CombatFeelMode {
  if (typeof window === 'undefined') return 'classic'
  try {
    const raw = window.localStorage.getItem(COMBAT_FEEL_STORAGE_KEY)
    if (raw && (COMBAT_FEEL_MODES as readonly string[]).includes(raw)) {
      return raw as CombatFeelMode
    }
  } catch {
    // 存储不可用时回退经典模式
  }
  return 'classic'
}

export function saveCombatFeelMode(mode: CombatFeelMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(COMBAT_FEEL_STORAGE_KEY, mode)
  } catch {
    // 忽略存储写入受限
  }
}

/**
 * 从单次出拳的起止轨迹提取连续三维方向偏置与爆发倍率。
 * 坐标约定：x2/y2 为相对肩部的 2D 归一化坐标（向下为正），z3 为 3D 深度（向前为负）。
 */
export function extractPunchAimBias(
  side: 'left' | 'right',
  style: PunchStyle,
  start: PunchTrajectorySample,
  end: PunchTrajectorySample,
  leftToRight: number,
  power: number,
): PunchAimBias {
  const dxScreen = (end.x2 - start.x2) * (leftToRight || 1)
  const dyUp = start.y2 - end.y2
  const dzFwd = Math.max(0.08, start.z3 - end.z3)

  // 将真实挥击横向分量折算为阵营水平偏角（面向前方 -Z，向左为正 yaw）
  const lateralOffset = end.x2 * (leftToRight || 1) + dxScreen * 0.65
  const baseSideBias = side === 'left' ? -0.1 : 0.1
  const rawYaw = -Math.atan2(lateralOffset - baseSideBias, 0.72 + dzFwd * 0.9)

  // 结合终点的高度位置与挥动上升趋势，得到连续的仰角偏置（正为上挑，负为下砸）
  const targetHeightBias = clamp(-end.y2 * 0.55, -0.45, 0.45)
  const slopeElevation = Math.atan2(dyUp, 0.65 + Math.abs(dxScreen) * 0.6 + dzFwd)
  const rawElevation =
    style === 'uppercut'
      ? Math.max(0.18, slopeElevation * 0.55 + targetHeightBias * 0.45)
      : style === 'chop'
        ? Math.min(-0.08, slopeElevation * 0.5 + targetHeightBias * 0.4)
        : slopeElevation * 0.42 + targetHeightBias * 0.62

  // 斜劈/摆拳附加自然滚转倾角，使不同倾斜挥臂视觉区分明显
  const rawRoll =
    style === 'chop' || style === 'hook'
      ? clamp((dxScreen * 0.45 - dyUp * 0.35) * (side === 'left' ? -1 : 1), -0.42, 0.42)
      : clamp(dxScreen * 0.25 * (side === 'left' ? -1 : 1), -0.26, 0.26)

  const yawLimit = style === 'hook' ? 0.56 : 0.46
  const elevLimit = 0.52

  return {
    yaw: clamp(rawYaw, -yawLimit, yawLimit),
    elevation: clamp(rawElevation, -elevLimit, elevLimit),
    roll: rawRoll,
    speedMul: clamp(1.0 + Math.max(0, power - 0.5) * 0.76, 1.0, 1.38),
  }
}

/** 跟手模式下根据招式与速度倍率计算利落出拳时长、跳过前摇偏移及可打断窗口 */
export function resolveResponsivePunchSpec(
  baseCameraDuration: number,
  heavy: boolean,
  speedMul = 1.0,
) {
  const duration = (baseCameraDuration * (heavy ? 0.64 : 0.58)) / clamp(speedMul, 1.0, 1.38)
  // 跳过极短空前摇，抵消摄像头识别起手延迟，让出拳直接冲向峰值
  const startTime = duration * 0.06
  // 必须晚于峰值（0.17）才允许打断，确保上一拳伤害/拳风已经发出不吞招
  const crossHandCancelAt = duration * (heavy ? 0.26 : 0.21)
  const sameHandCancelAt = duration * (heavy ? 0.40 : 0.33)
  const blendDuration = heavy ? 0.055 : 0.042
  return {
    duration,
    startTime,
    crossHandCancelAt,
    sameHandCancelAt,
    blendDuration,
  }
}

/** 轻量输入缓冲：只保留最新一记未过期出拳，绝不积压过时队列也不吞快拳 */
export class ResponsiveStrikeBuffer {
  private pending: BufferedResponsiveStrike | null = null

  public push(strike: BufferedResponsiveStrike): void {
    this.pending = strike
  }

  public clear(): void {
    this.pending = null
  }

  public peek(nowSec: number): BufferedResponsiveStrike | null {
    if (!this.pending) return null
    if (nowSec > this.pending.expiresAt) {
      this.pending = null
      return null
    }
    return this.pending
  }

  public consume(nowSec: number): BufferedResponsiveStrike | null {
    const item = this.peek(nowSec)
    if (item) this.pending = null
    return item
  }
}

interface Vec3 {
  x: number
  y: number
  z: number
}

function norm3(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z)
  if (len < 1e-5) return null
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}

function angleBetween(a: Vec3, b: Vec3): number {
  const dot = clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1)
  return Math.acos(dot)
}

function lerpDir(a: Vec3, b: Vec3, t: number): Vec3 {
  const k = clamp(t, 0, 1)
  return (
    norm3({
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k,
    }) ?? b
  )
}

/** 将摄像头单臂原始向量约束在奥特曼英雄战斗体态安全锥体内，避免穿胸或反折 */
function sanitizeHeroArm(
  side: 'L' | 'R',
  upperRaw: Vec3Like,
  lowerRaw: Vec3Like,
): { upper: Vec3; lower: Vec3 } | null {
  const u = norm3(upperRaw)
  const l = norm3(lowerRaw)
  if (!u || !l) return null
  const outSign = side === 'R' ? 1 : -1

  // 禁止大臂过度向胸内反夹或甩到背后，保留自然开肩
  const uClamped = norm3({
    x: outSign > 0 ? clamp(u.x, -0.35, 0.96) : clamp(u.x, -0.96, 0.35),
    y: clamp(u.y, -0.95, 0.88),
    z: clamp(u.z, -0.96, 0.32),
  })
  const lClamped = norm3({
    x: clamp(l.x, -0.95, 0.95),
    y: clamp(l.y, -0.88, 0.96),
    z: clamp(l.z, -0.98, 0.25),
  })
  if (!uClamped || !lClamped) return null
  return { upper: uClamped, lower: lClamped }
}

interface ArmChannelState {
  filteredUpper: Vec3 | null
  filteredLower: Vec3 | null
  anchorUpper: Vec3 | null
  anchorLower: Vec3 | null
  locked: boolean
  calmElapsed: number
  engagement: number
}

function createArmChannel(): ArmChannelState {
  return {
    filteredUpper: null,
    filteredLower: null,
    anchorUpper: null,
    anchorLower: null,
    locked: true,
    calmElapsed: 0,
    engagement: 0,
  }
}

const DEADZONE_ACTIVATE_RAD = 0.165 // ~9.5°：低于此幅度的微抖完全被死区吞掉
const DEADZONE_SETTLE_SPEED = 0.42 // 弧度/秒：低于此角速度视为停稳
const DEADZONE_SETTLE_TIME = 0.18 // 停稳持续时间后重新锁定锚点
const MAX_IDLE_ARM_BLEND = 0.56 // 与特摄战斗架势融合上限，兼顾跟手与体态美感

/**
 * 待机强死区 + 滞回半实时跟随器：
 * - 人站立不动或微颤时：死区完全锁死，模型稳稳保持英雄呼吸架势，零抽搐；
 * - 玩家主动抬手护头、压低架势或侧身晃肩时：解除锁定平滑跟随，并自动收敛至英雄体态安全范围。
 */
export class DeadzoneArmFollower {
  private channels: Record<'L' | 'R', ArmChannelState> = {
    L: createArmChannel(),
    R: createArmChannel(),
  }
  private filteredYaw = 0
  private filteredRoll = 0
  private anchorYaw = 0
  private anchorRoll = 0
  private torsoLocked = true
  private torsoCalm = 0
  private lastFeedMs = -Infinity
  private latestPose: LiveBodyPose | null = null

  public reset(): void {
    this.channels.L = createArmChannel()
    this.channels.R = createArmChannel()
    this.filteredYaw = 0
    this.filteredRoll = 0
    this.anchorYaw = 0
    this.anchorRoll = 0
    this.torsoLocked = true
    this.torsoCalm = 0
    this.lastFeedMs = -Infinity
    this.latestPose = null
  }

  public feed(pose: LiveBodyPose | null, nowMs: number): void {
    if (!pose || !pose.active) {
      this.latestPose = null
      return
    }
    const dt =
      Number.isFinite(this.lastFeedMs) && nowMs > this.lastFeedMs
        ? clamp((nowMs - this.lastFeedMs) * 0.001, 1 / 180, 0.15)
        : 1 / 30
    this.lastFeedMs = nowMs
    this.latestPose = pose

    this.updateArm('L', pose.upperArmL, pose.lowerArmL, dt)
    this.updateArm('R', pose.upperArmR, pose.lowerArmR, dt)
    this.updateTorso(pose.torsoYaw, pose.torsoRoll, dt)
  }

  private updateArm(
    side: 'L' | 'R',
    upperRaw: Vec3Like | null,
    lowerRaw: Vec3Like | null,
    dt: number,
  ): void {
    const ch = this.channels[side]
    if (!upperRaw || !lowerRaw) {
      ch.engagement = Math.max(0, ch.engagement - dt * 5)
      if (ch.engagement <= 0.01) {
        ch.filteredUpper = null
        ch.filteredLower = null
        ch.anchorUpper = null
        ch.anchorLower = null
        ch.locked = true
      }
      return
    }
    const safe = sanitizeHeroArm(side, upperRaw, lowerRaw)
    if (!safe) return

    if (!ch.filteredUpper || !ch.filteredLower) {
      ch.filteredUpper = safe.upper
      ch.filteredLower = safe.lower
      ch.anchorUpper = safe.upper
      ch.anchorLower = safe.lower
      ch.locked = true
      ch.calmElapsed = 0
      ch.engagement = 0
      return
    }

    // 自适应双速滤波：微小抖动重度平滑，主动大幅抬手快速跟上
    const rawDelta = Math.max(
      angleBetween(ch.filteredUpper, safe.upper),
      angleBetween(ch.filteredLower, safe.lower),
    )
    const tau = rawDelta > 0.2 ? 0.042 : 0.15
    const alpha = 1 - Math.exp(-dt / tau)
    const nextUpper = lerpDir(ch.filteredUpper, safe.upper, alpha)
    const nextLower = lerpDir(ch.filteredLower, safe.lower, alpha)
    const speed =
      Math.max(angleBetween(ch.filteredUpper, nextUpper), angleBetween(ch.filteredLower, nextLower)) /
      Math.max(0.005, dt)
    ch.filteredUpper = nextUpper
    ch.filteredLower = nextLower

    const anchorUpper = ch.anchorUpper ?? nextUpper
    const anchorLower = ch.anchorLower ?? nextLower
    const driftFromAnchor = Math.max(
      angleBetween(anchorUpper, nextUpper),
      angleBetween(anchorLower, nextLower),
    )

    if (ch.locked) {
      if (driftFromAnchor >= DEADZONE_ACTIVATE_RAD) {
        ch.locked = false
        ch.calmElapsed = 0
      } else {
        // 死区内不动：只让活跃度慢慢贴近稳定态，不传导微抖
        return
      }
    }

    // 解锁后让锚点流畅跟手，停稳后重新上锁止抖
    const followAlpha = 1 - Math.exp(-dt * 18)
    ch.anchorUpper = lerpDir(anchorUpper, nextUpper, followAlpha)
    ch.anchorLower = lerpDir(anchorLower, nextLower, followAlpha)
    ch.engagement = clamp(ch.engagement + dt * 5.2, 0, 1)

    if (speed < DEADZONE_SETTLE_SPEED) {
      ch.calmElapsed += dt
      if (ch.calmElapsed >= DEADZONE_SETTLE_TIME) {
        ch.locked = true
        ch.calmElapsed = 0
      }
    } else {
      ch.calmElapsed = 0
    }
  }

  private updateTorso(rawYaw: number, rawRoll: number, dt: number): void {
    const yaw = clamp(rawYaw, -0.45, 0.45)
    const roll = clamp(rawRoll, -0.24, 0.24)
    const delta = Math.max(Math.abs(yaw - this.filteredYaw), Math.abs(roll - this.filteredRoll))
    const tau = delta > 0.12 ? 0.055 : 0.18
    const alpha = 1 - Math.exp(-dt / tau)
    const nextYaw = this.filteredYaw + (yaw - this.filteredYaw) * alpha
    const nextRoll = this.filteredRoll + (roll - this.filteredRoll) * alpha
    const speed =
      Math.max(Math.abs(nextYaw - this.filteredYaw), Math.abs(nextRoll - this.filteredRoll)) /
      Math.max(0.005, dt)
    this.filteredYaw = nextYaw
    this.filteredRoll = nextRoll

    const drift = Math.max(Math.abs(nextYaw - this.anchorYaw), Math.abs(nextRoll - this.anchorRoll))
    if (this.torsoLocked) {
      if (drift >= 0.11) {
        this.torsoLocked = false
        this.torsoCalm = 0
      } else {
        return
      }
    }
    const follow = 1 - Math.exp(-dt * 14)
    this.anchorYaw += (nextYaw - this.anchorYaw) * follow
    this.anchorRoll += (nextRoll - this.anchorRoll) * follow
    if (speed < 0.25) {
      this.torsoCalm += dt
      if (this.torsoCalm >= 0.2) {
        this.torsoLocked = true
        this.torsoCalm = 0
      }
    } else {
      this.torsoCalm = 0
    }
  }

  /** 读取当前平滑且经过死区保护的半实时姿态偏置 */
  public sample(nowMs: number): ResponsiveArmOffset | null {
    if (!this.latestPose || nowMs - this.lastFeedMs > 520) {
      return null
    }
    const l = this.channels.L
    const r = this.channels.R
    return {
      upperL: l.anchorUpper ? [l.anchorUpper.x, l.anchorUpper.y, l.anchorUpper.z] : null,
      lowerL: l.anchorLower ? [l.anchorLower.x, l.anchorLower.y, l.anchorLower.z] : null,
      weightL: l.anchorUpper ? l.engagement * MAX_IDLE_ARM_BLEND : 0,
      upperR: r.anchorUpper ? [r.anchorUpper.x, r.anchorUpper.y, r.anchorUpper.z] : null,
      lowerR: r.anchorLower ? [r.anchorLower.x, r.anchorLower.y, r.anchorLower.z] : null,
      weightR: r.anchorUpper ? r.engagement * MAX_IDLE_ARM_BLEND : 0,
      spineYaw: this.anchorYaw * 0.38,
      spineRoll: this.anchorRoll * 0.32,
    }
  }
}
