/** Camera landmarks are mirrored, normalized full-frame coordinates; y points down.
 * `time` is monotonic milliseconds (the MediaPipe/performance.now timestamp).
 * Distances and speeds below are palm lengths and palm lengths/second, not pixels.
 * Create one detector per tracked hand and reset it when that identity disappears.
 */
export interface SwingSample {
  points: readonly { x: number; y: number; z: number }[]
  time: number
  handedness: 'Left' | 'Right'
}
export interface SwingHit {
  key: number
  velocity: number
  /** +1 is a down/right sweep, -1 an up/left sweep. Drums emit down only. */
  direction: 1 | -1
}
interface Point {
  x: number
  y: number
}
interface Motion extends Point {
  scale: number
  time: number
  vx: number
  vy: number
  dt: number
  fresh: boolean
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** Palm center avoids treating independent finger curls as arm strokes. */
class PalmMotion {
  private previous?: Motion
  private raw?: Point
  private handedness?: SwingSample['handedness']
  reset() {
    this.previous = undefined
    this.raw = undefined
    this.handedness = undefined
  }
  update(sample: SwingSample): Motion | null {
    if (
      !Number.isFinite(sample.time) ||
      sample.points.length !== 21 ||
      !sample.points.every(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
      )
    ) {
      this.reset()
      return null
    }
    const p = sample.points
    const scale = (distance(p[0]!, p[9]!) + distance(p[5]!, p[17]!)) / 2
    // Collapsed/vanishing hands cannot provide a useful motion ruler.
    if (scale < 0.012 || scale > 0.65) {
      this.reset()
      return null
    }
    const center = [0, 5, 9, 13, 17].reduce(
      (c, i) => ({ x: c.x + p[i]!.x / 5, y: c.y + p[i]!.y / 5 }),
      { x: 0, y: 0 },
    )
    const previous = this.previous
    const dt = previous ? sample.time - previous.time : 0
    const fresh =
      !previous ||
      !this.raw ||
      this.handedness !== sample.handedness ||
      dt <= 0 ||
      dt > 220 ||
      scale / previous.scale > 1.65 ||
      scale / previous.scale < 0.6 ||
      distance(center, this.raw) / scale > 3.5
    const alpha = fresh ? 1 : 1 - Math.exp(-dt / 22)
    const motion: Motion = {
      x: fresh ? center.x : previous.x + (center.x - previous.x) * alpha,
      y: fresh ? center.y : previous.y + (center.y - previous.y) * alpha,
      scale,
      time: sample.time,
      dt,
      vx: fresh ? 0 : (((center.x - this.raw!.x) / scale) * 1000) / dt,
      vy: fresh ? 0 : (((center.y - this.raw!.y) / scale) * 1000) / dt,
      fresh,
    }
    this.previous = motion
    this.raw = center
    this.handedness = sample.handedness
    return motion
  }
}

/** A free-space palm sweep. No string rectangle, screen key, or fixed crossing line.
 * A monotonic stroke sounds once; a substantial reverse sweep is a new up-strum.
 * After 130ms at rest, the next deliberate sweep may start in any direction.
 */
export class GuitarStrum {
  private motion = new PalmMotion()
  private origin?: Point
  private extreme?: Point
  private axis?: Point
  private fired = false
  private quietMs = 0
  private lastHit = -Infinity
  reset() {
    this.motion.reset()
    this.origin = this.extreme = this.axis = undefined
    this.fired = false
    this.quietMs = 0
    this.lastHit = -Infinity
  }
  update(sample: SwingSample): SwingHit | null {
    const m = this.motion.update(sample)
    if (!m) {
      this.reset()
      return null
    }
    if (m.fresh || !this.origin) {
      this.origin = this.extreme = m
      this.axis = undefined
      this.fired = false
      this.quietMs = 0
      this.lastHit = -Infinity
      return null
    }
    const speed = Math.hypot(m.vx, m.vy)
    this.quietMs = speed < 0.45 ? this.quietMs + m.dt : 0
    if (this.quietMs >= 130) {
      this.origin = this.extreme = m
      this.axis = undefined
      this.fired = false
      return null
    }
    let dx = (m.x - this.origin.x) / m.scale
    let dy = (m.y - this.origin.y) / m.scale
    if (!this.axis && Math.hypot(dx, dy) >= 0.12) {
      const length = Math.hypot(dx, dy)
      this.axis = { x: dx / length, y: dy / length }
    }
    if (!this.axis) return null
    let along = dx * this.axis.x + dy * this.axis.y
    const extreme = this.extreme!
    const reversal = ((m.x - extreme.x) * this.axis.x + (m.y - extreme.y) * this.axis.y) / m.scale
    const projectedSpeed = m.vx * this.axis.x + m.vy * this.axis.y
    if (reversal <= -0.2 && projectedSpeed < -0.9) {
      this.origin = extreme
      dx = (m.x - extreme.x) / m.scale
      dy = (m.y - extreme.y) / m.scale
      const length = Math.hypot(dx, dy)
      this.axis = { x: dx / length, y: dy / length }
      along = length
      this.extreme = m
      this.fired = false
    } else if (reversal > 0) {
      this.extreme = m
    }
    const forwardSpeed = m.vx * this.axis.x + m.vy * this.axis.y
    if (this.fired || along < 0.42 || forwardSpeed < 1.1 || m.time - this.lastHit < 95) return null
    this.fired = true
    this.lastHit = m.time
    const direction =
      (Math.abs(this.axis.y) >= Math.abs(this.axis.x) * 0.65 ? this.axis.y : this.axis.x) >= 0
        ? 1
        : -1
    // Curl/open the strumming hand to vary the voicing. This uses anatomy,
    // never the hand's location in the camera image.
    const reach = distance(sample.points[8]!, sample.points[0]!) / m.scale
    const key = clamp(Math.floor((reach - 0.65) / 0.32), 0, 4)
    return { key, velocity: clamp(0.18 + forwardSpeed / 12, 0.25, 1), direction }
  }
}

/** A virtual drum stroke is downward palm travel followed by an upward recovery.
 * Horizontal panning is not a drum stroke. A held hand or rebound never sounds.
 * Five timbres come from stroke dynamics, not invisible screen drum buttons:
 * soft = kick, medium-soft = tom, medium = snare, brisk = hat, fast = clap.
 */
export class DrumStrike {
  private motion = new PalmMotion()
  private origin?: Point
  private bottom?: Point
  private struck = false
  private quietMs = 0
  private lastHit = -Infinity
  reset() {
    this.motion.reset()
    this.origin = this.bottom = undefined
    this.struck = false
    this.quietMs = 0
    this.lastHit = -Infinity
  }
  update(sample: SwingSample): SwingHit | null {
    const m = this.motion.update(sample)
    if (!m) {
      this.reset()
      return null
    }
    if (m.fresh || !this.origin) {
      this.origin = this.bottom = m
      this.struck = false
      this.quietMs = 0
      this.lastHit = -Infinity
      return null
    }
    if (this.struck) {
      if (m.y > this.bottom!.y) this.bottom = m
      if ((this.bottom!.y - m.y) / m.scale >= 0.28 && m.vy < -0.7) {
        this.struck = false
        this.origin = m
        this.quietMs = 0
      }
      return null
    }
    const speed = Math.hypot(m.vx, m.vy)
    this.quietMs = speed < 0.45 ? this.quietMs + m.dt : 0
    if (
      m.y < this.origin.y ||
      this.quietMs >= 100 ||
      (Math.abs(m.vx) > Math.abs(m.vy) * 1.8 && speed > 0.65)
    ) {
      this.origin = m
      return null
    }
    const dy = (m.y - this.origin.y) / m.scale
    const dx = Math.abs(m.x - this.origin.x) / m.scale
    if (
      dy < 0.48 ||
      dy < dx * 0.8 ||
      m.vy < 1.2 ||
      m.vy < Math.abs(m.vx) * 0.65 ||
      m.time - this.lastHit < 110
    )
      return null
    this.struck = true
    this.bottom = m
    this.lastHit = m.time
    const key = m.vy < 2.5 ? 0 : m.vy < 4.5 ? 3 : m.vy < 7 ? 1 : m.vy < 10 ? 2 : 4
    return { key, velocity: clamp(0.18 + m.vy / 13, 0.25, 1), direction: 1 }
  }
}
