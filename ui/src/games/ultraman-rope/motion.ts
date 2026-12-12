import type { TrackedPose } from '../ultraman/poseTracker'

type Player = 0 | 1
type Status = 'calibrating' | 'ready' | 'lost' | 'error'
export type Framing = 'missing' | 'hands' | 'feet' | 'full'
type Pose = Pick<TrackedPose, 'landmarks' | 'mirroredCenterX'> &
  Partial<Pick<TrackedPose, 'worldLandmarks'>>

interface Options {
  players: 1 | 2
  onMotion?: (player: Player, motion: RopePose | null) => void
  onJump: (player: Player, turns: 1 | 2, now: number) => void
  onHeroGesture?: (player: Player) => void
  suspended?: () => boolean
  onStatus?: (status: Status, tracked?: boolean) => void
  onPreview?: (poses: readonly Pose[], width: number, height: number) => void
  onFraming?: (first: Framing, second: Framing) => void
  signal?: AbortSignal
}

/** Body lift in torso lengths. Knee flexion and cable angle are in radians. */
export interface RopePose {
  lift: number
  bend: number
  angle: number
  taut: number
}

type Point = NonNullable<Pose['landmarks'][number]>
type Vector = { y: number; side: number; depth: number | null }
interface Sample {
  x: number
  arms: [Vector, Vector] | null
  overhead: boolean
  handsDown: boolean
  kneeAngle: number | null
  lower: { hip: number; leftFoot: number; rightFoot: number; size: number } | null
}

function straight(s: Point, e: Point, w: Point, aspect: number, scale: number) {
  const ax = (e.x - s.x) * aspect,
    ay = e.y - s.y
  const bx = (w.x - e.x) * aspect,
    by = w.y - e.y
  const upper = Math.hypot(ax, ay),
    forearm = Math.hypot(bx, by)
  return Math.min(upper, forearm) > scale * 0.16 && ax * bx + ay * by >= 0.86 * upper * forearm
}

function visible(p: Point | undefined): p is Point {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    (p.visibility ?? 1) >= 0.55 &&
    p.x > 0.005 &&
    p.x < 0.995 &&
    p.y > 0.005 &&
    p.y < 0.995
  )
}

function kneeAngle(hip: Point, knee: Point, ankle: Point) {
  if (hip.z === undefined || knee.z === undefined || ankle.z === undefined) return null
  const ax = knee.x - hip.x, ay = knee.y - hip.y, az = knee.z - hip.z
  const bx = ankle.x - knee.x, by = ankle.y - knee.y, bz = ankle.z - knee.z
  const length = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  if (!(length > 0)) return null
  return Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / length)))
}

function sample(pose: Pose, aspect: number): Sample | null {
  const p = pose.landmarks
  const [ls, rs, le, re, lw, rw, lh, rh] = [11, 12, 13, 14, 15, 16, 23, 24].map((i) => p[i])
  if (
    !Number.isFinite(pose.mirroredCenterX) ||
    !visible(ls) ||
    !visible(rs) ||
    !visible(le) ||
    !visible(re) ||
    !visible(lw) ||
    !visible(rw) ||
    !visible(lh) ||
    !visible(rh)
  )
    return null
  const sy = (ls.y + rs.y) / 2
  const hy = (lh.y + rh.y) / 2
  const size = hy - sy
  if (size < 0.08) return null
  const vector = (w: Point, e: Point, sign: number): Vector => ({
    y: (w.y - e.y) / size,
    side: ((w.x - e.x) * aspect * sign) / size,
    depth: Number.isFinite(w.z) && Number.isFinite(e.z) ? ((w.z! - e.z!) * aspect) / size : null,
  })
  // 手在腰侧，排除高举挥手、头脸附近动作以及画框外推测出来的手腕。
  const ropePose = !(
    [lw, rw].some((w) => w.y < sy + size * 0.22 || w.y > hy + size * 0.66) ||
    [le, re].some((e) => e.y < sy + size * 0.22 || e.y > hy + size * 0.5)
  )
  const nose = p[0]
  const [lf, rf] = [p[27], p[28]]
  const world = pose.worldLandmarks
  const knees =
    world && world.length >= 29 && [25, 26, 27, 28].every((i) => visible(p[i]))
      ? [
          kneeAngle(world[23]!, world[25]!, world[27]!),
          kneeAngle(world[24]!, world[26]!, world[28]!),
        ]
      : []
  return {
    x: pose.mirroredCenterX,
    kneeAngle: knees[0] != null && knees[1] != null ? (knees[0] + knees[1]) / 2 : null,
    arms: ropePose ? [vector(lw, le, -1), vector(rw, re, 1)] : null,
    overhead:
      visible(nose) &&
      [lw, rw].every((w) => w.y < nose.y - size * 0.08) &&
      le.y < sy - size * 0.1 &&
      re.y < sy - size * 0.1 &&
      straight(ls, le, lw, aspect, size) &&
      straight(rs, re, rw, aspect, size),
    handsDown: [lw, rw].every((w) => w.y > sy + size * 0.08),
    lower:
      visible(lf) && visible(rf) && Math.min(lf.y, rf.y) > hy + size * 0.25
        ? { hip: hy, size, leftFoot: lf.y, rightFoot: rf.y }
        : null,
  }
}

const TAU = 2 * Math.PI

/** 垂直 + 前后/左右分量各自积累连续转角；单纯上下甩手不会经过四个象限。 */
class Orbit {
  private points: { x: number; y: number; t: number }[] = []
  private direction = 1
  private heading: number | null = null
  private turn = 0
  private sectors = 0

  reset() {
    this.points = []
    this.heading = null
    this.turn = 0
    this.sectors = 0
  }

  get phase() {
    if (this.heading === null) return null
    // The tangent is horizontal at the bottom of a circular wrist stroke.
    return this.heading + (this.direction > 0 ? 0 : Math.PI)
  }

  get travel() {
    return Math.abs(this.turn)
  }

  step(x: number | null, y: number, now: number): { direction: -1 | 1; from: number } | null {
    if (x === null) {
      this.reset()
      return null
    }
    const first = this.points[0]
    const last = this.points.at(-1)
    if (first && (now - first.t > 1700 || (last && now - last.t > 230))) this.reset()
    const previous = this.points.at(-1)
    if (previous && Math.hypot(x - previous.x, y - previous.y) < 0.034) return null
    const point = { x, y, t: now }
    if (previous) {
      // 累积轨迹切线的转角，不假设固定圆心、手腕起势角度或恒定速度。
      const heading = Math.atan2(y - previous.y, x - previous.x)
      const sector = Math.floor(((heading + TAU) % TAU) / (TAU / 4))
      if (this.heading !== null) {
        const delta = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading))
        if (Math.abs(delta) > 2.08 || (Math.abs(this.turn) > 0.8 && delta * this.turn < -1.2)) {
          this.reset()
          this.points.push(previous)
        } else {
          this.turn += delta
          if (Math.abs(this.turn) > 0.6) this.direction = Math.sign(this.turn)
        }
      }
      this.heading = heading
      this.sectors |= 1 << sector
    }
    this.points.push(point)
    if (this.sectors !== 15 || Math.abs(this.turn) < 5.95 || this.points.length < 5) return null
    let minX = x,
      maxX = x,
      minY = y,
      maxY = y
    for (const p of this.points) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
    if (maxX - minX < 0.092 || maxY - minY < 0.12) return null
    const direction = this.turn > 0 ? 1 : -1
    this.turn -= direction * TAU
    this.sectors = 0
    const observedMotionFrom = this.points[1]!.t
    this.points = [point]
    return { direction, from: observedMotionFrom }
  }
}
type Stroke = { time: number; from: number; direction: -1 | 1 }
type Award = 1 | 2
type Lower = NonNullable<Sample['lower']>

function armTravel(frames: readonly [Vector, Vector][]) {
  if (frames.length < 3) return false
  const left = frames.map(([l]) => l)
  const right = frames.map(([, r]) => r)
  // A front-facing camera may see a narrow ellipse in the image plane.
  // Require coherent vertical travel plus a resolved side or depth component.
  function coordinated(axis: keyof Vector, span: number, minCorrelation: number) {
    const a = left.map((p) => p[axis]),
      b = right.map((p) => p[axis])
    if (!a.every((v): v is number => v !== null) || !b.every((v): v is number => v !== null))
      return false
    const rangeA = Math.max(...a) - Math.min(...a)
    const rangeB = Math.max(...b) - Math.min(...b)
    if (rangeA * rangeB < span * span) return false
    const mean = (v: number[]) => v.reduce((n, x) => n + x, 0) / v.length
    const ma = mean(a),
      mb = mean(b)
    let xx = 0,
      yy = 0,
      xy = 0
    for (let i = 0; i < a.length; i++) {
      const x = a[i]! - ma,
        y = b[i]! - mb
      xx += x * x
      yy += y * y
      xy += x * y
    }
    return xy > minCorrelation * Math.sqrt(xx * yy)
  }
  return (
    coordinated('y', 0.09, 0.5) &&
    (coordinated('side', 0.052, 0.2) || coordinated('depth', 0.09, 0.5))
  )
}

/** Feet and pelvis must leave the calibrated floor together. The first foot
 * contact closes that flight, including a one-frame contact between fast hops. */
class Flight {
  private ground: Lower | null = null
  private takeoff: number | null = null
  private peak = 0
  private previousFoot = 0
  private previousTime = 0
  private peakHip = 0
  angle = 0
  private strokes: Stroke[] = []
  private recent: { t: number; arms: [Vector, Vector] }[] = []
  lift = 0

  reset() {
    this.ground = null
    this.takeoff = null
    this.peak = this.peakHip = this.previousFoot = this.previousTime = this.lift = 0
    this.strokes = []
    this.recent = []
    this.angle = 0
  }

  frame(
    p: Lower | null,
    arms: [Vector, Vector] | null,
    stroke: Stroke | null,
    now: number,
  ): Award[] {
    if (!p) {
      this.reset()
      return stroke ? [1] : []
    }
    if (!this.ground) this.ground = { ...p }
    const g = this.ground
    const foot = Math.min(g.leftFoot - p.leftFoot, g.rightFoot - p.rightFoot) / g.size
    const hip = (g.hip - p.hip) / g.size
    const previousLift = this.lift
    this.lift = Math.max(0, Math.min(foot, hip))
    this.recent = this.recent.filter((f) => now - f.t <= 1100)
    if (arms) this.recent.push({ t: now, arms })

    if (this.takeoff === null && foot > 0.065 && hip > 0.048) {
      this.takeoff = this.previousFoot > 0 && this.previousFoot < foot ? this.previousTime : now
    }
    const elapsed = (now - this.previousTime) / 1000
    this.previousTime = now
    if (this.takeoff === null) {
      this.previousFoot = foot
      if (p.leftFoot >= g.leftFoot && p.rightFoot >= g.rightFoot) {
        // Follow the supporting feet. A soft landing changes hip height but
        // does not move the floor plane.
        g.leftFoot = p.leftFoot
        g.rightFoot = p.rightFoot
        g.hip = p.hip
        g.size = p.size
      }
      if (stroke) this.recent = []
      return stroke ? [1] : []
    }
    const supportReversal =
      this.previousFoot < this.peak * 0.5 && foot > this.previousFoot && hip <= this.peak * 0.5
    this.previousFoot = foot
    this.peak = Math.max(this.peak, foot)
    this.peakHip = Math.max(this.peakHip, hip)
    if (elapsed > 0 && this.lift > 0) {
      const gravity = 9.81 / 0.52
      const velocity = (this.lift - previousLift) / elapsed - 0.5 * gravity * elapsed
      const launchSpeed = Math.sqrt(velocity ** 2 + 2 * gravity * this.lift)
      this.angle = Math.max(this.angle, Math.PI * (1 - velocity / launchSpeed))
    }
    const landed = foot <= 0.055 || supportReversal
    if (stroke) this.strokes.push(stroke)
    if (!landed && now - this.takeoff < 950) return []
    const [first, second] = this.strokes
    const two = this.strokes.length === 2 && first!.from >= this.takeoff && first!.direction === second!.direction
    const rotated =
      this.strokes.length > 0 ||
      (this.peak * this.peakHip > 0.105 ** 2 &&
        now - this.takeoff >= 90 &&
        armTravel(this.recent.map((f) => f.arms)))
    this.reset()
    this.ground = { ...p }
    return landed && rotated ? [two ? 2 : 1] : []
  }
}

class KneeBend {
  private standing: Lower | null = null
  private steadySince = 0
  private settled = false
  private bentSince: number | null = null

  reset() {
    this.settled = false
    this.standing = null
    this.bentSince = null
    this.depth = 0
  }

  depth = 0
  began = -Infinity

  frame(p: Lower | null, now: number) {
    if (!p) {
      this.reset()
      return false
    }
    if (!this.standing) {
      this.standing = { ...p }
      this.steadySince = now
      return false
    }
    const b = this.standing
    const drop = (p.hip - b.hip) / b.size
    const planted =
      Math.max(Math.abs(p.leftFoot - b.leftFoot), Math.abs(p.rightFoot - b.rightFoot)) <
      b.size * 0.08
    if (!planted || drop < -0.14 || Math.abs(p.size - b.size) > b.size * 0.22) {
      this.reset()
      return false
    }
    if (!this.settled) {
      if (Math.abs(drop) > 0.055) {
        this.standing = { ...p }
        this.steadySince = now
      } else this.settled = now - this.steadySince >= 230
      return false
    }
    this.depth = Math.max(0, drop)
    if (this.bentSince !== null) {
      if (now - this.bentSince > 2200) {
        this.reset()
      } else if (drop < 0.09) {
        const complete = now - this.bentSince >= 95
        this.bentSince = null
        this.steadySince = now
        return complete
      }
    } else if (drop > 0.17) {
      this.began = this.bentSince = now
    } else if (Math.abs(drop) < 0.075) {
      b.hip += (p.hip - b.hip) * 0.06
    }
    return false
  }
}

class Lane {
  private lastSeen = -Infinity
  private started = 0
  private x = 0
  private orbit = [
    [new Orbit(), new Orbit()],
    [new Orbit(), new Orbit()],
  ] as const
  private waves: (Stroke | null)[][] = [
    [null, null],
    [null, null],
  ]
  private flight = new Flight()
  private bend = new KneeBend()
  private lastBend = -Infinity
  pose: RopePose | null = null
  private lastCount = -Infinity
  private axis: 0 | 1 | null = null
  private heroStarted: number | null = null
  private heroLatched = false
  ready = false
  seen = false

  private clearMotion() {
    for (const arm of this.orbit) for (const orbit of arm) orbit.reset()
    for (const phase of this.waves) phase.fill(null)
    this.axis = null
  }

  step(p: Sample | null, now: number, expired: boolean) {
    const none = { hero: false, awards: [] as Award[] }
    if (!p && !expired && now >= this.lastSeen && now - this.lastSeen <= 120) return none
    this.pose = null
    if (!p) {
      this.clearMotion()
      this.heroStarted = null
      this.flight.reset()
      this.bend.reset()
      if (expired || now - this.lastSeen > 180) this.ready = false
      return none
    }
    this.seen = true
    if (now < this.lastSeen || now - this.lastSeen > 220 || Math.abs(this.x - p.x) > 0.115) {
      this.started = now
      this.ready = false
      this.flight.reset()
      this.bend.reset()
      this.heroStarted = null
      this.clearMotion()
    }
    this.lastSeen = now
    this.x = p.x
    this.ready ||= now - this.started >= 320
    if (!this.ready) return none
    if (p.overhead) {
      this.clearMotion()
      this.flight.reset()
      this.bend.reset()
      this.heroStarted ??= now
      if (!this.heroLatched && now - this.heroStarted >= 425) {
        this.heroLatched = true
        return { hero: true, awards: [] }
      }
      return none
    }
    this.heroStarted = null
    if (!p.handsDown) {
      this.clearMotion()
      this.flight.reset()
      this.bend.reset()
      return none
    }
    this.heroLatched = false
    let stroke = null
    if (p.arms) stroke = this.swing(p.arms, now)
    else this.clearMotion()
    const didBend = this.bend.frame(p.lower, now)
    const awards = this.flight.frame(
      p.lower,
      p.arms,
      stroke && stroke.from > this.lastBend ? stroke : null,
      now,
    )
    if (didBend && !awards.length && this.lastCount < this.bend.began) {
      awards.push(1)
      this.lastBend = now
      this.clearMotion()
    }

    const strength = (axis: 0 | 1) =>
      Math.min(this.orbit[0][axis].travel, this.orbit[1][axis].travel)
    const axis = this.axis ?? (strength(1) > strength(0) ? 1 : 0)
    const left = this.orbit[0][axis].phase,
      right = this.orbit[1][axis].phase
    let angle = Math.PI,
      taut = 0
    if (this.flight.angle && strength(axis) < Math.PI / 2 && this.axis === null) {
      angle = this.flight.angle
      taut = 1
    } else if (left !== null && right !== null && Math.cos(left - right) > 0) {
      angle = Math.atan2(Math.sin(left) + Math.sin(right), Math.cos(left) + Math.cos(right))
      taut = 1
    } else if (this.bend.depth > 0.04 || this.flight.lift > 0.04) {
      // With a frontal thin arc or a stationary grip, leg extension supplies the
      // phase. A reversal at the apex continues the same revolution on descent.
      const height = Math.max(this.bend.depth, this.flight.lift)
      if (height > this.previousHeight) this.rising = true
      else if (height < this.previousHeight) this.rising = false
      const half = Math.min(1, height / 0.25) * Math.PI
      angle = this.rising ? half : TAU - half
      taut = 1
    }
    this.previousHeight = Math.max(this.bend.depth, this.flight.lift)
    // For planted feet a shortened hip-to-floor distance also determines flexion
    // (two equal leg segments). The metric knee landmarks include airborne flexion.
    const legHeight = p.lower
      ? ((p.lower.leftFoot + p.lower.rightFoot) / 2 - p.lower.hip) / p.lower.size
      : 0
    const bend =
      p.kneeAngle ?? (legHeight > 0 ? 2 * Math.acos(legHeight / (legHeight + this.bend.depth)) : 0)
    this.pose = { lift: this.flight.lift, bend, angle, taut }
    return { hero: false, awards }
  }
  private rising = true
  private previousHeight = 0

  private swing(arms: [Vector, Vector], now: number) {
    for (const i of [0, 1] as const) {
      const hand = arms[i]
      for (const axis of [0, 1] as const) {
        const cycle = this.orbit[i][axis].step(axis === 0 ? hand.side : hand.depth, hand.y, now)
        if (cycle) this.waves[i]![axis] = { time: now, ...cycle }
      }
    }
    // 两只手需在同一旋转平面、同向且相近时间完成；不是简单上下振动。
    if (now - this.lastCount > 1350) this.axis = null
    for (const axis of [0, 1] as const) {
      if (this.axis !== null && axis !== this.axis) continue
      const a = this.waves[0]![axis]
      const b = this.waves[1]![axis]
      if (
        a &&
        b &&
        a.direction === b.direction &&
        Math.abs(a.time - b.time) <= Math.min(125, (a.time - a.from) / 3, (b.time - b.from) / 3)
      ) {
        for (const phase of this.waves) phase.fill(null)
        this.lastCount = now
        this.axis = axis
        return { from: Math.min(a.from, b.from), time: now, direction: a.direction }
      }
    }
    return null
  }
}

export class RopeMotionCounter {
  private lanes = [new Lane(), new Lane()] as const
  private previousStatus: Status | undefined
  private previousTracked = false
  private options: Options

  constructor(options: Options) {
    this.options = options
  }

  frame(poses: readonly Pose[], now: number, aspect = 1) {
    const { players, onMotion, onJump, onHeroGesture, onStatus } = this.options
    if (this.options.suspended?.()) {
      for (const lane of this.lanes) lane.step(null, now, true)
      this.previousStatus = undefined
      return
    }
    const slots: [Sample | null, Sample | null] = [null, null]
    const framing: [Framing, Framing] = ['missing', 'missing']
    const seen: [number, number] = [0, 0]
    for (const pose of poses) {
      const center = pose.mirroredCenterX
      if (!Number.isFinite(center)) continue
      // 双人按镜像站区而非推理返回顺序识别；同一站区挤入两人时不猜身份。
      if (players === 2 && Math.abs(center - 0.5) < 0.035) continue
      const slot: Player = players === 1 || center < 0.5 ? 0 : 1
      seen[slot]++
      const player = seen[slot] === 1 ? sample(pose, aspect) : null
      slots[slot] = player
      framing[slot] = seen[slot] > 1 ? 'missing' : !player ? 'hands' : player.lower ? 'full' : 'feet'
    }
    this.options.onFraming?.(...framing)
    let tracked = false
    let allReady = true
    let missing = false
    for (const i of [0, 1] as const) {
      if (i >= players) break
      const lane = this.lanes[i]
      const event = lane.step(slots[i], now, seen[i] !== 1)
      onMotion?.(i, lane.pose)
      if (event.hero) onHeroGesture?.(i)
      for (const award of event.awards) onJump(i, award, now)
      tracked ||= lane.ready
      allReady &&= lane.ready
      missing ||= !lane.ready && lane.seen && !slots[i]
    }
    const status: Status = allReady ? 'ready' : missing ? 'lost' : 'calibrating'
    if (status !== this.previousStatus || tracked !== this.previousTracked) {
      this.previousTracked = tracked
      this.previousStatus = status
      onStatus?.(status, tracked)
    }
  }
}

/** 从开始训练到暂停或退出独占一次摄像头会话。 */
export async function startRopeCamera(
  video: HTMLVideoElement,
  options: Options,
): Promise<() => void> {
  const { signal } = options
  signal?.throwIfAborted()
  if (!navigator.mediaDevices?.getUserMedia) {
    options.onStatus?.('error')
    throw new Error('摄像头需要 HTTPS 或 localhost，以及浏览器相机权限。')
  }
  const { UltraPoseTracker } = await import('../ultraman/poseTracker')
  signal?.throwIfAborted()
  const tracker = new UltraPoseTracker()
  const counter = new RopeMotionCounter(options)
  let disposed = false
  let watchedTrack: MediaStreamTrack | undefined
  let rejectStart: ((reason: unknown) => void) | undefined
  const aborted = () => {
    stop()
    // 用户可能一直不处理浏览器自己的权限对话框；页面退出无需等它回答。
    rejectStart?.(signal?.reason)
  }
  const failed = () => {
    stop()
    options.onStatus?.('error')
  }
  const stop = () => {
    if (disposed) return
    disposed = true
    signal?.removeEventListener('abort', aborted)
    watchedTrack?.removeEventListener('ended', failed)
    tracker.onPoses = null
    tracker.onError = null
    tracker.stop(video)
  }
  signal?.addEventListener('abort', aborted, { once: true })
  tracker.onPoses = (poses, now, width, height) => {
    options.onPreview?.(poses, width, height)
    counter.frame(poses, now, width / height || 1)
  }
  tracker.onError = failed
  try {
    // 只测身体，不使用格斗模式的第二套手指模型和逐帧手部推理。
    counter.frame([], performance.now())
    signal?.throwIfAborted()
    const starting = tracker.start(video, options.players, false, true)
    if (signal) {
      await Promise.race([
        starting,
        new Promise<never>((_, reject) => {
          rejectStart = reject
        }),
      ])
    } else {
      await starting
    }
    signal?.throwIfAborted()
    const stream = video.srcObject as MediaStream | null
    watchedTrack = stream?.getVideoTracks()[0]
    if (!watchedTrack || watchedTrack.readyState === 'ended') throw new Error('摄像头连接已中断。')
    watchedTrack.addEventListener('ended', failed, { once: true })
    return stop
  } catch (err) {
    stop()
    if (!signal?.aborted) options.onStatus?.('error')
    throw err
  } finally {
    rejectStart = undefined
  }
}
