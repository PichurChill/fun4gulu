import { canTrackFeet } from './jump.ts'
import { extractPunchAimBias } from './combatFeel.ts'
import type {
  DistanceHint,
  GestureActiveCue,
  GestureSnapshot,
  HeroStance,
  LiveBodyPose,
  LiveHandFingers,
  PoseLandmark,
  PunchStyle,
  StrikeHeight,
  Vec3Like,
} from './types'

export interface HandLandmarksInput {
  left?: PoseLandmark[] | null
  leftWorld?: PoseLandmark[] | null
  right?: PoseLandmark[] | null
  rightWorld?: PoseLandmark[] | null
}

interface Vec3 {
  x: number
  y: number
  z: number
  v: number
}

interface DiscArmedState {
  time: number
  relX: number
  relY: number
  relZ: number
}

interface MotionSample {
  t: number
  x2: number
  y2: number
  x3: number
  y3: number
  z3: number
  elbowDeg: number
}

interface PunchRetraction {
  axis: 'x2' | 'y2' | 'z3'
  direction: number
  start: number
  peak: number
  triggeredAt: number
}

/** 单臂手腕速度与有效击打行程 */
interface WristKinematics {
  vx2: number
  vy2: number
  speed2D: number
  forwardVel3D: number
  speed3D: number
  peakAccel2D: number
  peakAccel2DAt: number
  trail: MotionSample[]
  punchRetraction: PunchRetraction | null
}

interface KickKinematics {
  chamber: { start: number; outside: number } | null
  prevAnkleRelY: number | null
  prevKneeRelY: number | null
  upVel: number
  peakUpAccel: number
  peakUpAccelAt: number
  wasHigh: boolean
}

function createWristKinematics(): WristKinematics {
  return {
    vx2: 0,
    vy2: 0,
    speed2D: 0,
    forwardVel3D: 0,
    speed3D: 0,
    peakAccel2D: 0,
    peakAccel2DAt: -Infinity,
    trail: [],
    punchRetraction: null,
  }
}

function createKickKinematics(): KickKinematics {
  return {
    chamber: null,
    prevAnkleRelY: null,
    prevKneeRelY: null,
    upVel: 0,
    peakUpAccel: 0,
    peakUpAccelAt: -Infinity,
    wasHigh: false,
  }
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const dist2D = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y)

function isVisible(p: Vec3 | undefined, threshold = 0.35): p is Vec3 {
  return !!p && p.v > threshold && Number.isFinite(p.x) && Number.isFinite(p.y)
}

function jointAngleDeg(s: Vec3, e: Vec3, w: Vec3): number {
  const ax = s.x - e.x
  const ay = s.y - e.y
  const az = s.z - e.z
  const bx = w.x - e.x
  const by = w.y - e.y
  const bz = w.z - e.z
  const denom = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  if (denom < 1e-6) return 0
  const cos = clamp((ax * bx + ay * by + az * bz) / denom, -1, 1)
  return (Math.acos(cos) * 180) / Math.PI
}

function segmentsCross(a: Vec3, b: Vec3, c: Vec3, d: Vec3): boolean {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  ) {
    return false
  }
  const cross = (p: Vec3, q: Vec3, r: Vec3) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0
}

function mpDirToWorld(from: Vec3, to: Vec3, zScale = 0.92): Vec3Like | null {
  const x = -(to.x - from.x)
  const y = -(to.y - from.y)
  const z = (to.z - from.z) * zScale
  const len = Math.hypot(x, y, z)
  if (len < 1e-4) return null
  return { x: x / len, y: y / len, z: z / len }
}

function vecAngleDeg(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const denom = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  if (denom < 1e-6) return 0
  const cos = clamp((ax * bx + ay * by + az * bz) / denom, -1, 1)
  return (Math.acos(cos) * 180) / Math.PI
}

function cross3(a: Vec3Like, b: Vec3Like): Vec3Like | null {
  const x = a.y * b.z - a.z * b.y
  const y = a.z * b.x - a.x * b.z
  const z = a.x * b.y - a.y * b.x
  const len = Math.hypot(x, y, z)
  if (len < 1e-5) return null
  return { x: x / len, y: y / len, z: z / len }
}

/**
 * 从 MediaPipe HandLandmarker 的 21 关节 3D 坐标解算五指弯曲度、张开度与掌心朝向
 */
export function extractHandFingers(
  handWorld: PoseLandmark[] | null | undefined,
  hand2D: PoseLandmark[] | null | undefined,
  isLeft: boolean,
): LiveHandFingers | null {
  const src = handWorld && handWorld.length >= 21 ? handWorld : hand2D && hand2D.length >= 21 ? hand2D : null
  if (!src) return null

  const p = (idx: number): Vec3 => {
    const lm = src[idx]!
    return { x: lm.x, y: lm.y, z: lm.z ?? 0, v: 1 }
  }
  const wrist = p(0)
  const idxMcp = p(5)
  const midMcp = p(9)
  const pnkMcp = p(17)

  const fingerCurl = (mcpIdx: number, pipIdx: number, dipIdx: number, tipIdx: number): number => {
    const m = p(mcpIdx)
    const pi = p(pipIdx)
    const d = p(dipIdx)
    const ti = p(tipIdx)
    const bendMcp = vecAngleDeg(m.x - wrist.x, m.y - wrist.y, m.z - wrist.z, pi.x - m.x, pi.y - m.y, pi.z - m.z)
    const bendPip = vecAngleDeg(pi.x - m.x, pi.y - m.y, pi.z - m.z, d.x - pi.x, d.y - pi.y, d.z - pi.z)
    const bendDip = vecAngleDeg(d.x - pi.x, d.y - pi.y, d.z - pi.z, ti.x - d.x, ti.y - d.y, ti.z - d.z)
    const weightedBend = bendMcp * 0.42 + bendPip * 0.4 + bendDip * 0.18
    return clamp((weightedBend - 14) / 70, 0, 1)
  }

  const tCmc = p(1)
  const tMcp = p(2)
  const tIp = p(3)
  const tTip = p(4)
  const tBend1 = vecAngleDeg(tMcp.x - tCmc.x, tMcp.y - tCmc.y, tMcp.z - tCmc.z, tIp.x - tMcp.x, tIp.y - tMcp.y, tIp.z - tMcp.z)
  const tBend2 = vecAngleDeg(tIp.x - tMcp.x, tIp.y - tMcp.y, tIp.z - tMcp.z, tTip.x - tIp.x, tTip.y - tIp.y, tTip.z - tIp.z)
  const palmWidth = Math.max(1e-4, Math.hypot(idxMcp.x - pnkMcp.x, idxMcp.y - pnkMcp.y, idxMcp.z - pnkMcp.z))
  const tipToPinky = Math.hypot(tTip.x - pnkMcp.x, tTip.y - pnkMcp.y, tTip.z - pnkMcp.z) / palmWidth
  const thumbAngleCurl = clamp((tBend1 * 0.55 + tBend2 * 0.45 - 12) / 52, 0, 1)
  const thumbTuckCurl = clamp((1.52 - tipToPinky) / 0.82, 0, 1)
  const thumb = clamp(Math.max(thumbAngleCurl, thumbTuckCurl * 0.85), 0, 1)

  const index = fingerCurl(5, 6, 7, 8)
  const mid = fingerCurl(9, 10, 11, 12)
  const ring = fingerCurl(13, 14, 15, 16)
  const pinky = fingerCurl(17, 18, 19, 20)

  const fDir = (a: number, b: number) => {
    const pa = p(a)
    const pb = p(b)
    return { x: pb.x - pa.x, y: pb.y - pa.y, z: pb.z - pa.z }
  }
  const dIdx = fDir(5, 6)
  const dMid = fDir(9, 10)
  const dRing = fDir(13, 14)
  const dPnk = fDir(17, 18)
  const avgSpreadDeg =
    (vecAngleDeg(dIdx.x, dIdx.y, dIdx.z, dMid.x, dMid.y, dMid.z) +
      vecAngleDeg(dMid.x, dMid.y, dMid.z, dRing.x, dRing.y, dRing.z) +
      vecAngleDeg(dRing.x, dRing.y, dRing.z, dPnk.x, dPnk.y, dPnk.z)) /
    3
  const openFactor = clamp(1 - (index + mid + ring + pinky) * 0.3, 0, 1)
  const splay = clamp((avgSpreadDeg - 7.5) / 13.5, 0, 1) * openFactor

  const vIndex = mpDirToWorld(wrist, idxMcp, 1.0)
  const vPinky = mpDirToWorld(wrist, pnkMcp, 1.0)
  const handDir = mpDirToWorld(wrist, midMcp, 1.0)
  const palmNormal =
    vIndex && vPinky ? (isLeft ? cross3(vPinky, vIndex) : cross3(vIndex, vPinky)) : null

  return {
    thumb,
    index,
    mid,
    ring,
    pinky,
    splay,
    palmNormal,
    handDir,
  }
}

function avgVec(a: Vec3, b: Vec3): Vec3 {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
    v: Math.min(a.v, b.v),
  }
}

class SmoothHold {
  private readonly graceMs: number
  private elapsed = 0
  private lastTick = -Infinity
  private lastActive = -Infinity

  constructor(graceMs = 200) {
    this.graceMs = graceMs
  }

  public update(active: boolean, now: number): number {
    const dt = Number.isFinite(this.lastTick) ? clamp(now - this.lastTick, 0, 120) : 0
    this.lastTick = now
    if (active) {
      this.elapsed += dt
      this.lastActive = now
    } else if (now - this.lastActive > this.graceMs) {
      this.elapsed = 0
    }
    return this.elapsed
  }

  public isRecent(now: number): boolean {
    return now - this.lastActive <= this.graceMs
  }

  public reset() {
    this.elapsed = 0
    this.lastTick = -Infinity
    this.lastActive = -Infinity
  }
}

/**
 * 物理动力学与动作意图体感引擎：
 * - 以相对肩部的挥击行程、速度和肘部姿态识别拳路、发力强度与击打高度
 * - 消除拳击抱架误开护盾，严格区分“胸前交叉静架护盾”与“活跃出拳备战”
 * - 完整输出横移速度、深蹲、起跳、客厅站距提示与雷达实时高亮反馈
 */
export class UltraGestureRecognizer {
  private readonly distinguishKicks: boolean
  private responsiveMode = false

  constructor(options?: { distinguishKicks?: boolean; responsiveMode?: boolean }) {
    this.distinguishKicks = options?.distinguishKicks === true
    this.responsiveMode = options?.responsiveMode === true
  }

  public setResponsiveMode(enabled: boolean) {
    if (this.responsiveMode === enabled) return
    this.responsiveMode = enabled
    // 切换模式时清理单臂回撤锁，避免旧状态残留影响立即体感测试
    for (const kin of this.wristKin) {
      kin.punchRetraction = null
    }
  }

  private frameWidth = 0
  private frameHeight = 0
  private centerOffset = 0
  private centerInitialized = false
  private stableCenterSince: number | null = null
  private stableAnchorMidX = 0.5
  private lateralCalmSince: number | null = null
  private lastMidXRatio = 0.5
  private baseShoulderY: number | null = null
  private baseScale: number | null = null
  private prevMidY: number | null = null
  private calmVerticalSince: number | null = null
  private shoulderYTrail: { t: number; y: number; scale: number; leftFoot: number; rightFoot: number }[] = []
  private jumpImpulseStart = -Infinity
  private jumpImpulseUntil = -Infinity
  private jumpCooldownUntil = -Infinity
  private prevLean = 0
  private lastFrameTime: number | null = null
  private guardSince: number | null = null
  private prevGuardActive = false

  private confirmedStance: HeroStance = 'combat'
  private candidateStance: HeroStance = 'combat'
  private candidateStanceSince = -Infinity
  private stanceInitialized = false

  private beamHold = new SmoothHold(110)
  private beamFired = false
  private spreadHold = new SmoothHold(130)
  private transformHold = new SmoothHold(240)
  private transformFired = false
  private typeHold = new SmoothHold(240)
  private typeFired = false
  private lastPunchAt = -Infinity

  private discRaiseStart: [number | null, number | null] = [null, null]
  private discArmed: [DiscArmedState | null, DiscArmedState | null] = [null, null]

  private wristKin: [WristKinematics, WristKinematics] = [
    createWristKinematics(),
    createWristKinematics(),
  ]
  private lastCue: GestureActiveCue = 'none'
  private lastCueUntil = -Infinity

  private kickLast: [number, number] = [-Infinity, -Infinity]
  private kickKin: [KickKinematics, KickKinematics] = [
    createKickKinematics(),
    createKickKinematics(),
  ]
  private smoothLean = 0
  private smoothStruggle = 0

  public reset() {
    this.centerOffset = 0
    this.centerInitialized = false
    this.stableCenterSince = null
    this.stableAnchorMidX = 0.5
    this.lateralCalmSince = null
    this.lastMidXRatio = 0.5
    this.baseShoulderY = null
    this.baseScale = null
    this.prevMidY = null
    this.calmVerticalSince = null
    this.shoulderYTrail = []
    this.jumpImpulseStart = -Infinity
    this.jumpImpulseUntil = -Infinity
    this.jumpCooldownUntil = -Infinity
    this.prevLean = 0
    this.lastFrameTime = null
    this.guardSince = null
    this.prevGuardActive = false
    this.confirmedStance = 'combat'
    this.candidateStance = 'combat'
    this.candidateStanceSince = -Infinity
    this.stanceInitialized = false
    this.beamHold.reset()
    this.beamFired = false
    this.spreadHold.reset()
    this.transformHold.reset()
    this.transformFired = false
    this.typeHold.reset()
    this.typeFired = false
    this.lastPunchAt = -Infinity
    this.discRaiseStart = [null, null]
    this.discArmed = [null, null]
    this.wristKin = [createWristKinematics(), createWristKinematics()]
    this.kickLast = [-Infinity, -Infinity]
    this.kickKin = [createKickKinematics(), createKickKinematics()]
    this.smoothLean = 0
    this.smoothStruggle = 0
    this.lastCue = 'none'
    this.lastCueUntil = -Infinity
  }

  public recenter(centerX = this.lastMidXRatio) {
    this.centerOffset = clamp(centerX - 0.5, -0.26, 0.26)
    this.centerInitialized = true
    this.stableCenterSince = null
    this.lateralCalmSince = null
    this.baseShoulderY = null
    this.baseScale = null
    this.prevMidY = null
    this.calmVerticalSince = null
    this.shoulderYTrail = []
    this.jumpImpulseStart = -Infinity
    this.jumpImpulseUntil = -Infinity
  }

  private commitStance(raw: HeroStance, now: number): HeroStance {
    if (!this.stanceInitialized) {
      this.stanceInitialized = true
      this.confirmedStance = raw
      this.candidateStance = raw
      this.candidateStanceSince = now
      return raw
    }
    if (raw === this.confirmedStance) {
      this.candidateStance = raw
      this.candidateStanceSince = now
      return this.confirmedStance
    }
    if (raw !== this.candidateStance) {
      this.candidateStance = raw
      this.candidateStanceSince = now
    }
    const isUrgent =
      raw === 'guard' ||
      raw === 'beam-ready' ||
      raw === 'disc-ready' ||
      raw === 'spread-ready' ||
      raw === 'type-ready' ||
      raw === 'transform-ready' ||
      raw === 'crouch'
    const debounceMs = isUrgent ? 52 : 115
    if (now - this.candidateStanceSince >= debounceMs) {
      this.confirmedStance = raw
    }
    return this.confirmedStance
  }

  private holdCue(cue: GestureActiveCue, now: number, durationMs = 220) {
    this.lastCue = cue
    this.lastCueUntil = now + durationMs
  }

  public update(
    landmarks: PoseLandmark[] | null,
    now: number,
    width = 640,
    height = 480,
    worldLandmarks?: PoseLandmark[] | null,
    canChangeForm = true,
    laneCenter?: number,
    hands?: HandLandmarksInput | null,
    allowSpecials = true,
    canTriggerBeam = true,
  ): GestureSnapshot {
    // 定心、肩高和动作速度都依赖摄像头坐标系，转屏后从当前帧重新采样。
    if (width !== this.frameWidth || height !== this.frameHeight) {
      this.reset()
      this.frameWidth = width
      this.frameHeight = height
    }
    const out: GestureSnapshot = {
      tracking: false,
      coverage: 'none',
      distanceHint: 'off-center',
      activeCue: now < this.lastCueUntil ? this.lastCue : 'none',
      lean: 0,
      lateralVelocity: 0,
      crouching: false,
      crouchDepth: 0,
      jumping: false,
      jumpTrigger: false,
      stance: this.confirmedStance,
      guard: false,
      guardJustStarted: false,
      punch: null,
      punchStyle: 'jab',
      punchPower: 0.7,
      punchHeight: 'mid',
      kick: null,
      kickStyle: 'frontKick',
      discCharge: 0,
      discSide: null,
      discTrigger: null,
      typeCharge: 0,
      typeTrigger: false,
      beamCharge: 0,
      beamTrigger: false,
      beamHolding: false,
      beamArmSide: 'right',
      transformProgress: 0,
      transformTrigger: false,
      spreadProgress: 0,
      isSpreading: false,
      strugglePower: 0,
      mirroredCenterX: 1 - this.lastMidXRatio,
      livePose: null,
      hintKey: 'hintStandCenter',
    }

    if (
      !landmarks ||
      landmarks.length < 33 ||
      width <= 0 ||
      height <= 0 ||
      (this.lastFrameTime !== null && (now < this.lastFrameTime || now - this.lastFrameTime > 1400))
    ) {
      this.reset()
      this.lastFrameTime = now
      return out
    }
    const deltaSeconds =
      this.lastFrameTime === null ? 1 / 60 : clamp((now - this.lastFrameTime) / 1000, 0.004, 0.12)
    this.lastFrameTime = now

    const rawPts: Vec3[] = landmarks.map((lm) => ({
      x: lm.x * width,
      y: lm.y * height,
      z: (lm.z ?? 0) * width,
      v: lm.x >= -0.08 && lm.x <= 1.08 && lm.y >= -0.08 && lm.y <= 1.08 ? (lm.visibility ?? 1) : 0,
    }))

    const worldPts: Vec3[] =
      worldLandmarks && worldLandmarks.length === landmarks.length
        ? worldLandmarks.map((lm, idx) => ({
            x: lm.x,
            y: lm.y,
            z: lm.z ?? 0,
            v: Math.min(lm.visibility ?? 1, rawPts[idx]!.v),
          }))
        : rawPts.map((p) => ({
            x: p.x / width,
            y: p.y / width,
            z: (p.z / width) * 0.85,
            v: p.v,
          }))

    const worldLeft = worldPts[11]!
    const worldRight = worldPts[12]!
    const armScale = Math.hypot(
      worldLeft.x - worldRight.x,
      worldLeft.y - worldRight.y,
      worldLeft.z - worldRight.z,
    )
    const lsRaw = rawPts[11]
    const rsRaw = rawPts[12]
    const shouldersVisible = isVisible(lsRaw, 0.34) && isVisible(rsRaw, 0.34)
    const shoulderWidth = shouldersVisible ? dist2D(lsRaw, rsRaw) : 0
    if (!shouldersVisible || shoulderWidth < width * 0.036) {
      if (shouldersVisible) out.distanceHint = 'too-far'
      // No derivatives or held gestures may bridge an untracked torso.
      this.reset()
      return out
    }
    const scale = Math.max(shoulderWidth, height * 0.068)

    // 1. 客厅站距与居中检测 + 非线性死区横移（微晃不滑冰、跨步极速闪避）
    const lhRaw = rawPts[23]
    const rhRaw = rawPts[24]
    const hasRawHips = isVisible(lhRaw, 0.35) && isVisible(rhRaw, 0.35)
    const shoulderMidX = (lsRaw.x + rsRaw.x) * 0.5
    const midX = hasRawHips ? shoulderMidX * 0.62 + ((lhRaw.x + rhRaw.x) * 0.5) * 0.38 : shoulderMidX
    const midY = (lsRaw.y + rsRaw.y) * 0.5
    this.lastMidXRatio = midX / width
    out.mirroredCenterX = 1 - this.lastMidXRatio

    const shoulderWidthRatio = shoulderWidth / width
    if (laneCenter === undefined && !this.centerInitialized) {
      if (this.stableCenterSince === null) {
        this.stableCenterSince = now
        this.stableAnchorMidX = this.lastMidXRatio
      } else if (Math.abs(this.lastMidXRatio - this.stableAnchorMidX) > 0.045) {
        this.stableCenterSince = now
        this.stableAnchorMidX = this.lastMidXRatio
      } else {
        this.stableAnchorMidX = this.stableAnchorMidX * 0.78 + this.lastMidXRatio * 0.22
        if (now - this.stableCenterSince >= 280) {
          this.centerOffset = clamp(this.stableAnchorMidX - 0.5, -0.24, 0.24)
          this.centerInitialized = true
        }
      }
    }

    let distHint: DistanceHint = 'ok'
    if (shoulderWidthRatio > 0.39) distHint = 'too-close'
    else if (shoulderWidthRatio < 0.088) distHint = 'too-far'
    else if (laneCenter === undefined && Math.abs(this.lastMidXRatio - (0.5 + this.centerOffset)) > 0.28) {
      distHint = 'off-center'
    }
    out.distanceHint = distHint

    const offsetFromCenter = this.lastMidXRatio - (0.5 + this.centerOffset)
    const deadzone = laneCenter === undefined ? 0.032 : 0.022
    const signedOffset =
      Math.abs(offsetFromCenter) <= deadzone
        ? 0
        : Math.sign(offsetFromCenter) * (Math.abs(offsetFromCenter) - deadzone)
    const rawLeanLinear = clamp(-signedOffset / 0.16, -1, 1)
    // 轻度非线性加速曲线：小偏平稳，迈出半步迅速到位；首次自动定心前暂不猛拉走位
    const rawLean =
      laneCenter === undefined && !this.centerInitialized
        ? 0
        : Math.sign(rawLeanLinear) * Math.pow(Math.abs(rawLeanLinear), 0.85)
    const lean =
      laneCenter === undefined ? rawLean : clamp((laneCenter - midX / width) / 0.14, -1, 1)
    this.smoothLean += (lean - this.smoothLean) * -Math.expm1(-26 * deltaSeconds)
    const filteredLean = Math.abs(this.smoothLean) < 0.035 ? 0 : this.smoothLean
    out.lateralVelocity = clamp((filteredLean - this.prevLean) / deltaSeconds, -8, 8)
    this.prevLean = filteredLean
    out.lean = filteredLean
    if (Math.abs(out.lateralVelocity) > 1.85) {
      this.holdCue('dodge', now, 220)
    }

    // 站定小漂移自动吸收：若玩家在略偏中心的舒适位持续安静站立 >3.2s，温和回中不抢大步走位
    if (
      laneCenter === undefined &&
      this.centerInitialized &&
      Math.abs(out.lateralVelocity) < 0.25 &&
      Math.abs(offsetFromCenter) > deadzone &&
      Math.abs(offsetFromCenter) < 0.135
    ) {
      if (this.lateralCalmSince === null) this.lateralCalmSince = now
      else if (now - this.lateralCalmSince > 3200) {
        const targetOffset = clamp(this.lastMidXRatio - 0.5, -0.24, 0.24)
        this.centerOffset += (targetOffset - this.centerOffset) * Math.min(1, deltaSeconds * 0.28)
      }
    } else {
      this.lateralCalmSince = null
    }

    // 垂直站高基准全自动重锚定 + 瞬态脉冲起跳（杜绝任何情况下人物卡死悬浮）
    const leftFoot = rawPts[27], rightFoot = rawPts[28]
    const feetVisible = isVisible(leftFoot, 0.45) && isVisible(rightFoot, 0.45)
    // Shoulders alone cannot distinguish standing up or throwing a punch from a jump.
    // Compare both ankles with their own planted positions in the same camera frame.
    if (feetVisible) {
      this.shoulderYTrail.push({ t: now, y: midY, scale, leftFoot: leftFoot.y, rightFoot: rightFoot.y })
    } else {
      this.shoulderYTrail.length = 0
    }
    while (this.shoulderYTrail.length > 1 && now - this.shoulderYTrail[0]!.t > 340) {
      this.shoulderYTrail.shift()
    }

    let verticalRunEnergy = 0
    let instantUpVel = 0
    if (this.baseShoulderY === null || this.baseScale === null) {
      this.baseShoulderY = midY
      this.baseScale = scale
      this.prevMidY = midY
      this.calmVerticalSince = now
    } else {
      const prevY = this.prevMidY ?? midY
      const verticalSpeed = Math.abs(midY - prevY) / (scale * deltaSeconds)
      instantUpVel = (prevY - midY) / (scale * deltaSeconds)
      verticalRunEnergy = clamp((verticalSpeed - 0.35) * 0.45, 0, 1)
      this.prevMidY = midY

      const curDelta = (this.baseShoulderY - midY) / scale
      const scaleShiftRatio = Math.abs(scale - this.baseScale) / Math.max(1, this.baseScale)

      if (verticalSpeed < 0.65) {
        if (this.calmVerticalSince === null) this.calmVerticalSince = now
        const calmMs = now - this.calmVerticalSince

        if (Math.abs(curDelta) < 0.16) {
          // 正常站立微晃：平滑慢跟
          const adapt = Math.min(1, deltaSeconds * 1.8)
          this.baseShoulderY += (midY - this.baseShoulderY) * adapt
          this.baseScale += (scale - this.baseScale) * adapt
        } else if (curDelta >= 0.16) {
          // 肩部持续高于基准超过 0.52s（或走近摄像头引起明显尺度变化）：真人不会原地悬空，立即自动重锚定
          if (calmMs >= 520 || scaleShiftRatio > 0.16) {
            const adapt = Math.min(1, deltaSeconds * 7.2)
            this.baseShoulderY += (midY - this.baseShoulderY) * adapt
            this.baseScale += (scale - this.baseScale) * adapt
          }
        } else if (calmMs >= 2400 || scaleShiftRatio > 0.2) {
          // 持续低于基准超过 2.4s（改坐姿/走远/镜头角度变化）：自动重锚定为新基准
          const adapt = Math.min(1, deltaSeconds * 3.5)
          this.baseShoulderY += (midY - this.baseShoulderY) * adapt
          this.baseScale += (scale - this.baseScale) * adapt
        }
      } else {
        this.calmVerticalSince = null
      }
    }

    // 瞬态脉冲起跳检测：仅在 80~340ms 短窗口内双肩同步爆发抬升且非逼近镜头时触发一次
    let refLowest: (typeof this.shoulderYTrail)[number] | undefined
    for (const s of this.shoulderYTrail) {
      if (now - s.t >= 60 && (!refLowest || s.y > refLowest.y)) {
        refLowest = s
      }
    }
    if (refLowest && now >= this.jumpCooldownUntil) {
      const burstRise = (refLowest.y - midY) / scale
      const scaleJumpRatio = (scale - refLowest.scale) / Math.max(1, refLowest.scale)
      const ankleRise = Math.min(refLowest.leftFoot - leftFoot!.y, refLowest.rightFoot - rightFoot!.y) / scale
      if (burstRise >= 0.22 && ankleRise >= 0.10 && instantUpVel >= 1.05 && Math.abs(scaleJumpRatio) < 0.18) {
        out.jumpTrigger = true
        this.jumpImpulseStart = now
        this.jumpImpulseUntil = now + 520
        this.jumpCooldownUntil = now + 680
      }
    }

    const inJumpImpulse = now < this.jumpImpulseUntil && now >= this.jumpImpulseStart
    const jumpArcPhase = inJumpImpulse
      ? clamp((now - this.jumpImpulseStart) / Math.max(1, this.jumpImpulseUntil - this.jumpImpulseStart), 0, 1)
      : 0
    const jumpHeight = inJumpImpulse ? Math.sin(jumpArcPhase * Math.PI) * 3.8 : 0

    const deltaY = (this.baseShoulderY - midY) / scale
    const crouchDepthWorld = !inJumpImpulse && deltaY < -0.15 ? clamp((-deltaY - 0.15) * 3.4, 0, 2.5) : 0
    out.crouchDepth = clamp(crouchDepthWorld / 2.0, 0, 1)
    out.crouching = out.crouchDepth >= 0.34
    out.jumping = inJumpImpulse
    if (out.crouching) this.holdCue('crouch', now, 160)
    else if (out.jumping) this.holdCue('jump', now, 180)

    // 2. 构建实时全身 3D 骨骼映射包
    const livePose = this.extractLiveBodyPose(worldPts, jumpHeight, crouchDepthWorld, hands)
    out.livePose = livePose
    out.tracking = true
    out.coverage = livePose.coverage
    out.hintKey = 'hintReady'

    // 3. 抬腿飞踢检测
    if (livePose.coverage === 'full' && (!this.distinguishKicks || canTrackFeet(landmarks))) {
      this.detectKick(rawPts, worldPts, now, deltaSeconds, scale, out)
      if (out.kick) this.holdCue('kick', now, 260)
    } else if (this.distinguishKicks && this.kickKin.some(leg => leg.prevKneeRelY !== null)) {
      this.kickKin = [createKickKinematics(), createKickKinematics()]
    }

    // 4. 双肩水平校正 2D 坐标用于手势几何判定
    const pts: Vec3[] = rawPts.map((p) => ({ ...p }))
    const dx = rsRaw.x - lsRaw.x
    const dy = rsRaw.y - lsRaw.y
    const sign = Math.sign(dx) || 1
    const roll = Math.atan2(dy * sign, dx * sign)
    const cos = Math.cos(roll)
    const sin = Math.sin(roll)
    for (const p of pts) {
      const rx = p.x - midX
      const ry = p.y - midY
      p.x = midX + rx * cos + ry * sin
      p.y = midY - rx * sin + ry * cos
    }

    const ls = pts[11]!
    const rs = pts[12]!
    const le = pts[13]
    const re = pts[14]
    const lw = pts[15]
    const rw = pts[16]

    // 实时更新双臂运动学，确保所有姿态分支均可准确获知当前手速（防抱架误触防御的关键）
    this.updateWristKinematics(pts, worldPts, now, deltaSeconds, scale, armScale)

    const armAgitation = this.sampleStruggleAgitation()
    const instantStruggle = clamp(armAgitation * 0.8 + verticalRunEnergy * 0.45, 0, 1)
    this.smoothStruggle +=
      (instantStruggle - this.smoothStruggle) * -Math.expm1(-12 * deltaSeconds)
    out.strugglePower = this.smoothStruggle

    // 单手高举神光棒变身检测
    const nose = pts[0]
    const centerY = (ls.y + rs.y) * 0.5
    const headTopY =
      isVisible(nose, 0.28) && nose.y < centerY - scale * 0.16
        ? nose.y - scale * 0.28
        : centerY - scale * 0.58

    const leftRaisedHigh = isVisible(lw, 0.24) && lw.y < headTopY - scale * 0.12
    const rightRaisedHigh = isVisible(rw, 0.24) && rw.y < headTopY - scale * 0.12
    const isTransformPose = leftRaisedHigh || rightRaisedHigh
    const transformElapsed = this.transformHold.update(isTransformPose, now)
    if (isTransformPose || this.transformHold.isRecent(now)) {
      out.transformProgress = clamp(transformElapsed / 520, 0, 1)
      if (out.transformProgress >= 1 && !this.transformFired) {
        out.transformTrigger = true
        this.transformFired = true
      }
      if (out.transformProgress > 0.25) this.holdCue('transform', now, 160)
    } else {
      this.transformFired = false
    }

    const elbowsVisible = isVisible(le, 0.25) && isVisible(re, 0.25)
    const elbowSpanRaw = elbowsVisible ? Math.abs(le.x - re.x) / scale : 0
    const elbowsAtShoulderLevel =
      elbowsVisible &&
      Math.abs(le.y - centerY) < scale * 0.42 &&
      Math.abs(re.y - centerY) < scale * 0.42
    const elbowsWideSpread = elbowsAtShoulderLevel && elbowSpanRaw > 1.72

    // 估算自然腰线（有髋点取双髋中点，半身入镜时用肩宽比例推算）
    const hipL = pts[23]
    const hipR = pts[24]
    const waistY =
      isVisible(hipL, 0.34) && isVisible(hipR, 0.34)
        ? (hipL.y + hipR.y) * 0.5
        : centerY + scale * 1.28

    if (!elbowsVisible || !isVisible(lw, 0.2) || !isVisible(rw, 0.2)) {
      this.updateBeamHold(false, now)
      this.typeHold.reset()
      this.discRaiseStart = [null, null]
      this.discArmed = [null, null]
      this.guardSince = null
      this.prevGuardActive = false
      const partialSpreadElapsed = this.spreadHold.update(elbowsWideSpread, now)
      if (elbowsWideSpread || this.spreadHold.isRecent(now)) {
        out.isSpreading = elbowsWideSpread
        out.spreadProgress = clamp(partialSpreadElapsed / 400, 0, 1)
        this.holdCue('spread', now, 150)
      }
      if (!elbowsWideSpread && armScale > 0) {
        this.evaluatePunchFromKinematics(pts, now, livePose, out)
      }
      // 半身入镜时自然垂手往往手腕落出画面底部：若双肘下垂或仅见双肩且无上举，则精准识别为垂手站立
      const leftElbowHanging = !isVisible(le, 0.25) || le.y > centerY + scale * 0.48
      const rightElbowHanging = !isVisible(re, 0.25) || re.y > centerY + scale * 0.48
      const anyWristRaised =
        (isVisible(lw, 0.22) && lw.y < waistY - scale * 0.2) ||
        (isVisible(rw, 0.22) && rw.y < waistY - scale * 0.2)
      const partialStance: HeroStance =
        out.isSpreading || out.spreadProgress > 0.1
          ? 'spread-ready'
          : out.transformProgress > 0.18
            ? 'transform-ready'
            : out.crouching
              ? 'crouch'
              : anyWristRaised
                ? 'combat'
                : leftElbowHanging && rightElbowHanging
                  ? 'relaxed'
                  : this.confirmedStance
      out.stance = this.commitStance(partialStance, now)
      out.activeCue = now < this.lastCueUntil ? this.lastCue : out.activeCue
      out.hintKey = out.punch ? 'hintPunch' : out.stance === 'relaxed' ? 'hintReady' : 'hintShowArms'
      return out
    }

    const forearms: [Vec3, Vec3][] = [
      [le, lw],
      [re, rw],
    ]
    const angles = forearms.map(
      ([e, w]) => (Math.atan2(Math.abs(w.y - e.y), Math.abs(w.x - e.x)) * 180) / Math.PI,
    )
    const avgWristY = (lw.y + rw.y) * 0.5
    const inChestZone = avgWristY > centerY - scale * 0.92 && avgWristY < centerY + scale * 1.75
    const forearmsCross = segmentsCross(le, lw, re, rw)
    const crossedWrists = (lw.x - rw.x) * (ls.x - rs.x) < 0

    // 展翼与光轮使用屏幕手速和出拳窗口，避免挥拳途中误蓄力。
    const maxWristSpd = Math.max(this.wristKin[0].speed2D, this.wristKin[1].speed2D)
    const inPunchLockout = now - this.lastPunchAt < 380
    const armsCalmForSpecial = !inPunchLockout && maxWristSpd < 1.95

    // 招式 S：双臂水平展翼蓄力（T 字平展，要求双臂平稳非大摆拳挥过）
    const wristSpan = Math.abs(lw.x - rw.x) / scale
    const elbowSpan = elbowSpanRaw
    const wristsShoulderBand =
      Math.abs(lw.y - centerY) < scale * 0.58 && Math.abs(rw.y - centerY) < scale * 0.58
    const isSpreadPose =
      armsCalmForSpecial &&
      elbowsAtShoulderLevel &&
      elbowSpan > 1.52 &&
      wristSpan > 2.2 &&
      wristSpan > elbowSpan + 0.4 &&
      wristsShoulderBand &&
      !crossedWrists &&
      !forearmsCross
    const spreadElapsed = this.spreadHold.update(isSpreadPose, now)
    if (isSpreadPose || (spreadElapsed > 60 && this.spreadHold.isRecent(now) && armsCalmForSpecial)) {
      out.isSpreading = isSpreadPose
      out.spreadProgress = clamp(spreadElapsed / 380, 0, 1)
      this.holdCue('spread', now, 150)
    }

    // 招式 B：一侧前臂竖举，另一侧前臂向内伸到胸前中线附近，持续保持才发射。
    const leftUpward = angles[0]! >= 45 && lw.y < le.y - scale * 0.24
    const rightUpward = angles[1]! >= 45 && rw.y < re.y - scale * 0.24
    const leftFlat = angles[0]! < 45 && Math.abs(lw.x - le.x) > scale * 0.34
    const rightFlat = angles[1]! < 45 && Math.abs(rw.x - re.x) > scale * 0.34
    const isClassicLOrCross = (leftUpward && rightFlat) || (rightUpward && leftFlat)
    const beamSide: 'left' | 'right' = leftUpward && !rightUpward ? 'left' : 'right'
    out.beamArmSide = beamSide
    livePose.beamArmSide = beamSide

    const flatE = beamSide === 'left' ? re : le
    const flatW = beamSide === 'left' ? rw : lw
    const inward = Math.sign(beamSide === 'left' ? ls.x - rs.x : rs.x - ls.x)
    const shoulderMidline = (ls.x + rs.x) * 0.5
    const reachesChestCenter =
      (flatW.x - flatE.x) * inward > 0 && (flatW.x - shoulderMidline) * inward >= -scale * 0.15
    // 用有方向的前臂向量比较夹角，整体倾斜的直角仍然是 L 型。
    const forearmDot = (lw.x - le.x) * (rw.x - re.x) + (lw.y - le.y) * (rw.y - re.y)
    const forearmsPerpendicular = Math.abs(forearmDot) <= 0.5 * dist2D(le, lw) * dist2D(re, rw)

    const isBeamPose =
      allowSpecials &&
      isClassicLOrCross &&
      forearmsPerpendicular &&
      reachesChestCenter &&
      inChestZone

    if (allowSpecials) {
      const beamElapsed = this.updateBeamHold(isBeamPose, now)
      const beamRequiredMs = 360
      if (isBeamPose || (beamElapsed > 80 && this.beamHold.isRecent(now) && armsCalmForSpecial)) {
        // 摆拳扫过中线时也可能形成 L 型，已完成的拳路优先于静态姿势。
        if (armScale > 0) this.evaluatePunchFromKinematics(pts, now, livePose, out)
        if (out.punch) {
          out.stance = this.commitStance('combat', now)
          out.activeCue = this.lastCue
          return out
        }
        this.discRaiseStart = [null, null]
        this.discArmed = [null, null]
        this.guardSince = null
        this.prevGuardActive = false
        out.beamHolding = isBeamPose
        out.beamCharge = clamp(beamElapsed / beamRequiredMs, 0, 1)
        out.hintKey = 'hintBeamCharge'
        this.holdCue('beam', now, 180)
        out.activeCue = 'beam'
        out.stance = this.commitStance('beam-ready', now)
        if (isBeamPose && out.beamCharge >= 1 && !this.beamFired && canTriggerBeam) {
          out.beamTrigger = true
          this.beamFired = true
          out.hintKey = 'hintBeamFire'
        }
        return out
      }
    } else {
      this.beamHold.reset()
      this.beamFired = false
    }

    // 招式 A：胸前双臂交叉 / 并拢竖盾防御（各模式通用，纯格斗/体感测试下任意胸前交叉均可秒出盾，同时保持拳击抱架零误触）
    const armsCalmForGuard = maxWristSpd < 2.8
    const wristDist = dist2D(lw, rw) / scale
    const symmetricX = Math.abs(angles[0]! - angles[1]!) < 42
    const strictCrossGuard =
      crossedWrists &&
      forearmsCross &&
      inChestZone &&
      (!allowSpecials || (symmetricX && angles[0]! > 16 && angles[0]! < 86 && angles[1]! > 16 && angles[1]! < 86))
    // 双臂贴胸紧合竖盾（格斗家式护胸双臂，彻底区分双手分开的拳击抱架）
    const tightShieldGuard =
      armsCalmForGuard &&
      wristDist < 0.36 &&
      Math.abs((lw.x + rw.x) * 0.5 - midX) < scale * 0.48 &&
      inChestZone &&
      angles[0]! > 46 &&
      angles[1]! > 46 &&
      lw.y < le.y - scale * 0.22 &&
      rw.y < re.y - scale * 0.22
    const isGuardPose = strictCrossGuard || tightShieldGuard

    if (isGuardPose) {
      this.beamHold.reset()
      this.discRaiseStart = [null, null]
      this.discArmed = [null, null]
      if (this.guardSince === null) this.guardSince = now
      out.guard = now - this.guardSince >= 45
      out.guardJustStarted = out.guard && !this.prevGuardActive
      this.prevGuardActive = out.guard
      out.hintKey = out.guard ? 'hintGuardActive' : 'hintGuardPrep'
      this.holdCue('guard', now, 140)
      out.activeCue = 'guard'
      out.stance = this.commitStance('guard', now)
      return out
    }
    this.guardSince = null
    this.prevGuardActive = false

    // 招式 A2：双手交叉举过头顶 0.8s 切换形态（迪迦 / 戴拿）
    const elbowsHigh = le.y < centerY - scale * 0.22 && re.y < centerY - scale * 0.22
    const wristsAboveHead = lw.y < headTopY && rw.y < headTopY
    const wristsCloseOrCrossed =
      (lw.x - rw.x) * (ls.x - rs.x) < 0 || Math.abs(lw.x - rw.x) < scale * 0.52
    const isTypePose = canChangeForm && elbowsHigh && wristsAboveHead && wristsCloseOrCrossed

    const typeElapsed = this.typeHold.update(isTypePose, now)
    if (isTypePose || this.typeHold.isRecent(now)) {
      out.typeCharge = clamp(typeElapsed / 820, 0, 1)
      out.hintKey = 'hintTypeCharge'
      out.stance = this.commitStance('type-ready', now)
      if (out.typeCharge >= 1 && !this.typeFired) {
        out.typeTrigger = true
        this.typeFired = true
        out.hintKey = 'hintTypeSwitch'
      }
      if (isTypePose) {
        this.discRaiseStart = [null, null]
        this.discArmed = [null, null]
        this.beamHold.reset()
        out.activeCue = 'transform'
        return out
      }
      return out
    }
    this.typeFired = false

    // 招式 C：光轮斩（单手稳举过头凝聚 >=320ms → 发力向下/向前挥劈；出拳活跃期及高速上勾挥拳绝不误蓄）
    if (allowSpecials)
    for (let side = 0; side < 2; side++) {
      const wrist = side === 0 ? lw : rw
      const shoulder = side === 0 ? ls : rs
      const sideName: 'left' | 'right' = side === 0 ? 'left' : 'right'
      const relX = (wrist.x - shoulder.x) / scale
      const relY = (wrist.y - shoulder.y) / scale
      const relZ = (wrist.z - shoulder.z) / scale
      const kin = this.wristKin[side]!
      const isHigh = wrist.y < headTopY - scale * 0.08 && angles[side]! > 56
      const armCalmForDisc = !inPunchLockout && kin.speed2D < 2.2 && kin.vy2 > -1.9

      const armed = this.discArmed[side]
      if (armed) {
        if (now - armed.time > 1800) {
          this.discArmed[side] = null
          this.discRaiseStart[side] = null
          continue
        }
        const drop = relY - armed.relY
        const forward = armed.relZ - relZ
        const outward = (relX - armed.relX) * (shoulder.x < midX ? -1 : 1)
        const slashFast =
          kin.vy2 > 1.35 ||
          kin.speed2D > 1.75 ||
          kin.forwardVel3D > 0.85 ||
          (now - kin.peakAccel2DAt <= 190 && kin.peakAccel2D > 7.5)
        out.discSide = sideName
        out.discCharge = 1
        out.hintKey = 'hintDiscThrow'
        out.stance = this.commitStance('disc-ready', now)
        this.holdCue('disc', now, 150)
        if (drop > 0.24 && (forward > 0.02 || outward > 0.18 || drop > 0.42)) {
          if (slashFast) {
            out.discTrigger = sideName
            out.hintKey = 'hintDiscFire'
            this.discArmed = [null, null]
            this.discRaiseStart = [null, null]
            out.activeCue = 'disc'
            return out
          }
          if (drop > 0.68) {
            this.discArmed[side] = null
            this.discRaiseStart[side] = null
          }
        }
        if (isHigh && relY < armed.relY) {
          armed.relY = relY
        }
      } else if (isHigh && armCalmForDisc) {
        if (this.discRaiseStart[side] === null) this.discRaiseStart[side] = now
        const heldMs = now - this.discRaiseStart[side]!
        const progress = clamp(heldMs / 320, 0, 1)
        out.discSide = sideName
        out.discCharge = progress
        if (heldMs >= 110) {
          out.hintKey = 'hintDiscCharge'
          out.stance = this.commitStance('disc-ready', now)
          this.holdCue('disc', now, 150)
          out.activeCue = 'disc'
          if (progress >= 1) {
            this.discArmed[side] = { time: now, relX, relY, relZ }
          }
          return out
        }
      } else {
        this.discRaiseStart[side] = null
      }
    }

    // 常规持续基础姿态分类（垂手自然站立 / 双手向前战斗准备 / 双拳高抱架 / 下蹲 / 展翼 / 举拳）
    const rawStance = this.classifyStandingStance(
      ls,
      rs,
      le,
      re,
      lw,
      rw,
      worldPts,
      centerY,
      waistY,
      headTopY,
      scale,
      wristSpan,
      out,
    )
    out.stance = this.commitStance(rawStance, now)

    // 招式 D：全向 5 种打击意图判定（直拳 / 摆拳 / 上勾 / 推掌 / 手刀劈）
    if (!isSpreadPose && armScale > 0) {
      this.evaluatePunchFromKinematics(pts, now, livePose, out)
    }

    out.activeCue = now < this.lastCueUntil ? this.lastCue : out.activeCue
    return out
  }

  private updateBeamHold(active: boolean, now: number): number {
    const elapsed = this.beamHold.update(active, now)
    if (!this.beamHold.isRecent(now)) this.beamFired = false
    return elapsed
  }

  /**
   * 持续基础姿态分类器（带迟滞防边界跳动）：
   * 清晰区分垂手自然站立、双手前架战斗准备姿势、高位护头抱架、下蹲、展翼蓄力与高举变身
   */
  private classifyStandingStance(
    ls: Vec3,
    rs: Vec3,
    le: Vec3,
    re: Vec3,
    lw: Vec3,
    rw: Vec3,
    worldPts: Vec3[],
    centerY: number,
    waistY: number,
    headTopY: number,
    scale: number,
    wristSpan: number,
    out: GestureSnapshot,
  ): HeroStance {
    if (out.isSpreading || out.spreadProgress > 0.24) return 'spread-ready'
    if (out.transformProgress > 0.45) return 'transform-ready'
    if (out.crouching) return 'crouch'

    // 双拳高位护头抱架：双腕抬至肩/下颌两侧，横向收拢且双肘低于手腕
    const lwRelY = (lw.y - centerY) / scale
    const rwRelY = (rw.y - centerY) / scale
    const bothAtChinBand =
      lwRelY < 0.24 &&
      rwRelY < 0.24 &&
      lw.y >= headTopY - scale * 0.08 &&
      rw.y >= headTopY - scale * 0.08 &&
      lw.y < le.y - scale * 0.14 &&
      rw.y < re.y - scale * 0.14 &&
      wristSpan < 1.38
    if (bothAtChinBand) return 'high-guard'

    // 垂手 vs 双手向前战斗准备姿势（带迟滞带防止腰线附近来回抖动）
    const wasRelaxed = this.confirmedStance === 'relaxed'
    const waistRelaxMargin = wasRelaxed ? 0.22 : 0.08
    const leftElbowDeg =
      isVisible(worldPts[11], 0.3) && isVisible(worldPts[13], 0.25) && isVisible(worldPts[15], 0.2)
        ? jointAngleDeg(worldPts[11]!, worldPts[13]!, worldPts[15]!)
        : 150
    const rightElbowDeg =
      isVisible(worldPts[12], 0.3) && isVisible(worldPts[14], 0.25) && isVisible(worldPts[16], 0.2)
        ? jointAngleDeg(worldPts[12]!, worldPts[14]!, worldPts[16]!)
        : 150

    const leftHanging =
      lw.y >= waistY - scale * waistRelaxMargin &&
      lw.y > le.y + scale * 0.2 &&
      le.y > ls.y + scale * 0.42 &&
      leftElbowDeg >= (wasRelaxed ? 118 : 132)
    const rightHanging =
      rw.y >= waistY - scale * waistRelaxMargin &&
      rw.y > re.y + scale * 0.2 &&
      re.y > rs.y + scale * 0.42 &&
      rightElbowDeg >= (wasRelaxed ? 118 : 132)

    if (leftHanging && rightHanging) {
      return 'relaxed'
    }
    return 'combat'
  }

  private sampleStruggleAgitation(): number {
    const s = Math.max(this.wristKin[0].speed2D, this.wristKin[1].speed2D)
    const avg = (this.wristKin[0].speed2D + this.wristKin[1].speed2D) * 0.5
    return clamp(((s * 0.6 + avg * 0.4) - 1.5) / 3.6, 0, 1)
  }

  private extractLiveBodyPose(
    w: Vec3[],
    jumpHeight: number,
    crouchDepth: number,
    hands?: HandLandmarksInput | null,
  ): LiveBodyPose {
    const ls = w[11]!
    const rs = w[12]!
    const lh = w[23]
    const rh = w[24]
    const shoulderMid = avgVec(ls, rs)
    const hasHips = isVisible(lh, 0.34) && isVisible(rh, 0.34)
    const hipMid = hasHips
      ? avgVec(lh, rh)
      : { x: shoulderMid.x, y: shoulderMid.y + 0.45, z: shoulderMid.z, v: 0.5 }

    const torsoDir = mpDirToWorld(hipMid, shoulderMid, 0.72) ?? { x: 0, y: 1, z: 0 }
    const shoulderAxis = mpDirToWorld(ls, rs, 0.88) ?? { x: 1, y: 0, z: 0 }

    const torsoRoll = clamp(
      Math.atan2(shoulderAxis.y, Math.abs(shoulderAxis.x) + 0.15) * 0.85,
      -0.46,
      0.46,
    )
    const torsoPitch = clamp(
      Math.atan2(-torsoDir.z, Math.max(0.25, torsoDir.y)) * 0.8,
      -0.38,
      0.52,
    )
    const torsoYaw = clamp(
      Math.atan2(-shoulderAxis.z, Math.max(0.2, shoulderAxis.x)) * 0.85,
      -0.75,
      0.75,
    )

    let headYaw = 0
    let headPitch = 0
    let headRoll = 0
    const nose = w[0]
    const earL = w[7]
    const earR = w[8]
    if (isVisible(earL, 0.32) && isVisible(earR, 0.32)) {
      const earAxis = mpDirToWorld(earL, earR, 0.82)
      if (earAxis) {
        headRoll = clamp(Math.atan2(earAxis.y, Math.abs(earAxis.x) + 0.1) - torsoRoll, -0.38, 0.38)
        headYaw = clamp(Math.atan2(-earAxis.z, Math.max(0.2, earAxis.x)) - torsoYaw, -0.58, 0.58)
      }
      if (isVisible(nose, 0.36)) {
        const earMid = avgVec(earL, earR)
        const noseDir = mpDirToWorld(earMid, nose, 0.82)
        if (noseDir) {
          headPitch = clamp(
            Math.atan2(-noseDir.y, Math.abs(noseDir.z) + 0.35) * 0.7,
            -0.34,
            0.34,
          )
        }
      }
    }

    const dirIfVisible = (aIdx: number, bIdx: number, thA = 0.3, thB = 0.25): Vec3Like | null => {
      const a = w[aIdx]
      const b = w[bIdx]
      if (!isVisible(a, thA) || !isVisible(b, thB)) return null
      return mpDirToWorld(a, b, 0.92)
    }

    const fingersL = extractHandFingers(hands?.leftWorld, hands?.left, true)
    const fingersR = extractHandFingers(hands?.rightWorld, hands?.right, false)

    const upperArmL = dirIfVisible(11, 13, 0.34, 0.28)
    const lowerArmL = dirIfVisible(13, 15, 0.28, 0.22)
    // 无手部模型时不再使用高噪 Pose 食指点，直接让手掌顺沿前臂自然延展避免甩腕
    const handL = fingersL?.handDir ?? lowerArmL
    const upperArmR = dirIfVisible(12, 14, 0.34, 0.28)
    const lowerArmR = dirIfVisible(14, 16, 0.28, 0.22)
    const handR = fingersR?.handDir ?? lowerArmR

    const thighL = hasHips ? dirIfVisible(23, 25, 0.42, 0.42) : null
    const shinL = thighL ? dirIfVisible(25, 27, 0.42, 0.38) : null
    const thighR = hasHips ? dirIfVisible(24, 26, 0.42, 0.42) : null
    const shinR = thighR ? dirIfVisible(26, 28, 0.42, 0.38) : null
    const hasLegs = !!(thighL && thighR)

    return {
      active: true,
      coverage: hasLegs ? 'full' : 'upper',
      torsoPitch,
      torsoRoll,
      torsoYaw,
      headYaw,
      headPitch,
      headRoll,
      jumpHeight,
      crouchDepth,
      upperArmL,
      lowerArmL,
      handL,
      upperArmR,
      lowerArmR,
      handR,
      thighL,
      shinL,
      thighR,
      shinR,
      fingersL,
      fingersR,
      beamArmSide: 'right',
    }
  }

  private detectKick(pts: Vec3[], world: Vec3[], now: number, dt: number, scale: number, out: GestureSnapshot) {
    const velAlpha = 1 - Math.exp(-dt / 0.025)
    for (let side = 0; side < 2; side++) {
      const hip = pts[side === 0 ? 23 : 24]
      const knee = pts[side === 0 ? 25 : 26]
      const ankle = pts[side === 0 ? 27 : 28]
      const kin = this.kickKin[side]!
      if (!isVisible(hip, 0.4) || !isVisible(knee, 0.4) || !isVisible(ankle, 0.35)) {
        this.kickKin[side] = createKickKinematics()
        continue
      }

      const ankleRelY = (hip.y - ankle.y) / scale
      const kneeRelY = (hip.y - knee.y) / scale
      if (kin.prevAnkleRelY !== null && kin.prevKneeRelY !== null) {
        const rawUpVel =
          ((ankleRelY - kin.prevAnkleRelY) * 0.65 + (kneeRelY - kin.prevKneeRelY) * 0.35) / dt
        const prevVel = kin.upVel
        kin.upVel += (rawUpVel - kin.upVel) * velAlpha
        const upAccel = (kin.upVel - prevVel) / dt
        if (upAccel > kin.peakUpAccel || now - kin.peakUpAccelAt > 170) {
          kin.peakUpAccel = Math.max(0, upAccel)
          kin.peakUpAccelAt = now
        }
      }
      kin.prevAnkleRelY = ankleRelY
      kin.prevKneeRelY = kneeRelY

      const kneeRaised = kneeRelY > -0.74
      const ankleRaised = ankleRelY > -1.42
      const support = pts[28 - side]!
      const unilateral = !out.jumping && support.y - ankle.y >= scale * 0.35
      const isKickHigh = kneeRaised && ankleRaised && (!this.distinguishKicks || unilateral)
      const hasKickBurst =
        kin.upVel > 1.55 && now - kin.peakUpAccelAt <= 190 && kin.peakUpAccel > 9.0

      const rising = isKickHigh && !kin.wasHigh && hasKickBurst && now - this.kickLast[side]! > 440
      kin.wasHigh = isKickHigh
      if (this.distinguishKicks) {
        // 提膝是三种腿法的共同起势。等小腿展开或屈膝到顶再出招，一次抬腿只消费一次。
        if (!isKickHigh) {
          kin.chamber = null
          continue
        }
        const outward = Math.sign(hip.x - pts[24 - side]!.x)
        const lateral = (ankle.x - hip.x) * outward / scale
        if (rising) kin.chamber = { start: now, outside: lateral }
        const chamber = kin.chamber
        if (!chamber) continue
        const age = now - chamber.start
        if (age > 360) {
          kin.chamber = null
          continue
        }
        chamber.outside = Math.max(chamber.outside, lateral)
        const angle = jointAngleDeg(world[23 + side]!, world[25 + side]!, world[27 + side]!)
        const extended = angle >= 125 && ankleRelY > -0.85
        if (extended) {
          const sweep = chamber.outside - lateral
          out.kickStyle = sweep >= 0.35 || lateral >= 0.75 ? 'roundhouse' : 'frontKick'
        } else if (angle > 0 && angle <= 100 && kneeRelY > -0.22 && age >= 120) {
          out.kickStyle = 'knee'
        } else continue
        kin.chamber = null
      } else if (!rising) continue

      this.kickLast[side] = now
      out.kick = side === 0 ? 'left' : 'right'
      out.hintKey = 'hintKick'
    }
  }

  /** 每帧持续更新左右腕动力学（确保任何分支切换回来都没有跳变基线） */
  private updateWristKinematics(
    pts2D: Vec3[],
    pts3D: Vec3[],
    now: number,
    dt: number,
    scale2D: number,
    scale3D: number,
  ) {
    // 较短的 τ=18ms 避免 30fps 摄像头下的短促直拳被削峰
    const velAlpha = 1 - Math.exp(-dt / 0.018)
    const ACCEL_WINDOW_MS = 155
    const STROKE_WINDOW_MS = 165

    for (let side = 0; side < 2; side++) {
      const s2 = pts2D[side === 0 ? 11 : 12]!
      const w2 = pts2D[side === 0 ? 15 : 16]
      const s3 = pts3D[side === 0 ? 11 : 12]
      const e3 = pts3D[side === 0 ? 13 : 14]
      const w3 = pts3D[side === 0 ? 15 : 16]
      let kin = this.wristKin[side]!

      if (
        scale3D <= 1e-4 ||
        !isVisible(w2, 0.2) ||
        !isVisible(s3, 0.3) ||
        !isVisible(e3, 0.26) ||
        !isVisible(w3, 0.2)
      ) {
        this.wristKin[side] = createWristKinematics()
        continue
      }

      const sample: MotionSample = {
        t: now,
        x2: (w2.x - s2.x) / scale2D,
        y2: (w2.y - s2.y) / scale2D,
        x3: (w3.x - s3.x) / scale3D,
        y3: (w3.y - s3.y) / scale3D,
        z3: (w3.z - s3.z) / scale3D,
        elbowDeg: jointAngleDeg(s3, e3, w3),
      }
      const prev = kin.trail[kin.trail.length - 1]
      if (prev && now - prev.t <= STROKE_WINDOW_MS) {
        const rawVx2 = (sample.x2 - prev.x2) / dt
        const rawVy2 = (sample.y2 - prev.y2) / dt
        const rawSpeed2D = Math.hypot(rawVx2, rawVy2)
        const rawFwdVel3D = (prev.z3 - sample.z3) / dt
        const rawSpeed3D =
          Math.hypot(sample.x3 - prev.x3, sample.y3 - prev.y3, sample.z3 - prev.z3) / dt

        const prevSpeed2D = kin.speed2D
        kin.vx2 += (rawVx2 - kin.vx2) * velAlpha
        kin.vy2 += (rawVy2 - kin.vy2) * velAlpha
        kin.speed2D += (rawSpeed2D - kin.speed2D) * velAlpha
        kin.forwardVel3D += (rawFwdVel3D - kin.forwardVel3D) * velAlpha
        kin.speed3D += (rawSpeed3D - kin.speed3D) * velAlpha

        const accel2D = (kin.speed2D - prevSpeed2D) / dt
        if (accel2D >= kin.peakAccel2D || now - kin.peakAccel2DAt > ACCEL_WINDOW_MS) {
          kin.peakAccel2D = Math.max(0, accel2D)
          kin.peakAccel2DAt = now
        }
      } else if (prev) {
        kin = createWristKinematics()
        this.wristKin[side] = kin
      }

      // 经典模式沿原轴收回至少一半行程再解锁；跟手模式只需收回 28% 或满 145ms 且再次爆发即可连续出拳
      const retraction = kin.punchRetraction
      if (retraction) {
        const position = sample[retraction.axis] * retraction.direction
        retraction.peak = Math.max(retraction.peak, position)
        const retractRatio = this.responsiveMode ? 0.72 : 0.5
        const retractThreshold = retraction.start + (retraction.peak - retraction.start) * retractRatio
        const retracted = position <= retractThreshold
        const timedBurstUnlock =
          this.responsiveMode &&
          now - retraction.triggeredAt >= 145 &&
          (kin.speed2D >= 2.25 || kin.forwardVel3D >= 1.25)
        if (retracted || timedBurstUnlock) {
          kin.punchRetraction = null
          // 回撤解锁时清空旧峰顶，使当前回撤点紧接着入队成为下一拳的新起手基线
          if (retracted || !this.responsiveMode) {
            kin.trail.length = 0
          } else if (kin.trail.length > 2) {
            kin.trail.splice(0, kin.trail.length - 2)
          }
        }
      }

      kin.trail.push(sample)
      while (kin.trail.length > 1 && now - kin.trail[0]!.t > STROKE_WINDOW_MS) {
        kin.trail.shift()
      }
    }
  }

  /** 各拳路都要求手腕沿出招方向完成最小行程，并保持相应的挥击速度。 */
  private evaluatePunchFromKinematics(
    pts2D: Vec3[],
    now: number,
    livePose: LiveBodyPose,
    out: GestureSnapshot,
  ) {
    let bestSide: 'left' | 'right' | null = null
    let bestStyle: PunchStyle = 'jab'
    let bestPower = 0.65
    let bestHeight: StrikeHeight = 'mid'
    let bestScore = -Infinity
    let bestRetraction: PunchRetraction | null = null
    let bestStart: MotionSample | null = null
    let bestEnd: MotionSample | null = null
    const leftToRight = Math.sign(pts2D[12]!.x - pts2D[11]!.x)
    const strokeScale = this.responsiveMode ? 0.85 : 1.0

    const bothHandsRisingTogether =
      this.wristKin[0].vy2 < -0.75 &&
      this.wristKin[1].vy2 < -0.75 &&
      Math.abs(this.wristKin[0].vy2 - this.wristKin[1].vy2) < 1.6

    for (let side = 0; side < 2; side++) {
      const kin = this.wristKin[side]!
      if (kin.punchRetraction || kin.trail.length < 2) continue

      const latest = kin.trail[kin.trail.length - 1]!
      const oldest = kin.trail[0]!
      const relY2 = latest.y2
      if (relY2 <= -0.95 || relY2 >= 1.32) continue

      const stroke3D = Math.hypot(
        latest.x3 - oldest.x3,
        latest.y3 - oldest.y3,
        latest.z3 - oldest.z3,
      )
      const forwardStroke3D = oldest.z3 - latest.z3
      const horizontalStroke2D = latest.x2 - oldest.x2
      const upStroke2D = oldest.y2 - latest.y2
      const elbowDeg = latest.elbowDeg
      const inward = side === 0 ? leftToRight : -leftToRight

      const fingers = side === 0 ? livePose.fingersL : livePose.fingersR
      const handIsOpenFlat =
        !!fingers &&
        (fingers.index + fingers.mid + fingers.ring + fingers.pinky) * 0.25 < 0.36

      // 直拳 / 推掌双通道判定：常规 3D 前冲 + 补偿单目正对镜头深度压缩的强伸肘前推
      const isForwardThrust =
        (forwardStroke3D >= 0.2 * strokeScale &&
          kin.forwardVel3D >= 1.35 * strokeScale &&
          elbowDeg >= (this.responsiveMode ? 104 : 110) &&
          elbowDeg - oldest.elbowDeg >= 16 * strokeScale) ||
        (forwardStroke3D >= 0.13 * strokeScale &&
          kin.forwardVel3D >= 0.95 * strokeScale &&
          elbowDeg >= (this.responsiveMode ? 124 : 130) &&
          elbowDeg - oldest.elbowDeg >= 25 * strokeScale &&
          kin.speed3D >= 1.75 * strokeScale)

      // 横摆以向身体中线的水平速度和位移为主。
      const isSwingHook =
        horizontalStroke2D * inward >= 0.3 * strokeScale &&
        kin.vx2 * inward >= 2.15 * strokeScale &&
        Math.abs(kin.vx2) >= Math.abs(kin.vy2) &&
        kin.forwardVel3D > -0.4 &&
        elbowDeg >= 60

      // 双手同步从垂手抬起进入战斗准备架势时不误判为上勾拳
      const isUppercut =
        !bothHandsRisingTogether &&
        upStroke2D >= 0.34 * strokeScale &&
        forwardStroke3D >= 0.08 * strokeScale &&
        kin.vy2 <= -2.2 * strokeScale &&
        -kin.vy2 > Math.abs(kin.vx2) &&
        relY2 < 0.45

      const isChop =
        upStroke2D <= -0.4 * strokeScale &&
        forwardStroke3D >= 0.08 * strokeScale &&
        Math.abs(horizontalStroke2D) >= 0.16 * strokeScale &&
        kin.vy2 >= 2.45 * strokeScale &&
        kin.vy2 > Math.abs(kin.vx2) &&
        elbowDeg >= 105

      if (isForwardThrust || isSwingHook || isUppercut || isChop) {
        let style: PunchStyle = 'jab'
        if (isUppercut) style = 'uppercut'
        else if (isChop) style = 'chop'
        else if (isForwardThrust && handIsOpenFlat) style = 'palm'
        else if (isSwingHook && (!isForwardThrust || Math.abs(kin.vx2) > kin.forwardVel3D * 1.35)) {
          style = 'hook'
        }

        const power = clamp(
          (kin.speed2D * 0.26 + Math.max(0, kin.forwardVel3D) * 0.42 + stroke3D * 0.75) * 0.62,
          0.48,
          1.0,
        )
        const height: StrikeHeight =
          style === 'uppercut' || relY2 < -0.18 ? 'high' : relY2 > 0.45 ? 'low' : 'mid'

        const score = kin.speed2D * 0.5 + Math.max(0, kin.forwardVel3D) * 0.85 + stroke3D
        if (score > bestScore) {
          bestScore = score
          bestSide = side === 0 ? 'left' : 'right'
          bestStyle = style
          bestPower = power
          bestHeight = height
          const axis = style === 'hook' ? 'x2' : style === 'uppercut' || style === 'chop' ? 'y2' : 'z3'
          const direction = style === 'hook' ? inward : style === 'chop' ? 1 : -1
          bestRetraction = {
            axis,
            direction,
            start: oldest[axis] * direction,
            peak: latest[axis] * direction,
            triggeredAt: now,
          }
          bestStart = oldest
          bestEnd = latest
        }
      }
    }

    if (bestSide) {
      const kin = this.wristKin[bestSide === 'left' ? 0 : 1]
      kin.punchRetraction = bestRetraction
      this.lastPunchAt = now
      this.beamHold.reset()
      this.discRaiseStart = [null, null]
      out.punch = bestSide
      out.punchStyle = bestStyle
      out.punchPower = bestPower
      out.punchHeight = bestHeight
      out.punchAimBias =
        this.responsiveMode && bestStart && bestEnd
          ? extractPunchAimBias(bestSide, bestStyle, bestStart, bestEnd, leftToRight, bestPower)
          : null
      out.hintKey = 'hintPunch'
      this.holdCue(bestSide === 'left' ? 'punch-l' : 'punch-r', now, 240)
    }
  }
}
