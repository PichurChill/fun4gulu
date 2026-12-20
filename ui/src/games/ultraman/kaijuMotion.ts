import { MathUtils, Vector3 } from 'three'
import { strikeExtension, STRIKE_CONTACT_TIME, WINDUP_TIME } from './encounter'
import type { MonsterState } from './encounter'
import type { KickStyle, MonsterAttackKind, PunchStyle, StrikeHeight } from './types'

type ArmFrame = readonly [number, number, number, number, number, number]

interface StrikePose {
  windup: ArmFrame
  contact: ArmFrame
}

const SINGLE: StrikePose = {
  windup: [0.72, 0.04, -0.48, 0.18, 0.71, 0.72],
  contact: [0.12, 0.13, 1, -0.12, 0.08, 1],
}
const STRIKES: Record<MonsterAttackKind, StrikePose> = {
  'melee': SINGLE,
  'melee-high': {
    windup: [0.78, 0.62, -0.35, 0.45, 0.85, 0.25],
    contact: [-0.55, 0.45, 1.2, -0.9, 0.38, 0.88],
  },
  'melee-low': {
    windup: [0.65, -0.85, -0.35, 0.4, -0.72, 0.6],
    contact: [-0.25, -0.68, 1.3, -0.35, -0.58, 0.95],
  },
  charge: {
    windup: [0.63, -0.5, -0.48, 0.38, 0.65, 0.67],
    contact: [0.29, -0.24, 1, 0.06, -0.15, 1],
  },
  fireball: {
    windup: [0.68, -0.18, 0.16, -0.18, 0.74, 0.45],
    contact: [0.76, -0.18, 0.65, -0.16, 0.28, 0.97],
  },
  'dark-beam': {
    windup: [0.76, 0.1, -0.35, 0.38, 0.73, 0.48],
    contact: [0.54, -0.46, 0.79, -0.27, 0.13, 1],
  },
  illusion: SINGLE,
}

const arm = new Vector3()
const elbow = new Vector3()

export function sampleKaijuStrike(
  state: 'windup' | 'attack',
  attack: MonsterAttackKind,
  time: number,
  side: number,
  upper: Vector3,
  lower: Vector3,
) {
  if (attack === 'melee' && side < 0) return
  const { windup, contact } = STRIKES[attack]
  const anticipation = MathUtils.smoothstep(time, 0, WINDUP_TIME)
  const extension = strikeExtension(time)
  const blendTo = (frame: ArmFrame, weight: number) => {
    arm.set(side * frame[0], frame[1], frame[2])
    elbow.set(side * frame[3], frame[4], frame[5])
    upper.lerp(arm, weight)
    lower.lerp(elbow, weight)
  }
  if (state === 'windup') {
    blendTo(windup, anticipation)
  } else {
    if (time <= STRIKE_CONTACT_TIME) blendTo(windup, 1)
    blendTo(contact, extension)
  }
}

/** 身体先起势，躯干与附肢随后在同一命中节拍展开。 */
export function kaijuBodyMotion(state: MonsterState, time: number, attack: MonsterAttackKind) {
  if (state === 'windup') return -MathUtils.smoothstep(time, 0, WINDUP_TIME)
  if (state === 'attack') {
    const extension = strikeExtension(time)
    return time < STRIKE_CONTACT_TIME ? extension * 2 - 1 : extension
  }
  if (state === 'roaring') return Math.sin(Math.PI * Math.min(1, time / 1.05))
  if (state === 'stunned') return -0.65
  if (state === 'absorbing' || state === 'guarding' || state === 'grapple') return -0.35
  if (state === 'finisher-hit' || state === 'hit') return -Math.exp(-time * 5)
  if (state === 'thrown' || state === 'dying') return MathUtils.smoothstep(time, 0, 0.65)
  if (state === 'recovering' || state === 'entering') return -(1 - MathUtils.smoothstep(time, 0, attack === 'charge' ? 0.8 : 0.5))
  return 0
}

/** Separate the short armor glint from the slower travel and settling of body mass. */
export function impactEnvelope(age: number, strength: number, guard = false): number {
  const rise = guard ? 0.045 : 0.055 + strength * 0.025
  const settle = guard ? 0.21 : 0.23 + strength * 0.12
  return strength * MathUtils.smoothstep(age, 0, rise)
    * (1 - MathUtils.smoothstep(age, rise, settle))
}

// 角度用弧度，退步用场景单位。受力方向由招式决定，实际接触高度决定受力部位。
const IMPULSES = {
  jab:        { retreat: 1.05, pitch: -0.14, twist: 0.18, fold: 0.10, spread: 0.44 },
  palm:       { retreat: 1.85, pitch: -0.20, twist: 0.04, fold: 0.10, spread: 0.76 },
  hook:       { retreat: 0.95, pitch: -0.06, twist: 0.55, fold: 0.14, spread: 0.74 },
  uppercut:   { retreat: 1.45, pitch: -0.32, twist: 0.14, fold: 0.05, spread: 0.95 },
  chop:       { retreat: 1.15, pitch:  0.02, twist: 0.20, fold: 0.62, spread: 0.15 },
  frontKick:  { retreat: 2.75, pitch: -0.21, twist: 0.05, fold: 0.24, spread: 0.92 },
  roundhouse: { retreat: 1.65, pitch: -0.12, twist: 0.62, fold: 0.18, spread: 1.00 },
  knee:       { retreat: 1.85, pitch: -0.06, twist: 0.08, fold: 0.52, spread: 0.08 },
} satisfies Record<PunchStyle | KickStyle, { retreat: number; pitch: number; twist: number; fold: number; spread: number }>

export const REST_REACTION = {
  retreat: 0, pitch: 0, yaw: 0, roll: 0, chest: 0, twist: 0, head: 0, face: 0,
  bend: 0, step: 0, arms: 0, clutch: 0,
}

const REACTION_KEYS = Object.keys(REST_REACTION) as (keyof typeof REST_REACTION)[]

export function sampleMeleeReaction(
  style: PunchStyle | KickStyle, height: StrikeHeight, side: number, strength: number, age: number,
  previous: typeof REST_REACTION,
) {
  const duration = 0.24 + 0.32 * strength
  const t = age / duration
  if (t >= 1) return REST_REACTION
  const force = IMPULSES[style]
  const pulse = (start: number, peak: number, end: number) =>
    strength * MathUtils.smoothstep(t, start, peak) * (1 - MathUtils.smoothstep(t, peak, end))
  // 头肩先偏转，重心随后退出，支撑腿在回正之前接住重量。
  const snap = pulse(0, 0.13, 0.55)
  const torso = pulse(0, 0.24, 0.78)
  const travel = pulse(0.04, 0.38, 1)
  const catchWeight = pulse(0.22, 0.53, 1)
  const low = height === 'low'
  const high = height === 'high'
  const lift = style === 'uppercut'
  const fold = low ? Math.max(0.48, force.fold) : force.fold
  const turn = force.twist * side
  const pose = {
    retreat: force.retreat * travel,
    pitch: (force.pitch + (low ? 0.06 : 0)) * torso + 0.06 * catchWeight,
    yaw: turn * torso * 0.53,
    roll: -side * (low ? 0.15 : 0.04 + force.twist * 0.18) * torso,
    chest: (force.pitch + fold * 0.54) * snap + fold * 0.2 * catchWeight,
    twist: turn * (snap * 0.52 + torso * 0.28),
    head: (lift ? -0.55 : style === 'chop' ? 0.38 : high ? -0.4 : -0.12) * snap + 0.16 * catchWeight,
    face: (turn * 0.66 + side * (high ? 0.27 : 0.06)) * snap,
    bend: fold * torso + (0.14 + strength * 0.16) * catchWeight,
    step: side * force.retreat * (pulse(0.08, 0.31, 0.64) - 0.46 * pulse(0.52, 0.72, 1)),
    arms: force.spread * pulse(0.02, 0.26, 0.76),
    clutch: fold * pulse(0.13, 0.4, 0.95),
  }
  // 连打从上一击尚未收完的姿态衔接，避免命中帧跳回直立。
  if (previous !== REST_REACTION && t < 0.24) {
    const remaining = 1 - MathUtils.smoothstep(t, 0, 0.24)
    for (const key of REACTION_KEYS) pose[key] += previous[key] * remaining
  }
  return pose
}
