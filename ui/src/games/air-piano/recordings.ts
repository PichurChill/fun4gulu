import type { InstrumentId } from './extra-instruments.ts'
import { drum, type Note } from './music.ts'

// Each row is one local recording. Notes within a velocity layer run low to high.
// Fractional MIDI roots preserve the measured tuning of the recorded strings and tines.
const tones = {
  piano: { seconds: 2.5, roots: [54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84], ring: 1.05 },
  guitar: {
    seconds: 1.8,
    roots: [40, 41, 43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67],
    ring: 0,
  },
  kalimba: {
    seconds: 1.8,
    roots: [52.84, 59.65, 62.94, 64.4, 66.85, 67.85, 71.75, 73.16],
    ring: 0.46,
  },
  guzheng: {
    seconds: 1.8,
    roots: [55.06, 57.08, 60.07, 61.94, 64.91, 66.97, 71.96, 74.05],
    ring: 0.66,
  },
  violin: { seconds: 2, roots: [55, 57, 60, 64, 67, 69, 72, 76, 79, 81, 84], ring: 0.07 },
  erhu: { seconds: 2, roots: [61.82, 64.09, 67.01, 69.1, 72.13, 74.97, 78.03, 81.2], ring: 0.07 },
}

// Offsets in the kit recording, with alternate takes inside each dynamic layer.
const kit = {
  [drum.kick]: { offset: 0, seconds: 0.9, layers: 3, takes: 2 },
  [drum.snare]: { offset: 5.4, seconds: 0.8, layers: 3, takes: 2 },
  [drum.hat]: { offset: 10.2, seconds: 0.5, layers: 2, takes: 3 },
  [drum.tom]: { offset: 13.2, seconds: 1.5, layers: 1, takes: 2 },
  [drum.floor]: { offset: 16.2, seconds: 1.5, layers: 1, takes: 2 },
  [drum.crash]: { offset: 19.2, seconds: 3, layers: 1, takes: 2 },
  [drum.ride]: { offset: 25.2, seconds: 2.5, layers: 1, takes: 3 },
  [drum.openHat]: { offset: 32.7, seconds: 1, layers: 1, takes: 2 },
}

const layer = (velocity: number, count: number) => Math.min(count - 1, Math.floor(velocity * count))

export function selectRecording({ instrument, pitch, velocity, duration }: Note, takes: number[]) {
  if (instrument === 'drums') {
    const part = kit[pitch]!
    const take = takes[pitch] ?? 0
    takes[pitch] = (take + 1) % part.takes
    const slot = layer(velocity, part.layers) * part.takes + take
    const natural = part.seconds - 0.04
    const length =
      pitch === drum.openHat || pitch === drum.ride ? Math.min(duration, natural) : natural
    return {
      offset: part.offset + slot * part.seconds,
      rate: 1,
      length,
      release: pitch === drum.ride ? length / 2 : 0.045,
    }
  }
  const { roots, seconds, ring } = tones[instrument]
  const index = roots.reduce(
    (best, root, i) => (Math.abs(root - pitch) < Math.abs(roots[best]! - pitch) ? i : best),
    0,
  )
  const slot = index + (instrument === 'piano' ? layer(velocity, 3) * roots.length : 0)
  const rate = 2 ** ((pitch - roots[index]!) / 12)
  // Each guitar string has a recorded decay. Re-plucking damps it at the new attack.
  if (instrument === 'guitar')
    return { offset: slot * seconds, rate, length: (seconds - 0.04) / rate, release: 0 }
  const length = Math.min(duration + ring, (seconds - 0.04) / rate)
  return { offset: slot * seconds, rate, length, release: Math.min(length / 2, ring + 0.08) }
}

export async function loadRecordings(base: string) {
  const decoder = new OfflineAudioContext(1, 1, 44100)
  const names = [...Object.keys(tones), 'drums'] as InstrumentId[]
  const entries = await Promise.all(
    names.map(async (name) => {
      const response = await fetch(base + name + '.mp3')
      if (!response.ok) throw new Error('无法读取乐器录音 ' + name)
      const buffer = await decoder.decodeAudioData(await response.arrayBuffer())
      const seconds =
        name === 'drums'
          ? 34.7
          : tones[name].seconds * tones[name].roots.length * (name === 'piano' ? 3 : 1)
      if (buffer.duration < seconds - 0.04) throw new Error('乐器录音不完整 ' + name)
      return [name, buffer] as const
    }),
  )
  return new Map(entries)
}
