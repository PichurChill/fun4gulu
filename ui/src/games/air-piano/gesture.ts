import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'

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

type Position = { x: number; y: number }
type Limb = {
  palm: (Position & { scale: number }) | null
  arm?: Position
  center?: Position
}

// Compare the same joint in consecutive frames, in units of palm length.
// Use shoulder translation only when it is observed in both frames.
function displacement(before: Limb, after: Limb) {
  if (before.palm && after.palm) {
    const size = (before.palm.scale + after.palm.scale) / 2
    const delta = (axis: 'x' | 'y') => {
      const shift = before.center && after.center ? after.center[axis] - before.center[axis] : 0
      return (after.palm![axis] - before.palm![axis] - shift) / size
    }
    return { x: delta('x'), y: delta('y') }
  }
  if (before.arm && after.arm) {
    // The forearm coordinates are already in shoulder widths.
    return { x: (after.arm.x - before.arm.x) / 0.4, y: (after.arm.y - before.arm.y) / 0.4 }
  }
}

// Instrument strokes can start directly. A free-form wave must first change direction.
export class HandRhythm {
  private anchor?: MotionPoint
  private extreme?: MotionPoint
  private axis?: { x: number; y: number }
  private engaged = false
  private previous?: MotionPoint
  private lastMotion = -Infinity
  private previousLimb?: Limb

  update(limb: Limb, time: number, instrument: InstrumentId) {
    const previous = this.previous
    const delta = this.previousLimb && displacement(this.previousLimb, limb)
    this.previousLimb = limb
    if (!previous || !delta || !this.anchor || !this.extreme) {
      this.previous = this.anchor = this.extreme = { x: 0, y: 0, time }
      this.axis = undefined
      this.engaged = false
      this.lastMotion = time
      return
    }
    // Start a new phrase at the last resting position, keeping the first
    // moving frame even when it happens to coincide with the idle boundary.
    if (time - this.lastMotion > 650) {
      this.anchor = this.extreme = previous
      this.axis = undefined
      this.engaged = false
    }
    const minSpeed = 0.46
    if (Math.hypot(delta.x, delta.y) * 1000 >= minSpeed * (time - previous.time))
      this.lastMotion = time
    const point = { x: previous.x + delta.x, y: previous.y + delta.y, time }
    this.previous = point
    // Finger instruments also accept deliberate broad waves, distinct from a fine tap.
    const threshold =
      instrument === 'guitar' || instrument === 'drums' || isBowedInstrument(instrument)
        ? 0.4
        : 0.62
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
      if (projected < threshold / 2 || projected >= travel) return
    }
    const pulse = !this.axis
    if (pulse) {
      this.axis = { x: x / travel, y: y / travel }
      this.extreme = point
    }
    // Measure the stroke itself. Waiting in a ready position adds no travel time.
    const speedAlongStroke = ((point.x - previous.x) * x + (point.y - previous.y) * y) / travel
    const velocity = (Math.max(0, speedAlongStroke) * 1000) / (time - previous.time)
    this.anchor = point
    const vertical = Math.abs(y) > Math.abs(x) * 1.25
    const downbeat = instrument === 'drums' && vertical
    const strum = instrument === 'guitar' && vertical
    const bow = isBowedInstrument(instrument) && Math.abs(x) > Math.abs(y) * 1.25
    // Each pass of the pick produces just one strum.
    if (instrument === 'guitar' && !pulse) return
    if (downbeat && (y < 0 || !pulse)) return
    if (velocity < minSpeed || (!this.engaged && !(bow || strum || (downbeat && velocity >= 1.1))))
      return
    return {
      pulse,
      velocity: Math.min(1, 0.13 + velocity / 10),
      contour: (Math.abs(x) > Math.abs(y) ? x : -y) / travel,
    }
  }
}
