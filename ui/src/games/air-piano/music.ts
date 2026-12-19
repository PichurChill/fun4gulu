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

export class PianoRhythm {
  beats = 0
  private last = -Infinity
  private intervals: number[] = []
  tempo: number | null = null
  hit(now: number) {
    const gap = now - this.last
    // Two fingers landing together are one musical beat, not two chord changes.
    if (gap < 140)
      return { newBeat: false, harmony: HARMONIES[Math.floor((this.beats - 1) / 4) % 4]! }
    if (gap > 2400) {
      this.beats = 0
      this.intervals = []
      this.tempo = null
    } else if (gap >= 240) {
      this.intervals.push(gap)
      this.intervals = this.intervals.slice(-5)
      const sorted = [...this.intervals].sort((a, b) => a - b)
      if (sorted.length >= 2)
        this.tempo = Math.round(60000 / sorted[Math.floor(sorted.length / 2)]!)
    }
    this.last = now
    this.beats++
    return { newBeat: true, harmony: HARMONIES[Math.floor((this.beats - 1) / 4) % 4]! }
  }
}
