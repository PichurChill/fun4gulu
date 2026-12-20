import type { HeroAction } from './types'

interface StrikeTiming {
  keyboard: number
  camera: number
  /** 收招到此进度时，可以接下一招。 */
  chain: number
}

const JAB = { keyboard: 0.64, camera: 0.56, chain: 0.74 }
const HOOK = { keyboard: 0.77, camera: 0.67, chain: 0.77 }
const CHOP = { keyboard: 0.73, camera: 0.63, chain: 0.76 }
const UPPERCUT = { keyboard: 0.88, camera: 0.75, chain: 0.80 }
const HEAVY = { keyboard: 0.83, camera: 0.72, chain: 0.80 }
const PALM = { keyboard: 0.66, camera: 0.57, chain: 0.75 }
const FRONT_KICK = { keyboard: 0.84, camera: 0.71, chain: 0.83 }
const KNEE = { keyboard: 0.71, camera: 0.62, chain: 0.78 }
const ROUNDHOUSE = { keyboard: 0.98, camera: 0.84, chain: 0.87 }

export const STRIKE_TIMING = {
  'punch-left': JAB,
  'punch-right': JAB,
  'hook-left': HOOK,
  'hook-right': HOOK,
  'chop-left': CHOP,
  'chop-right': CHOP,
  'uppercut-left': UPPERCUT,
  'uppercut-right': UPPERCUT,
  'punch-heavy-left': HEAVY,
  'punch-heavy': HEAVY,
  'palm-left': PALM,
  'palm-right': PALM,
  'kick-left': FRONT_KICK,
  'kick-right': FRONT_KICK,
  'knee-left': KNEE,
  'knee-right': KNEE,
  'roundhouse-left': ROUNDHOUSE,
  'roundhouse-right': ROUNDHOUSE,
} satisfies Partial<Record<HeroAction, StrikeTiming>>

export type TimedStrike = keyof typeof STRIKE_TIMING

export const KEYBOARD_STRIKE_PHASE = { start: 0.22, peak: 0.32, end: 0.42 }
export const CAMERA_STRIKE_PHASE = { start: 0.08, peak: 0.17, end: 0.34 }
