import { isBowedInstrument, type InstrumentId } from './extra-instruments.ts'

export const LOOK_AHEAD = 0.12
export type Timbre = InstrumentId | 'bass' | 'viola'
export const drum = { kick: 0, snare: 1, hat: 2, tom: 3, floor: 4, crash: 5, ride: 6, openHat: 7 }
export interface Note {
  instrument: Timbre
  pitch: number
  gain: number
  velocity: number
  duration: number
  player: number | null
}
export interface Step {
  at: number
  beat: number
  bpm: number
  section: string
  bar: number
  energy: number
  levels: number[]
  backing: number
  notes: Note[]
}

const chords: Record<
  'C' | 'Am' | 'F' | 'G' | 'Em' | 'Dm',
  [number, number, number, number, number]
> = {
  C: [36, 55, 60, 64, 67],
  Am: [33, 55, 60, 64, 69],
  F: [41, 57, 60, 65, 69],
  G: [43, 55, 59, 62, 67],
  Em: [40, 55, 59, 64, 67],
  Dm: [38, 57, 60, 65, 69],
}
type Chord = keyof typeof chords
// Two four-bar sentences. The second answers the first, with a lift into the refrain.
const verse: Chord[] = ['C', 'Em', 'F', 'G', 'Am', 'Em', 'Dm', 'G']
const refrain: Chord[] = ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C']
const quiet: Chord[] = ['C', 'Am', 'F', 'G', 'C', 'F', 'G', 'C']
const scale = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84]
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
  last = -Infinity
  force = 0
  contour = 0
  private onset = -Infinity
  private intervals: number[] = []
  private accents = new Map<number, number>()

  move(time: number, force: number, contour: number, tick: number, pulse: boolean) {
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
      backing: release(elapsed, 1.5),
    }
  }
  get bpm() {
    return clamp(60 / this.period, 76, 138)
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
function melodyPitch(chord: Chord, target: number, previous: number, strong: boolean) {
  return scale
    .filter(
      (n) =>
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
  private previous = 72
  private resolved = false
  next = Infinity

  conduct(player: number, time: number, force: number, contour: number, pulse = true) {
    if (!Number.isFinite(time) || !Number.isFinite(force) || !Number.isFinite(contour))
      throw new TypeError('无效的律动数据')
    if (this.next === Infinity) {
      this.next = time + 0.075
      this.tick = 0
      this.tempo = 100
      this.parts = [new Part(), new Part()]
      this.previous = 72
    }
    this.resolved = false
    this.parts[player]!.move(time, clamp(force, 0, 1), clamp(contour, -1, 1), this.tick, pulse)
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
    const backing = Math.max(...voices.map((voice) => voice.backing))
    if (!backing) {
      this.next = Infinity
      return { at, beat: 0, bpm: 0, section: '休止', bar: 0, energy: 0, levels, backing, notes: [] }
    }
    const active = voices.filter((voice) => voice.influence > 0)
    const total = active.reduce((sum, v) => sum + v.influence, 0)
    const blend = (field: 'energy' | 'contour' | 'bpm') =>
      active.reduce((sum, v) => sum + v.part[field] * v.influence, 0) / total
    const elapsed = Math.min(...voices.map((voice) => voice.elapsed))
    const ending = !active.length
    const energy = ending ? 0 : blend('energy') * backing
    if (pos % 4 === 0 && elapsed === 0)
      this.tempo += clamp(Math.round(blend('bpm')) - this.tempo, -3, 3)
    // Only the whole ensemble can slow the clock. Resonance carries no tempo vote.
    const bpm = Math.round(this.tempo * (0.65 + 0.35 * backing))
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
      backing,
      notes: [],
    }
    if (ending) {
      // Resolve on the accompaniment. No new player attacks after letting go.
      if (!this.resolved && pos % 2 === 0) {
        this.resolved = true
        const [root, ...tones] = chords.C
        step.notes.push({
          instrument: 'bass',
          pitch: root,
          velocity: 0.25,
          gain: 0.09,
          duration: beat,
          player: null,
        })
        for (const pitch of [...tones, 72])
          step.notes.push({
            instrument: 'viola',
            pitch,
            velocity: 0.25,
            gain: pitch === 72 ? 0.09 : 0.045,
            duration: beat,
            player: null,
          })
        this.previous = 72
      }
      return step
    }
    if (pos === 0 && bar % 4 === 0) {
      this.progression =
        (bar % 16 >= 8 && energy > 0.38) || (bar % 16 === 4 && energy > 0.68)
          ? refrain
          : energy < 0.38
            ? quiet
            : verse
      const contour = blend('contour')
      this.theme = themes[contour < -0.25 ? 2 : contour > 0.25 ? 1 : 0]!
    }
    const chord = this.progression[bar % 8]!
    const [root, ...voicing] = chords[chord]
    function add(
      instrument: Timbre,
      pitch: number,
      gain: number,
      beats: number,
      player: number | null = null,
      velocity = player === null ? energy : voices[player]!.part.force,
    ) {
      // Thin the arrangement after a missed beat, then leave only the ringing notes.
      const pause = player === null ? elapsed : voices[player]!.elapsed
      if (pause > 0) {
        if (
          instrument === 'drums' ||
          instrument === 'guitar' ||
          instrument === 'guzheng' ||
          instrument === 'kalimba'
        )
          return
        if (pos % 4 !== 0 || pause > 0.38) return
        gain *= release(pause, 0.38)
      }
      if (
        player === null &&
        instrument !== 'viola' &&
        instrument !== 'bass' &&
        instruments.includes(instrument)
      )
        return
      step.notes.push({ instrument, pitch, gain, velocity, duration: beats * beat, player })
      return true
    }
    const melodic = active.filter((p) => p.instrument !== 'drums')
    const drummers = voices.filter((p) => p.instrument === 'drums')
    const lead = melodic[0]
    const melody = lead?.instrument ?? (instruments.includes('piano') ? 'viola' : 'piano')
    const reply = melodic[1]
    const line = lead?.part ?? active[0]!.part
    const level = 0.6 + energy * 0.55
    const leadGain =
      (lead ? 0.19 + line.force * 0.13 : 0.105 + line.force * 0.045) *
      (line.accent(tick) ? 1.14 : 1)
    const lift = this.progression === refrain
    const busy = energy > 0.58
    const phraseEnd = bar % 4 === 3
    if (pos === 0 || pos === 8) {
      add('bass', pos === 8 && busy ? root + 7 : root, 0.21 * level, pos === 0 ? 1.65 : 1.35)
      for (const pitch of voicing) add('viola', pitch, 0.079 * level, 2)
    }
    if (busy && pos === 14) add('bass', root + 12, 0.115, 0.44)
    // Leave space for a second melodic player to weave through the main line.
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
    const index = this.rhythm.indexOf(pos)
    if (index >= 0) {
      const offset = this.theme[bar % 2 ? this.theme.length - 1 - index : index]!
      const center = 5 + (lift ? 1 : 0) + Math.round(line.contour * 1.4) + (bar % 4 === 2 ? 1 : 0)
      const top = melody === 'kalimba' || melody === 'guzheng' ? 7 : 9
      const target = scale[clamp(center + offset, 1, top)]!
      const strong = pos === 0 || pos === 8 || phraseEnd
      const pitch = melodyPitch(chord, target, this.previous, strong)
      const length = ((this.rhythm[index + 1] ?? 16) - pos) / 4
      if (add(melody, pitch, leadGain, length * 0.94, lead?.player)) this.previous = pitch
    }
    const answer = reply?.part
    if (
      pos === 6 ||
      pos === 14 ||
      (pos === 2 && busy) ||
      (pos === 10 && answer && (answer.energy > 0.42 || answer.accent(tick)))
    ) {
      const order = answer && answer.contour < 0 ? [2, 1, 0, 1] : [0, 1, 2, 3]
      add(
        reply?.instrument ?? 'guitar',
        voicing[order[Math.floor(pos / 4)]!]!,
        answer ? (0.105 + answer.force * 0.1) * (answer.accent(tick) ? 1.25 : 1) : 0.095 * level,
        0.8,
        reply?.player,
      )
    }
    const kit = drummers[0]
    const cymbal = drummers[1] ?? kit
    const groove = kit?.part.energy ?? energy
    const drumGain = kit ? 0.27 + kit.part.force * 0.16 : 0.145 * level
    const fill = phraseEnd && groove > 0.45 && pos >= 14
    if (pos === 0 || pos === 8 || (groove > 0.6 && pos === 10))
      add('drums', drum.kick, drumGain, 1, kit?.player)
    if (pos === 4 || pos === 12) add('drums', drum.snare, drumGain * 0.88, 1, kit?.player)
    if (fill) add('drums', pos === 14 ? drum.tom : drum.floor, drumGain * 0.82, 1, kit?.player)

    const cymbalEnergy = cymbal?.part.energy ?? energy
    const cymbalGain = cymbal ? 0.09 + cymbal.part.force * 0.09 : 0.055 * level
    const crash = pos === 0 && (lift || (cymbal && cymbalEnergy > 0.6)) && bar % 4 === 0
    if (crash) {
      add('drums', drum.crash, cymbalGain, 2, cymbal?.player)
    } else if (!fill || cymbal !== kit) {
      const offbeat = pos % 4 === 2
      const extra = cymbal?.part.accent(tick) && pos % 2 === 1
      if (offbeat || (pos % 4 === 0 && (cymbal || energy > 0.56)) || extra) {
        const open = !lift && pos === 14 && cymbalEnergy > 0.55
        const piece = open ? drum.openHat : lift && !extra ? drum.ride : drum.hat
        const weight = extra ? 0.5 : offbeat ? 0.76 : 1
        add(
          'drums',
          piece,
          cymbalGain * weight,
          piece === drum.ride ? 3 : 0.5,
          cymbal?.player,
          cymbalEnergy * weight,
        )
      }
    }
    if (backing >= 0.95) step.section = lift ? '副歌' : this.progression === quiet ? '轻奏' : '主歌'
    return step
  }
}
