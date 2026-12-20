import * as THREE from 'three'
import type { HeroAction, HeroId, HeroStance } from './types'

export type Vec3Tuple = [number, number, number]

export const PHOTON_EDGE_WINDUP = 0.32

export interface ArmPose {
  upper: Vec3Tuple
  lower: Vec3Tuple
  palm: Vec3Tuple
  curl: number
  splay: number
}

export interface CustomLegsPose {
  thighL: Vec3Tuple
  shinL: Vec3Tuple
  normL: Vec3Tuple
  thighR: Vec3Tuple
  shinR: Vec3Tuple
  normR: Vec3Tuple
}

export interface HeroPoseFrame {
  rootYaw: number
  extraFlipPitch: number
  hipYaw: number
  spineYaw: number
  spinePitch: number
  spineRoll: number
  lockHead: boolean
  legMode: 'athletic' | 'relaxed' | 'custom'
  crouchFlex: number
  jumpTuck: number
  strideWeight: number
  customLegs: CustomLegsPose | null
  armL: ArmPose
  armR: ArmPose
  lungeZ: number
  vaultY: number
}

export interface PoseKeyframe {
  t: number
  pose: PartialPosePatch
  ease?: 'linear' | 'smooth' | 'out-cubic' | 'in-cubic' | 'snap'
}

interface PartialPosePatch {
  rootYaw?: number
  extraFlipPitch?: number
  hipYaw?: number
  spineYaw?: number
  spinePitch?: number
  spineRoll?: number
  lockHead?: boolean
  legMode?: 'athletic' | 'relaxed' | 'custom'
  crouchFlex?: number
  jumpTuck?: number
  strideWeight?: number
  customLegs?: CustomLegsPose | null
  armL?: ArmPose
  armR?: ArmPose
  lungeZ?: number
  vaultY?: number
}

export interface StanceEvalContext {
  heroId: HeroId
  elapsedTime: number
  leanRatio: number
  crouchDepth: number
  beamArmSide: 'left' | 'right'
  discChargeSide: 'left' | 'right'
}

export interface ActionEvalContext extends StanceEvalContext {
  action: HeroAction
  progress: number
  actionTime: number
  instant: boolean
  baseStance: HeroStance
}

const GUARD_PALM_L: Vec3Tuple = [0.7, -0.55, 0.45]
const GUARD_PALM_R: Vec3Tuple = [-0.7, -0.55, 0.45]
const PUNCH_PALM_DOWN: Vec3Tuple = [0, -1, 0.15]
const HOOK_PALM_L: Vec3Tuple = [0.65, -0.55, 0.45]
const HOOK_PALM_R: Vec3Tuple = [-0.65, -0.55, 0.45]
const UPPERCUT_PALM_L: Vec3Tuple = [0.35, 0.25, 0.9]
const UPPERCUT_PALM_R: Vec3Tuple = [-0.35, 0.25, 0.9]
const CHOP_PALM_L: Vec3Tuple = [0.85, -0.35, 0.2]
const CHOP_PALM_R: Vec3Tuple = [-0.85, -0.35, 0.2]
const PALM_PUSH_L: Vec3Tuple = [0.18, -0.82, -0.54]
const PALM_PUSH_R: Vec3Tuple = [-0.18, -0.82, -0.54]

const RELAXED_PALM_L: Vec3Tuple = [0.92, -0.18, 0.34]
const RELAXED_PALM_R: Vec3Tuple = [-0.92, -0.18, 0.34]

function normTuple(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len < 1e-6) return [0, -1, 0]
  return [v[0] / len, v[1] / len, v[2] / len]
}

/** 方向向量球面插值：弧线饱满匀称，避免大角度挥臂/摆拳在中段缩水变僵硬 */
export function slerpTuple(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  const k = THREE.MathUtils.clamp(t, 0, 1)
  if (k <= 0.0001) return normTuple(a)
  if (k >= 0.9999) return normTuple(b)
  const na = normTuple(a)
  const nb = normTuple(b)
  const dot = THREE.MathUtils.clamp(na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2], -1, 1)
  if (dot > 0.9992) {
    return normTuple([
      na[0] + (nb[0] - na[0]) * k,
      na[1] + (nb[1] - na[1]) * k,
      na[2] + (nb[2] - na[2]) * k,
    ])
  }
  const omega = Math.acos(dot)
  const sinOmega = Math.sin(omega)
  if (sinOmega < 1e-5) {
    return normTuple([
      na[0] + (nb[0] - na[0]) * k,
      na[1] + (nb[1] - na[1]) * k,
      na[2] + (nb[2] - na[2]) * k,
    ])
  }
  const w0 = Math.sin((1 - k) * omega) / sinOmega
  const w1 = Math.sin(k * omega) / sinOmega
  return normTuple([
    na[0] * w0 + nb[0] * w1,
    na[1] * w0 + nb[1] * w1,
    na[2] * w0 + nb[2] * w1,
  ])
}

function applyEase(t: number, ease: PoseKeyframe['ease'] = 'smooth'): number {
  const u = THREE.MathUtils.clamp(t, 0, 1)
  switch (ease) {
    case 'linear':
      return u
    case 'out-cubic':
      return 1 - Math.pow(1 - u, 3)
    case 'in-cubic':
      return u * u * u
    case 'snap':
      return 1 - Math.pow(1 - u, 4)
    case 'smooth':
    default:
      return u * u * (3 - 2 * u)
  }
}

export function clonePoseFrame(p: HeroPoseFrame): HeroPoseFrame {
  return {
    ...p,
    customLegs: p.customLegs
      ? {
          thighL: [...p.customLegs.thighL],
          shinL: [...p.customLegs.shinL],
          normL: [...p.customLegs.normL],
          thighR: [...p.customLegs.thighR],
          shinR: [...p.customLegs.shinR],
          normR: [...p.customLegs.normR],
        }
      : null,
    armL: {
      upper: [...p.armL.upper],
      lower: [...p.armL.lower],
      palm: [...p.armL.palm],
      curl: p.armL.curl,
      splay: p.armL.splay,
    },
    armR: {
      upper: [...p.armR.upper],
      lower: [...p.armR.lower],
      palm: [...p.armR.palm],
      curl: p.armR.curl,
      splay: p.armR.splay,
    },
  }
}

function blendArm(a: ArmPose, b: ArmPose, t: number): ArmPose {
  return {
    upper: slerpTuple(a.upper, b.upper, t),
    lower: slerpTuple(a.lower, b.lower, t),
    palm: slerpTuple(a.palm, b.palm, t),
    curl: THREE.MathUtils.lerp(a.curl, b.curl, t),
    splay: THREE.MathUtils.lerp(a.splay, b.splay, t),
  }
}

/** 构造默认双腿方向（当一侧使用站姿模式、另一侧使用自定义腿部时无缝过渡） */
function defaultStandingLegs(crouchFlex = 0.08, relaxed = false): CustomLegsPose {
  const spread = relaxed ? 0.1 : 0.15
  const flex = relaxed ? 0.02 : THREE.MathUtils.clamp(crouchFlex, 0, 0.85)
  return {
    thighL: normTuple([-spread, -0.97 + flex * 0.34, (relaxed ? -0.05 : -0.22) - flex * 0.36]),
    shinL: normTuple([-spread * 0.8, -0.98 + flex * 0.25, (relaxed ? 0.05 : 0.16) + flex * 0.44]),
    normL: normTuple([-spread, 0, -1]),
    thighR: normTuple([spread, -0.97 + flex * 0.32, (relaxed ? -0.03 : -0.06) - flex * 0.3]),
    shinR: normTuple([spread * 0.85, -0.98 + flex * 0.24, (relaxed ? 0.05 : 0.16) + flex * 0.42]),
    normR: normTuple([spread, 0, -1]),
  }
}

function blendCustomLegs(a: CustomLegsPose, b: CustomLegsPose, t: number): CustomLegsPose {
  return {
    thighL: slerpTuple(a.thighL, b.thighL, t),
    shinL: slerpTuple(a.shinL, b.shinL, t),
    normL: slerpTuple(a.normL, b.normL, t),
    thighR: slerpTuple(a.thighR, b.thighR, t),
    shinR: slerpTuple(a.shinR, b.shinR, t),
    normR: slerpTuple(a.normR, b.normR, t),
  }
}

/** 姿态级 CrossFade 混合：保证任何动作/站姿切换全程丝滑连贯 */
export function blendHeroPose(a: HeroPoseFrame, b: HeroPoseFrame, rawT: number): HeroPoseFrame {
  const t = THREE.MathUtils.clamp(rawT, 0, 1)
  if (t <= 0.0001) return clonePoseFrame(a)
  if (t >= 0.9999) return clonePoseFrame(b)

  let legMode: HeroPoseFrame['legMode'] = t < 0.5 ? a.legMode : b.legMode
  let customLegs: CustomLegsPose | null = null
  if (a.legMode === 'custom' || b.legMode === 'custom') {
    const legsA = a.customLegs ?? defaultStandingLegs(a.crouchFlex, a.legMode === 'relaxed')
    const legsB = b.customLegs ?? defaultStandingLegs(b.crouchFlex, b.legMode === 'relaxed')
    customLegs = blendCustomLegs(legsA, legsB, t)
    legMode = 'custom'
  }

  return {
    rootYaw: THREE.MathUtils.lerp(a.rootYaw, b.rootYaw, t),
    extraFlipPitch: THREE.MathUtils.lerp(a.extraFlipPitch, b.extraFlipPitch, t),
    hipYaw: THREE.MathUtils.lerp(a.hipYaw, b.hipYaw, t),
    spineYaw: THREE.MathUtils.lerp(a.spineYaw, b.spineYaw, t),
    spinePitch: THREE.MathUtils.lerp(a.spinePitch, b.spinePitch, t),
    spineRoll: THREE.MathUtils.lerp(a.spineRoll, b.spineRoll, t),
    lockHead: t < 0.5 ? a.lockHead : b.lockHead,
    legMode,
    crouchFlex: THREE.MathUtils.lerp(a.crouchFlex, b.crouchFlex, t),
    jumpTuck: THREE.MathUtils.lerp(a.jumpTuck, b.jumpTuck, t),
    strideWeight: THREE.MathUtils.lerp(a.strideWeight, b.strideWeight, t),
    customLegs,
    armL: blendArm(a.armL, b.armL, t),
    armR: blendArm(a.armR, b.armR, t),
    lungeZ: THREE.MathUtils.lerp(a.lungeZ, b.lungeZ, t),
    vaultY: THREE.MathUtils.lerp(a.vaultY, b.vaultY, t),
  }
}

function mergePatch(base: HeroPoseFrame, patch: PartialPosePatch): HeroPoseFrame {
  return {
    rootYaw: patch.rootYaw ?? base.rootYaw,
    extraFlipPitch: patch.extraFlipPitch ?? base.extraFlipPitch,
    hipYaw: patch.hipYaw ?? base.hipYaw,
    spineYaw: patch.spineYaw ?? base.spineYaw,
    spinePitch: patch.spinePitch ?? base.spinePitch,
    spineRoll: patch.spineRoll ?? base.spineRoll,
    lockHead: patch.lockHead ?? base.lockHead,
    legMode: patch.legMode ?? base.legMode,
    crouchFlex: patch.crouchFlex ?? base.crouchFlex,
    jumpTuck: patch.jumpTuck ?? base.jumpTuck,
    strideWeight: patch.strideWeight ?? base.strideWeight,
    customLegs: patch.customLegs !== undefined ? patch.customLegs : base.customLegs,
    armL: patch.armL ?? base.armL,
    armR: patch.armR ?? base.armR,
    lungeZ: patch.lungeZ ?? base.lungeZ,
    vaultY: patch.vaultY ?? base.vaultY,
  }
}

/** 多关键帧时间轴采样器：按当前进度找到所在区间并做缓动 + 球面向量插值 */
function sampleKeyframes(
  base: HeroPoseFrame,
  frames: readonly PoseKeyframe[],
  progress: number,
): HeroPoseFrame {
  const p = THREE.MathUtils.clamp(progress, 0, 1)
  if (frames.length === 0) return base
  if (frames.length === 1 || p <= frames[0]!.t) {
    return mergePatch(base, frames[0]!.pose)
  }
  const last = frames[frames.length - 1]!
  if (p >= last.t) {
    return mergePatch(base, last.pose)
  }
  for (let i = 0; i < frames.length - 1; i++) {
    const k0 = frames[i]!
    const k1 = frames[i + 1]!
    if (p >= k0.t && p <= k1.t) {
      const span = Math.max(1e-5, k1.t - k0.t)
      const localT = applyEase((p - k0.t) / span, k1.ease ?? 'smooth')
      const f0 = mergePatch(base, k0.pose)
      const f1 = mergePatch(base, k1.pose)
      return blendHeroPose(f0, f1, localT)
    }
  }
  return mergePatch(base, last.pose)
}

/** 英雄专属特摄战斗准备双臂架势（8 位光之战士各有鲜明个性） */
function getCombatArmsForHero(heroId: HeroId, breath: number): { armL: ArmPose; armR: ArmPose; hipYaw: number } {
  const sway = breath * 0.036
  if (heroId === 'tiga') {
    return {
      hipYaw: -0.12,
      armL: {
        upper: [-0.32, -0.18 + sway, -0.92],
        lower: [0.18, 0.48 + sway, -0.86],
        palm: [0.86, -0.15, 0.48],
        curl: 0.16,
        splay: 0.18,
      },
      armR: {
        upper: [0.54, -0.52 - sway, -0.66],
        lower: [-0.22, 0.28 - sway, -0.92],
        palm: GUARD_PALM_R,
        curl: 0.95,
        splay: 0,
      },
    }
  }
  if (heroId === 'zero') {
    return {
      hipYaw: 0.16,
      armL: {
        upper: [-0.42, -0.12 + sway, -0.88],
        lower: [0.32, 0.62 + sway, -0.72],
        palm: GUARD_PALM_L,
        curl: 0.94,
        splay: 0,
      },
      armR: {
        upper: [0.48, -0.26 - sway, -0.84],
        lower: [-0.28, 0.56 - sway, -0.78],
        palm: GUARD_PALM_R,
        curl: 0.96,
        splay: 0,
      },
    }
  }
  if (heroId === 'dyna') {
    return {
      hipYaw: -0.06,
      armL: {
        upper: [-0.56, -0.36 + sway, -0.74],
        lower: [0.34, 0.4 + sway, -0.85],
        palm: GUARD_PALM_L,
        curl: 0.98,
        splay: 0,
      },
      armR: {
        upper: [0.58, -0.4 - sway, -0.7],
        lower: [-0.34, 0.36 - sway, -0.86],
        palm: GUARD_PALM_R,
        curl: 0.98,
        splay: 0,
      },
    }
  }
  if (heroId === 'gaia') {
    return {
      hipYaw: -0.08,
      armL: {
        upper: [-0.5, -0.44 + sway, -0.74],
        lower: [0.24, 0.34 + sway, -0.9],
        palm: GUARD_PALM_L,
        curl: 0.98,
        splay: 0,
      },
      armR: {
        upper: [0.54, -0.48 - sway, -0.68],
        lower: [-0.28, 0.3 - sway, -0.9],
        palm: GUARD_PALM_R,
        curl: 0.98,
        splay: 0,
      },
    }
  }
  if (heroId === 'blazar') {
    return {
      hipYaw: 0.08,
      armL: {
        upper: [-0.52, -0.26 + sway, -0.8],
        lower: [0.18, 0.38 + sway, -0.9],
        palm: [0.75, -0.5, 0.42],
        curl: 0.42,
        splay: 0.38,
      },
      armR: {
        upper: [0.56, -0.34 - sway, -0.75],
        lower: [-0.22, 0.32 - sway, -0.92],
        palm: [-0.75, -0.5, 0.42],
        curl: 0.45,
        splay: 0.38,
      },
    }
  }
  if (heroId === 'rosso') {
    return {
      hipYaw: -0.08,
      armL: {
        upper: [-0.44, -0.24 + sway, -0.86],
        lower: [0.28, 0.56 + sway, -0.78],
        palm: GUARD_PALM_L,
        curl: 0.96,
        splay: 0,
      },
      armR: {
        upper: [0.5, -0.38 - sway, -0.78],
        lower: [-0.26, 0.42 - sway, -0.86],
        palm: GUARD_PALM_R,
        curl: 0.96,
        splay: 0,
      },
    }
  }
  if (heroId === 'blu') {
    return {
      hipYaw: 0.1,
      armL: {
        upper: [-0.36, -0.18 + sway, -0.9],
        lower: [0.22, 0.52 + sway, -0.82],
        palm: [0.84, -0.2, 0.48],
        curl: 0.22,
        splay: 0.22,
      },
      armR: {
        upper: [0.46, -0.34 - sway, -0.82],
        lower: [-0.2, 0.44 - sway, -0.86],
        palm: [-0.82, -0.25, 0.48],
        curl: 0.35,
        splay: 0.2,
      },
    }
  }
  // 泽塔默认双刃快反架势
  return {
    hipYaw: -0.05,
    armL: {
      upper: [-0.38, -0.22 + sway, -0.9],
      lower: [0.22, 0.54 + sway, -0.8],
      palm: [0.82, -0.35, 0.45],
      curl: 0.35,
      splay: 0.12,
    },
    armR: {
      upper: [0.48, -0.36 - sway, -0.8],
      lower: [-0.24, 0.42 - sway, -0.88],
      palm: GUARD_PALM_R,
      curl: 0.9,
      splay: 0,
    },
  }
}

/** 计算持续基础姿态帧（共 10 种全覆盖，随呼吸律动自然鲜活） */
export function evaluateStancePose(stance: HeroStance, ctx: StanceEvalContext): HeroPoseFrame {
  const breath = Math.sin(ctx.elapsedTime * 2.5)
  const slowSway = Math.sin(ctx.elapsedTime * 1.4)
  const combat = getCombatArmsForHero(ctx.heroId, breath)

  const combatBase: HeroPoseFrame = {
    rootYaw: 0,
    extraFlipPitch: 0,
    hipYaw: combat.hipYaw,
    spineYaw: slowSway * 0.03,
    spinePitch: 0.08 + breath * 0.015,
    spineRoll: -ctx.leanRatio * 0.11,
    lockHead: true,
    legMode: 'athletic',
    crouchFlex: 0.1 + breath * 0.02,
    jumpTuck: 0,
    strideWeight: 1,
    customLegs: null,
    armL: combat.armL,
    armR: combat.armR,
    lungeZ: 0,
    vaultY: 0,
  }

  switch (stance) {
    case 'relaxed': {
      // 垂手自然站立：双臂自然垂于体侧微前弧、挺胸呼吸、脚部舒展自然踩地
      const b = breath * 0.016
      return {
        ...combatBase,
        hipYaw: 0,
        spineYaw: slowSway * 0.02,
        spinePitch: 0.02 + b,
        spineRoll: -ctx.leanRatio * 0.08,
        legMode: 'relaxed',
        crouchFlex: 0.02 + Math.max(0, breath) * 0.01,
        armL: {
          upper: [-0.19 - b * 0.4, -0.97, -0.08],
          lower: [-0.11, -0.96, -0.24],
          palm: RELAXED_PALM_L,
          curl: 0.34,
          splay: 0.12,
        },
        armR: {
          upper: [0.19 + b * 0.4, -0.97, -0.08],
          lower: [0.11, -0.96, -0.24],
          palm: RELAXED_PALM_R,
          curl: 0.34,
          splay: 0.12,
        },
      }
    }

    case 'high-guard': {
      // 双拳高位护头抱架：双肘收胸、双拳紧护下颌两侧
      const sway = breath * 0.028
      return {
        ...combatBase,
        hipYaw: -0.06,
        spinePitch: 0.14 + breath * 0.014,
        crouchFlex: 0.18 + breath * 0.02,
        armL: {
          upper: [-0.34, -0.14 + sway, -0.92],
          lower: [0.22, 0.82 + sway, -0.52],
          palm: [0.48, -0.15, 0.86],
          curl: 0.98,
          splay: 0,
        },
        armR: {
          upper: [0.34, -0.14 - sway, -0.92],
          lower: [-0.22, 0.82 - sway, -0.52],
          palm: [-0.48, -0.15, 0.86],
          curl: 0.98,
          splay: 0,
        },
      }
    }

    case 'guard': {
      // 双臂胸前交叉奥特屏障防御架势
      return {
        ...combatBase,
        hipYaw: 0,
        spineYaw: 0,
        spinePitch: 0.11 + breath * 0.01,
        crouchFlex: 0.22,
        armL: {
          upper: [-0.26, -0.1, -0.95],
          lower: [0.56, 0.8, -0.2],
          palm: [0.3, -0.1, 0.95],
          curl: 0.22,
          splay: 0,
        },
        armR: {
          upper: [0.26, -0.1, -0.95],
          lower: [-0.56, 0.8, -0.2],
          palm: [-0.3, -0.1, 0.95],
          curl: 0.22,
          splay: 0,
        },
      }
    }

    case 'crouch': {
      // 深蹲潜伏：大幅压低重心屈膝，双臂护胸前
      const depth = THREE.MathUtils.clamp(0.58 + ctx.crouchDepth * 0.26, 0.56, 0.84)
      return {
        ...combatBase,
        hipYaw: -0.04,
        spinePitch: 0.36 + breath * 0.015,
        crouchFlex: depth,
        strideWeight: 0.55,
        armL: {
          upper: [-0.48, -0.22, -0.84],
          lower: [0.3, 0.56, -0.76],
          palm: GUARD_PALM_L,
          curl: 0.9,
          splay: 0,
        },
        armR: {
          upper: [0.48, -0.22, -0.84],
          lower: [-0.3, 0.56, -0.76],
          palm: GUARD_PALM_R,
          curl: 0.9,
          splay: 0,
        },
      }
    }

    case 'beam-ready': {
      // 经典 L / 十字光线蓄力起手势（自适应左右竖臂）
      const isLeftMain = ctx.beamArmSide === 'left'
      const sx = isLeftMain ? -1 : 1
      const mainArm: ArmPose = {
        upper: [sx * 0.24, -0.18, -0.95],
        lower: [-sx * 0.04, 0.99, -0.1],
        palm: [-sx * 0.95, 0, 0.3],
        curl: 0,
        splay: 0,
      }
      const crossArm: ArmPose = {
        upper: [-sx * 0.34, -0.26, -0.9],
        lower: [sx * 0.96, 0.05, -0.24],
        palm: [0, 0.15, 0.98],
        curl: 0,
        splay: 0,
      }
      return {
        ...combatBase,
        hipYaw: -sx * 0.08,
        spineYaw: 0,
        spinePitch: -0.05,
        crouchFlex: 0.22,
        strideWeight: 0.3,
        armL: isLeftMain ? mainArm : crossArm,
        armR: isLeftMain ? crossArm : mainArm,
      }
    }

    case 'disc-ready': {
      // 单手高举凝聚八分光轮姿态（保留自然外展弧度，避免大臂贴耳挤压腋下）
      const isLeft = ctx.discChargeSide === 'left'
      const sx = isLeft ? -1 : 1
      const pulse = Math.sin(ctx.elapsedTime * 14) * 0.025
      const activeArm: ArmPose = {
        upper: [sx * 0.42, 0.88 + pulse, -0.2],
        lower: [sx * 0.2, 0.96, -0.18],
        palm: [-sx * 0.38, -0.16, -0.91],
        curl: 0,
        splay: 0,
      }
      const idleArm: ArmPose = {
        upper: [-sx * 0.46, -0.52, -0.62],
        lower: [sx * 0.25, 0.3, -0.92],
        palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
        curl: 0.92,
        splay: 0,
      }
      return {
        ...combatBase,
        hipYaw: sx * 0.12,
        spineYaw: sx * 0.14,
        spinePitch: -0.04,
        crouchFlex: 0.16,
        armL: isLeft ? activeArm : idleArm,
        armR: isLeft ? idleArm : activeArm,
      }
    }

    case 'spread-ready': {
      // 双臂水平展翼集能姿态
      const pulse = Math.sin(ctx.elapsedTime * 14) * 0.04
      return {
        ...combatBase,
        hipYaw: 0,
        spineYaw: 0,
        spinePitch: -0.15,
        crouchFlex: 0.16,
        strideWeight: 0.35,
        armL: {
          upper: [-0.96, 0.14 + pulse, -0.2],
          lower: [-0.98, 0.18 + pulse, -0.14],
          palm: [0, 0.35, -0.92],
          curl: 0,
          splay: 0.1,
        },
        armR: {
          upper: [0.96, 0.14 + pulse, -0.2],
          lower: [0.98, 0.18 + pulse, -0.14],
          palm: [0, 0.35, -0.92],
          curl: 0,
          splay: 0.1,
        },
      }
    }

    case 'transform-ready': {
      // 单臂擎天举变身器姿态（自然斜上举起，锁骨与三角肌顺滑延展）
      return {
        ...combatBase,
        hipYaw: 0.12,
        spineYaw: 0.1,
        spinePitch: -0.06,
        crouchFlex: 0.06,
        armR: {
          upper: [0.34, 0.9, -0.26],
          lower: [0.16, 0.97, -0.18],
          palm: [-0.36, -0.18, -0.91],
          curl: 0.95,
          splay: 0,
        },
        armL: {
          upper: [-0.46, -0.58, -0.62],
          lower: [0.22, 0.24, -0.92],
          palm: GUARD_PALM_L,
          curl: 0.9,
          splay: 0,
        },
      }
    }

    case 'type-ready': {
      // 双手额顶交叉形态切换蓄能姿态
      return {
        ...combatBase,
        hipYaw: 0,
        spineYaw: 0,
        spinePitch: -0.1,
        crouchFlex: 0.14,
        armL: {
          upper: [-0.36, 0.62, -0.68],
          lower: [0.56, 0.78, -0.24],
          palm: [0.25, -0.35, 0.9],
          curl: 0.18,
          splay: 0,
        },
        armR: {
          upper: [0.36, 0.62, -0.68],
          lower: [-0.56, 0.78, -0.24],
          palm: [-0.25, -0.35, 0.9],
          curl: 0.18,
          splay: 0,
        },
      }
    }

    case 'combat':
    default:
      return combatBase
  }
}

/** 推荐的动作切换 CrossFade 时长（秒）：出招迅捷干脆、站姿切换舒展丝滑 */
export function getPoseBlendDuration(action: HeroAction, stance: HeroStance, instant = false): number {
  if (action !== 'idle') {
    if (
      action.startsWith('punch-') ||
      action.startsWith('hook-') ||
      action.startsWith('uppercut-') ||
      action.startsWith('chop-') ||
      action.startsWith('palm-') ||
      action.startsWith('combo-')
    ) {
      return instant ? 0.055 : 0.08
    }
    if (
      action === 'knee-left' ||
      action === 'knee-right' ||
      action === 'kick-left' ||
      action === 'kick-right' ||
      action === 'roundhouse-left' ||
      action === 'roundhouse-right' ||
      action === 'jump' ||
      action === 'jump-kick'
    ) {
      return 0.09
    }
    if (action === 'guard-parry' || action === 'dodge-left' || action === 'dodge-right' || action === 'crouch-dodge') {
      return 0.075
    }
    if (action.startsWith('hit')) return 0.05
    if (action === 'beam' || action === 'disc' || action === 'beam-spread') return 0.11
    return 0.14
  }

  // 持续基础姿态之间的丝滑融合时长
  if (stance === 'guard' || stance === 'beam-ready') return 0.1
  if (stance === 'crouch' || stance === 'high-guard' || stance === 'disc-ready') return 0.14
  if (stance === 'relaxed') return 0.24
  return 0.18
}

/** 动作时间轴：体感瞬发模式下自动跳过前段冗余蓄势，零延迟直入爆发 */
function mapActionProgress(progress: number, instant: boolean, skipStart = 0.13): number {
  const p = THREE.MathUtils.clamp(progress, 0, 1)
  if (!instant) return p
  return skipStart + (1 - skipStart) * p
}

/** 计算多关键帧预设招式姿态帧（全套特摄武术动力链，所有动作行云流水且落地归零） */
export function evaluateActionPose(ctx: ActionEvalContext): HeroPoseFrame {
  const stanceBase = evaluateStancePose(ctx.baseStance, ctx)
  const combatBase = evaluateStancePose('combat', ctx)
  const { action, progress, instant, elapsedTime } = ctx

  if (action === 'idle') {
    return stanceBase
  }

  // ---- 1. 左右直拳 & 重直拳（多关键帧：转肩蓄势 → 拧腰爆刺 → 极点定格 → 弹性回架） ----
  if (action.startsWith('punch-') || action === 'combo-1') {
    const left = action === 'punch-left' || action === 'punch-heavy-left'
    const sign = left ? -1 : 1
    const striking = left ? 'armL' : 'armR'
    const guarding = left ? 'armR' : 'armL'
    const heavy = action === 'punch-heavy' || action === 'punch-heavy-left'
    const p = mapActionProgress(progress, instant, heavy ? 0.08 : 0.14)
    const lift = heavy ? 0.24 : 0.14
    const guardArm: ArmPose = {
      upper: [-sign * 0.56, -0.42, -0.48],
      lower: [sign * 0.36, 0.48, -0.78],
      palm: left ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 1,
      splay: 0,
    }
    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sign * 0.14,
          spineYaw: -sign * 0.24,
          spinePitch: 0.12,
          crouchFlex: 0.14,
          lungeZ: -0.2,
          [striking]: { upper: [sign * 0.58, -0.44, -0.28], lower: [-sign * 0.14, 0.16, -0.96], palm: left ? GUARD_PALM_L : GUARD_PALM_R, curl: 1, splay: 0 },
          [guarding]: guardArm,
        },
      },
      {
        t: 0.18,
        ease: 'in-cubic',
        pose: {
          hipYaw: sign * 0.14,
          spineYaw: sign * 0.28,
          spinePitch: 0.18,
          crouchFlex: 0.24,
          lungeZ: heavy ? 1.4 : 1.0,
          [striking]: { upper: [sign * 0.24, -0.02, -0.96], lower: [-sign * 0.08, 0.08, -0.99], palm: PUNCH_PALM_DOWN, curl: 1, splay: 0 },
          [guarding]: guardArm,
        },
      },
      {
        t: 0.31,
        ease: 'snap',
        pose: {
          hipYaw: sign * (heavy ? 0.34 : 0.26),
          spineYaw: sign * (heavy ? 0.62 : 0.48),
          spinePitch: heavy ? 0.36 : 0.26,
          crouchFlex: heavy ? 0.34 : 0.26,
          lungeZ: heavy ? 2.85 : 2.15,
          [striking]: { upper: [sign * 0.05, lift, -0.99], lower: [-sign * 0.05, lift + 0.04, -0.99], palm: PUNCH_PALM_DOWN, curl: 1, splay: 0 },
          [guarding]: { upper: [-sign * 0.62, -0.46, -0.36], lower: [sign * 0.4, 0.46, -0.78], palm: left ? GUARD_PALM_R : GUARD_PALM_L, curl: 1, splay: 0 },
        },
      },
      {
        t: 0.44,
        ease: 'linear',
        pose: {
          hipYaw: sign * (heavy ? 0.32 : 0.24),
          spineYaw: sign * (heavy ? 0.58 : 0.44),
          spinePitch: heavy ? 0.34 : 0.24,
          crouchFlex: heavy ? 0.32 : 0.24,
          lungeZ: heavy ? 2.75 : 2.05,
          [striking]: { upper: [sign * 0.07, lift - 0.02, -0.99], lower: [-sign * 0.04, lift + 0.02, -0.99], palm: PUNCH_PALM_DOWN, curl: 1, splay: 0 },
          [guarding]: guardArm,
        },
      },
      {
        t: 0.72,
        ease: 'out-cubic',
        pose: {
          hipYaw: sign * 0.08,
          spineYaw: sign * 0.14,
          spinePitch: 0.14,
          crouchFlex: 0.16,
          lungeZ: 0.7,
          vaultY: 0,
          [striking]: { upper: [sign * 0.4, -0.34, -0.78], lower: [-sign * 0.18, 0.28, -0.92], palm: left ? GUARD_PALM_L : GUARD_PALM_R, curl: 0.96, splay: 0 },
          [guarding]: combatBase[guarding],
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 2. 左右摆拳（真实圆弧钩拳：外拉展肘 → 水平弧线横扫 → 拧腰收劲） ----
  if (action === 'hook-left' || action === 'combo-2' || action === 'hook-right') {
    const isLeft = action === 'hook-left' || action === 'combo-2'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.13)
    const guardOff: ArmPose = {
      upper: [-sx * 0.6, -0.46, -0.36],
      lower: [sx * 0.34, 0.42, -0.82],
      palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 1,
      splay: 0,
    }
    const hookPalm = isLeft ? HOOK_PALM_L : HOOK_PALM_R
    const activeArm = (u: Vec3Tuple, l: Vec3Tuple): ArmPose => ({
      upper: [sx * u[0], u[1], u[2]],
      lower: [sx * l[0], l[1], l[2]],
      palm: hookPalm,
      curl: 1,
      splay: 0,
    })
    const makeArms = (act: ArmPose) =>
      isLeft ? { armL: act, armR: guardOff } : { armL: guardOff, armR: act }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.22,
          spineYaw: -sx * 0.34,
          spinePitch: 0.14,
          spineRoll: -sx * 0.08,
          crouchFlex: 0.2,
          lungeZ: 0.2,
          ...makeArms(activeArm([0.92, 0.04, -0.26], [0.42, 0.14, -0.88])),
        },
      },
      {
        t: 0.2,
        ease: 'in-cubic',
        pose: {
          hipYaw: sx * 0.1,
          spineYaw: sx * 0.18,
          spinePitch: 0.2,
          spineRoll: sx * 0.06,
          crouchFlex: 0.28,
          lungeZ: 1.5,
          vaultY: 0.28,
          ...makeArms(activeArm([0.66, 0.14, -0.74], [-0.18, 0.16, -0.96])),
        },
      },
      {
        t: 0.35,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.36,
          spineYaw: sx * 0.64,
          spinePitch: 0.24,
          spineRoll: sx * 0.15,
          crouchFlex: 0.3,
          lungeZ: 2.45,
          vaultY: 0.38,
          ...makeArms(activeArm([0.16, 0.16, -0.96], [-0.78, 0.18, -0.58])),
        },
      },
      {
        t: 0.5,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.38,
          spineYaw: sx * 0.68,
          spinePitch: 0.22,
          spineRoll: sx * 0.14,
          crouchFlex: 0.26,
          lungeZ: 2.2,
          vaultY: 0.15,
          ...makeArms(activeArm([-0.04, 0.12, -0.98], [-0.88, 0.14, -0.42])),
        },
      },
      {
        t: 0.78,
        ease: 'smooth',
        pose: {
          hipYaw: sx * 0.12,
          spineYaw: sx * 0.2,
          spinePitch: 0.12,
          spineRoll: sx * 0.04,
          crouchFlex: 0.15,
          lungeZ: 0.6,
          vaultY: 0,
          ...makeArms(activeArm([0.38, -0.22, -0.84], [-0.26, 0.34, -0.88])),
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 3. 左右上勾拳（下潜蓄力 → 蹬地由下向上爆发旋勾 → 挺胸拔起） ----
  if (action === 'uppercut-right' || action === 'combo-3' || action === 'uppercut-left') {
    const isLeft = action === 'uppercut-left'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.12)
    const guardOff: ArmPose = {
      upper: [-sx * 0.6, -0.48, -0.38],
      lower: [sx * 0.36, 0.36, -0.84],
      palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 1,
      splay: 0,
    }
    const palm = isLeft ? UPPERCUT_PALM_L : UPPERCUT_PALM_R
    const activeArm = (u: Vec3Tuple, l: Vec3Tuple): ArmPose => ({
      upper: [sx * u[0], u[1], u[2]],
      lower: [sx * l[0], l[1], l[2]],
      palm,
      curl: 1,
      splay: 0,
    })
    const makeArms = (act: ArmPose) =>
      isLeft ? { armL: act, armR: guardOff } : { armL: guardOff, armR: act }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.2,
          spineYaw: -sx * 0.28,
          spinePitch: 0.34,
          spineRoll: sx * 0.12,
          crouchFlex: 0.44,
          lungeZ: 0.1,
          vaultY: 0,
          ...makeArms(activeArm([0.36, -0.82, -0.44], [-0.08, -0.42, -0.9])),
        },
      },
      {
        t: 0.2,
        ease: 'in-cubic',
        pose: {
          hipYaw: sx * 0.1,
          spineYaw: sx * 0.22,
          spinePitch: 0.12,
          spineRoll: -sx * 0.04,
          crouchFlex: 0.26,
          lungeZ: 1.5,
          vaultY: 0.48,
          ...makeArms(activeArm([0.28, -0.18, -0.94], [-0.12, 0.48, -0.86])),
        },
      },
      {
        t: 0.36,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.32,
          spineYaw: sx * 0.56,
          spinePitch: -0.14,
          spineRoll: -sx * 0.16,
          crouchFlex: 0.06,
          lungeZ: 2.35,
          vaultY: 1.05,
          ...makeArms(activeArm([0.2, 0.56, -0.8], [-0.18, 0.92, -0.34])),
        },
      },
      {
        t: 0.5,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.3,
          spineYaw: sx * 0.5,
          spinePitch: -0.1,
          spineRoll: -sx * 0.12,
          crouchFlex: 0.1,
          lungeZ: 2.1,
          vaultY: 0.72,
          ...makeArms(activeArm([0.22, 0.5, -0.82], [-0.2, 0.88, -0.42])),
        },
      },
      {
        t: 0.78,
        ease: 'smooth',
        pose: {
          hipYaw: sx * 0.08,
          spineYaw: sx * 0.12,
          spinePitch: 0.08,
          spineRoll: 0,
          crouchFlex: 0.16,
          lungeZ: 0.6,
          vaultY: 0,
          ...makeArms(activeArm([0.42, -0.24, -0.84], [-0.24, 0.38, -0.88])),
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 4. 左右奥特手刀劈（并指手刀高举 → 斜劈贯穿 → 刀锋低扫收招） ----
  if (action === 'chop-left' || action === 'combo-4' || action === 'chop-right') {
    const isLeft = action === 'chop-left' || action === 'combo-4'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.12)
    const guardOff: ArmPose = {
      upper: [-sx * 0.58, -0.45, -0.45],
      lower: [sx * 0.26, 0.34, -0.86],
      palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 0.95,
      splay: 0,
    }
    const chopPalm = isLeft ? CHOP_PALM_L : CHOP_PALM_R
    const activeArm = (u: Vec3Tuple, l: Vec3Tuple): ArmPose => ({
      upper: [sx * u[0], u[1], u[2]],
      lower: [sx * l[0], l[1], l[2]],
      palm: chopPalm,
      curl: 0,
      splay: 0,
    })
    const makeArms = (act: ArmPose) =>
      isLeft ? { armL: act, armR: guardOff } : { armL: guardOff, armR: act }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.18,
          spineYaw: -sx * 0.28,
          spinePitch: -0.06,
          crouchFlex: 0.12,
          lungeZ: 0.1,
          ...makeArms(activeArm([0.48, 0.88, -0.22], [0.44, 0.94, -0.26])),
        },
      },
      {
        t: 0.2,
        ease: 'in-cubic',
        pose: {
          hipYaw: sx * 0.1,
          spineYaw: sx * 0.2,
          spinePitch: 0.18,
          crouchFlex: 0.24,
          lungeZ: 1.5,
          vaultY: 0.35,
          ...makeArms(activeArm([0.14, 0.38, -0.91], [0.06, 0.32, -0.94])),
        },
      },
      {
        t: 0.35,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.28,
          spineYaw: sx * 0.54,
          spinePitch: 0.34,
          crouchFlex: 0.32,
          lungeZ: 2.45,
          vaultY: 0.22,
          ...makeArms(activeArm([-0.24, -0.32, -0.9], [-0.36, -0.44, -0.82])),
        },
      },
      {
        t: 0.52,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.3,
          spineYaw: sx * 0.54,
          spinePitch: 0.3,
          crouchFlex: 0.28,
          lungeZ: 2.1,
          vaultY: 0,
          ...makeArms(activeArm([-0.3, -0.42, -0.84], [-0.42, -0.5, -0.76])),
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 5. 左右推掌（沉肘收掌 → 塌腕立掌前推） ----
  if (action === 'palm-left' || action === 'palm-right') {
    const isLeft = action === 'palm-left'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.12)
    const guardOff: ArmPose = {
      upper: [-sx * 0.54, -0.44, -0.58],
      lower: [sx * 0.24, 0.32, -0.88],
      palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 0.85,
      splay: 0,
    }
    const pushPalm = isLeft ? PALM_PUSH_L : PALM_PUSH_R
    const activeArm = (u: Vec3Tuple, l: Vec3Tuple): ArmPose => ({
      upper: [sx * u[0], u[1], u[2]],
      lower: [sx * l[0], l[1], l[2]],
      palm: pushPalm,
      curl: 0,
      splay: 0.22,
    })
    const makeArms = (act: ArmPose) =>
      isLeft ? { armL: act, armR: guardOff } : { armL: guardOff, armR: act }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.12,
          spineYaw: -sx * 0.2,
          spinePitch: 0.1,
          lungeZ: 0,
          ...makeArms(activeArm([0.56, -0.36, -0.48], [-0.08, 0.12, -0.98])),
        },
      },
      {
        t: 0.28,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.18,
          spineYaw: sx * 0.36,
          spinePitch: 0.22,
          crouchFlex: 0.22,
          lungeZ: 1.4,
          ...makeArms(activeArm([0.14, 0.12, -0.98], [-0.04, 0.16, -0.99])),
        },
      },
      {
        t: 0.48,
        ease: 'linear',
        pose: {
          hipYaw: sx * 0.16,
          spineYaw: sx * 0.34,
          spinePitch: 0.2,
          crouchFlex: 0.2,
          lungeZ: 1.25,
          ...makeArms(activeArm([0.16, 0.1, -0.98], [-0.04, 0.14, -0.99])),
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 6. 原地/移动垂直跳跃（预蹲 → 蹬地腾空收膝 → 伸腿缓冲落地，严格归零） ----
  if (action === 'jump') {
    const airLegs: CustomLegsPose = {
      thighL: [-0.18, -0.35, -0.92],
      shinL: [-0.14, -0.82, 0.55],
      normL: [-0.15, 0.2, -0.95],
      thighR: [0.18, -0.52, -0.82],
      shinR: [0.14, -0.88, 0.44],
      normR: [0.15, 0.15, -0.95],
    }
    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          spinePitch: 0.24,
          crouchFlex: 0.52,
          vaultY: 0,
          armL: { upper: [-0.46, -0.58, 0.48], lower: [-0.28, -0.45, 0.84], palm: GUARD_PALM_L, curl: 0.85, splay: 0 },
          armR: { upper: [0.46, -0.58, 0.48], lower: [0.28, -0.45, 0.84], palm: GUARD_PALM_R, curl: 0.85, splay: 0 },
        },
      },
      {
        t: 0.18,
        ease: 'out-cubic',
        pose: {
          spinePitch: -0.06,
          legMode: 'athletic',
          crouchFlex: 0.04,
          jumpTuck: 0.25,
          vaultY: 2.1,
          armL: { upper: [-0.42, 0.14, -0.88], lower: [0.18, 0.68, -0.7], palm: GUARD_PALM_L, curl: 0.9, splay: 0 },
          armR: { upper: [0.42, 0.14, -0.88], lower: [-0.18, 0.68, -0.7], palm: GUARD_PALM_R, curl: 0.9, splay: 0 },
        },
      },
      {
        t: 0.48,
        ease: 'smooth',
        pose: {
          spinePitch: 0.12,
          legMode: 'custom',
          customLegs: airLegs,
          vaultY: 4.2,
          armL: { upper: [-0.54, 0.04, -0.82], lower: [0.24, 0.64, -0.72], palm: GUARD_PALM_L, curl: 0.9, splay: 0 },
          armR: { upper: [0.54, 0.04, -0.82], lower: [-0.24, 0.64, -0.72], palm: GUARD_PALM_R, curl: 0.9, splay: 0 },
        },
      },
      {
        t: 0.76,
        ease: 'in-cubic',
        pose: {
          spinePitch: 0.16,
          legMode: 'athletic',
          crouchFlex: 0.18,
          jumpTuck: 0.14,
          vaultY: 1.5,
          armL: combatBase.armL,
          armR: combatBase.armR,
        },
      },
      {
        t: 0.88,
        ease: 'out-cubic',
        pose: {
          spinePitch: 0.26,
          legMode: 'athletic',
          crouchFlex: 0.46,
          jumpTuck: 0,
          vaultY: 0,
          armL: { upper: [-0.52, -0.32, -0.78], lower: [0.24, 0.42, -0.86], palm: GUARD_PALM_L, curl: 0.92, splay: 0 },
          armR: { upper: [0.52, -0.32, -0.78], lower: [-0.24, 0.42, -0.86], palm: GUARD_PALM_R, curl: 0.92, splay: 0 },
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  // 顶膝时保持小腿折叠，重心越过支撑脚，双肘从高位向肋侧拉回。
  if (action === 'knee-left' || action === 'knee-right') {
    const left = action === 'knee-left'
    const side = left ? -1 : 1
    const legs = (lift: number, fold: number): CustomLegsPose => {
      const pose = defaultStandingLegs(0.18)
      pose[left ? 'thighR' : 'thighL'] = [-side * 0.04, -1, -0.12]
      pose[left ? 'shinR' : 'shinL'] = [side * 0.08, -1, 0.14]
      pose[left ? 'thighL' : 'thighR'] = [side * 0.06, lift, -1]
      pose[left ? 'shinL' : 'shinR'] = [side * 0.1, -0.76, fold]
      pose[left ? 'normL' : 'normR'] = [side * 0.08, 0.96, -0.3]
      return pose
    }
    const pull = (s: number, raised: boolean): ArmPose => ({
      upper: [s * 0.45, raised ? 0.12 : -0.78, raised ? -0.9 : -0.28],
      lower: [-s * 0.34, raised ? 0.74 : 0.56, -0.68],
      palm: s < 0 ? GUARD_PALM_L : GUARD_PALM_R, curl: 1, splay: 0,
    })
    const drive: PartialPosePatch = {
      legMode: 'custom', customLegs: legs(0.62, 0.65), lungeZ: 2.45,
      hipYaw: side * 0.46, spineYaw: -side * 0.46, spinePitch: -0.13, spineRoll: side * 0.16,
      armL: pull(-1, false), armR: pull(1, false),
    }
    return sampleKeyframes(combatBase, [
      { t: 0, pose: { crouchFlex: 0.38, spinePitch: 0.2, armL: pull(-1, true), armR: pull(1, true) } },
      { t: 0.16, pose: { legMode: 'custom', customLegs: legs(-0.68, 0.6), lungeZ: 0.82,
        spinePitch: 0.14, armL: pull(-1, true), armR: pull(1, true) } },
      { t: 0.32, ease: 'snap', pose: drive },
      { t: 0.46, pose: { ...drive, customLegs: legs(0.7, 0.65), spinePitch: 0.02 } },
      { t: 0.72, pose: { legMode: 'custom', customLegs: legs(-0.76, 0.45), lungeZ: 0.65, spinePitch: 0.1 } },
      { t: 1, pose: stanceBase },
    ], mapActionProgress(progress, instant, 0.18))
  }

  // ---- 7. 左右前蹬高踢（提膝折叠 → 爆发弹踹 → 收膝轻盈落脚） ----
  if (action === 'kick-left' || action === 'kick-right') {
    const isLeft = action === 'kick-left'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.1)
    const supportNormL: Vec3Tuple = [-0.14, 0, -1]
    const supportNormR: Vec3Tuple = [0.14, 0, -1]
    const kickUpNorm: Vec3Tuple = [0, 0.92, -0.38]

    const makeKickLegs = (thighActive: Vec3Tuple, shinActive: Vec3Tuple): CustomLegsPose =>
      isLeft
        ? {
            thighL: [sx * thighActive[0], thighActive[1], thighActive[2]],
            shinL: [sx * shinActive[0], shinActive[1], shinActive[2]],
            normL: kickUpNorm,
            thighR: [0.14, -0.96, -0.06],
            shinR: [0.12, -0.96, 0.2],
            normR: supportNormR,
          }
        : {
            thighL: [-0.14, -0.96, -0.06],
            shinL: [-0.12, -0.96, 0.2],
            normL: supportNormL,
            thighR: [sx * thighActive[0], thighActive[1], thighActive[2]],
            shinR: [sx * shinActive[0], shinActive[1], shinActive[2]],
            normR: kickUpNorm,
          }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.12,
          spineYaw: -sx * 0.14,
          spinePitch: 0.04,
          legMode: 'custom',
          customLegs: makeKickLegs([0.14, -0.45, -0.88], [0.1, -0.88, 0.46]),
          lungeZ: 0.4,
          vaultY: 0.2,
        },
      },
      {
        t: 0.18,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.18,
          spineYaw: sx * 0.2,
          spinePitch: -0.14,
          spineRoll: -sx * 0.1,
          legMode: 'custom',
          // 提膝高折叠，武术弹腿发力前奏
          customLegs: makeKickLegs([0.16, 0.22, -0.96], [0.08, -0.68, 0.72]),
          lungeZ: 1.5,
          vaultY: 0.9,
          armL: { upper: [-0.62, -0.22, -0.68], lower: [0.24, 0.56, -0.78], palm: GUARD_PALM_L, curl: 0.94, splay: 0 },
          armR: { upper: [0.62, -0.22, -0.68], lower: [-0.24, 0.56, -0.78], palm: GUARD_PALM_R, curl: 0.94, splay: 0 },
        },
      },
      {
        t: 0.34,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.34,
          spineYaw: sx * 0.36,
          spinePitch: -0.28,
          spineRoll: -sx * 0.18,
          legMode: 'custom',
          customLegs: makeKickLegs([0.14, 0.44, -0.88], [0.08, 0.4, -0.91]),
          lungeZ: 2.9,
          vaultY: 1.35,
          armL: { upper: [-0.72, -0.32, -0.52], lower: [0.18, 0.48, -0.84], palm: GUARD_PALM_L, curl: 0.96, splay: 0 },
          armR: { upper: [0.72, -0.32, -0.52], lower: [-0.18, 0.48, -0.84], palm: GUARD_PALM_R, curl: 0.96, splay: 0 },
        },
      },
      {
        t: 0.48,
        ease: 'linear',
        pose: {
          hipYaw: sx * 0.32,
          spineYaw: sx * 0.34,
          spinePitch: -0.24,
          spineRoll: -sx * 0.16,
          legMode: 'custom',
          customLegs: makeKickLegs([0.14, 0.38, -0.91], [0.08, 0.34, -0.93]),
          lungeZ: 2.6,
          vaultY: 0.95,
          armL: { upper: [-0.68, -0.28, -0.58], lower: [0.2, 0.48, -0.84], palm: GUARD_PALM_L, curl: 0.95, splay: 0 },
          armR: { upper: [0.68, -0.28, -0.58], lower: [-0.2, 0.48, -0.84], palm: GUARD_PALM_R, curl: 0.95, splay: 0 },
        },
      },
      {
        t: 0.72,
        ease: 'smooth',
        pose: {
          hipYaw: sx * 0.12,
          spineYaw: sx * 0.12,
          spinePitch: -0.04,
          spineRoll: -sx * 0.04,
          legMode: 'custom',
          customLegs: makeKickLegs([0.16, -0.25, -0.94], [0.1, -0.82, 0.56]),
          lungeZ: 1.0,
          vaultY: 0.15,
          armL: combatBase.armL,
          armR: combatBase.armR,
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 8. 左右回旋扫踢（转胯提膝侧展 → 横扫鞭踢 → 旋回稳落） ----
  if (action === 'roundhouse-left' || action === 'roundhouse-right') {
    const isLeft = action === 'roundhouse-left'
    const sx = isLeft ? -1 : 1
    const p = mapActionProgress(progress, instant, 0.08)
    const sideNorm: Vec3Tuple = [-sx * 0.4, 0.85, -0.32]
    const makeRoundLegs = (thighActive: Vec3Tuple, shinActive: Vec3Tuple): CustomLegsPose =>
      isLeft
        ? {
            thighL: [sx * thighActive[0], thighActive[1], thighActive[2]],
            shinL: [sx * shinActive[0], shinActive[1], shinActive[2]],
            normL: sideNorm,
            thighR: [0.18, -0.95, -0.08],
            shinR: [0.14, -0.96, 0.22],
            normR: [0.18, 0, -0.98],
          }
        : {
            thighL: [-0.18, -0.95, -0.08],
            shinL: [-0.14, -0.96, 0.22],
            normL: [-0.18, 0, -0.98],
            thighR: [sx * thighActive[0], thighActive[1], thighActive[2]],
            shinR: [sx * shinActive[0], shinActive[1], shinActive[2]],
            normR: sideNorm,
          }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.3,
          spineYaw: -sx * 0.25,
          spinePitch: -0.08,
          spineRoll: -sx * 0.16,
          legMode: 'custom',
          customLegs: makeRoundLegs([0.62, 0.12, -0.76], [0.22, -0.6, 0.76]),
          lungeZ: 0.6,
          vaultY: 0.4,
        },
      },
      {
        t: 0.34,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.48,
          spineYaw: sx * 0.45,
          spinePitch: -0.22,
          spineRoll: -sx * 0.34,
          legMode: 'custom',
          customLegs: makeRoundLegs([0.32, 0.48, -0.82], [-0.16, 0.46, -0.88]),
          lungeZ: 3.1,
          vaultY: 1.65,
          armL: { upper: [-0.78, -0.26, -0.45], lower: [0.22, 0.5, -0.82], palm: GUARD_PALM_L, curl: 0.96, splay: 0 },
          armR: { upper: [0.78, -0.26, -0.45], lower: [-0.22, 0.5, -0.82], palm: GUARD_PALM_R, curl: 0.96, splay: 0 },
        },
      },
      {
        t: 0.56,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.52,
          spineYaw: sx * 0.48,
          spinePitch: -0.18,
          spineRoll: -sx * 0.26,
          legMode: 'custom',
          customLegs: makeRoundLegs([-0.14, 0.32, -0.93], [-0.36, 0.24, -0.9]),
          lungeZ: 2.5,
          vaultY: 0.9,
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, p)
  }

  // ---- 9. 奥特腾空飞踢 & 360° 旋风连段踢 ----
  if (action === 'jump-kick' || action === 'combo-5') {
    const isSpin = action === 'combo-5'
    const kickLegs: CustomLegsPose = {
      thighL: [-0.16, -0.58, -0.78],
      shinL: [-0.12, -0.74, 0.66],
      normL: [-0.15, 0.1, -0.98],
      thighR: [0.16, 0.42, -0.89],
      shinR: [0.08, 0.38, -0.92],
      normR: [0, 0.92, -0.38],
    }
    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          spinePitch: 0.22,
          crouchFlex: 0.46,
          lungeZ: 0.3,
          vaultY: 0,
        },
      },
      {
        t: 0.22,
        ease: 'out-cubic',
        pose: {
          rootYaw: isSpin ? Math.PI * 0.6 : 0,
          hipYaw: 0.22,
          spineYaw: 0.24,
          spinePitch: -0.18,
          lockHead: !isSpin,
          legMode: 'custom',
          customLegs: {
            thighL: [-0.16, -0.42, -0.88],
            shinL: [-0.12, -0.8, 0.58],
            normL: [-0.15, 0.1, -0.98],
            thighR: [0.18, 0.22, -0.96],
            shinR: [0.1, -0.62, 0.78],
            normR: [0, 0.9, -0.4],
          },
          lungeZ: 1.9,
          vaultY: 3.1,
          armL: { upper: [-0.68, -0.1, -0.68], lower: [0.2, 0.58, -0.76], palm: GUARD_PALM_L, curl: 0.95, splay: 0 },
          armR: { upper: [0.68, -0.1, -0.68], lower: [-0.2, 0.58, -0.76], palm: GUARD_PALM_R, curl: 0.95, splay: 0 },
        },
      },
      {
        t: 0.42,
        ease: 'snap',
        pose: {
          rootYaw: isSpin ? Math.PI * 1.45 : 0,
          hipYaw: 0.34,
          spineYaw: 0.36,
          spinePitch: -0.32,
          spineRoll: -0.18,
          lockHead: !isSpin,
          legMode: 'custom',
          customLegs: kickLegs,
          lungeZ: isSpin ? 3.1 : 3.65,
          vaultY: isSpin ? 2.6 : 4.35,
          armL: { upper: [-0.82, -0.24, -0.44], lower: [-0.4, 0.34, -0.84], palm: GUARD_PALM_L, curl: 0.95, splay: 0 },
          armR: { upper: [0.74, -0.28, -0.52], lower: [-0.22, 0.48, -0.84], palm: GUARD_PALM_R, curl: 0.95, splay: 0 },
        },
      },
      {
        t: 0.72,
        ease: 'smooth',
        pose: {
          rootYaw: isSpin ? Math.PI * 2 : 0,
          hipYaw: 0.12,
          spineYaw: 0.14,
          spinePitch: 0.08,
          spineRoll: 0,
          lockHead: true,
          legMode: 'athletic',
          crouchFlex: 0.28,
          lungeZ: 1.4,
          vaultY: 1.2,
        },
      },
      {
        t: 0.86,
        ease: 'out-cubic',
        pose: {
          rootYaw: isSpin ? Math.PI * 2 : 0,
          spinePitch: 0.24,
          legMode: 'athletic',
          crouchFlex: 0.44,
          lungeZ: 0.5,
          vaultY: 0,
        },
      },
      {
        t: 1,
        ease: 'smooth',
        pose: { ...stanceBase, rootYaw: isSpin ? Math.PI * 2 : 0 },
      },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  // ---- 10. 左右侧闪跨步 & 急蹲潜闪 ----
  if (action === 'dodge-left' || action === 'dodge-right') {
    const dir = action === 'dodge-left' ? -1 : 1
    const frames: PoseKeyframe[] = [
      { t: 0, pose: stanceBase },
      {
        t: 0.4,
        ease: 'smooth',
        pose: {
          legMode: 'athletic',
          spineRoll: -dir * 0.18,
          spineYaw: dir * 0.08,
          spinePitch: 0.14,
          crouchFlex: 0.28,
          armL: { upper: [-0.48, -0.32, -0.82], lower: [0.24, 0.48, -0.82], palm: GUARD_PALM_L, curl: 0.9, splay: 0 },
          armR: { upper: [0.48, -0.32, -0.82], lower: [-0.24, 0.48, -0.82], palm: GUARD_PALM_R, curl: 0.9, splay: 0 },
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  if (action === 'crouch-dodge') {
    const crouchStance = evaluateStancePose('crouch', ctx)
    const frames: PoseKeyframe[] = [
      { t: 0, pose: stanceBase },
      { t: 0.26, ease: 'out-cubic', pose: { ...crouchStance, spinePitch: 0.44, crouchFlex: 0.76, lungeZ: -0.55 } },
      { t: 0.68, ease: 'linear', pose: { ...crouchStance, spinePitch: 0.4, crouchFlex: 0.72, lungeZ: -0.45 } },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  // ---- 11. 格挡 & 完美弹反震开 ----
  if (action === 'guard') {
    return evaluateStancePose('guard', ctx)
  }

  if (action === 'guard-parry') {
    const guardStance = evaluateStancePose('guard', ctx)
    const frames: PoseKeyframe[] = [
      { t: 0, pose: guardStance },
      {
        t: 0.26,
        ease: 'snap',
        pose: {
          spinePitch: -0.16,
          spineYaw: 0.08,
          crouchFlex: 0.18,
          lungeZ: 1.25,
          armL: { upper: [-0.88, 0.25, -0.45], lower: [-0.75, 0.52, -0.45], palm: [0.2, -0.2, -0.95], curl: 0.08, splay: 0.2 },
          armR: { upper: [0.88, 0.25, -0.45], lower: [0.75, 0.52, -0.45], palm: [-0.2, -0.2, -0.95], curl: 0.08, splay: 0.2 },
        },
      },
      {
        t: 0.52,
        ease: 'linear',
        pose: {
          spinePitch: -0.1,
          crouchFlex: 0.14,
          lungeZ: 1.0,
          armL: { upper: [-0.84, 0.2, -0.5], lower: [-0.68, 0.48, -0.52], palm: [0.2, -0.2, -0.95], curl: 0.12, splay: 0.15 },
          armR: { upper: [0.84, 0.2, -0.5], lower: [0.68, 0.48, -0.52], palm: [-0.2, -0.2, -0.95], curl: 0.12, splay: 0.15 },
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  // ---- 12. 掷八分光轮（高举凝聚 → 大弧度斜前甩劈 → 随挥收招） ----
  if (action === 'disc') {
    const isLeft = ctx.discChargeSide === 'left'
    const sx = isLeft ? -1 : 1
    const idleArm: ArmPose = {
      upper: [-sx * 0.46, -0.52, -0.62],
      lower: [sx * 0.25, 0.3, -0.92],
      palm: isLeft ? GUARD_PALM_R : GUARD_PALM_L,
      curl: 0.92,
      splay: 0,
    }
    const activeArm = (u: Vec3Tuple, l: Vec3Tuple): ArmPose => ({
      upper: [sx * u[0], u[1], u[2]],
      lower: [sx * l[0], l[1], l[2]],
      palm: [-sx * 0.9, -0.3, 0.2],
      curl: 0,
      splay: 0,
    })
    const makeArms = (act: ArmPose) =>
      isLeft ? { armL: act, armR: idleArm } : { armL: idleArm, armR: act }

    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -sx * 0.12,
          spineYaw: -sx * 0.22,
          spinePitch: -0.06,
          crouchFlex: 0.14,
          lungeZ: 0,
          ...makeArms(activeArm([0.42, 0.88, -0.2], [0.2, 0.96, -0.18])),
        },
      },
      {
        t: 0.32,
        ease: 'snap',
        pose: {
          hipYaw: sx * 0.2,
          spineYaw: sx * 0.42,
          spinePitch: 0.22,
          crouchFlex: 0.24,
          lungeZ: 1.75,
          ...makeArms(activeArm([0.22, -0.16, -0.96], [0.06, -0.26, -0.96])),
        },
      },
      {
        t: 0.56,
        ease: 'out-cubic',
        pose: {
          hipYaw: sx * 0.24,
          spineYaw: sx * 0.44,
          spinePitch: 0.18,
          crouchFlex: 0.22,
          lungeZ: 1.45,
          ...makeArms(activeArm([-0.1, -0.32, -0.94], [-0.22, -0.4, -0.89])),
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  // ---- 13. 必杀光线 / 展翼 / 变身 / 角力 / 后空翻 / 登场 / 挑衅 / 受击 ----
  if (action === 'photon-edge') {
    const releasePose: HeroPoseFrame = {
      ...combatBase,
      hipYaw: 0,
      spineYaw: 0,
      spinePitch: 0.8,
      lockHead: false,
      crouchFlex: 0.38,
      strideWeight: 0,
      armL: { upper: [-0.92, -0.22, 0.34], lower: [-0.94, -0.1, 0.32], palm: [0, -1, 0], curl: 0.05, splay: 0.6 },
      armR: { upper: [0.92, -0.22, 0.34], lower: [0.94, -0.1, 0.32], palm: [0, -1, 0], curl: 0.05, splay: 0.6 },
    }
    const bend = THREE.MathUtils.smoothstep(ctx.actionTime, 0, PHOTON_EDGE_WINDUP - 0.07)
    const recover = THREE.MathUtils.smoothstep(progress, 0.92, 1)
    return progress < 0.92
      ? blendHeroPose(evaluateStancePose('spread-ready', ctx), releasePose, bend)
      : blendHeroPose(releasePose, stanceBase, recover)
  }

  if (action === 'beam') {
    const beamReady = evaluateStancePose('beam-ready', ctx)
    const recoil = THREE.MathUtils.smoothstep(ctx.actionTime, 0, 0.22)
    const release = 1 - THREE.MathUtils.smoothstep(progress, 0.84, 1)
    const tremor = Math.sin(elapsedTime * 34) * 0.015 * recoil * release
    return {
      ...beamReady,
      spinePitch: -0.06 * recoil + tremor,
      crouchFlex: 0.26 * recoil + 0.08,
      lungeZ: -3.6 * recoil * release,
    }
  }

  if (action === 'beam-spread') {
    return evaluateStancePose('spread-ready', ctx)
  }

  if (action === 'transform') {
    // 全部使用英雄自身局部朝向系（由 HeroController 自动同步 arenaYawOffset = rootYaw，杜绝锁骨反压与大臂反拧）
    return {
      ...combatBase,
      rootYaw: Math.PI - 0.16,
      hipYaw: 0.08,
      spineYaw: 0.06,
      spinePitch: -0.05,
      lockHead: false,
      legMode: 'relaxed',
      crouchFlex: 0.04,
      armR: { upper: [0.34, 0.9, -0.26], lower: [0.16, 0.97, -0.18], palm: [-0.36, -0.18, -0.91], curl: 0.95, splay: 0 },
      armL: { upper: [-0.46, -0.6, -0.56], lower: [0.22, 0.24, -0.92], palm: GUARD_PALM_L, curl: 0.9, splay: 0 },
    }
  }

  if (action === 'grapple') {
    const tremor = Math.sin(elapsedTime * 36) * 0.035
    const push = Math.sin(elapsedTime * 28) * 0.06
    return {
      ...combatBase,
      spinePitch: 0.36 + tremor,
      spineYaw: Math.sin(elapsedTime * 19) * 0.07,
      legMode: 'custom',
      customLegs: {
        thighL: [-0.18, -0.64, -0.74],
        shinL: [-0.14, -0.96, 0.18],
        normL: [-0.12, 0, -1],
        thighR: [0.2, -0.78, 0.58],
        shinR: [0.16, -0.64, 0.75],
        normR: [0.14, 0, -1],
      },
      armL: { upper: [-0.26, 0.18 + push, -0.94], lower: [-0.1, 0.06, -0.99], palm: GUARD_PALM_L, curl: 0.3, splay: 0 },
      armR: { upper: [0.26, 0.18 - push, -0.94], lower: [0.1, 0.06, -0.99], palm: GUARD_PALM_R, curl: 0.3, splay: 0 },
    }
  }

  if (action === 'grapple-throw') {
    const frames: PoseKeyframe[] = [
      {
        t: 0,
        pose: {
          hipYaw: -0.35,
          spineYaw: -0.25,
          spinePitch: 0.26,
          armL: { upper: [-0.42, 0.1, -0.82], lower: [-0.2, 0.05, -0.78], palm: GUARD_PALM_L, curl: 0.85, splay: 0 },
          armR: { upper: [0.42, 0.1, -0.75], lower: [0.28, 0.05, -0.72], palm: GUARD_PALM_R, curl: 0.85, splay: 0 },
        },
      },
      {
        t: 0.38,
        ease: 'snap',
        pose: {
          hipYaw: 0.55,
          spineYaw: 0.55,
          spinePitch: -0.2,
          lungeZ: 2.4,
          vaultY: 0.75,
          armL: { upper: [0.08, 0.75, -0.65], lower: [0.35, 0.8, -0.5], palm: GUARD_PALM_L, curl: 0.85, splay: 0 },
          armR: { upper: [0.72, 0.82, -0.5], lower: [0.68, 0.85, -0.45], palm: GUARD_PALM_R, curl: 0.85, splay: 0 },
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  if (action === 'backflip-land') {
    if (progress < 0.62) {
      const air = progress / 0.62
      const tuck = Math.sin(air * Math.PI)
      return {
        ...combatBase,
        extraFlipPitch: -air * Math.PI * 2,
        lockHead: false,
        legMode: 'custom',
        customLegs: {
          thighL: [-0.16, 0.35 * tuck - 0.5, -0.92],
          shinL: [-0.12, -0.45, 0.88],
          normL: [-0.12, 0.4, -0.9],
          thighR: [0.16, 0.35 * tuck - 0.5, -0.92],
          shinR: [0.12, -0.45, 0.88],
          normR: [0.12, 0.4, -0.9],
        },
        armL: { upper: [-0.42, -0.1, -0.88], lower: [0.24, 0.64, -0.72], palm: GUARD_PALM_L, curl: 0.92, splay: 0 },
        armR: { upper: [0.42, -0.1, -0.88], lower: [-0.24, 0.64, -0.72], palm: GUARD_PALM_R, curl: 0.92, splay: 0 },
        lungeZ: -THREE.MathUtils.lerp(0, 5.2, air),
        vaultY: Math.sin(air * Math.PI) * 7.4,
      }
    }
    const rec = (progress - 0.62) / 0.38
    return {
      ...combatBase,
      spinePitch: THREE.MathUtils.lerp(0.42, 0.08, rec),
      crouchFlex: (1 - rec) * 0.72 + 0.08,
      lungeZ: THREE.MathUtils.lerp(-5.2, 0, rec),
      vaultY: 0,
    }
  }

  if (action === 'pose-intro' || action === 'cinematic-taunt') {
    const isZeroTaunt = ctx.heroId === 'zero' || action === 'cinematic-taunt'
    const frames: PoseKeyframe[] = isZeroTaunt
      ? [
          { t: 0, pose: stanceBase },
          {
            t: 0.45,
            ease: 'smooth',
            pose: {
              spineYaw: 0.24,
              spinePitch: -0.05,
              armR: { upper: [0.38, 0.14, -0.88], lower: [-0.6, 0.72, -0.42], palm: [0, 0.2, 0.95], curl: 0.26, splay: 0 },
              armL: { upper: [-0.46, -0.45, -0.74], lower: [0.26, 0.38, -0.88], palm: GUARD_PALM_L, curl: 0.9, splay: 0 },
            },
          },
          { t: 1, ease: 'smooth', pose: stanceBase },
        ]
      : [
          { t: 0, pose: stanceBase },
          {
            t: 0.45,
            ease: 'smooth',
            pose: {
              spineYaw: -0.18,
              spinePitch: -0.06,
              armR: { upper: [0.32, 0.48, -0.82], lower: [-0.18, 0.85, -0.55], palm: GUARD_PALM_R, curl: 0.95, splay: 0 },
              armL: { upper: [-0.5, -0.28, -0.75], lower: [0.26, 0.52, -0.8], palm: GUARD_PALM_L, curl: ctx.heroId === 'tiga' ? 0.15 : 0.88, splay: 0.15 },
            },
          },
          { t: 1, ease: 'smooth', pose: stanceBase },
        ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  if (action === 'hit' || action === 'hit-left' || action === 'hit-right' || action === 'hit-heavy') {
    const heavy = action === 'hit-heavy'
    const hitYaw = action === 'hit-left' ? -0.34 : action === 'hit-right' ? 0.34 : 0
    const hitRoll = action === 'hit-left' ? 0.22 : action === 'hit-right' ? -0.22 : heavy ? 0.14 : 0
    const spread = heavy ? 0.86 : 0.72
    const frames: PoseKeyframe[] = [
      { t: 0, pose: stanceBase },
      {
        t: 0.28,
        ease: 'snap',
        pose: {
          spinePitch: heavy ? -0.44 : -0.28,
          spineYaw: hitYaw,
          spineRoll: hitRoll,
          lockHead: false,
          crouchFlex: heavy ? 0.26 : 0.14,
          lungeZ: heavy ? -3.0 : -1.9,
          vaultY: heavy ? 0.42 : 0,
          armL: { upper: [-spread, -0.18, -0.42], lower: [-0.45, 0.46, -0.66], palm: GUARD_PALM_L, curl: 0.45, splay: 0.18 },
          armR: { upper: [spread, -0.18, -0.42], lower: [0.45, 0.46, -0.66], palm: GUARD_PALM_R, curl: 0.45, splay: 0.18 },
        },
      },
      { t: 1, ease: 'smooth', pose: stanceBase },
    ]
    return sampleKeyframes(combatBase, frames, progress)
  }

  return stanceBase
}
