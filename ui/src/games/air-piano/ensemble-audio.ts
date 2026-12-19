import { pianoMidi, type SupportNote } from './music'
import {
  extraMidi,
  isBowedInstrument,
  isExtraInstrument,
  makeExtraSample,
  type InstrumentId,
} from './extra-instruments'

export type { InstrumentId } from './extra-instruments'
type Voice = { source: AudioBufferSourceNode; gain: GainNode; support: boolean }

const MAX_VOICES = 32
const maxKey = (instrument: InstrumentId) =>
  instrument === 'piano' || instrument === 'guzheng' || instrument === 'kalimba'
    ? 9
    : instrument === 'drums'
      ? 5
      : 4
const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Finite, gesture-triggered instruments. No backing-track clock, microphone, or remote audio. */
export class CloudBand {
  private context?: AudioContext
  private master?: GainNode
  private compressor?: DynamicsCompressorNode
  private voices = new Set<Voice>()
  private samples = new Map<string, AudioBuffer>()
  private pendingSamples = new Map<string, { instrument: InstrumentId; note: number }>()
  private warmup = 0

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
    direction: 1 | -1 = 1,
    pressure = 0,
  ): void {
    const ctx = this.context
    if (
      !ctx ||
      ctx.state !== 'running' ||
      !Number.isInteger(key) ||
      key < 0 ||
      key > maxKey(instrument)
    )
      return
    if (!Number.isFinite(velocity) || velocity <= 0) return
    const strength = 0.35 + Math.min(1, velocity) * 0.65
    const at = ctx.currentTime
    const density = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0
    if (instrument === 'piano') {
      this.sound('piano', pianoMidi(key), at, 0.23 * strength, 0.99 - density * 0.43)
    } else if (instrument === 'guitar') {
      const notes = guitarVoicing(harmony, key)
      if (direction === -1) notes.reverse()
      notes.forEach((midi, i) => {
        // Downstrokes sweep bass-to-treble; quicker, lighter upstrokes start at the top.
        const spacing = (direction === 1 ? 0.019 : 0.012) * (1 - density * 0.53)
        const accent = i === 0 ? 1.12 : 1 - i * 0.045
        this.sound(
          'guitar',
          midi,
          at + i * spacing,
          0.1 * strength * accent * (direction === 1 ? 1 : 0.86) * (1 - density * i * 0.07),
          0.96 - density * 0.58,
        )
      })
    } else if (isExtraInstrument(instrument)) {
      const bowed = isBowedInstrument(instrument)
      const gain = bowed
        ? 0.16 * (direction === -1 ? 0.92 : 1)
        : instrument === 'guzheng'
          ? 0.22
          : 0.18
      this.sound(
        instrument,
        extraMidi(instrument, key),
        at,
        gain * strength,
        bowed ? 1.05 : 1.35 - density * 0.56,
      )
    } else {
      const gain = key === 2 ? 0.16 : key === 5 ? 0.19 : 0.28
      const tail = key === 5 ? 0.94 - density * 0.38 : 0.52 - density * 0.22
      this.sound('drums', key, at, gain * strength, tail)
    }
  }

  /** Prepare expensive plucked/bowed buffers only in spare browser time. No source is started. */
  prime(instrument: InstrumentId) {
    if (!this.context || !isExtraInstrument(instrument) || !globalThis.requestIdleCallback) return
    for (let key = 0; key <= maxKey(instrument); key++) {
      const note = extraMidi(instrument, key)
      const id = `${instrument}:${note}`
      if (!this.samples.has(id)) this.pendingSamples.set(id, { instrument, note })
    }
    this.scheduleWarmup()
  }

  private scheduleWarmup() {
    if (this.warmup || !this.pendingSamples.size) return
    const ctx = this.context!
    this.warmup = requestIdleCallback((deadline) => {
      this.warmup = 0
      if (this.context !== ctx) return
      if (deadline.timeRemaining() >= 15) {
        const [id, { instrument, note }] = this.pendingSamples.entries().next().value!
        this.pendingSamples.delete(id)
        if (!this.samples.has(id)) this.samples.set(id, makeSample(ctx, instrument, note))
      }
      this.scheduleWarmup()
    })
  }

  accompany(notes: readonly SupportNote[]) {
    const ctx = this.context
    if (!ctx || ctx.state !== 'running') return
    const at = ctx.currentTime
    for (const note of notes) {
      // Optional support is finite and quietly tucked behind the instrument attack.
      const support = [...this.voices].filter((voice) => voice.support)
      if (support.length >= 4) this.release(support[0]!)
      this.sound('piano', note.midi, at + note.delay, note.gain, note.duration, true)
    }
  }

  clearSupport() {
    for (const voice of this.voices) if (voice.support) this.release(voice)
  }

  private sound(
    instrument: InstrumentId,
    note: number,
    at: number,
    volume: number,
    duration: number,
    support = false,
  ) {
    const ctx = this.context!
    const id = `${instrument}:${note}`
    let buffer = this.samples.get(id)
    if (!buffer) {
      buffer = makeSample(ctx, instrument, note)
      this.samples.set(id, buffer)
      this.pendingSamples.delete(id)
    }
    while (this.voices.size >= MAX_VOICES) {
      const olderSupport = [...this.voices].find((voice) => voice.support)
      // Generated backing never steals a direct instrument voice.
      if (support && !olderSupport) return
      this.release(olderSupport ?? this.voices.values().next().value!)
    }
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    const end = at + Math.min(duration, buffer.duration)
    gain.gain.value = volume
    gain.gain.setValueAtTime(volume, Math.max(at, end - 0.052))
    gain.gain.linearRampToValueAtTime(0, end)
    source.connect(gain).connect(this.master!)
    const voice = { source, gain, support }
    this.voices.add(voice)
    source.onended = () => this.release(voice, false)
    source.start(at)
    source.stop(end)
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
    this.pendingSamples.clear()
    if (this.warmup) cancelIdleCallback(this.warmup)
    this.warmup = 0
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
  if (isExtraInstrument(instrument)) return makeExtraSample(ctx, instrument, note)
  const duration = instrument === 'drums' ? [0.42, 0.26, 0.12, 0.5, 0.32, 0.94][note]! : 1.05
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
    } else if (note === 5) {
      // Right-side crash: the broadband burst and slower, uneven modes ring much longer than the closed hi-hat.
      sample = highNoise * 0.42 * Math.exp(-t * 7.6)
      sample += smoothNoise * 0.16 * Math.exp(-t * 5.2)
      for (let mode = 0; mode < 6; mode++) {
        const cents = [1739, 2381, 3127, 4293, 5197, 6619][mode]!
        sample +=
          Math.sin(2 * Math.PI * cents * t + mode * 1.27) *
          0.037 *
          Math.exp(-t * (3.9 + mode * 0.5))
      }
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
