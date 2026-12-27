// 用滑频短音区分起飞、命中和错过，不随渲染帧率改变时长。
export class Effects {
  private context?: AudioContext
  enabled = true
  unlock() {
    if (!this.enabled) return
    this.context ??= new AudioContext()
    void this.context.resume()
  }
  play(event: 'shot' | 'impact' | 'launch' | 'miss' | 'hit' | 'bonus' | 'finish') {
    const ctx = this.context
    if (!this.enabled || !ctx) return
    const [from, to, duration] = {
      shot: [900, 210, 0.09],
      impact: [175, 38, 0.24],
      launch: [215, 860, 0.43],
      miss: [320, 160, 0.18],
      hit: [620, 1320, 0.23],
      bonus: [720, 1990, 0.36],
      finish: [420, 1880, 0.7],
    }[event] as [number, number, number]
    const now = ctx.currentTime
    const oscillator = ctx.createOscillator(),
      gain = ctx.createGain()
    oscillator.frequency.setValueAtTime(from, now)
    oscillator.frequency.exponentialRampToValueAtTime(to, now + duration * 0.48)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(event === 'shot' ? 0.03 : 0.085, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    oscillator.connect(gain).connect(ctx.destination)
    oscillator.start()
    oscillator.stop(now + duration)
  }
  close() {
    void this.context?.close()
  }
}
