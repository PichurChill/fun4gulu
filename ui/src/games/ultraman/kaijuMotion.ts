import { MathUtils, Vector3 } from 'three'
import { strikeExtension, STRIKE_CONTACT_TIME, WINDUP_TIME } from './encounter'
import type { MonsterState } from './encounter'
import type { MonsterAttackKind } from './types'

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
  if (state === 'staggered' || state === 'stunned') return -0.65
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
