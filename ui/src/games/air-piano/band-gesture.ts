import { FingerTap, keyAt, type FingerPoint, type FingerSample } from './gesture.ts'
import type { InstrumentId } from './band'

/** A real sweep through the string field: the return sweep is a separate up-strum. */
export class GuitarSweep {
  private previous?: FingerSample
  private direction: 1 | -1 | 0 = 0
  private origin = 0
  private lastHit = -Infinity
  private passed = 0
  position: FingerPoint = { x: 0.5, y: 0.5 }
  reset() {
    this.previous = undefined
    this.direction = 0
    this.passed = 0
  }
  update(sample: FingerSample): { key: number; velocity: number; direction: 1 | -1 } | null {
    const previous = this.previous
    if (!previous || sample.time - previous.time > 220 || sample.time <= previous.time) {
      this.previous = sample
      this.position = sample
      this.direction = sample.y < 0.37 ? 1 : sample.y > 0.75 ? -1 : 0
      this.origin = sample.y
      this.passed = 0
      return null
    }
    const dt = sample.time - previous.time
    const alpha = 1 - Math.exp(-dt / 35)
    const y = this.position.y + (sample.y - this.position.y) * alpha
    const x = this.position.x + (sample.x - this.position.x) * alpha
    const speed = ((y - this.position.y) / dt) * 1000
    this.position = { x, y }
    this.previous = sample
    const key = keyAt(x)
    if (key === null) {
      this.direction = 0
      return null
    }
    if ((!this.direction || this.direction === 1) && y < 0.37) {
      this.direction = 1
      this.origin = y
      this.passed = 0
    }
    if ((!this.direction || this.direction === -1) && y > 0.75) {
      this.direction = -1
      this.origin = y
      this.passed = 0
    }
    const crossed = this.direction === 1 ? y >= 0.61 : this.direction === -1 && y <= 0.49
    this.passed = crossed ? this.passed + 1 : 0
    if (
      this.direction &&
      this.passed >= 2 &&
      Math.abs(y - this.origin) >= 0.17 &&
      speed * this.direction > 0.08 &&
      sample.time - this.lastHit > 160
    ) {
      const direction = this.direction
      this.direction = 0
      this.passed = 0
      this.lastHit = sample.time
      return { key, velocity: Math.max(0.25, Math.min(1, Math.abs(speed) / 1.8)), direction }
    }
    return null
  }
}
export interface BandHand extends FingerPoint {
  id: string
}
export interface BandCursor extends FingerPoint {
  id: string
  player: number
}

/** In duet, each child uses one hand in their own camera half. The center strip is deliberately silent. */
export function assignPlayers(hands: BandHand[], duet: boolean): BandCursor[] {
  const visible = hands.filter((hand) => keyAt(hand.x) !== null)
  if (!duet) return visible.slice(0, 2).map((hand) => ({ ...hand, player: 0 }))
  return [0, 1].flatMap((player) => {
    const candidates = visible.filter((hand) => (player === 0 ? hand.x < 0.46 : hand.x > 0.54))
    const center = player === 0 ? 0.23 : 0.77
    candidates.sort((a, b) => Math.abs(a.x - center) - Math.abs(b.x - center))
    const hand = candidates[0]
    return hand
      ? [
          {
            id: 'player-' + player,
            player,
            x: player === 0 ? hand.x / 0.46 : (hand.x - 0.54) / 0.46,
            y: hand.y,
          },
        ]
      : []
  })
}
export class BandGestures {
  private trackers = new Map<string, { instrument: InstrumentId; tap: FingerTap | GuitarSweep }>()
  reset() {
    this.trackers.clear()
  }
  update(hands: BandHand[], time: number, instruments: InstrumentId[], duet: boolean) {
    const mapped = assignPlayers(hands, duet)
    const present = new Set(mapped.map((hand) => hand.id))
    for (const id of this.trackers.keys()) if (!present.has(id)) this.trackers.delete(id)
    const strikes: { player: number; key: number; velocity: number; direction: 1 | -1 }[] = []
    const cursors: BandCursor[] = []
    for (const hand of mapped) {
      const instrument = instruments[hand.player]!
      let tracker = this.trackers.get(hand.id)
      if (!tracker || tracker.instrument !== instrument) {
        tracker = { instrument, tap: instrument === 'guitar' ? new GuitarSweep() : new FingerTap() }
        this.trackers.set(hand.id, tracker)
      }
      const hit = tracker.tap.update({ ...hand, time })
      cursors.push({ ...hand, ...tracker.tap.position })
      if (
        hit &&
        !strikes.some((strike) => strike.player === hand.player && strike.key === hit.key)
      ) {
        strikes.push({
          ...hit,
          player: hand.player,
          direction: 'direction' in hit ? (hit.direction as 1 | -1) : 1,
        })
      }
    }
    return { cursors, strikes }
  }
}
