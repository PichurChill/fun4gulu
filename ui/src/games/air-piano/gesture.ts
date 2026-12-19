export const TAP_LINE = 0.64
export const LIFT_LINE = 0.51
export interface FingerPoint {
  x: number
  y: number
}
export interface FingerSample extends FingerPoint {
  time: number
}

/** Mirror like a bathroom mirror; the entire five-key span occupies the camera's central 84%. */
export function fingerPosition(point: FingerPoint): FingerPoint {
  return { x: (1 - point.x - 0.08) / 0.84, y: point.y }
}
export function keyAt(x: number): number | null {
  return Number.isFinite(x) && x >= -1e-8 && x <= 1 + 1e-8
    ? Math.max(0, Math.min(4, Math.floor(x * 5)))
    : null
}

/** Hysteresis: lift above the dotted guide, then tap below it. Holding never repeats. */
export class FingerTap {
  private previous?: FingerSample
  private armed = false
  private above = 0
  private below = 0
  private lastHit = -Infinity
  position: FingerPoint = { x: 0.5, y: 0.5 }

  reset() {
    this.previous = undefined
    this.armed = false
    this.above = 0
    this.below = 0
  }
  update(sample: FingerSample): { key: number; velocity: number } | null {
    const previous = this.previous
    if (!previous || sample.time - previous.time > 220 || sample.time <= previous.time) {
      this.position = { x: sample.x, y: sample.y }
      this.previous = sample
      this.armed = false
      this.above = sample.y < LIFT_LINE ? 1 : 0
      this.below = 0
      return null
    }
    const dt = sample.time - previous.time
    const alpha = 1 - Math.exp(-dt / 42)
    const y = this.position.y + (sample.y - this.position.y) * alpha
    const x = this.position.x + (sample.x - this.position.x) * alpha
    const speed = ((y - this.position.y) / dt) * 1000
    this.position = { x, y }
    this.previous = sample
    const key = keyAt(x)
    if (key === null || sample.y < 0 || sample.y > 1) {
      this.armed = false
      return null
    }
    if (y < LIFT_LINE) {
      this.above++
      if (this.above >= 2) this.armed = true
    } else this.above = 0
    this.below = sample.y >= TAP_LINE ? this.below + 1 : 0
    if (
      this.armed &&
      this.below >= 2 &&
      y >= TAP_LINE &&
      speed > 0.08 &&
      sample.time - this.lastHit >= 180
    ) {
      this.armed = false
      this.lastHit = sample.time
      return { key, velocity: Math.min(1, Math.max(0.25, speed / 1.8)) }
    }
    return null
  }
}
