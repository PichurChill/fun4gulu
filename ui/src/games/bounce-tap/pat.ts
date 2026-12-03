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

export class PalmPat {
  private samples: { time: number; scale: number }[] = []
  private peak = 0
  private target = ''

  update(time: number, scale: number, target: string) {
    const last = this.samples.at(-1)
    if (!Number.isFinite(scale) || scale <= 0) {
      this.reset()
      return false
    }
    if (last && time - last.time > 300) this.reset()
    if (target !== this.target) {
      this.samples = []
      this.target = target
    }
    this.samples = this.samples.filter(s => time - s.time <= 400)
    this.samples.push({ time, scale })
    if (this.peak) {
      this.peak = Math.max(scale, this.peak)
      if (last && Math.max(last.scale, scale) <= this.peak * 0.90) {
        this.peak = 0
        this.samples = [{ time, scale }]
      }
      return false
    }
    // 起点和终点各需连续两帧，单帧定位抖动不能构成前伸动作。
    if (!target || this.samples.length < 4) return false
    const end = Math.min(scale, this.samples.at(-2)!.scale)
    const starts = this.samples.slice(0, -3)
    if (starts.some((s, i) => end >= Math.max(s.scale, this.samples[i + 1]!.scale) * 1.16)) {
      this.peak = scale
      return true
    }
    return false
  }

  reset() {
    this.samples = []
    this.peak = 0
  }
}
