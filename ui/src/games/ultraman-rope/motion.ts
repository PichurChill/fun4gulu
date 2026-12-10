import type { TrackedPose } from '../ultraman/poseTracker'

type Player = 0 | 1
type Style = 'jump' | 'quiet'
type Status = 'calibrating' | 'ready' | 'lost' | 'error'
type Pose = Pick<TrackedPose, 'landmarks' | 'mirroredCenterX'>

interface Options {
  players: 1 | 2
  style: Style
  onJump: (player: Player) => void
  onStatus?: (status: Status) => void
  signal?: AbortSignal
}

interface Sample {
  x: number
  shoulder: number
  hip: number
  leftFoot: number
  rightFoot: number
}

const span = (p: Sample) => (p.leftFoot + p.rightFoot) / 2 - p.shoulder
const leg = (p: Sample) => (p.leftFoot + p.rightFoot) / 2 - p.hip

function sample(pose: Pose): Sample | null {
  const points = pose.landmarks
  if (!Number.isFinite(pose.mirroredCenterX)) return null
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    const p = points[i]
    // 不把画框外的推断脚踝、被遮挡的骨骼或单脚抬膝当成真实起跳。
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      (p.visibility ?? 1) < 0.55 ||
      p.x <= 0.005 ||
      p.x >= 0.995 ||
      p.y <= 0.005 ||
      p.y >= 0.995
    )
      return null
  }
  const result = {
    x: pose.mirroredCenterX,
    shoulder: (points[11]!.y + points[12]!.y) / 2,
    hip: (points[23]!.y + points[24]!.y) / 2,
    leftFoot: points[27]!.y,
    rightFoot: points[28]!.y,
  }
  return span(result) > 0.2 && leg(result) > 0.06 && result.hip - result.shoulder > 0.055
    ? result
    : null
}

function drift(a: Sample, b: Sample, amount: number): Sample {
  const mix = (from: number, to: number) => from + (to - from) * amount
  return {
    x: mix(a.x, b.x),
    shoulder: mix(a.shoulder, b.shoulder),
    hip: mix(a.hip, b.hip),
    leftFoot: mix(a.leftFoot, b.leftFoot),
    rightFoot: mix(a.rightFoot, b.rightFoot),
  }
}

/** 所有判定都以该玩家站立时的肩脚距离为尺度，而非固定图像像素。 */
class Lane {
  private baseline: Sample | null = null
  private started = 0
  private frames = 0
  private lastSeen = -Infinity
  private candidateAt: number | null = null
  private lastCount = -Infinity
  private active = false
  ready = false
  seen = false

  private reset() {
    this.baseline = null
    this.ready = false
    this.active = false
    this.candidateAt = null
  }

  step(p: Sample | null, now: number, style: Style, expired: boolean) {
    if (!p) {
      this.candidateAt = null
      if (expired || now - this.lastSeen > 170) this.reset()
      return false
    }
    if (now < this.lastSeen || now - this.lastSeen > 260) this.reset()
    this.lastSeen = now
    this.seen = true
    const b = this.baseline
    if (!b || Math.abs(p.x - b.x) > 0.18) {
      this.reset()
      this.baseline = p
      this.started = now
      this.frames = 1
      return false
    }
    const size = span(b)
    const rise = (b.hip - p.hip) / size
    const top = (b.shoulder - p.shoulder) / size
    const lf = (b.leftFoot - p.leftFoot) / size
    const rf = (b.rightFoot - p.rightFoot) / size

    if (!this.ready) {
      const movement = Math.max(Math.abs(rise), Math.abs(top), Math.abs(lf), Math.abs(rf))
      if (movement > 0.024) {
        this.baseline = p
        this.started = now
        this.frames = 1
      } else {
        this.baseline = drift(b, p, 1 / ++this.frames)
        this.ready = this.frames >= 5 && now - this.started >= 520
      }
      return false
    }
    // 静音模式：脚保持地面，以腿长压缩配合肩部下移判断屈膝，站直才计数。
    const bend = (leg(b) - leg(p)) / size
    const groundedFeet = Math.abs(lf) < 0.042 && Math.abs(rf) < 0.042
    const excursion =
      style === 'jump'
        ? rise > 0.028 && top > 0.018 && lf > 0.024 && rf > 0.024
        : groundedFeet && bend > 0.055 && top < -0.028
    const released =
      style === 'jump'
        ? lf < 0.017 && rf < 0.017 && rise < 0.022
        : groundedFeet && bend < 0.022 && top > -0.023
    let count = false
    if (this.active) {
      if (released) {
        this.active = false
        count = style === 'quiet'
      }
    } else if (excursion) {
      if (this.candidateAt === null) this.candidateAt = now
      else if (now - this.candidateAt >= 22) {
        this.active = true
        this.candidateAt = null
        count = style === 'jump'
      }
    } else {
      this.candidateAt = null
      // 只让直立静止帧修正站位；不要把空中或蹲姿慢慢当成新地面。
      if (Math.max(Math.abs(rise), Math.abs(top), Math.abs(lf), Math.abs(rf)) < 0.023) {
        this.baseline = drift(b, p, 0.08)
      }
    }
    if (count && now - this.lastCount >= 180) {
      this.lastCount = now
      return true
    }
    return false
  }
}

export class RopeMotionCounter {
  private lanes = [new Lane(), new Lane()] as const
  private previousStatus: Status | undefined
  private options: Options

  constructor(options: Options) {
    this.options = options
  }

  frame(poses: readonly Pose[], now: number) {
    const { players, style, onJump, onStatus } = this.options
    const slots: [Sample | null, Sample | null] = [null, null]
    const seen = [0, 0]
    for (const pose of poses) {
      const s = sample(pose)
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
      if (lane.step(slots[i], now, style, !poses.length)) onJump(i)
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
  tracker.onPoses = (poses, now) => counter.frame(poses, now)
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
