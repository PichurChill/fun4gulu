type Point = { x: number; y: number }
const palmJoints = [0, 5, 9, 13, 17]

// 用掌骨在图像和世界坐标中的投影长度拟合比例。相同姿态下，比例与镜头距离成反比。
export function palmScale(image: Point[], world: Point[], width: number, height: number) {
  let pixelsSquared = 0
  let metresSquared = 0
  for (const [i, a] of palmJoints.entries()) {
    for (const b of palmJoints.slice(i + 1)) {
      pixelsSquared += ((image[a]!.x - image[b]!.x) * width) ** 2
        + ((image[a]!.y - image[b]!.y) * height) ** 2
      metresSquared += (world[a]!.x - world[b]!.x) ** 2 + (world[a]!.y - world[b]!.y) ** 2
    }
  }
  return Math.sqrt(pixelsSquared / metresSquared)
}

interface Sample {
  time: number
  scale: number
  // 图像归一化纵坐标，向下为正。
  y: number
}

export class PalmPat {
  private samples: Sample[] = []
  private stroke?: { direction: 'forward' | 'down'; peak: number }

  update(sample: Sample, overTarget: boolean) {
    const { time, scale, y } = sample
    const last = this.samples.at(-1)
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(y)) {
      this.reset()
      return false
    }
    if (last && time - last.time > 300) this.reset()
    this.samples = this.samples.filter(s => time - s.time <= 480)
    this.samples.push(sample)

    if (this.stroke) {
      const forward = this.stroke.direction === 'forward'
      const position = forward ? scale : y
      this.stroke.peak = Math.max(position, this.stroke.peak)
      const release = forward ? this.stroke.peak / 1.08 : this.stroke.peak - 0.045
      if (last && Math.max(position, forward ? last.scale : last.y) <= release) {
        this.stroke = undefined
        this.samples = [sample]
      }
      return false
    }
    // 全程记录起手，只有落点需要位于目标上。两端各取两帧排除单帧跳点。
    if (!overTarget || this.samples.length < 4) return false
    const endScale = Math.min(last!.scale, scale)
    const endY = Math.min(last!.y, y)
    for (let i = 1; i < this.samples.length - 2; i++) {
      const a = this.samples[i - 1]!
      const b = this.samples[i]!
      if (endScale >= Math.max(a.scale, b.scale) * 1.10) {
        this.stroke = { direction: 'forward', peak: scale }
        return true
      }
      const travel = endY - Math.max(a.y, b.y)
      // 下拍需有可见的中间行程，避免把重新定位时的坐标跳变当作挥拍。
      if (travel >= 0.075 && travel * 1000 / (time - a.time) >= 0.35 &&
          this.samples.slice(i + 1, -1).some(s => s.y > b.y + travel * 0.2 && s.y < endY - travel * 0.2)) {
        this.stroke = { direction: 'down', peak: y }
        return true
      }
    }
    return false
  }

  private reset() {
    this.samples = []
    this.stroke = undefined
  }
}
