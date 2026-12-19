import { PIANO_KEYS } from './music'

export type InstrumentId = 'piano' | 'guitar' | 'drums'
type Voice = { source: AudioBufferSourceNode; gain: GainNode }

const MAX_VOICES = 32
const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Finite, gesture-triggered instruments. No backing-track clock, microphone, or remote audio. */
export class CloudBand {
  private context?: AudioContext
  private master?: GainNode
  private compressor?: DynamicsCompressorNode
  private voices = new Set<Voice>()
  private samples = new Map<string, AudioBuffer>()

  /** Call from a click, key, or touch handler, never from the tracking loop. */
  async wake(): Promise<void> {
    if (!this.context) {
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      const master = ctx.createGain()
      master.gain.value = 0.5
      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -15
      compressor.knee.value = 12
      compressor.ratio.value = 6
      compressor.attack.value = 0.004
      compressor.release.value = 0.12
      master.connect(compressor).connect(ctx.destination)
      this.context = ctx
      this.master = master
      this.compressor = compressor
    }
    const ctx = this.context
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume()
      } catch (error) {
        // A pending unlock may finish after pagehide/mute has closed this session.
        if (this.context === ctx) throw error
      }
    }
  }

  play(
    instrument: InstrumentId,
    key: number,
    velocity: number,
    harmony: readonly number[],
    accompany: boolean,
    direction: 1 | -1 = 1,
  ): void {
    const ctx = this.context
    if (
      !ctx ||
      ctx.state !== 'running' ||
      !Number.isInteger(key) ||
      key < 0 ||
      key > (instrument === 'piano' ? 9 : 4)
    )
      return
    if (!Number.isFinite(velocity) || velocity <= 0) return
    const strength = 0.35 + Math.min(1, velocity) * 0.65
    const at = ctx.currentTime
    if (instrument === 'piano') {
      this.sound('piano', PIANO_KEYS[key % 5]!.note - (key >= 5 ? 12 : 0), at, 0.23 * strength)
    } else if (instrument === 'guitar') {
      const notes = guitarVoicing(harmony, key)
      if (direction === -1) notes.reverse()
      notes.forEach((midi, i) => {
        // Downstrokes sweep bass-to-treble; quicker, lighter upstrokes start at the top.
        const spacing = direction === 1 ? 0.019 : 0.012
        const accent = i === 0 ? 1.12 : 1 - i * 0.045
        this.sound(
          'guitar',
          midi,
          at + i * spacing,
          0.1 * strength * accent * (direction === 1 ? 1 : 0.86),
        )
      })
    } else {
      this.sound('drums', key, at, (key === 2 ? 0.16 : 0.28) * strength)
    }
    if (accompany) {
      harmony.forEach((midi, i) => this.sound('piano', midi, at + i * 0.018, 0.038 * strength))
    }
  }

  private sound(instrument: InstrumentId, note: number, at: number, volume: number) {
    const ctx = this.context!
    const id = `${instrument}:${note}`
    let buffer = this.samples.get(id)
    if (!buffer) {
      buffer = makeSample(ctx, instrument, note)
      this.samples.set(id, buffer)
    }
    while (this.voices.size >= MAX_VOICES) this.release(this.voices.values().next().value!)
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    gain.gain.value = volume
    source.connect(gain).connect(this.master!)
    const voice = { source, gain }
    this.voices.add(voice)
    source.onended = () => this.release(voice, false)
    source.start(at)
    source.stop(at + buffer.duration)
  }

  private release(voice: Voice, stop = true) {
    if (!this.voices.delete(voice)) return
    voice.source.onended = null
    if (stop) voice.source.stop()
    voice.source.disconnect()
    voice.gain.disconnect()
  }

  stop(): void {
    const ctx = this.context
    this.context = undefined
    for (const voice of this.voices) this.release(voice)
    this.master?.disconnect()
    this.compressor?.disconnect()
    this.master = undefined
    this.compressor = undefined
    this.samples.clear()
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }
}

/** Five guitar positions, all using the shared chord's pitch classes (no independent chord cycle). */
function guitarVoicing(harmony: readonly number[], key: number): number[] {
  if (!harmony.length) return []
  const root = ((harmony[0]! % 12) + 12) % 12
  const intervals = [...new Set(harmony.map((note) => (((note - root) % 12) + 12) % 12))].sort(
    (a, b) => a - b,
  )
  // Preserve the supplied bass: C6 and Am7 share pitch classes, but not their root/voicing.
  const base = root + (root < 4 ? 48 : 36)
  const inversion = key % intervals.length
  const octave = Math.floor(key / intervals.length) * 12
  const notes = intervals.map((_, i) => {
    const index = (i + inversion) % intervals.length
    return base + intervals[index]! + octave + (index < inversion ? 12 : 0)
  })
  // Six strings without adding a note outside the incoming harmony.
  return [...notes, ...notes.slice(0, 6 - notes.length).map((note) => note + 12)]
}

function makeSample(ctx: AudioContext, instrument: InstrumentId, note: number): AudioBuffer {
  const duration = instrument === 'drums' ? [0.42, 0.26, 0.12, 0.5, 0.32][note]! : 1.05
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate)
  const data = buffer.getChannelData(0)
  // Repeatable excitation makes timbre regression tests deterministic, not an endless noise source.
  let seed = 9347 + note * 131
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
  let previousNoise = 0
  let smoothNoise = 0
  const hz = frequency(note)
  const delay = Math.max(2, Math.round(rate / hz - 0.5))
  const string = instrument === 'guitar' ? Float32Array.from({ length: delay }, noise) : null
  if (string) {
    const mean = string.reduce((sum, value) => sum + value, 0) / string.length
    for (let i = 0; i < string.length; i++) string[i] = string[i]! - mean
  }
  let phase = 0
  let peak = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    const random = noise()
    smoothNoise += (random - smoothNoise) * 0.24
    const highNoise = random - previousNoise
    previousNoise = random
    let sample = 0
    if (instrument === 'piano') {
      for (const [harmonic, weight] of [
        [1, 1],
        [2, 0.3],
        [3, 0.12],
        [4, 0.04],
      ] as const) {
        const partial = harmonic * Math.sqrt(1 + 0.00012 * harmonic ** 2)
        sample +=
          Math.sin(2 * Math.PI * hz * partial * t) * weight * Math.exp(-t * (4.6 + harmonic * 1.5))
      }
      sample += smoothNoise * 0.025 * Math.exp(-t * 160)
    } else if (instrument === 'guitar') {
      const index = i % string!.length
      sample = string![index]!
      string![index] = 0.997 * (sample + string![(index + 1) % string!.length]!) * 0.5
      sample *= Math.exp(-t * 3.8)
    } else if (note === 0 || note === 3) {
      const pitch = note === 0 ? 48 + 110 * Math.exp(-t * 34) : 105 + 55 * Math.exp(-t * 21)
      phase += (2 * Math.PI * pitch) / rate
      sample = Math.sin(phase) * Math.exp(-t * (note === 0 ? 12 : 10))
      sample += smoothNoise * (note === 0 ? 0.1 : 0.16) * Math.exp(-t * 100)
    } else if (note === 1) {
      sample = highNoise * 0.36 * Math.exp(-t * 23)
      sample +=
        (Math.sin(2 * Math.PI * 185 * t) + 0.5 * Math.sin(2 * Math.PI * 330 * t)) *
        0.25 *
        Math.exp(-t * 30)
    } else if (note === 2) {
      sample = highNoise * 0.35 * Math.exp(-t * 48)
      sample +=
        (Math.sin(2 * Math.PI * 4231 * t) + Math.sin(2 * Math.PI * 6173 * t)) *
        0.04 *
        Math.exp(-t * 55)
    } else {
      // Three close hand-clap transients, not the snare's tonal body.
      for (const onset of [0, 0.014, 0.029]) {
        if (t >= onset)
          sample +=
            (random - smoothNoise) * 0.3 * Math.exp(-(t - onset) * (onset === 0.029 ? 25 : 95))
      }
    }
    const attack = Math.min(1, t / (instrument === 'piano' ? 0.005 : 0.0015))
    const release = Math.min(1, (data.length - 1 - i) / (rate * 0.025))
    data[i] = sample * attack * release
    peak = Math.max(peak, Math.abs(data[i]!))
  }
  // Headroom is independent of the excitation and of instrument register.
  if (peak > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i]! * 0.82) / peak
  return buffer
}
