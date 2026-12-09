// Original optical-ray Foley: two swept reeds beating against each other,
// a fluttering sideband and band-limited air. No sampled TV audio.
export interface RayVoice {
  release: () => void
}

function voice(
  ctx: BaseAudioContext,
  out: AudioNode,
  duration: number,
  level: number,
  attack: number,
  tail: number,
) {
  const t = ctx.currentTime
  const bus = ctx.createGain()
  bus.connect(out)
  const gain = bus.gain
  gain.setValueAtTime(0, t)
  gain.linearRampToValueAtTime(level, t + attack)
  gain.setValueAtTime(level, t + duration)
  gain.linearRampToValueAtTime(0, t + duration + tail)
  const sources: OscillatorNode[] = []
  const nodes: AudioNode[] = [bus]
  let released = false
  function osc(
    type: OscillatorType,
    hz: number,
    endHz: number,
    sweep: number,
    weight: number,
    target: AudioNode | AudioParam = bus,
  ) {
    const source = ctx.createOscillator(),
      mix = ctx.createGain()
    source.type = type
    source.frequency.setValueAtTime(hz, t)
    source.frequency.exponentialRampToValueAtTime(endHz, t + sweep)
    mix.gain.value = weight
    source.connect(mix)
    if ('setValueAtTime' in target) mix.connect(target)
    else mix.connect(target)
    sources.push(source)
    nodes.push(source, mix)
    source.start(t)
    source.stop(t + duration + tail + 0.005)
    return source
  }
  function band(hz: number, q: number) {
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = hz
    filter.Q.value = q
    filter.connect(bus)
    nodes.push(filter)
    return filter
  }
  // All sources have the same lifetime; disconnect the entire patch on its last render quantum.
  function finish(): RayVoice {
    sources[0]!.onended = () => nodes.forEach((n) => n.disconnect())
    return {
      release() {
        if (released) return
        released = true
        const now = ctx.currentTime
        if (now >= t + duration + tail) return
        const current =
          level *
          Math.min(
            1,
            Math.max(0, (now - t) / attack),
            Math.max(0, (t + duration + tail - now) / tail),
          )
        gain.cancelScheduledValues(now)
        gain.setValueAtTime(current, now)
        gain.linearRampToValueAtTime(0, now + 0.045)
        for (const source of sources) source.stop(now + 0.05)
      },
    }
  }
  return { osc, band, finish }
}

export function beamPrime(ctx: BaseAudioContext, out: AudioNode, superRay: boolean): RayVoice {
  const v = voice(ctx, out, 0.088, superRay ? 0.22 : 0.15, 0.014, 0.039)
  const carrier = v.osc('sine', 460, 1480, 0.105, 0.7)
  v.osc('sine', 72, 122, 0.08, 155, carrier.frequency)
  v.osc('triangle', 630, 2075, 0.11, 0.22)
  return v.finish()
}

export function beamStream(
  ctx: BaseAudioContext,
  out: AudioNode,
  superRay: boolean,
  tiga: boolean,
  remaining: number,
  resume: boolean,
): RayVoice {
  const duration = Math.max(0.04, Math.min(15, remaining))
  const v = voice(ctx, out, duration, superRay ? 0.40 : 0.32, resume ? 0.035 : 0.006, 0.095)
  const base = tiga ? 400 : 327
  const reed = v.band(tiga ? 1720 : 1320, 1.15)
  const a = v.osc('sawtooth', resume ? base : base * 2.8, base, 0.115, 0.8, reed)
  const b = v.osc('sawtooth', resume ? base + 12 : base * 2.23, base + 12, 0.085, 0.52, reed)
  v.osc('sine', 28, 24, 0.15, 62, a.frequency)
  v.osc('triangle', 67, 54, 0.17, 90, b.frequency)
  const whine = v.osc('sine', resume ? 1020 : 2600, tiga ? 1020 : 805, 0.1, 0.19)
  v.osc('sine', 143, 115, 0.12, 204, whine.frequency)
  const throat = v.osc('triangle', resume ? 129 : 185, 129, 0.1, superRay ? 0.36 : 0.19)
  v.osc('sine', 33, 32, 0.1, 29, throat.frequency)
  return v.finish()
}

export function beamImpact(ctx: BaseAudioContext, out: AudioNode, superRay: boolean): RayVoice {
  const v = voice(ctx, out, 0.024, superRay ? 0.31 : 0.25, 0.003, 0.102)
  const crack = v.osc('sawtooth', 1320, 235, 0.093, 0.69, v.band(1530, 0.72))
  v.osc('triangle', 720, 155, 0.086, 645, crack.frequency)
  v.osc('sine', 179, 67, 0.11, 0.62)
  return v.finish()
}

// Play the existing recorded signature only within the live cast, at its original pitch.
// A resumed cast seeks into the recording rather than repeating its launch.
export function beamSignature(
  ctx: BaseAudioContext,
  out: AudioNode,
  buffer: AudioBuffer,
  offset: number,
  remaining: number,
  superRay: boolean,
): RayVoice | null {
  const length = Math.min(buffer.duration - offset, remaining)
  if (length < 0.012) return null
  const start = ctx.currentTime
  const end = start + length
  const source = ctx.createBufferSource(),
    amp = ctx.createGain()
  const gain = amp.gain,
    peak = superRay ? 1.02 : 0.75
  const attack = Math.min(0.012, length * 0.2),
    fade = Math.min(0.085, length * 0.4)
  source.buffer = buffer
  gain.setValueAtTime(0, start)
  gain.linearRampToValueAtTime(peak, start + attack)
  gain.setValueAtTime(peak, end - fade)
  gain.linearRampToValueAtTime(0, end)
  source.connect(amp).connect(out)
  source.onended = () => {
    source.disconnect()
    amp.disconnect()
  }
  source.start(start, offset)
  source.stop(end)
  let released = false
  return {
    release() {
      const now = ctx.currentTime
      if (released || now >= end) return
      released = true
      const current =
        peak * Math.min(1, Math.max(0, (now - start) / attack), Math.max(0, (end - now) / fade))
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(current, now)
      gain.linearRampToValueAtTime(0, now + 0.035)
      source.stop(now + 0.038)
    },
  }
}
