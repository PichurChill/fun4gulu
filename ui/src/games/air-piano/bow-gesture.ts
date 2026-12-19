import type { SwingHit, SwingSample } from './free-swing'

/** Sweep horizontally as if drawing a bow. Only motion relative to hand size matters. */
export class WristBow {
  private previous?: { x: number; y: number; size: number; time: number }
  private travel = 0
  private frames = 0
  private fired = false
  private direction: 1 | -1 | 0 = 0
  private restingMs = 0
  private speed = 0

  update(sample: SwingSample): SwingHit | null {
    const p = sample.points
    const aspect = sample.aspect ?? 1
    if (
      p.length !== 21 ||
      !Number.isFinite(sample.time) ||
      !Number.isFinite(aspect) ||
      aspect <= 0
    ) {
      this.previous = undefined
      this.clearStroke()
      return null
    }
    const x = (p[0]!.x + p[9]!.x) * 0.5 * aspect
    const y = (p[0]!.y + p[9]!.y) * 0.5
    const size = Math.hypot((p[9]!.x - p[0]!.x) * aspect, p[9]!.y - p[0]!.y)
    if (!Number.isFinite(size) || size < 0.016 || size > 0.48) {
      this.previous = undefined
      this.clearStroke()
      return null
    }
    const old = this.previous
    this.previous = { x, y, size, time: sample.time }
    if (!old) return null
    const dt = sample.time - old.time
    const scale = (size + old.size) * 0.5
    const dx = (x - old.x) / scale
    const dy = (y - old.y) / scale
    if (
      dt <= 0 ||
      dt > 180 ||
      Math.hypot(dx, dy) > 2.1 ||
      size / old.size < 0.62 ||
      size / old.size > 1.62
    ) {
      this.clearStroke()
      return null
    }
    const speed = (Math.abs(dx) * 1000) / dt
    if (speed < 0.46 || Math.abs(dx) < Math.abs(dy) * 1.18) {
      this.restingMs += dt
      // A tiny hesitation/jitter isn't a second note. A deliberate stop can re-arm.
      if (this.restingMs >= 95) this.clearStroke()
      return null
    }
    this.restingMs = 0
    const direction: 1 | -1 = dx > 0 ? 1 : -1
    if (direction !== this.direction) {
      this.travel = this.frames = this.speed = 0
      this.fired = false
      this.direction = direction
    }
    this.frames++
    this.travel += Math.abs(dx)
    this.speed = 0.64 * this.speed + 0.36 * speed
    if (this.fired || this.travel < 0.34 || this.frames < 2) return null
    this.fired = true
    return {
      key: Math.min(
        4,
        (direction === 1 ? 2 : 0) + (this.speed > 4.15 ? 2 : this.speed > 1.65 ? 1 : 0),
      ),
      velocity: Math.min(1, 0.28 + this.speed * 0.11),
      direction,
    }
  }

  private clearStroke() {
    this.travel = this.frames = this.restingMs = this.speed = 0
    this.direction = 0
    this.fired = false
  }
}
