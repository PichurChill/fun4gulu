import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'

export const LOOK_AHEAD = 0.12
export const drum = { kick: 0, snare: 1, hat: 2, tom: 3, floor: 4, crash: 5, ride: 6, openHat: 7 }
export interface Note {
  instrument: InstrumentId
  pitch: number
  gain: number
  velocity: number
  duration: number
  player: number
}
export interface Step {
  at: number
  beat: number
  bpm: number
  section: string
  bar: number
  energy: number
  levels: number[]
  level: number
  notes: Note[]
}

const chords = {
  C: [55, 60, 64, 67],
  Am: [55, 60, 64, 69],
  F: [57, 60, 65, 69],
  G: [55, 59, 62, 67],
  Em: [55, 59, 64, 67],
  Dm: [57, 62, 65, 69],
}
type Chord = keyof typeof chords
// Two four-bar sentences. The second answers the first, with a lift into the refrain.
const verse: Chord[] = ['C', 'Em', 'F', 'G', 'Am', 'Em', 'Dm', 'G']
const refrain: Chord[] = ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C']
const quiet: Chord[] = ['C', 'Am', 'F', 'G', 'C', 'F', 'G', 'C']
const scale = [55, 57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81]
type MelodyInstrument = Exclude<InstrumentId, 'drums'>
// Keep the melody in the acoustic register of each set of recordings.
const registers: Record<MelodyInstrument, { low: number; center: number; high: number }> = {
  piano: { low: 55, center: 5, high: 81 },
  guitar: { low: 55, center: 4, high: 74 },
  kalimba: { low: 55, center: 5, high: 74 },
  guzheng: { low: 55, center: 5, high: 74 },
  erhu: { low: 62, center: 7, high: 81 },
  violin: { low: 55, center: 7, high: 81 },
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

// Seconds after a missed gesture. Decouple the player's rhythmic influence
// from the time a physical string or cymbal can still be heard.
const resonance: Record<InstrumentId, number> = {
  drums: 0.94,
  piano: 1.35,
  guitar: 1.15,
  guzheng: 1.4,
  kalimba: 1.2,
  violin: 0.78,
  erhu: 0.9,
}
function release(elapsed: number, duration: number) {
  const t = clamp(elapsed / duration, 0, 1)
  return 1 - t * t * (3 - 2 * t)
}

/** Seconds on the audio clock. A burst of fingers is one accent, never several tempo votes. */
class Part {
  entering = true
  previous = 67
  last = -Infinity
  force = 0
  contour = 0
  private bodyPeriod?: number
  private onset = -Infinity
  private intervals: number[] = []
  private accents = new Map<number, number>()

  move(
    time: number,
    force: number,
    contour: number,
    tick: number,
    pulse: boolean,
    bodyPeriod?: number,
  ) {
    this.bodyPeriod = bodyPeriod
    if (!pulse && this.last !== -Infinity) {
      this.last = time
      this.force += (force - this.force) * 0.3
      this.contour += (contour - this.contour) * 0.3
      return
    }
    const gap = time - this.onset
    if (gap > 1.6) {
      this.intervals = []
      this.accents.clear()
      this.force = force
      this.contour = contour
    } else if (gap >= 0.1) {
      this.intervals = [...this.intervals.slice(-5), gap]
      this.force += (force - this.force) * 0.42
      this.contour += (contour - this.contour) * 0.5
    } else {
      this.force = Math.max(this.force, force)
    }
    if (gap >= 0.1) this.onset = time
    this.last = time
    this.accents.set(tick % 16, tick)
  }
  get period() {
    return this.intervals.length
      ? [...this.intervals].sort((a, b) => a - b)[Math.floor(this.intervals.length / 2)]!
      : 0.6
  }
  expression(at: number, instrument: InstrumentId) {
    // Wide, slow bow strokes need more time to turn around than drum hits.
    const maxGap = isBowedInstrument(instrument) ? 1.25 : 0.9
    const hold = (this.intervals.length ? clamp(this.period, 0.38, maxGap) : 0.5) + LOOK_AHEAD
    const elapsed = Math.max(0, at - this.last - hold)
    return {
      elapsed,
      influence: release(elapsed, 0.62),
      level: release(elapsed, resonance[instrument]),
    }
  }
  get bpm() {
    return clamp(60 / (this.bodyPeriod ?? this.period), 76, 138)
  }
  get energy() {
    return this.force * 0.65 + 0.35 * clamp((0.85 - this.period) / 0.65, 0, 1)
  }
  accent(tick: number) {
    const last = this.accents.get(tick % 16)
    return last !== undefined && last <= tick && tick - last <= 16
  }
}

// A motif is a contour in pentatonic steps. Strong beats land on chord tones.
// Reuse the contour, transpose it with the harmony, then answer it in reverse.
const themes = [
  [0, 1, 2, 1, 0, -1],
  [0, 2, 1, 0, 1, 2],
  [0, -1, -2, 0, 1, 0],
]
function melodyPitch(
  instrument: MelodyInstrument,
  chord: Chord,
  target: number,
  previous: number,
  strong: boolean,
) {
  const { low, high } = registers[instrument]
  return scale
    .filter(
      (n) =>
        n >= low &&
        n <= high &&
        Math.abs(n - previous) <= 7 &&
        (strong
          ? chords[chord].some((p) => p % 12 === n % 12)
          : !chords[chord].some((p) => [1, 11].includes(Math.abs(p - n) % 12))),
    )
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0]!
}

export class LiveComposer {
  private parts = [new Part(), new Part()]
  private tick = 0
  private tempo = 100
  private theme = themes[0]!
  private progression = verse
  private rhythm: number[] = []
  next = Infinity

  conduct(
    player: number,
    time: number,
    force: number,
    contour: number,
    pulse = true,
    bodyPeriod?: number,
  ) {
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(force) ||
      !Number.isFinite(contour) ||
      (bodyPeriod !== undefined && (!Number.isFinite(bodyPeriod) || bodyPeriod <= 0))
    )
      throw new TypeError('无效的律动数据')
    if (this.next === Infinity) {
      this.next = time + 0.075
      this.tick = 0
      this.tempo = 100
      this.parts = [new Part(), new Part()]
    }
    this.parts[player]!.move(
      time,
      clamp(force, 0, 1),
      clamp(contour, -1, 1),
      this.tick,
      pulse,
      bodyPeriod,
    )
  }

  releasePlayer(player: number) {
    this.parts[player] = new Part()
    if (this.parts.every((part) => part.last === -Infinity)) this.next = Infinity
  }

  /** Advance exactly one sixteenth. Only this clock can create sounding notes. */
  advance(instruments: readonly InstrumentId[]): Step {
    const at = this.next
    if (!Number.isFinite(at)) throw new Error('乐句尚未开始')
    const tick = this.tick++
    const pos = tick % 16
    const bar = Math.floor(tick / 16)
    const voices = instruments.map((instrument, player) => {
      const part = this.parts[player]!
      return { instrument, player, part, ...part.expression(at, instrument) }
    })
    const levels = voices.map((voice) => voice.level)
    const level = Math.max(...levels)
    if (!level) {
      this.next = Infinity
      return { at, beat: 0, bpm: 0, section: '休止', bar: 0, energy: 0, levels, level, notes: [] }
    }
    const playing = voices.filter((voice) => voice.elapsed === 0)
    const total = voices.reduce((sum, v) => sum + v.influence, 0)
    const blend = (field: 'energy' | 'contour' | 'bpm') =>
      voices.reduce((sum, v) => sum + v.part[field] * v.influence, 0) / total
    const energy = total > 0 ? blend('energy') * level : 0
    if (pos % 4 === 0 && playing.length)
      this.tempo += clamp(Math.round(blend('bpm')) - this.tempo, -3, 3)
    const bpm = Math.round(this.tempo * (0.65 + 0.35 * level))
    const beat = 60 / bpm
    this.next = at + beat / 4
    const step: Step = {
      at,
      beat: Math.floor(pos / 4) + 1,
      bpm,
      section: '渐弱',
      bar: (bar % 8) + 1,
      energy,
      levels,
      level,
      notes: [],
    }
    if (playing.length && pos === 0 && bar % 4 === 0) {
      this.progression =
        (bar % 16 >= 8 && energy > 0.38) || (bar % 16 === 4 && energy > 0.68)
          ? refrain
          : energy < 0.38
            ? quiet
            : verse
      const contour = blend('contour')
      this.theme = themes[contour < -0.25 ? 2 : contour > 0.25 ? 1 : 0]!
    }
    const lift = this.progression === refrain
    if (level >= 0.95) step.section = lift ? '副歌' : this.progression === quiet ? '轻奏' : '主歌'
    // Once all gestures have ceased, the existing recordings alone carry the release.
    if (!playing.length) return step
    const chord = this.progression[bar % 8]!
    type Voice = (typeof playing)[number]
    function add(
      voice: Voice,
      pitch: number,
      gain: number,
      beats: number,
      velocity = voice.part.force,
    ) {
      voice.part.entering = false
      step.notes.push({
        instrument: voice.instrument,
        player: voice.player,
        pitch,
        gain,
        velocity,
        duration: beats * beat,
      })
    }
    const [lead, reply] = playing.filter(
      (voice): voice is Voice & { instrument: MelodyInstrument } => voice.instrument !== 'drums',
    )
    const phraseEnd = bar % 4 === 3
    const line = (lead ?? playing[0]!).part
    if (pos === 0) {
      // Take the previous bar's accents as rhythmic choices for this whole bar.
      const syncopate = line.accent(tick - 10) || line.accent(tick - 9)
      const pickup = line.accent(tick - 2)
      this.rhythm = phraseEnd
        ? [0, 4, 6, 8]
        : energy < 0.32
          ? [0, 4, 8, 12]
          : bar % 2
            ? [0, 3, 6, 8, pickup ? 14 : 12]
            : [0, 2, 4, syncopate ? 7 : 8, 10, pickup ? 14 : 12]
    }
    // A player joining mid-phrase enters on the shared grid, even in a long rest.
    const index = this.rhythm.indexOf(pos)
    if (lead && (index >= 0 || line.entering)) {
      const offset = index < 0 ? 0 : this.theme[bar % 2 ? this.theme.length - 1 - index : index]!
      const center =
        registers[lead.instrument].center +
        (lift ? 1 : 0) +
        Math.round(line.contour * 1.4) +
        (bar % 4 === 2 ? 1 : 0)
      const target = scale[clamp(center + offset, 0, scale.length - 1)]!
      const strong = pos === 0 || pos === 8 || phraseEnd
      const pitch = melodyPitch(lead.instrument, chord, target, line.previous, strong)
      const length = ((this.rhythm.find((onset) => onset > pos) ?? 16) - pos) / 4
      const gain = (0.19 + line.force * 0.13) * (line.accent(tick) ? 1.14 : 1)
      add(lead, pitch, gain, length * 0.94)
      line.previous = pitch
    }
    if (reply) {
      const answer = reply.part
      const accent = answer.accent(tick)
      if (
        answer.entering ||
        pos === 0 ||
        pos === 6 ||
        pos === 14 ||
        (pos === 2 && answer.energy > 0.58) ||
        (pos === 10 && (answer.energy > 0.42 || accent))
      ) {
        const order = answer.contour < 0 ? [2, 1, 0, 1] : [0, 1, 2, 3]
        const tone = chords[chord][order[Math.floor(pos / 4)]!]!
        const pitch = tone < registers[reply.instrument].low ? tone + 12 : tone
        add(reply, pitch, (0.15 + answer.force * 0.12) * (accent ? 1.15 : 1), 0.8)
        answer.previous = pitch
      }
    }

    const [kit, second] = playing.filter((voice) => voice.instrument === 'drums')
    if (!kit) return step
    const cymbal = second ?? kit
    const groove = kit.part.energy
    const drumGain = 0.27 + kit.part.force * 0.16
    const fill = phraseEnd && groove > 0.45 && pos >= 14
    if (
      (kit.part.entering && second && pos % 4 !== 0 && !fill) ||
      pos === 0 ||
      pos === 8 ||
      (groove > 0.6 && pos === 10)
    )
      add(kit, drum.kick, drumGain, 1)
    if (pos === 4 || pos === 12) add(kit, drum.snare, drumGain * 0.88, 1)
    if (fill) add(kit, pos === 14 ? drum.tom : drum.floor, drumGain * 0.82, 1)

    const cymbalEnergy = cymbal.part.energy
    const cymbalGain = 0.09 + cymbal.part.force * 0.09
    if (pos === 0 && (lift || cymbalEnergy > 0.6) && bar % 4 === 0) {
      add(cymbal, drum.crash, cymbalGain, 2)
    } else if (!fill || second) {
      const offbeat = pos % 4 === 2
      const extra = (cymbal.part.entering || cymbal.part.accent(tick)) && pos % 2 === 1
      if (pos % 2 === 0 || extra) {
        const open = !lift && pos === 14 && cymbalEnergy > 0.55
        const piece = open ? drum.openHat : lift && !extra ? drum.ride : drum.hat
        const weight = extra ? 0.5 : offbeat ? 0.76 : 1
        add(
          cymbal,
          piece,
          cymbalGain * weight,
          piece === drum.ride ? 3 : 0.5,
          cymbalEnergy * weight,
        )
      }
    }
    return step
  }
}
