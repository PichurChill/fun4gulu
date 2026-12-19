import { HandRhythm } from './gesture.ts'
import { PianoFingers, pianoFingerKey, type TrackedHand } from './piano-fingers.ts'
import { GuitarStrum, DrumKit, DrumStrike } from './free-swing.ts'
import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'
import { WristBow } from './bow-gesture.ts'

/** Written to the feedback display only; these values are never hit-test coordinates. */
export interface BandHandCue {
  id: number
  player: number
  handedness: TrackedHand['handedness']
  x: number
  y: number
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
  motion: HandRhythm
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
    const moves: { player: number; velocity: number; contour: number; pulse: boolean }[] = []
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
              motion: new HandRhythm(),
              piano: new PianoFingers(),
              guitar: new GuitarStrum(),
              drums: new DrumStrike(this.kits.get(player)),
              bow: new WristBow(),
            }
      if (state === prior?.other) available.splice(available.indexOf(state), 1)
      state.hand = hand
      states.push(state)
      const low = duet ? player === 0 : hand.handedness === 'Left'
      cues.push({
        id: state.id,
        player,
        handedness: hand.handedness,
        x: palmX(hand),
        y: (hand.points[0]!.y + hand.points[9]!.y) / 2,
      })
      const motion = state.motion.update(hand, time)
      const firstStrike = strikes.length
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
      // Finger flexion is measured in palm-local coordinates, so it can start
      // a phrase directly. Wrist hits accent the same sweep, never a second beat.
      let strongest: BandStrike | undefined
      for (let i = firstStrike; i < strikes.length; i++) {
        const strike = strikes[i]!
        if (!strongest || strike.velocity > strongest.velocity) strongest = strike
      }
      if (strongest?.finger !== undefined) {
        moves.push({
          player,
          velocity: strongest.velocity,
          contour: ((strongest.key % 5) - 2) / 2,
          pulse: true,
        })
      } else if (motion) {
        moves.push({
          player,
          ...motion,
          velocity: strongest ? Math.max(motion.velocity, strongest.velocity) : motion.velocity,
        })
      }
    }
    this.states = states
    return { cues, strikes, moves }
  }
}
