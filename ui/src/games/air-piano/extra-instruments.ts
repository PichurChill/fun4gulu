export type ExtraInstrumentId = 'guzheng' | 'erhu' | 'violin' | 'kalimba'
export type InstrumentId = 'piano' | 'guitar' | 'drums' | ExtraInstrumentId

const NOTES: Readonly<Record<ExtraInstrumentId, readonly number[]>> = {
  guzheng: [60, 62, 64, 67, 69, 48, 50, 52, 55, 57],
  kalimba: [67, 69, 72, 74, 76, 55, 57, 60, 62, 64],
  erhu: [60, 62, 64, 67, 69],
  violin: [67, 69, 72, 74, 76],
}

export const isExtraInstrument = (id: InstrumentId): id is ExtraInstrumentId => id in NOTES
export const isBowedInstrument = (id: InstrumentId): id is 'erhu' | 'violin' =>
  id === 'erhu' || id === 'violin'
export const extraMidi = (id: ExtraInstrumentId, key: number): number => NOTES[id][key]!

const TAU = Math.PI * 2
const smooth = (time: number, duration: number) => {
  const u = Math.min(1, Math.max(0, time / duration))
  return u * u * (3 - 2 * u)
}

/** Short, self-contained acoustic models: resonant strings, struck tines, and bowed strings. */
export function makeExtraSample(ctx: AudioContext, id: ExtraInstrumentId, midi: number) {
  const duration = { guzheng: 1.35, kalimba: 1.2, erhu: 1.05, violin: 1.05 }[id]
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate)
  const data = buffer.getChannelData(0)
  const hz = 440 * 2 ** ((midi - 69) / 12)
  const bowed = isBowedInstrument(id)
  const erhu = id === 'erhu'
  // The erhu's small resonator concentrates energy in a narrower midrange;
  // the violin's larger body supports more low-mid sound and a broad treble bridge response.
  const formant = (f: number, center: number, width: number) =>
    Math.exp(-0.5 * ((f - center) / width) ** 2)
  const modes = Array.from(
    { length: Math.min(id === 'guzheng' ? 13 : 23, Math.floor((rate * 0.47) / hz)) },
    (_, i) => {
      const n = i + 1
      const f = n * hz
      const body = erhu
        ? 0.24 + 2.3 * formant(f, 930, 280) + 0.73 * formant(f, 2150, 520)
        : 0.6 + 0.9 * formant(f, 470, 270) + 1.4 * formant(f, 2750, 640)
      return {
        n,
        bow: body / n ** (erhu ? 1.03 : 1.22),
        pluck: Math.sin(Math.PI * n * 0.21) / n ** 1.2,
        pluckDecay: Math.exp(-(4.25 + n * 1.58) / rate),
        partial: n * (1 + n * n * 0.0002),
      }
    },
  )
  let phase = 0
  let smoothNoise = 0
  let seed = 9361 + midi * 373
  let peak = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = seed / 2147483648 - 1
    smoothNoise += (noise - smoothNoise) * 0.22
    let sample = 0
    if (bowed) {
      const vibrato = smooth(t - 0.13, 0.19) * (erhu ? 0.007 : 0.0043)
      const approach = (erhu ? 0.022 : 0.006) * Math.exp(-t * 30)
      phase +=
        (TAU * hz * (1 - approach + vibrato * Math.sin(TAU * (erhu ? 5.05 : 5.7) * t))) / rate
      for (const { n, bow } of modes) sample += bow * Math.sin(phase * n)
      const swell = smooth(t, erhu ? 0.092 : 0.078)
      const bowPressure = 0.86 + Math.sin(TAU * 2.05 * t) * 0.075
      sample = sample * swell * bowPressure + (noise - smoothNoise) * 0.047 * Math.exp(-t * 19)
      sample *= smooth(duration - t, 0.23)
    } else if (id === 'guzheng') {
      const bend = 0.016 * (1 - Math.exp(-t * 58)) * Math.exp(-t * 7)
      phase += (TAU * hz * (1 + bend)) / rate
      for (const mode of modes) {
        sample += Math.sin(phase * mode.partial) * mode.pluck
        mode.pluck *= mode.pluckDecay
      }
      sample += (noise - smoothNoise) * 0.095 * Math.exp(-t * 52)
      sample *= smooth(t, 0.004) * smooth(duration - t, 0.065)
    } else {
      // A tuned metal tine has a strong fundamental and two brief, inharmonic modes.
      const p = TAU * hz * t
      sample = Math.sin(p) * Math.exp(-t * 4.4)
      sample += 0.45 * Math.sin(2.76 * p) * Math.exp(-t * 13)
      sample += 0.26 * Math.sin(5.4 * p) * Math.exp(-t * 29)
      sample += 0.05 * smoothNoise * Math.exp(-t * 98)
      sample *= smooth(t, 0.003) * smooth(duration - t, 0.065)
    }
    data[i] = sample
    peak = Math.max(peak, Math.abs(sample))
  }
  if (peak > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i]! * 0.82) / peak
  return buffer
}
