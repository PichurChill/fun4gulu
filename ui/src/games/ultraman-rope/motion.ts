import type { TrackedPose } from '../ultraman/poseTracker'

type Player = 0 | 1
// 安静模式额外接受脚不离地的屈膝起身；正常模式也支持只转动双臂。
type Style = 'jump' | 'quiet'
type Status = 'calibrating' | 'ready' | 'lost' | 'error'
type Pose = Pick<TrackedPose, 'landmarks' | 'mirroredCenterX'>

interface Options {
  players: 1 | 2
  style: Style
  onJump: (player: Player, turns: 1 | 2) => void
  onHeroGesture?: (player: Player) => void
  onStatus?: (status: Status) => void
  signal?: AbortSignal
}

type Point = NonNullable<Pose['landmarks'][number]>
type Vector = { y: number; side: number; depth: number | null }
interface Sample {
  x: number
  arms: [Vector, Vector] | null
  overhead: boolean
  handsDown: boolean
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
  return {
    x: pose.mirroredCenterX,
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
  private heading: number | null = null
  private turn = 0
  private sectors = 0

  reset() {
    this.points = []
    this.heading = null
    this.turn = 0
    this.sectors = 0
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
        }
      }
      this.heading = heading
      this.sectors |= 1 << sector
    }
    this.points.push(point)
    const from = this.points[0]!
    if (
      this.sectors !== 15 ||
      Math.abs(this.turn) < 5.95 ||
      this.points.length < 5 ||
      now - from.t < 185
    )
      return null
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
  if (frames.length < 5) return false
  const left = frames.map(([l]) => l)
  const right = frames.map(([, r]) => r)
  const range = (points: Vector[], axis: 'y' | 'side') => {
    const values = points.map((p) => p[axis])
    return Math.max(...values) - Math.min(...values)
  }
  // In a frontal phone view the wrist often traces a thin arc rather than a resolvable
  // circle, and estimated depth can jitter. Demand coordinated, nontrivial image-plane
  // travel relative to BOTH elbows around a real takeoff. A bounce alone cannot count.
  if ([left, right].some((arm) => range(arm, 'y') < 0.09 || range(arm, 'side') < 0.052))
    return false
  const corr = (axis: 'y' | 'side') => {
    const ml = left.reduce((s, p) => s + p[axis], 0) / left.length
    const mr = right.reduce((s, p) => s + p[axis], 0) / right.length
    let xy = 0,
      xx = 0,
      yy = 0
    for (let i = 0; i < left.length; i++) {
      const x = left[i]![axis] - ml,
        y = right[i]![axis] - mr
      xy += x * y
      xx += x * x
      yy += y * y
    }
    return xy / (Math.sqrt(xx * yy) || 1)
  }
  return corr('y') > 0.5 && corr('side') > 0.2
}

/** Only classify a double when the same independently measured flight encloses both complete turns. */
class Flight {
  private ground: Lower | null = null
  private stableAt = 0
  private upAt: number | null = null
  private landedAt: number | null = null
  private confirmed = false
  private strokes: { from: number; time: number }[] = []
  private recent: { t: number; arms: [Vector, Vector] }[] = []
  private lastAwardAt = -Infinity
  private peak = 0
  private strictLanding = false
  private strictTakeoff = false

  reset() {
    this.ground = null
    this.recent = []
    this.finish()
  }

  private finish(landing = false, now = -Infinity): Award[] {
    const strokes = this.strokes
    const double =
      this.confirmed &&
      this.strictLanding &&
      this.strictTakeoff &&
      this.upAt !== null &&
      this.landedAt !== null &&
      this.landedAt - this.upAt <= 750 &&
      strokes.length === 2 &&
      strokes[0]!.from >= this.upAt &&
      strokes[1]!.time < this.landedAt
    const fallback =
      landing &&
      this.confirmed &&
      this.upAt !== null &&
      this.landedAt !== null &&
      this.peak > 0.105 &&
      this.landedAt - this.upAt >= 105 &&
      this.landedAt - this.upAt <= 920 &&
      this.landedAt - this.lastAwardAt > 230 &&
      armTravel(
        this.recent
          .filter(({ t }) => t >= this.upAt! - 155 && t <= this.landedAt!)
          .map(({ arms }) => arms),
      )
    if (strokes.length || fallback) this.lastAwardAt = now
    this.upAt = this.landedAt = null
    this.peak = 0
    this.strictLanding = false
    this.strictTakeoff = false
    this.confirmed = false
    this.strokes = []
    return double ? [2] : strokes.length || fallback ? [1] : []
  }

  frame(
    p: Lower | null,
    arms: [Vector, Vector] | null,
    stroke: { from: number; time: number } | null,
    now: number,
  ): Award[] {
    this.recent = this.recent.filter(({ t }) => now - t <= 1100)
    if (arms) this.recent.push({ t: now, arms })
    if (!p) {
      const result = this.finish(false, now)
      this.ground = null
      if (stroke) result.push(1)
      return result
    }
    if (!this.ground) {
      this.ground = p
      this.stableAt = now
    }
    const g = this.ground
    if (this.upAt === null && p.leftFoot > g.leftFoot && p.rightFoot > g.rightFoot) {
      g.leftFoot = p.leftFoot
      g.rightFoot = p.rightFoot
      g.hip = Math.max(g.hip, p.hip)
    }
    const left = (g.leftFoot - p.leftFoot) / g.size
    const right = (g.rightFoot - p.rightFoot) / g.size
    const hip = (g.hip - p.hip) / g.size
    const lifted = Math.min(left, right) > 0.065 && hip > 0.048
    const exactGround = Math.max(left, right) < 0.061 && hip < 0.082
    const grounded =
      exactGround ||
      (this.peak > 0.105 &&
        Math.max(left, right) < 0.14 &&
        (left + right) / 2 < 0.085 &&
        hip < 0.115) ||
      (this.peak > 0.19 && Math.max(left, right) < Math.min(this.peak * 0.53, 0.21) && hip < 0.17)
    const result: Award[] = []
    if (this.upAt !== null) {
      this.peak = Math.max(this.peak, Math.min(left, right))
      if (this.landedAt === null && now - this.upAt > 970) result.push(...this.finish(false, now))
      else if (!this.confirmed && now - this.upAt >= 24) {
        if (lifted || (this.peak > 0.105 && (grounded || hip > 0.1))) {
          this.confirmed = true
          this.strictTakeoff = lifted
        } else result.push(...this.finish(false, now))
      }
      if (grounded && this.confirmed) {
        this.landedAt ??= now
        this.strictLanding ||= exactGround
        if (now - this.landedAt >= 32) result.push(...this.finish(true, now))
      } else if (this.landedAt !== null) {
        // A visible floor touch divides two hops even when immediately followed by another lift.
        result.push(...this.finish(true, now))
        if (lifted) {
          this.upAt = now
          this.peak = Math.min(left, right)
        }
      }
    } else if (lifted && now - this.stableAt >= 230) {
      this.upAt = now
      this.peak = Math.min(left, right)
    } else if (Math.abs(left) < 0.055 && Math.abs(right) < 0.055 && Math.abs(hip) < 0.07) {
      g.leftFoot += (p.leftFoot - g.leftFoot) * 0.08
      g.rightFoot += (p.rightFoot - g.rightFoot) * 0.08
      g.hip += (p.hip - g.hip) * 0.08
      g.size += (p.size - g.size) * 0.1
    } else if (Math.abs(g.size - p.size) > 0.07) {
      this.ground = null
    }
    if (stroke) {
      if (this.upAt !== null && this.landedAt === null) this.strokes.push(stroke)
      else {
        if (!result.length) result.push(1)
        this.lastAwardAt = now
      }
    }
    return result
  }
}

class KneeBend {
  private standing: Lower | null = null
  private steadySince = 0
  private bentSince: number | null = null

  reset() {
    this.standing = null
    this.bentSince = null
  }

  frame(p: Lower | null, now: number) {
    if (!p) {
      this.reset()
      return false
    }
    if (!this.standing) {
      this.standing = p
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
      if (now - this.steadySince >= 230) this.bentSince = now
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
  private lastQuietAward = -Infinity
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

  step(p: Sample | null, now: number, expired: boolean, style: Style) {
    const none = { hero: false, awards: [] as Award[] }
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
    if (p.handsDown) this.heroLatched = false
    let stroke = null
    if (p.arms) stroke = this.swing(p.arms, now)
    else this.clearMotion()
    if (style === 'quiet') {
      const didBend = this.bend.frame(p.lower, now)
      if (!(didBend || stroke) || now - this.lastQuietAward < 280) return none
      this.lastQuietAward = now
      return { hero: false, awards: [1 as const] }
    }
    return { hero: false, awards: this.flight.frame(p.lower, p.arms, stroke, now) }
  }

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
        now - a.time <= 125 &&
        now - b.time <= 125 &&
        now - this.lastCount >= 180
      ) {
        for (const phase of this.waves) phase.fill(null)
        this.lastCount = now
        this.axis = axis
        return { from: Math.min(a.from, b.from), time: now }
      }
    }
    return null
  }
}

export class RopeMotionCounter {
  private lanes = [new Lane(), new Lane()] as const
  private previousStatus: Status | undefined
  private options: Options

  constructor(options: Options) {
    this.options = options
  }

  frame(poses: readonly Pose[], now: number, aspect = 1) {
    const { players, style, onJump, onHeroGesture, onStatus } = this.options
    const slots: [Sample | null, Sample | null] = [null, null]
    const seen = [0, 0]
    for (const pose of poses) {
      const s = sample(pose, aspect)
      if (!s) continue
      // 双人按镜像站区而非推理返回顺序识别；同一站区挤入两人时不猜身份。
      if (players === 2 && Math.abs(s.x - 0.5) < 0.035) continue
      const slot: Player = players === 1 || s.x < 0.5 ? 0 : 1
      seen[slot]!++
      slots[slot] = seen[slot] === 1 ? s : null
    }
    let allReady = true
    let missing = false
    for (const i of [0, 1] as const) {
      if (i >= players) break
      const lane = this.lanes[i]
      const event = lane.step(slots[i], now, poses.length === 0, style)
      if (event.hero) onHeroGesture?.(i)
      for (const award of event.awards) onJump(i, award)
      allReady &&= lane.ready
      missing ||= !lane.ready && lane.seen && !slots[i]
    }
    const status: Status = allReady ? 'ready' : missing ? 'lost' : 'calibrating'
    if (status !== this.previousStatus) {
      this.previousStatus = status
      onStatus?.(status)
    }
  }
}

/** 只在明确启用体感时加载模型和请求相机；普通触屏/键盘局不访问设备。 */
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
  tracker.onPoses = (poses, now, width, height) => counter.frame(poses, now, width / height || 1)
  tracker.onError = failed
  try {
    // 只测身体，不使用格斗模式的第二套手指模型和逐帧手部推理。
    tracker.setHighIntensityCombat(true)
    counter.frame([], performance.now())
    signal?.throwIfAborted()
    const starting = tracker.start(video, options.players, false)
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
