import type { Joint } from './runtime'
import type { Handedness } from './piano-fingers'

interface Point {
  x: number
  y: number
}
export interface Arm {
  side: Handedness
  wrist: Point
  position: Point
}
export interface Body {
  center: Point
  width: number
  aspect: number
  arms: Arm[]
}

function visible(point: Joint | undefined): point is Joint {
  return !!point && point.visibility >= 0.5 && Number.isFinite(point.x) && Number.isFinite(point.y)
}

// Mirror once. Distances on both axes use units of image height, including portrait video.
export function readBody(points: readonly Joint[], aspect: number): Body | undefined {
  const left = points[11],
    right = points[12]
  if (!visible(left) || !visible(right)) return
  const center = { x: 1 - (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
  const width = Math.hypot((left.x - right.x) * aspect, left.y - right.y)
  if (width <= 0) return
  const arms: Arm[] = []
  for (const i of [0, 1]) {
    const shoulder = points[11 + i]!,
      elbow = points[13 + i],
      wrist = points[15 + i]
    if (!visible(elbow) || !visible(wrist)) continue
    // Pose estimates can extend beyond the camera crop, including the arm holding the phone.
    if (wrist.x < 0 || wrist.x > 1 || wrist.y < 0 || wrist.y > 1) continue
    // The forearm midpoint relative to the shoulder separates a stroke from whole-body sway.
    arms.push({
      side: i === 0 ? 'Left' : 'Right',
      wrist: { x: 1 - wrist.x, y: wrist.y },
      position: {
        x: ((shoulder.x - (wrist.x + elbow.x) / 2) * aspect) / width,
        y: ((wrist.y + elbow.y) / 2 - shoulder.y) / width,
      },
    })
  }
  return { center, width, aspect, arms }
}

// A side-to-side weight transfer marks a beat at each end. A vertical bounce
// marks a beat at the bottom. A single shift never establishes a tempo.
export class BodyRhythm {
  private origin?: Point
  private axis?: 'x' | 'y'
  private direction = 1
  private extreme = 0
  private lastTurn = -Infinity
  private lastBeat?: number
  private intervals: number[] = []

  update(body: Body, time: number) {
    const p = { x: body.center.x * body.aspect, y: body.center.y }
    const threshold = body.width * 0.08
    if (!this.origin || (this.axis && time - this.lastTurn > 1000)) {
      this.origin = p
      this.axis = undefined
      this.lastBeat = undefined
      this.intervals = []
    }
    if (!this.axis) {
      const dx = p.x - this.origin.x,
        dy = p.y - this.origin.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return
      this.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      this.direction = Math.sign(p[this.axis] - this.origin[this.axis])
      this.extreme = p[this.axis]
      this.lastTurn = time
    }
    const value = p[this.axis]
    const travel = (value - this.extreme) * this.direction
    if (travel > 0) this.extreme = value
    if (travel <= -threshold) {
      this.lastTurn = time
      if (this.axis === 'x' || this.direction === 1) {
        if (this.lastBeat !== undefined) {
          const interval = (time - this.lastBeat) / 1000
          if (interval < 60 / 150 || interval > 60 / 65) this.intervals = []
          else this.intervals = [...this.intervals.slice(-2), interval]
        }
        this.lastBeat = time
      }
      this.direction *= -1
      this.extreme = value
    }
    if (this.intervals.length >= 2) {
      return this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length
    }
  }
}
