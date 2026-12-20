import { LiveComposer, ATTACK_LEAD, LOOK_AHEAD, type Step, type Note } from './music'
import type { InstrumentId } from './extra-instruments'
import { loadRecordings, selectRecording } from './recordings'

/** The audio clock owns the transport. UI timers only refill the look-ahead window. */
export class CloudBand {
  private context?: AudioContext
  private master?: GainNode
  private parts: GainNode[] = []
  private samples?: Map<InstrumentId, AudioBuffer>
  private loading?: Promise<void>
  private takes: number[] = []

  private composer = new LiveComposer()
  private queued: Step[] = []
  private sources = new Map<
    AudioBufferSourceNode,
    {
      player: number
      end: number
      string?: { stroke: NonNullable<Note['strum']>; gain: GainNode }
    }
  >()
  private current?: Step

  constructor(private readonly base: string) {}

  prepare() {
    if (!this.loading) {
      this.loading = loadRecordings(this.base)
        .then((samples) => {
          this.samples = samples
        })
        .catch((error) => {
          this.loading = undefined
          throw error
        })
    }
    return this.loading
  }

  get running() {
    return !!this.samples && this.context?.state === 'running'
  }
  get playing() {
    return Number.isFinite(this.composer.next) || this.queued.length > 0 || !!this.current
  }

  async wake() {
    if (!this.context) {
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      this.context = ctx
      const master = (this.master = ctx.createGain())
      const channel = () => {
        const node = ctx.createGain()
        node.gain.setValueAtTime(0, ctx.currentTime)
        node.connect(master)
        return node
      }
      this.parts = [channel(), channel()]
      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -13
      compressor.knee.value = 10
      compressor.ratio.value = 5
      compressor.attack.value = 0.005
      compressor.release.value = 0.17
      master.connect(compressor).connect(ctx.destination)
    }
    const ctx = this.context
    await Promise.all([this.prepare(), ctx.state === 'suspended' ? ctx.resume() : undefined])
    if (ctx === this.context && ctx.state !== 'running') throw new Error('无法开启声音')
  }

  conduct(player: number, force: number, contour: number, pulse = true, bodyPeriod?: number) {
    if (!this.running) return
    this.composer.conduct(player, this.context!.currentTime, force, contour, pulse, bodyPeriod)
  }

  releasePlayer(player: number) {
    this.composer.releasePlayer(player)
    // Cancel both sounding notes and attacks already scheduled in the look-ahead window.
    for (const [source, voice] of this.sources) {
      if (voice.player === player) {
        source.stop()
        this.sources.delete(source)
      }
    }
    if (!Number.isFinite(this.composer.next)) {
      this.queued = []
      this.current = undefined
    } else {
      const withoutPlayer = (step: Step) => {
        const levels = step.levels.slice()
        levels[player] = 0
        return {
          ...step,
          levels,
          level: Math.max(...levels),
          notes: step.notes.filter((note) => note.player !== player),
        }
      }
      if (this.current) this.current = withoutPlayer(this.current)
      this.queued = this.queued.map(withoutPlayer)
    }
  }

  update(instruments: readonly InstrumentId[]) {
    const ctx = this.context
    if (!ctx || !this.running) return
    const now = ctx.currentTime
    // The strings extend beyond the grid onset. Leave that time free for
    // direction changes instead of committing the next whole stroke early.
    const horizon = instruments.includes('guitar') ? ATTACK_LEAD : LOOK_AHEAD
    while (this.composer.next <= now + horizon) {
      const step = this.composer.advance(instruments)
      // A stalled main thread must not stack expired steps on the next downbeat.
      if (step.at < now && step.level > 0) continue
      // The same envelope covers both new notes and already sounding strings.
      const at = Math.max(now, step.at)
      step.levels.forEach((level, player) =>
        this.parts[player]!.gain.linearRampToValueAtTime(level, at),
      )
      // A later gesture must not bring a muted cymbal or sustained string back to life.
      for (const [source, voice] of this.sources) {
        const level = step.levels[voice.player]
        if (level === 0 && voice.end > at) {
          source.stop(at)
          voice.end = at
        }
      }
      for (const note of step.notes)
        this.schedule(note, step.at + (note.strum?.delay ?? 0), instruments.length > 1)
      this.queued.push(step)
    }
    while (this.queued.length && this.queued[0]!.at <= now) this.current = this.queued.shift()
    if (this.current?.level === 0) this.current = undefined
    return this.current
  }

  private schedule(note: Note, at: number, duet: boolean) {
    const ctx = this.context!
    const { instrument, player } = note
    if (note.strum) {
      for (const [source, voice] of this.sources) {
        if (voice.player !== player || !voice.string || voice.end <= at) continue
        const { stroke, gain } = voice.string
        if (stroke.chord === note.strum.chord && stroke.string !== note.strum.string) continue
        // The pick stops this string before it vibrates again. Changing the
        // fretting hand releases the previous chord, including unswept bass strings.
        voice.end = Math.min(voice.end, at + 0.012)
        gain.gain.setValueAtTime(gain.gain.value, at)
        gain.gain.linearRampToValueAtTime(0, voice.end)
        source.stop(voice.end)
        voice.string = undefined
      }
    }
    const { offset, rate, length, release } = selectRecording(note, this.takes)
    const source = ctx.createBufferSource()
    source.buffer = this.samples!.get(instrument)!
    source.playbackRate.value = rate
    const gain = ctx.createGain()
    gain.gain.value = note.gain
    const end = at + length
    if (release) {
      gain.gain.setValueAtTime(note.gain, Math.max(at, end - release))
      gain.gain.linearRampToValueAtTime(0, end)
    }
    const pan = ctx.createStereoPanner()
    pan.pan.value = duet ? (player === 0 ? -0.36 : 0.36) : 0
    source.connect(gain).connect(pan).connect(this.parts[player]!)
    this.sources.set(source, { player, end, string: note.strum && { stroke: note.strum, gain } })
    source.onended = () => {
      this.sources.delete(source)
      source.disconnect()
      gain.disconnect()
      pan.disconnect()
    }
    source.start(at, offset)
    source.stop(end)
  }

  stop() {
    this.composer = new LiveComposer()
    this.queued = []
    this.current = undefined
    for (const source of this.sources.keys()) source.stop()
    this.sources.clear()
    this.takes = []
    this.parts = []
    this.master?.disconnect()
    this.master = undefined
    if (this.context) void this.context.close()
    this.context = undefined
  }
}
