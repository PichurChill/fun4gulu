/** Five notes, one key: children supply every beat; no backing-track timer. */
export const PIANO_KEYS = [
  { note: 72, syllable: 'Do', face: '●', shape: '圆圆', color: '#ee806d', key: 'A' },
  { note: 74, syllable: 'Re', face: '◆', shape: '菱菱', color: '#e5b44e', key: 'S' },
  { note: 76, syllable: 'Mi', face: '▲', shape: '山山', color: '#76bda3', key: 'D' },
  { note: 79, syllable: 'Sol', face: '★', shape: '星星', color: '#73add8', key: 'F' },
  { note: 81, syllable: 'La', face: '♥', shape: '心心', color: '#bb93c8', key: 'G' },
] as const

// Shared C pentatonic melody over gentle, voice-led extended/suspended chords.
export const HARMONIES = [
  { name: '阳光', notes: [48, 55, 64, 69] }, // C6
  { name: '漫步', notes: [45, 55, 60, 64] }, // Am7
  { name: '花开', notes: [41, 57, 60, 67] }, // Fadd9
  { name: '回家', notes: [43, 55, 60, 62] }, // Gsus4(add9)
] as const

export const PHRASE_IDLE_MS = 2400
export const pianoMidi = (key: number) => PIANO_KEYS[key % 5]!.note - (key >= 5 ? 12 : 0)
export interface SupportNote {
  midi: number
  delay: number
  duration: number
  gain: number
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
const scaleClass = (midi: number) => midi % 12
const distance = (a: number, b: number) => {
  const diff = Math.abs(scaleClass(a) - scaleClass(b))
  return Math.min(diff, 12 - diff)
}
const HOLD_TONIC = HARMONIES[0]

/** A causal accompanist. Hit timestamps are never a lead-note gate, only a phrase clock. */
export class LiveComposer {
  beats = 0
  tempo: number | null = null
  private lastInput = -Infinity
  private lastCluster = -Infinity
  private lastPulse = -Infinity
  private gaps: number[] = []
  private recent: { time: number; midi: number }[] = []
  private period = 565
  private harmony: (typeof HARMONIES)[number] = HOLD_TONIC
  private counter = 62
  private phrase = 0

  reset() {
    this.beats = 0
    this.tempo = null
    this.lastInput = this.lastCluster = this.lastPulse = -Infinity
    this.gaps = []
    this.recent = []
    this.period = 565
    this.harmony = HOLD_TONIC
    this.counter = 62
    this.phrase = 0
  }

  hit(now: number, midi?: number, velocity = 0.65) {
    const gap = now - this.lastInput
    if (gap > PHRASE_IDLE_MS || gap < 0) this.reset()
    this.lastInput = now
    if (midi !== undefined) {
      this.recent = [
        ...this.recent.filter((note) => now - note.time < 1500),
        { time: now, midi },
      ].slice(-14)
    }
    const interval = now - this.lastCluster
    // Nearby attacks can make a chord or answer each other without inflating the perceived beat.
    if (interval >= 65) {
      if (interval <= 1500) this.gaps = [...this.gaps.slice(-4), interval]
      this.lastCluster = now
    }
    const sorted = [...this.gaps].sort((a, b) => a - b)
    const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 565
    const speed = median
    const pressure = clamp((235 - speed) / 175, 0, 1)
    if (sorted.length >= 2) {
      // Hear brisk taps as subdivisions, not as a new full chord every 75ms.
      let pulse = median
      while (pulse < 325) pulse *= 2
      while (pulse > 1120) pulse *= 0.5
      pulse = clamp(pulse, 325, 1080)
      this.period = this.tempo === null ? pulse : this.period * 0.72 + pulse * 0.28
      this.tempo = Math.round(60_000 / this.period)
    }
    if (now - this.lastPulse < Math.max(228, this.period * 0.69)) {
      return {
        newBeat: false,
        phase: ((this.beats - 1) % 4) + 1,
        harmony: this.harmony,
        support: [] as SupportNote[],
        pressure,
      }
    }
    this.lastPulse = now
    const phase = this.beats++ % 4
    const current = this.recent.filter((note) => now - note.time < 270).map(({ midi }) => midi)
    if (phase === 0) {
      this.harmony = HOLD_TONIC
      this.phrase++
    } else if (phase === 2) {
      // Keep the current tune in view: F against a nearby E is less gentle than Am.
      const color = [HARMONIES[1], HARMONIES[2]]
      const score = (chord: (typeof color)[number], i: number) =>
        this.recent.reduce(
          (sum, note) => {
            const rootDistance = distance(note.midi, chord.notes[0])
            const common = chord.notes.some((n) => distance(note.midi, n) === 0)
            return (
              sum + (rootDistance === 1 ? 3 : common ? -1.25 : 0) * (1 - (now - note.time) / 1600)
            )
          },
          i === this.phrase % 2 ? -1 : 0,
        )
      this.harmony = score(color[0]!, 0) <= score(color[1]!, 1) ? color[0]! : color[1]!
    } else if (phase === 3 && pressure < 0.66) {
      this.harmony = HARMONIES[3]
    }
    const period = this.period / 1000
    const weight = 0.8 + clamp(velocity, 0, 1) * 0.2
    const bass = this.harmony.notes[0]
    const support: SupportNote[] = []
    // Use a single low anchor at the start of a phrase and its harmonic turn, never a chord pile.
    if (phase === 0 || phase === 2)
      support.push({
        midi: bass,
        delay: 0.018,
        duration: clamp(period * 0.78, 0.22, 0.73),
        gain: (phase === 0 ? 0.062 : 0.048) * weight,
      })
    if (pressure < 0.66 || phase === 1 || phase === 3) {
      const target = this.counter + [2, 4, -2, -4][phase]!
      const tones: number[] = []
      for (let note = 55; note <= 70; note++) {
        if (
          this.harmony.notes.some((n) => distance(note, n) === 0) &&
          current.every((n) => distance(n, note) !== 1) &&
          Math.abs(note - this.counter) <= 7
        )
          tones.push(note)
      }
      const cost = (note: number) =>
        Math.abs(note - target) +
        Math.abs(note - this.counter) * 0.75 +
        (note === this.counter ? 2.4 : 0) +
        current.reduce((sum, n) => sum + (note === n ? 2.8 : Math.abs(note - n) === 2 ? 1.8 : 0), 0)
      const note = tones.sort((a, b) => cost(a) - cost(b))[0]
      if (note !== undefined) {
        this.counter = note
        support.push({
          midi: note,
          delay: clamp(period * (phase === 0 || phase === 2 ? 0.23 : 0.13), 0.034, 0.21),
          duration: clamp(period * (phase === 3 ? 0.72 : 0.55), 0.16, 0.72),
          gain: (phase === 3 ? 0.041 : 0.048) * weight * (1 - pressure * 0.3),
        })
      }
    }
    return { newBeat: true, phase: phase + 1, harmony: this.harmony, support, pressure }
  }
}
