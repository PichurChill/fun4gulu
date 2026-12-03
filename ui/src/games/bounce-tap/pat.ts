type Point = { x: number; y: number; z?: number }
const palmJoints = [0, 5, 9, 13, 17]

// 使用同一组图像关键点的掌骨长度；相对深度与横坐标单位一致。
export function measurePalm(points: Point[], aspect: number) {
  let sum = 0
  let pairs = 0
  for (const [i, a] of palmJoints.entries()) {
    for (const b of palmJoints.slice(i + 1)) {
      const p = points[a]!
      const q = points[b]!
      sum += ((p.x - q.x) * aspect) ** 2 + (p.y - q.y) ** 2 + (((p.z ?? 0) - (q.z ?? 0)) * aspect) ** 2
      pairs++
    }
  }
  return Math.sqrt(sum / pairs)
}

interface Sample {
  time: number
  y: number
  // 掌骨的画面长度，以视频高度为单位。
  palmLength: number
}

type Axis = 'palmLength' | 'y'

export class PalmPat {
  private samples: Sample[] = []
  private stroke?: { axis: Axis; peak: number; release: number; target: string }

  update(sample: Sample, target?: string) {
    const { time, palmLength } = sample
    if (!Number.isFinite(sample.y) || !Number.isFinite(palmLength) || palmLength <= 0) {
      this.reset()
      return false
    }
    this.samples = this.samples.filter(s => time - s.time <= 550)
    if (!this.samples.length) this.stroke = undefined
    const last = this.samples.at(-1)
    this.samples.push(sample)
    if (!last) return false

    if (this.stroke && target && target !== this.stroke.target) {
      this.stroke = undefined
      this.samples = [sample]
      return false
    }
    if (this.stroke) {
      const { axis, release } = this.stroke
      this.stroke.peak = Math.max(this.stroke.peak, sample[axis])
      if (Math.max(sample[axis], last[axis]) <= this.stroke.peak - release) {
        this.stroke = undefined
        this.samples = [sample]
      }
      return false
    }
    if (!target) return false
    for (const start of this.samples.slice(0, -2)) {
      // 下拍距离按孩子在视频里的手掌大小计算，站远时也能轻拍。
      const down = start.palmLength * 0.32
      if (this.advanced('y', start, last, sample, down) &&
          (sample.y - start.y) / (time - start.time) >= down / 310) {
        this.stroke = { target, axis: 'y', peak: sample.y, release: down * 0.65 }
        return true
      }
      const forward = start.palmLength * 0.065
      if (this.advanced('palmLength', start, last, sample, forward)) {
        this.stroke = { target, axis: 'palmLength', peak: palmLength, release: forward * 0.65 }
        return true
      }
    }
    return false
  }

  // 行程中间或终点需有第二次观测，排除静止时单帧突增；起点也不能是孤立的低值。
  private advanced(axis: Axis, start: Sample, last: Sample, end: Sample, distance: number) {
    const origin = start[axis]
    if (end[axis] - origin < distance || last[axis] - origin < distance * 0.3) return false
    const rising = end[axis] - last[axis] >= distance * 0.2
    const supportedStart = this.samples.some(s => s !== start && s.time < last.time &&
      Math.abs(s[axis] - origin) <= distance * 0.3)
    return rising || supportedStart
  }

  private reset() {
    this.samples = []
    this.stroke = undefined
  }
}

export function touchedTarget<T extends { x: number; y: number; radius: number }>(
  x: number, y: number, gloveRadius: number, targets: T[],
) {
  let closest: T | undefined
  let best = Infinity
  for (const target of targets) {
    const distance = Math.hypot(target.x - x, target.y - y)
    if (distance <= gloveRadius + target.radius && distance < best) {
      closest = target
      best = distance
    }
  }
  return closest
}
