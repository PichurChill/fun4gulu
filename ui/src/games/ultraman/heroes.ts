export type HeroId = keyof typeof COLLECTION_HEROES | 'tiga' | 'zero' | 'dyna' | 'zeta' | 'gaia' | 'blazar' | 'rosso' | 'blu'

/** 形态 ID：迪迦三形态（复合/强力/空中）与戴拿三形态（闪亮/强壮/奇迹） */
export type HeroFormId = 'multi' | 'power' | 'sky' | 'flash' | 'strong' | 'miracle'

/** 战衣贴图色相重映射模式 */
export type SuitRemapMode = 'original' | 'all-red' | 'all-violet' | 'all-cobalt'

/**
 * 英雄形态档案：均衡 / 重击高伤 / 神速高能
 */
export interface HeroFormSpec {
  id: HeroFormId
  /** 形态播报 banner key 后缀 */
  bannerKey: string
  /** 战衣主贴图重映射策略（不破坏银色装甲与金色胸甲） */
  suitRemap: SuitRemapMode
  /** 银色护甲微色调乘子（基于原始银色基准微调冷暖，[1,1,1] 为原始钛银） */
  silverScale: [number, number, number]
  /** 伤害倍率 */
  damageMul: number
  /** 横向移动速度倍率 */
  moveMul: number
  /** 能量获取倍率 */
  energyGainMul: number
  /** 光轮技能冷却倍率 */
  discCooldownMul: number
  /** 形态主题配色（蓄力光球 / 光线 / 光轮 / 粒子） */
  accentColor: number
  beamColor: number
  beamSuperColor: number
  discColor: number
  burstColor: number
}

/** 手指骨链（从指根到指尖，2~3 节） */
export type FingerChain = readonly string[]

export interface HeroFingerRig {
  index: FingerChain
  mid: FingerChain
  ring: FingerChain
  pinky: FingerChain
  thumb: FingerChain
}

/**
 * 逻辑骨 -> 实际骨骼名映射（可缺省，缺省时该逻辑驱动自动跳过）
 */
export interface HeroBoneMap {
  hip?: string
  spineLower?: string
  spineUpper?: string
  spineChest?: string
  collarL?: string
  collarR?: string
  neckLower?: string
  neckUpper?: string
  head?: string
  upperArmL: string
  lowerArmL: string
  handL: string
  upperArmR: string
  lowerArmR: string
  handR: string
  thighL: string
  shinL: string
  footL: string
  thighR: string
  shinR: string
  footR: string
  fingersL: HeroFingerRig
  fingersR: HeroFingerRig
}

export interface HeroProfile {
  id: HeroId
  modelUrl: string
  bones: HeroBoneMap
  /** 模型静息站姿面朝方向与 +Z 的偏差修正（弧度，绕 Y 轴） */
  facingYaw: number
  /** 彩色计时器 / 双眼等发光材质名匹配器 */
  timerMaterialNames: string[]
  eyeMaterialNames: string[]
  /** 平稳期计时器材质自发光强度（单贴图材质模型设 0 避免整体泛色） */
  timerIdleIntensity: number
  /** 英雄固有被动增益 */
  baseDamageMul: number
  baseMoveMul: number
  baseEnergyGainMul: number
  /** 招式特效配色 */
  accentColor: number
  beamColor: number
  beamSuperColor: number
  discColor: number
  burstColor: number
  /** HUD 主题色（CSS 十六进制） */
  uiHex: string
  /** HUD 彩色计时器主题标识 */
  timerTheme: HeroId
  /** 招式播报文案后缀（i18n banner key 拼接用） */
  bannerKey: string
  /** 形态系统（迪迦、戴拿三形态；缺失表示该英雄为固定觉醒态） */
  forms?: HeroFormSpec[]
  /** 形态染色用的身体材质名匹配器 */
  formBodyMaterials?: { silver: string[]; suit: string[] }
  /** 加载后重建的骨骼父子关系（[父, 子]） */
  relinkBones?: [string, string][]
}

const ultraBones: HeroBoneMap = {
  hip: 'hip',
  spineLower: 'spineLower',
  spineUpper: 'spineUpper',
  spineChest: 'spineChest',
  collarL: 'Collar_L',
  collarR: 'Collar_R',
  neckLower: 'neckLower',
  neckUpper: 'neckUpper',
  head: 'head',
  upperArmL: 'UpperArm_L',
  lowerArmL: 'LowerArm_L',
  handL: 'Hand_L',
  upperArmR: 'UpperArm_R',
  lowerArmR: 'LowerArm_R',
  handR: 'Hand_R',
  thighL: 'Thigh_L',
  shinL: 'Shin_L',
  footL: 'Foot_L',
  thighR: 'Thigh_R',
  shinR: 'Shin_R',
  footR: 'Foot_R',
  fingersL: {
    index: ['Index1_L', 'Index2_L', 'Index3_L'],
    mid: ['Mid1_L', 'Mid2_L', 'Mid3_L'],
    ring: ['Ring1_L', 'Ring2_L', 'Ring3_L'],
    pinky: ['Pinky1_L', 'Pinky2_L', 'Pinky3_L'],
    thumb: ['Thumb1_L', 'Thumb2_L', 'Thumb3_L'],
  },
  fingersR: {
    index: ['Index1_R', 'Index2_R', 'Index3_R'],
    mid: ['Mid1_R', 'Mid2_R', 'Mid3_R'],
    ring: ['Ring1_R', 'Ring2_R', 'Ring3_R'],
    pinky: ['Pinky1_R', 'Pinky2_R', 'Pinky3_R'],
    thumb: ['Thumb1_R', 'Thumb2_R', 'Thumb3_R'],
  },
}

const COLLECTION_HEROES = {
  ultraman: 0xef5745,
  triggerTruth: 0xe2bb50,
  neos: 0x41c9ee,
  seven21: 0xfc5942,
  agul: 0x418dff,
  max: 0xf45144,
  triggerDark: 0x924ecb,
  xenon: 0x51c7ff,
  decker: 0x439fea,
  deckerDynamic: 0xf7ac41,
  zeroBeyond: 0x967bfa,
  saga: 0x81deff,
  dinas: 0x66baed,
  fuma: 0x43c2ff,
  tregear: 0x8975eb,
  regulos: 0xf74c32,
  jeanBot: 0xeb5b4b,
  jeanNine: 0x65a9ff,
  hudram: 0x72adff,
  carmeara: 0xfcc350,
  darrgon: 0xf34535,
  great: 0xee5b43,
  titan: 0xffc559,
  diavolo: 0xff8a48,
  tartarus: 0xf7ce5c,
  arc: 0x61d8f7,
  omega: 0xf84b30,
  grigio: 0xf9a752,
  evilTiga: 0x9574e6,
  camearra: 0xd9ac52,
  darramb: 0xe3563f,
  hudra: 0x8967df,
  evilTrigger: 0x9269db,
  guilArc: 0xb157bd,
  zoffy: 0x7bd8ff,
  ultraseven: 0x65eca6,
  jack: 0x72caff,
  ace: 0xfcb957,
  taro: 0xf54b37,
  fatherUltra: 0x64d4eb,
  motherUltra: 0xf7adb7,
  leo: 0xf94732,
  astra: 0xffc259,
  king: 0xb295ff,
  ultra80: 0x58c5ff,
  yullian: 0xf991a3,
  joneus: 0x78d7ff,
}

function collectionHero(id: keyof typeof COLLECTION_HEROES): HeroProfile {
  const color = COLLECTION_HEROES[id]
  return {
    id,
    modelUrl: `/models/ultraman/${id}.glb`,
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['カラータイマー', 'ライフゲージ', 'パワータイマー', 'CT青', 'CT'],
    eyeMaterialNames: ['目', '目+'],
    timerIdleIntensity: 1.2,
    baseDamageMul: 1,
    baseMoveMul: 1,
    baseEnergyGainMul: 1,
    timerTheme: id,
    bannerKey: 'Ultra',
    accentColor: color,
    beamColor: color,
    beamSuperColor: 0xffffff,
    discColor: color,
    burstColor: color,
    uiHex: '#' + color.toString(16).padStart(6, '0'),
  }
}

const collectionProfiles = Object.fromEntries(
  (Object.keys(COLLECTION_HEROES) as (keyof typeof COLLECTION_HEROES)[]).map(id => [id, collectionHero(id)]),
) as Record<keyof typeof COLLECTION_HEROES, HeroProfile>

export const HERO_PROFILES: Record<HeroId, HeroProfile> = {
  tiga: {
    id: 'tiga',
    modelUrl: '/models/ultraman/tiga.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Tiga color timer', 'TigaEnergy'],
    eyeMaterialNames: ['Tiga eyes', 'TigaEyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.0,
    baseMoveMul: 1.0,
    baseEnergyGainMul: 1.0,
    accentColor: 0x38e8ff,
    beamColor: 0x38d9ff,
    beamSuperColor: 0xfacc15,
    discColor: 0x38e8ff,
    burstColor: 0x67e8f9,
    uiHex: '#38e8ff',
    timerTheme: 'tiga',
    bannerKey: 'Tiga',
    formBodyMaterials: { silver: ['Tiga body silver'], suit: ['Tiga body Multi-Type'] },
    forms: [
      {
        id: 'multi',
        bannerKey: 'Multi',
        suitRemap: 'original',
        silverScale: [1, 1, 1],
        damageMul: 1.0,
        moveMul: 1.0,
        energyGainMul: 1.0,
        discCooldownMul: 1.0,
        accentColor: 0x38e8ff,
        beamColor: 0x38d9ff,
        beamSuperColor: 0xfacc15,
        discColor: 0x38e8ff,
        burstColor: 0x67e8f9,
      },
      {
        id: 'power',
        bannerKey: 'Power',
        suitRemap: 'all-red',
        silverScale: [1.04, 0.98, 0.96],
        damageMul: 1.45,
        moveMul: 0.85,
        energyGainMul: 0.95,
        discCooldownMul: 1.1,
        accentColor: 0xff5a3c,
        beamColor: 0xff5a3c,
        beamSuperColor: 0xffb020,
        discColor: 0xff8a5c,
        burstColor: 0xff7a5c,
      },
      {
        id: 'sky',
        bannerKey: 'Sky',
        suitRemap: 'all-violet',
        silverScale: [0.96, 1.0, 1.08],
        damageMul: 0.85,
        moveMul: 1.38,
        energyGainMul: 1.28,
        discCooldownMul: 0.65,
        accentColor: 0xb388ff,
        beamColor: 0xb388ff,
        beamSuperColor: 0xe0c3ff,
        discColor: 0xc9a7ff,
        burstColor: 0xc9a7ff,
      },
    ],
  },
  zero: {
    id: 'zero',
    modelUrl: '/models/ultraman/zero.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Zero color timer'],
    eyeMaterialNames: ['Zero eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.15,
    baseMoveMul: 1.12,
    baseEnergyGainMul: 1.15,
    accentColor: 0x7df9ff,
    beamColor: 0x5eead4,
    beamSuperColor: 0xffe066,
    discColor: 0x4ade80,
    burstColor: 0x7df9ff,
    uiHex: '#5eead4',
    timerTheme: 'zero',
    bannerKey: 'Zero',
  },
  dyna: {
    id: 'dyna',
    modelUrl: '/models/ultraman/dyna.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Dyna color timer'],
    eyeMaterialNames: ['Dyna eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.05,
    baseMoveMul: 1.0,
    baseEnergyGainMul: 1.0,
    timerTheme: 'dyna',
    bannerKey: 'Dyna',
    accentColor: 0xffbd49,
    beamColor: 0x60a5fa,
    beamSuperColor: 0xfff3a8,
    discColor: 0x77b9ff,
    burstColor: 0xffd776,
    uiHex: '#ffbd49',
    formBodyMaterials: { silver: ['Dyna body silver'], suit: ['Dyna body Flash'] },
    forms: [
      {
        id: 'flash',
        bannerKey: 'Flash',
        suitRemap: 'original',
        silverScale: [1, 1, 1],
        damageMul: 1.0,
        moveMul: 1.0,
        energyGainMul: 1.0,
        discCooldownMul: 1.0,
        accentColor: 0xffbd49,
        beamColor: 0x60a5fa,
        beamSuperColor: 0xfff3a8,
        discColor: 0x77b9ff,
        burstColor: 0xffd776,
      },
      {
        id: 'strong',
        bannerKey: 'Strong',
        suitRemap: 'all-red',
        silverScale: [1.05, 0.97, 0.95],
        damageMul: 1.48,
        moveMul: 0.86,
        energyGainMul: 0.95,
        discCooldownMul: 1.15,
        accentColor: 0xff4d38,
        beamColor: 0xff6b3d,
        beamSuperColor: 0xffd166,
        discColor: 0xff8552,
        burstColor: 0xff6b4a,
      },
      {
        id: 'miracle',
        bannerKey: 'Miracle',
        suitRemap: 'all-cobalt',
        silverScale: [0.95, 1.01, 1.08],
        damageMul: 0.88,
        moveMul: 1.38,
        energyGainMul: 1.35,
        discCooldownMul: 0.6,
        accentColor: 0x38bdf8,
        beamColor: 0x38bdf8,
        beamSuperColor: 0xa5f3fc,
        discColor: 0x67e8f9,
        burstColor: 0x7dd3fc,
      },
    ],
  },
  zeta: {
    id: 'zeta',
    modelUrl: '/models/ultraman/zeta.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Zeta color timer'],
    eyeMaterialNames: ['Zeta eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.08,
    baseMoveMul: 1.1,
    baseEnergyGainMul: 1.22,
    timerTheme: 'zeta',
    bannerKey: 'Zeta',
    accentColor: 0x57b8ff,
    beamColor: 0x38e8ff,
    beamSuperColor: 0xc084fc,
    discColor: 0x60a5fa,
    burstColor: 0x74dfff,
    uiHex: '#60a5fa',
  },
  gaia: {
    id: 'gaia',
    modelUrl: '/models/ultraman/gaia.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Gaia color timer'],
    eyeMaterialNames: ['Gaia eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.16,
    baseMoveMul: 0.96,
    baseEnergyGainMul: 1.06,
    timerTheme: 'gaia',
    bannerKey: 'Gaia',
    accentColor: 0xff5e3a,
    beamColor: 0xff453a,
    beamSuperColor: 0xfacc15,
    discColor: 0xff8a3d,
    burstColor: 0xff7a45,
    uiHex: '#ff5e3a',
  },
  blazar: {
    id: 'blazar',
    modelUrl: '/models/ultraman/blazar.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Blazar color timer'],
    eyeMaterialNames: ['Blazar eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.18,
    baseMoveMul: 1.14,
    baseEnergyGainMul: 1.02,
    timerTheme: 'blazar',
    bannerKey: 'Blazar',
    accentColor: 0x38bdf8,
    beamColor: 0x38e8ff,
    beamSuperColor: 0xf43f5e,
    discColor: 0x60a5fa,
    burstColor: 0x818cf8,
    uiHex: '#38bdf8',
  },
  rosso: {
    id: 'rosso',
    modelUrl: '/models/ultraman/rosso.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Rosso color timer'],
    eyeMaterialNames: ['Rosso eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.14,
    baseMoveMul: 1.04,
    baseEnergyGainMul: 1.08,
    timerTheme: 'rosso',
    bannerKey: 'Rosso',
    accentColor: 0xff5a36,
    beamColor: 0xff5a36,
    beamSuperColor: 0xfbbf24,
    discColor: 0xff7849,
    burstColor: 0xff6b3d,
    uiHex: '#ff5a36',
  },
  blu: {
    id: 'blu',
    modelUrl: '/models/ultraman/blu.glb',
    bones: ultraBones,
    facingYaw: 0,
    timerMaterialNames: ['Blu color timer'],
    eyeMaterialNames: ['Blu eyes'],
    timerIdleIntensity: 1.5,
    baseDamageMul: 1.02,
    baseMoveMul: 1.18,
    baseEnergyGainMul: 1.2,
    timerTheme: 'blu',
    bannerKey: 'Blu',
    accentColor: 0x22d3ee,
    beamColor: 0x38bdf8,
    beamSuperColor: 0x67e8f9,
    discColor: 0x22d3ee,
    burstColor: 0x7dd3fc,
    uiHex: '#22d3ee',
  },
  ...collectionProfiles,
}

export const HERO_IDS: HeroId[] = ['tiga', 'zero', 'dyna', 'zeta', 'gaia', 'blazar', 'rosso', 'blu']
export const BATTLE_HERO_IDS = Object.keys(HERO_PROFILES) as HeroId[]

export function heroRoleKey(id: HeroId) {
  return id in COLLECTION_HEROES ? 'heroRoles.ultra' : `heroRoles.${id}`
}
