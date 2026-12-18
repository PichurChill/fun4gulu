/** 按真实时间切分一帧内的命中停顿和正常时间。 */
export class ImpactClock {
  private stopLeft = 0
  private recoilAge = Infinity
  private strength = 0
  private direction = 0

  reset() {
    this.stopLeft = 0
    this.recoilAge = Infinity
  }

  hit(seconds: number, side?: 'left' | 'right') {
    const duration = Math.min(seconds, 0.085)
    // 同帧多处接触只取最强一次，避免连击叠加停顿。
    if (duration <= this.stopLeft) return
    this.stopLeft = duration
    this.strength = duration / 0.085
    this.direction = side === 'left' ? -1 : side === 'right' ? 1 : 0
    this.recoilAge = 0
  }

  advance(seconds: number) {
    const stopped = Math.min(this.stopLeft, seconds)
    this.stopLeft -= stopped
    this.recoilAge += seconds
    return seconds - stopped * 0.84
  }

  get lateralRecoil() {
    return this.direction * this.recoil * 0.22
  }

  /** 沿镜头轴短促回弹，每帧从原始镜位计算，结束时速度与位移都归零。 */
  get recoil() {
    const t = this.recoilAge / 0.19
    return t >= 1 ? 0 : this.strength * 6.75 * t * (1 - t) ** 2
  }
}
