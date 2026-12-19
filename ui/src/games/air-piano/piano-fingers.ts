export interface Landmark {
  x: number
  y: number
  z: number
}
export type Handedness = 'Left' | 'Right'
export interface TrackedHand {
  handedness: Handedness
  /** Full mirrored camera frame. Never interpreted as notes or hit targets. */
  points: readonly Landmark[]
  /** Metric landmarks, when available, used to discard perspective and rigid hand movement. */
  world?: readonly Landmark[]
  aspect: number
}

export const FINGER_NAMES = ['拇指', '食指', '中指', '无名指', '小指'] as const
const FINGERS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
] as const

const sub = (a: Landmark, b: Landmark): Landmark => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: Landmark, b: Landmark) => a.x * b.x + a.y * b.y + a.z * b.z
const length = (a: Landmark) => Math.hypot(a.x, a.y, a.z)
const scale = (a: Landmark, s: number): Landmark => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const unit = (a: Landmark) => scale(a, 1 / Math.max(1e-8, length(a)))
const cross = (a: Landmark, b: Landmark): Landmark => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
const pointIsValid = (v?: Landmark) =>
  v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

interface FingerPose {
  forward: number
  normal: number
  side: number
  curl: number
}

function readFingers(points: readonly Landmark[], aspect: number): FingerPose[] | null {
  if (points.length !== 21 || !points.every(pointIsValid)) return null
  const p = points.map(({ x, y, z }) => ({ x: x * aspect, y, z: z * aspect }))
  const wristToKnuckles = sub(p[9]!, p[0]!)
  const width = sub(p[5]!, p[17]!)
  if (Math.min(length(wristToKnuckles), length(width)) < 0.012) return null
  const side = unit(width)
  const forwardRaw = sub(wristToKnuckles, scale(side, dot(wristToKnuckles, side)))
  if (length(forwardRaw) < length(wristToKnuckles) * 0.25) return null
  const forward = unit(forwardRaw)
  const normal = cross(side, forward)
  return FINGERS.map(([base, first, second, tip], index) => {
    // Thumb CMC is inside the palm. Its movable segment starts at MCP (landmark 2).
    const root = index === 0 ? first : base
    const reach = sub(p[tip]!, p[root]!)
    const proximal = sub(p[index === 0 ? second : first]!, p[root]!)
    const distal = sub(p[tip]!, p[index === 0 ? second : first]!)
    const axis = unit(reach)
    return {
      forward: dot(axis, forward),
      normal: dot(axis, normal),
      side: dot(axis, side),
      curl: 1 - dot(unit(proximal), unit(distal)),
    }
  })
}

interface FingerState {
  rest: FingerPose
  value: number
  moving: number
  speed: number
  lows: number
  pressed: boolean
  lastHit: number
  observedAt: number
}
export interface PianoFingerHit {
  finger: number
  velocity: number
}

/** Joint motion in a wrist/knuckle basis: translate, rotate or resize the whole hand without playing. */
export class PianoFingers {
  private time = -Infinity
  private metric = false
  private fingers: FingerState[] = []

  reset() {
    this.time = -Infinity
    this.fingers = []
  }

  update(hand: TrackedHand, time: number): PianoFingerHit[] {
    const metricPoses = hand.world && readFingers(hand.world, 1)
    const metric = Boolean(metricPoses)
    const poses = metricPoses || readFingers(hand.points, hand.aspect)
    if (!poses) {
      this.reset()
      return []
    }
    const dt = time - this.time
    this.time = time
    if (dt <= 0 || dt > 180 || this.fingers.length !== 5 || metric !== this.metric) {
      this.metric = metric
      this.fingers = poses.map((rest) => ({
        rest,
        value: 0,
        moving: 0,
        speed: 0,
        lows: 0,
        pressed: false,
        lastHit: -Infinity,
        observedAt: time,
      }))
      return []
    }
    const hits: PianoFingerHit[] = []
    poses.forEach((pose, finger) => {
      const state = this.fingers[finger]!
      const { rest } = state
      const curl = pose.curl - rest.curl
      const forwardLoss = rest.forward - pose.forward
      // A straight fingertip can also fall via its knuckle. Measure pitch in the palm plane;
      // the thumb naturally rotates across that plane when it plays (opposition).
      const motion = Math.hypot(
        pose.normal - rest.normal,
        forwardLoss,
        finger === 0 ? (pose.side - rest.side) * 0.55 : 0,
      )
      const extended = curl < -0.08 || (finger > 0 && forwardLoss < -0.04 && curl < 0.04)
      const amount = extended ? 0 : Math.max(motion, curl * 0.6)
      const old = state.value
      state.value += (amount - state.value) * (1 - Math.exp(-dt / 27))
      const speed = ((state.value - old) / dt) * 1000
      if (!state.pressed && amount > 0.085 && state.value > 0.074) {
        state.moving++
        state.speed = Math.max(state.speed, speed)
        if (
          state.moving >= 2 &&
          state.speed > 0.85 &&
          time - state.lastHit >= 95 &&
          time - state.observedAt >= 65
        ) {
          state.pressed = true
          state.lastHit = time
          hits.push({ finger, velocity: Math.min(1, 0.23 + state.speed / 6) })
        }
      } else if (amount < 0.055) {
        state.moving = 0
        state.speed = 0
      }
      state.lows = amount < 0.053 && state.value < 0.064 ? state.lows + 1 : 0
      if (state.lows >= 2) {
        state.pressed = false
        // Follow a slowly drifting rest, never chase an active tap or held finger.
        const blend = 1 - Math.exp(-dt / 450)
        for (const key of ['forward', 'normal', 'side', 'curl'] as const) {
          rest[key] += (pose[key] - rest[key]) * blend
        }
      }
    })
    return hits
  }
}

/** A fixed five-note shape per hand. Register is an identity/duet choice, never a coordinate. */
export function pianoFingerKey(finger: number, hand: Handedness, low: boolean) {
  return (low ? 5 : 0) + (hand === 'Left' ? 4 - finger : finger)
}
