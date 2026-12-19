import { measurePalm } from './free-swing.ts'
import type { TrackedHand } from './piano-fingers.ts'

export interface MotionPoint {
  x: number
  y: number
  time: number
}

/** Sample displacement, not frame count. A stationary hand never accumulates jitter as travel. */
export class Motion {
  private origin?: MotionPoint
  private previous?: MotionPoint
  private heading?: { x: number; y: number }

  update(point: MotionPoint, unit: number) {
    const previous = this.previous
    this.previous = point
    if (
      !this.origin ||
      !previous ||
      point.time <= previous.time ||
      point.time - previous.time > 180
    ) {
      this.origin = point
      this.heading = undefined
      return
    }
    const dx = point.x - this.origin.x
    const dy = point.y - this.origin.y
    const distance = Math.hypot(dx, dy)
    if (distance < unit * 0.52) return
    const speed =
      (Math.hypot(point.x - previous.x, point.y - previous.y) * 1000) /
      ((point.time - previous.time) * unit)
    // A long sweep has one pulse. Turning a corner or starting again begins a new one.
    const pulse =
      !this.heading ||
      dx * this.heading.x + dy * this.heading.y <= 0 ||
      point.time - this.origin.time > 350
    if (pulse) this.heading = { x: dx, y: dy }
    this.origin = point
    return {
      pulse,
      velocity: Math.min(1, 0.13 + speed / 10),
      contour: (Math.abs(dx) > Math.abs(dy) ? dx : -dy) / distance,
    }
  }
}

// A camera sees incidental movement as well as deliberate strokes. A reach alone
// establishes an axis. Returning along it or rounding a curve confirms the rhythm.
export class HandRhythm {
  private anchor?: MotionPoint
  private extreme?: MotionPoint
  private axis?: { x: number; y: number }
  private engaged = false
  private previous?: MotionPoint
  private lastTravel = -Infinity

  update(hand: TrackedHand, time: number) {
    const palm = measurePalm(hand)
    if (!palm) {
      this.previous = undefined
      return
    }
    const point = { x: palm.x, y: palm.y, time }
    const previous = this.previous
    this.previous = point
    if (!previous || !this.anchor || !this.extreme || time - this.lastTravel > 650) {
      this.anchor = this.extreme = point
      this.axis = undefined
      this.engaged = false
      this.lastTravel = time
      return
    }
    const threshold = palm.scale * 0.32
    if (this.axis) {
      const forward =
        (point.x - this.extreme.x) * this.axis.x + (point.y - this.extreme.y) * this.axis.y
      if (forward > 0) this.extreme = point
      if (forward <= -threshold) {
        this.anchor = this.extreme
        this.axis = undefined
        this.engaged = true
      }
    }
    const x = point.x - this.anchor.x
    const y = point.y - this.anchor.y
    const travel = Math.hypot(x, y)
    if (travel < threshold) return
    // Confirm the outgoing leg across two camera observations. A single
    // displaced frame followed by a return cannot establish a direction.
    if (!this.axis && !this.engaged) {
      const projected =
        ((previous.x - this.anchor.x) * x + (previous.y - this.anchor.y) * y) / travel
      if (projected < threshold / 2) return
    }
    const pulse = !this.axis
    if (pulse) {
      this.axis = { x: x / travel, y: y / travel }
      this.extreme = point
    }
    const velocity = (travel * 1000) / ((time - this.anchor.time) * palm.scale)
    this.anchor = point
    this.lastTravel = time
    if (!this.engaged) return
    return {
      pulse,
      velocity: Math.min(1, 0.13 + velocity / 10),
      contour: (Math.abs(x) > Math.abs(y) ? x : -y) / travel,
    }
  }
}
