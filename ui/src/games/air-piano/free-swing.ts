/** Camera landmarks are mirrored, normalized full-frame coordinates; y points down.
 * `time` is monotonic milliseconds (the MediaPipe/performance.now timestamp).
 * Distances and speeds below are palm lengths and palm lengths/second, not pixels.
 * Create one detector per tracked hand and reset it when that identity disappears.
 */
export interface SwingSample {
  points: readonly { x: number; y: number; z: number }[]
  time: number
  handedness: 'Left' | 'Right'
  aspect?: number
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
interface Palm extends Point {
  scale: number
  aspect: number
}
type SwingPose = Pick<SwingSample, 'points' | 'aspect'>
interface Motion extends Palm {
  time: number
  vx: number
  vy: number
  dt: number
  fresh: boolean
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** Palm center avoids treating independent finger curls as arm strokes.
 * Use the same image units on both axes, including portrait and wide previews.
 */
export function measurePalm({ points: p, aspect = 1 }: SwingPose): Palm | null {
  if (
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    p.length !== 21 ||
    !p.every(({ x, y, z }) => Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))
  )
    return null
  const span = (a: Point, b: Point) => Math.hypot((a.x - b.x) * aspect, a.y - b.y)
  const scale = (span(p[0]!, p[9]!) + span(p[5]!, p[17]!)) / 2
  if (scale < 0.012 || scale > 0.65) return null
  return {
    x: (aspect * (p[0]!.x + p[5]!.x + p[9]!.x + p[13]!.x + p[17]!.x)) / 5,
    y: (p[0]!.y + p[5]!.y + p[9]!.y + p[13]!.y + p[17]!.y) / 5,
    scale,
    aspect,
  }
}

class PalmMotion {
  private previous?: Motion
  private handedness?: SwingSample['handedness']
  reset() {
    this.previous = undefined
    this.handedness = undefined
  }
  update(sample: SwingSample): Motion | null {
    const palm = measurePalm(sample)
    if (!Number.isFinite(sample.time) || !palm) {
      this.reset()
      return null
    }
    const { scale } = palm
    const previous = this.previous
    const dt = previous ? sample.time - previous.time : 0
    const fresh =
      !previous ||
      this.handedness !== sample.handedness ||
      palm.aspect !== previous.aspect ||
      dt <= 0 ||
      dt > 220 ||
      scale / previous.scale > 1.65 ||
      scale / previous.scale < 0.6 ||
      distance(palm, previous) / scale > 3.5
    // Keep stroke extrema unlagged: a fast reversal can be over in one video frame.
    // Spatial travel and direction hysteresis below reject jitter without smoothing away the turn.
    const motion: Motion = {
      ...palm,
      time: sample.time,
      dt,
      vx: fresh ? 0 : (((palm.x - previous.x) / scale) * 1000) / dt,
      vy: fresh ? 0 : (((palm.y - previous.y) / scale) * 1000) / dt,
      fresh,
    }
    this.previous = motion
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
  reset() {
    this.motion.reset()
    this.origin = this.extreme = this.axis = undefined
    this.fired = false
    this.quietMs = 0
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
    if (reversal <= -0.16 && projectedSpeed < -0.9) {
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
    if (this.fired || along < 0.32 || forwardSpeed < 1.1) return null
    this.fired = true
    const direction =
      (Math.abs(this.axis.y) >= Math.abs(this.axis.x) * 0.65 ? this.axis.y : this.axis.x) >= 0
        ? 1
        : -1
    // Curl/open the strumming hand to vary the voicing. This uses anatomy,
    // never the hand's location in the camera image.
    const tip = sample.points[8]!
    const wrist = sample.points[0]!
    const reach = Math.hypot((tip.x - wrist.x) * (sample.aspect ?? 1), tip.y - wrist.y) / m.scale
    const key = clamp(Math.floor((reach - 0.65) / 0.32), 0, 4)
    return { key, velocity: clamp(0.18 + forwardSpeed / 12, 0.25, 1), direction }
  }
}

/** One stationary imaginary kit per player. The first visible relaxed position
 * centers the kit, sharing the midpoint when two hands are already in view.
 * Later movement or a brief tracking loss never nudges the kit; orientation
 * changes re-establish the ruler. Only a completed downstroke consults the kit.
 */
export class DrumKit {
  private center?: Palm

  calibrate(hands: readonly SwingPose[]) {
    if (!hands.length || this.center?.aspect === (hands[0]!.aspect ?? 1)) return
    const palms = hands.map(measurePalm).filter((palm): palm is Palm => palm !== null)
    if (!palms.length) return
    this.center = {
      x: palms.reduce((sum, palm) => sum + palm.x, 0) / palms.length,
      y: palms.reduce((sum, palm) => sum + palm.y, 0) / palms.length,
      scale: palms.reduce((sum, palm) => sum + palm.scale, 0) / palms.length,
      aspect: palms[0]!.aspect,
    }
  }

  padAt(palm: Palm): number {
    const center = this.center!
    const side = (palm.x - center.x) / center.scale
    const height = (palm.y - center.y) / center.scale
    if (height <= 0.08) {
      if (side < -0.6) return 2 // upper-left hi-hat
      if (side > 0.6) return 5 // upper-right crash
    }
    if (height >= 1.1 && Math.abs(side) < 0.6) return 0 // kick, low and centered
    return side > 0.6 ? 3 : 1 // front right tom or front left/center snare
  }
}

/** Downstroke sounds once; upward movement or a horizontal pan does not.
 * Position chooses the pad, motion speed chooses the loudness.
 */
export class DrumStrike {
  private motion = new PalmMotion()
  private origin?: Point
  private bottom?: Point
  private struck = false
  private quietMs = 0
  private readonly kit: DrumKit
  constructor(kit = new DrumKit()) {
    this.kit = kit
  }
  reset() {
    this.motion.reset()
    this.origin = this.bottom = undefined
    this.struck = false
    this.quietMs = 0
  }
  update(sample: SwingSample): SwingHit | null {
    const m = this.motion.update(sample)
    if (!m) {
      this.reset()
      return null
    }
    this.kit.calibrate([sample])
    if (m.fresh || !this.origin) {
      this.origin = this.bottom = m
      this.struck = false
      this.quietMs = 0
      return null
    }
    if (this.struck) {
      if (m.y > this.bottom!.y) this.bottom = m
      if ((this.bottom!.y - m.y) / m.scale >= 0.22 && m.vy < -0.7) {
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
    if (dy < 0.36 || dy < dx * 0.8 || m.vy < 1.2 || m.vy < Math.abs(m.vx) * 0.65) return null
    this.struck = true
    this.bottom = m
    const key = this.kit.padAt(m)
    return { key, velocity: clamp(0.18 + m.vy / 13, 0.25, 1), direction: 1 }
  }
}
