export class GardenMusic {
  private context?: AudioContext
  private timer = 0
  private beat = 0

  async start() {
    this.context ??= new AudioContext()
    const context = this.context
    await context.resume()
    if (this.context !== context || context.state !== 'running' || this.timer) return
    const melody = [72, 76, 79, 0, 81, 79, 76, 0, 74, 77, 81, 79, 76, 74, 72, 0]
    const play = () => {
      const note = melody[this.beat % melody.length]!
      if (note) this.tone(note, 0, 0.32, 0.043)
      if (this.beat % 4 === 0) this.tone(this.beat % 16 < 8 ? 48 : 53, 0, 0.55, 0.035)
      this.beat++
    }
    play()
    this.timer = window.setInterval(play, 360)
  }

  hit(value: number, finished: boolean) {
    const base = [72, 74, 76, 79, 81][(value - 1) % 5]!
    const notes = finished ? [72, 76, 79, 84] : [base, base + 7]
    notes.forEach((note, i) => this.tone(note, i * 0.085, 0.25, 0.085))
  }

  private tone(note: number, delay: number, duration: number, volume: number) {
    const ctx = this.context
    if (!ctx || ctx.state !== 'running') return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const at = ctx.currentTime + delay
    osc.type = 'sine'
    osc.frequency.value = 440 * 2 ** ((note - 69) / 12)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + duration)
  }

  stop() {
    clearInterval(this.timer)
    this.timer = 0
    const ctx = this.context
    this.context = undefined
    if (ctx) void ctx.close()
  }
}
