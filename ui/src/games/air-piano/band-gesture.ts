import { keyAt, type FingerPoint, type FingerSample } from './gesture.ts'
import { PianoFingers, pianoFingerKey, type TrackedHand } from './piano-fingers.ts'
import { GuitarStrum, DrumKit, DrumStrike } from './free-swing.ts'
import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'
import { WristBow } from './bow-gesture.ts'

/** Manual mouse/touch fallback only. Camera strumming uses GuitarStrum above. */
export class PointerStrum {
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
/** Written to the feedback display only; these values are never hit-test coordinates. */
export interface BandHandCue {
  id: number
  player: number
  handedness: TrackedHand['handedness']
  low: boolean
}
export interface BandStrike {
  player: number
  handId: number
  key: number
  velocity: number
  direction: 1 | -1
  finger?: number
}

type HandState = {
  id: number
  hand: TrackedHand
  player: number
  instrument: InstrumentId
  piano: PianoFingers
  guitar: GuitarStrum
  drums: DrumStrike
  bow: WristBow
}

const palmX = (hand: TrackedHand) => (hand.points[0]!.x + hand.points[9]!.x) / 2

function assignPlayers(hands: readonly TrackedHand[], duet: boolean) {
  const valid = hands.filter((h) => h.points.length === 21 && Number.isFinite(palmX(h)))
  if (!duet) return valid.slice(0, 2).map((hand) => ({ hand, player: 0 }))
  // Only player ownership is spatial; an instrument can be played anywhere within that half.
  return [0, 1].flatMap((player) => {
    const side = valid.filter((hand) => (player === 0 ? palmX(hand) < 0.47 : palmX(hand) > 0.53))
    const center = player === 0 ? 0.235 : 0.765
    side.sort((a, b) => Math.abs(palmX(a) - center) - Math.abs(palmX(b) - center))
    return side[0] ? [{ hand: side[0], player }] : []
  })
}

export class BandGestures {
  private states: HandState[] = []
  private kits = new Map<number, DrumKit>()
  private nextId = 1
  private lastTime = -Infinity

  reset() {
    this.states = []
    this.kits.clear()
    this.lastTime = -Infinity
  }

  update(
    hands: readonly TrackedHand[],
    time: number,
    instruments: readonly InstrumentId[],
    duet: boolean,
  ) {
    if (time <= this.lastTime || time - this.lastTime > 180) this.states = []
    this.lastTime = time
    const assigned = assignPlayers(hands, duet)
    instruments.forEach((instrument, player) => {
      if (instrument !== 'drums') {
        this.kits.delete(player)
        return
      }
      const nearby = assigned
        .filter((assignment) => assignment.player === player)
        .map(({ hand }) => hand)
      if (!nearby.length) return
      const kit = this.kits.get(player) ?? new DrumKit()
      kit.calibrate(nearby)
      this.kits.set(player, kit)
    })
    const available = [...this.states]
    const states: HandState[] = []
    const cues: BandHandCue[] = []
    const strikes: BandStrike[] = []
    for (const { hand, player } of assigned) {
      const instrument = instruments[player]!
      // Detector output order can change between frames. Match by wrist and anatomical handedness,
      // not array position; same-handed duet players have different player ownership.
      const prior = available
        .filter(
          (other) =>
            other.player === player &&
            other.instrument === instrument &&
            other.hand.handedness === hand.handedness,
        )
        .map((other) => ({
          other,
          distance: Math.hypot(
            other.hand.points[0]!.x - hand.points[0]!.x,
            other.hand.points[0]!.y - hand.points[0]!.y,
          ),
        }))
        .sort((a, b) => a.distance - b.distance)[0]
      const state =
        prior && prior.distance < 0.28
          ? prior.other
          : {
              id: this.nextId++,
              hand,
              player,
              instrument,
              piano: new PianoFingers(),
              guitar: new GuitarStrum(),
              drums: new DrumStrike(this.kits.get(player)),
              bow: new WristBow(),
            }
      if (state === prior?.other) available.splice(available.indexOf(state), 1)
      state.hand = hand
      states.push(state)
      const low = duet ? player === 0 : hand.handedness === 'Left'
      cues.push({ id: state.id, player, handedness: hand.handedness, low })
      if (instrument === 'piano' || instrument === 'guzheng' || instrument === 'kalimba') {
        for (const hit of state.piano.update(hand, time)) {
          if (instrument === 'kalimba' && hit.finger !== 0) continue
          strikes.push({
            ...hit,
            player,
            handId: state.id,
            key: pianoFingerKey(hit.finger, hand.handedness, low),
            direction: 1,
          })
        }
      } else {
        const sample = {
          points: hand.points,
          time,
          handedness: hand.handedness,
          aspect: hand.aspect,
        }
        const hit =
          instrument === 'guitar'
            ? state.guitar.update(sample)
            : isBowedInstrument(instrument)
              ? state.bow.update(sample)
              : state.drums.update(sample)
        if (hit) strikes.push({ player, handId: state.id, ...hit })
      }
    }
    this.states = states
    return { cues, strikes }
  }
}
