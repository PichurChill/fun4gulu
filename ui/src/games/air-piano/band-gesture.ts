import { HandRhythm } from './gesture.ts'
import { PianoFingers, pianoFingerKey, type TrackedHand, type Handedness } from './piano-fingers.ts'
import { GuitarStrum, DrumKit, DrumStrike, measurePalm } from './free-swing.ts'
import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'
import { WristBow } from './bow-gesture.ts'
import { BodyRhythm, type Arm, type Body } from './body.ts'

export interface BandHandCue {
  id: number
  player: number
  handedness: Handedness
  x: number
  y: number
  fingers: boolean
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
  cue: BandHandCue
  instrument: InstrumentId
  source: 'arm' | 'palm' | 'relativePalm'
  motion: HandRhythm
  piano: PianoFingers
  guitar: GuitarStrum
  drums: DrumStrike
  bow: WristBow
}

type Assignment = {
  player: number
  hand?: TrackedHand
  arm?: Arm
}

const palmX = (hand: TrackedHand) => (hand.points[0]!.x + hand.points[9]!.x) / 2
const inLane = (x: number, player: number) => (player === 0 ? x < 0.47 : x > 0.53)

function assignPlayers(hands: readonly TrackedHand[], bodies: readonly Body[], duet: boolean) {
  const players = duet ? [0, 1] : [0]
  const owners = players.map((player) => {
    const center = duet ? (player === 0 ? 0.25 : 0.75) : 0.5
    return bodies
      .filter((b) => !duet || inLane(b.center.x, player))
      .sort((a, b) => Math.abs(a.center.x - center) - Math.abs(b.center.x - center))[0]
  })
  const assigned: Assignment[] = owners.flatMap((body, player) =>
    body ? body.arms.map((arm) => ({ player, arm })) : [],
  )
  const valid = hands.filter((h) => h.points.length === 21 && Number.isFinite(palmX(h)))
  // Match the two detectors by wrist position. An arm crossing the center line
  // still belongs to the player whose shoulders it is attached to.
  const pairs = assigned
    .flatMap((slot) =>
      valid.map((hand) => {
        const wrist = slot.arm!.wrist
        const body = owners[slot.player]!
        const distance = Math.hypot(
          (hand.points[0]!.x - wrist.x) * body.aspect,
          hand.points[0]!.y - wrist.y,
        )
        return { slot, hand, distance: distance / body.width }
      }),
    )
    .sort((a, b) => a.distance - b.distance)
  const used = new Set<TrackedHand>()
  for (const { slot, hand, distance } of pairs) {
    if (distance > 0.45 || slot.hand || used.has(hand)) continue
    slot.hand = hand
    used.add(hand)
  }
  // Close-up hand playing needs no visible torso.
  for (const player of players) {
    const free = valid.filter((h) => !used.has(h) && (!duet || inLane(palmX(h), player)))
    if (duet) {
      const center = player === 0 ? 0.25 : 0.75
      free.sort((a, b) => Math.abs(palmX(a) - center) - Math.abs(palmX(b) - center))
    }
    const slots = assigned.filter((s) => s.player === player)
    const count = duet
      ? slots.some((s) => s.hand)
        ? 0
        : 1
      : 2 - slots.filter((s) => s.hand).length
    for (const hand of free.slice(0, count)) {
      const sameSide = slots.find((slot) => !slot.hand && slot.arm?.side === hand.handedness)
      if (sameSide) sameSide.hand = hand
      else if (slots.length < 2) {
        const slot = { player, hand }
        assigned.push(slot)
        slots.push(slot)
      }
    }
  }
  return { owners, assigned }
}

export class BandGestures {
  private states: HandState[] = []
  private kits = new Map<number, DrumKit>()
  private rhythms = new Map<number, BodyRhythm>()
  private nextId = 1
  private lastTime = -Infinity

  reset() {
    this.states = []
    this.kits.clear()
    this.rhythms.clear()
    this.lastTime = -Infinity
  }

  update(
    hands: readonly TrackedHand[],
    time: number,
    instruments: readonly InstrumentId[],
    duet: boolean,
    bodies: readonly Body[] = [],
  ) {
    if (time <= this.lastTime || time - this.lastTime > 180) {
      this.states = []
      this.rhythms.clear()
    }
    this.lastTime = time
    const { owners, assigned } = assignPlayers(hands, bodies, duet)
    const periods = owners.map((body, player) => {
      if (!body) {
        this.rhythms.delete(player)
        return
      }
      const rhythm = this.rhythms.get(player) ?? new BodyRhythm()
      this.rhythms.set(player, rhythm)
      return rhythm.update(body, time)
    })
    instruments.forEach((instrument, player) => {
      if (instrument !== 'drums') {
        this.kits.delete(player)
        return
      }
      const nearby = assigned.flatMap((s) => (s.player === player && s.hand ? [s.hand] : []))
      if (!nearby.length) return
      const kit = this.kits.get(player) ?? new DrumKit()
      kit.calibrate(nearby)
      this.kits.set(player, kit)
    })
    const available = [...this.states]
    const states: HandState[] = []
    const cues: BandHandCue[] = []
    const strikes: BandStrike[] = []
    const moves: {
      player: number
      velocity: number
      contour: number
      pulse: boolean
      bodyPeriod?: number
    }[] = []
    for (const { hand, arm, player } of assigned) {
      const instrument = instruments[player]!
      const body = owners[player]
      const source = arm ? 'arm' : body ? 'relativePalm' : 'palm'
      const handedness = arm ? arm.side : hand!.handedness
      const x = hand ? palmX(hand) : arm!.wrist.x
      const y = hand ? (hand.points[0]!.y + hand.points[9]!.y) / 2 : arm!.wrist.y
      const distance = (other: HandState) => Math.hypot(other.cue.x - x, other.cue.y - y)
      const prior = available
        .filter(
          (other) =>
            other.cue.player === player &&
            other.instrument === instrument &&
            other.source === source &&
            other.cue.handedness === handedness,
        )
        .sort((a, b) => distance(a) - distance(b))[0]
      const state: HandState =
        prior && distance(prior) < 0.28
          ? prior
          : {
              cue: { id: this.nextId++, player, handedness, x, y, fingers: !!hand },
              instrument,
              source,
              motion: new HandRhythm(),
              piano: new PianoFingers(),
              guitar: new GuitarStrum(),
              drums: new DrumStrike(this.kits.get(player)),
              bow: new WristBow(),
            }
      if (state === prior) available.splice(available.indexOf(state), 1)
      if (!hand && state.cue.fingers) {
        state.piano.reset()
        state.guitar.reset()
        state.drums.reset()
        state.bow = new WristBow()
      }
      state.cue = { ...state.cue, x, y, fingers: !!hand }
      states.push(state)
      cues.push(state.cue)
      // Keep a continuous forearm trajectory even when the fingers come in and out of view.
      const point = arm ? { ...arm.position, scale: 0.4 } : measurePalm(hand!)
      if (!arm && point && body) {
        point.x = (point.x - body.center.x * body.aspect) / body.width
        point.y = (point.y - body.center.y) / body.width
        point.scale /= body.width
      }
      const motion = state.motion.update(point, time, instrument)
      const firstStrike = strikes.length
      if (
        hand &&
        (instrument === 'piano' || instrument === 'guzheng' || instrument === 'kalimba')
      ) {
        const low = duet ? player === 0 : hand.handedness === 'Left'
        for (const hit of state.piano.update(hand, time)) {
          if (instrument === 'kalimba' && hit.finger !== 0) continue
          strikes.push({
            ...hit,
            player,
            handId: state.cue.id,
            key: pianoFingerKey(hit.finger, hand.handedness, low),
            direction: 1,
          })
        }
      } else if (hand) {
        const sample = { ...hand, time }
        const hit =
          instrument === 'guitar'
            ? state.guitar.update(sample)
            : isBowedInstrument(instrument)
              ? state.bow.update(sample)
              : state.drums.update(sample)
        if (hit) strikes.push({ player, handId: state.cue.id, ...hit })
      }
      // One limb has one vote, even when both models see the same gesture.
      let strongest: BandStrike | undefined
      for (let i = firstStrike; i < strikes.length; i++) {
        const strike = strikes[i]!
        if (!strongest || strike.velocity > strongest.velocity) strongest = strike
      }
      const bodyPeriod = periods[player]
      if (strongest?.finger !== undefined) {
        moves.push({
          player,
          bodyPeriod,
          velocity: strongest.velocity,
          contour: ((strongest.key % 5) - 2) / 2,
          pulse: true,
        })
      } else if (motion) {
        moves.push({
          player,
          bodyPeriod,
          ...motion,
          velocity: strongest ? Math.max(motion.velocity, strongest.velocity) : motion.velocity,
        })
      }
    }
    this.states = states
    return { cues, strikes, moves }
  }
}
