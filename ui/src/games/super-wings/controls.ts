import type { Point } from './flight'
export type Driver = 'camera' | 'stick' | 'tilt'
export type Command = Point & { fire: boolean; turbo: boolean; special: boolean }
export const neutral = (): Command => ({ x: 0, y: 0, fire: false, turbo: false, special: false })
const clamp = (v: number) => Math.min(1, Math.max(-1, v))
function response(v: number, dead: number) {
  const x = Math.max(0, (Math.abs(v) - dead) / (1 - dead))
  return Math.sign(v) * Math.min(1, x * (0.72 + 0.28 * x))
}
interface Landmark extends Point {
  z?: number
  visibility?: number
}

// 双臂负责俯仰，肩线负责收臂时的转向。以肩宽为尺度，避免远近影响动作。
export function gesture(points: Landmark[], aspect: number, last: Command): Command | null {
  const l = points[11],
    r = points[12],
    a = points[15],
    b = points[16]
  if (!l || !r || !a || !b || [l, r, a, b].some((p) => (p.visibility ?? 1) < 0.5)) return null
  const width = Math.abs(r.x - l.x)
  if (width === 0) return null
  const span = width * aspect,
    midY = (l.y + r.y) / 2,
    midX = (l.x + r.x) / 2
  const left = (a.y - midY) / span,
    right = (b.y - midY) / span
  const reach = Math.abs(a.x - b.x) / width
  const lean = clamp(((Math.sign(r.x - l.x) * (l.y - r.y)) / span) * 2.6)
  if (Math.max(left, right) < -1.08) return { ...last, fire: false, special: true, turbo: false }
  const folded =
    reach < (last.fire ? 1.45 : 1.18) &&
    Math.max(Math.abs(a.x - midX), Math.abs(b.x - midX)) < width * 0.92 &&
    Math.max(left, right) < (last.fire ? 1.1 : 0.9) &&
    Math.min(left, right) > -0.58
  if (folded) return { ...neutral(), x: response(lean, 0.065), y: last.y, fire: true }
  if (reach < 1.45 || Math.min(left, right) > 1.17) return null
  const back =
    a.z !== undefined &&
    b.z !== undefined &&
    l.z !== undefined &&
    r.z !== undefined &&
    Math.min(a.z - l.z, b.z - r.z) > width * 0.46
  return {
    x: response((0.72 * Math.sign(b.x - a.x) * (a.y - b.y)) / span + 0.28 * lean, 0.055),
    y: response(left + right, 0.09),
    fire: false,
    turbo: back,
    special: false,
  }
}

export interface Sample {
  axes: number[]
  buttons: boolean[]
  shake?: boolean
}
const dot = (a: number[], b: number[]) => a.reduce((n, x, i) => n + x * b[i]!, 0)
const minus = (a: number[], b: number[]) => a.map((x, i) => x - b[i]!)
const length = (a: number[]) => Math.sqrt(dot(a, a))
export function hidSample(
  data: DataView,
  left: boolean,
  gravity: number[],
  shake: boolean,
): Sample {
  const bits = data.getUint8(left ? 4 : 2)
  return { axes: gravity, buttons: [!!(bits & 64), !!(bits & 128), !!(bits & 15)], shake }
}

// 手柄可能被系统横置映射。用实际握姿测得的基向量做投影，不假设轴顺序。
export function calibration(tilt: boolean) {
  const steps = tilt
    ? ['竖握不动，按 L 或 R', '向右倾约 30°，按 L 或 R', '向前倾约 30°，按 L 或 R']
    : [
        '松开摇杆，按 L 或 R',
        '摇杆推到最右，按 L 或 R',
        '摇杆推到最前，按 L 或 R',
        '按 ZL 或 ZR 绑定加速',
        '按一个面键绑定大招',
      ]
  let step = 0,
    fire = -1,
    turbo = 1,
    special = 2,
    held = false,
    warning = ''
  let center: number[] = [],
    horizontal: number[] = [],
    forward: number[] = []
  function sample(s: Sample): Command | null {
    const button = s.buttons.findIndex(Boolean)
    if (step < steps.length) {
      if (button === -1) {
        held = false
        return null
      }
      if (held) return null
      held = true
      warning = ''
      if (step === 0) {
        if (tilt && button !== 0) return null
        if (s.axes.length < 2) {
          warning = '没有检测到方向轴'
          return null
        }
        center = s.axes.slice()
        fire = button
      } else if (step < 3) {
        if (button !== fire) {
          warning = '请按刚才的发射键'
          return null
        }
        const axis = minus(s.axes, center)
        if (length(axis) < (tilt ? 0.25 : 0.58)) {
          warning = '方向变化太小，请再试'
          return null
        }
        if (step === 1) horizontal = axis
        else {
          if (Math.abs(dot(axis, horizontal)) > 0.65 * length(axis) * length(horizontal)) {
            warning = '请向前推，不要左右偏移'
            return null
          }
          forward = axis
        }
      } else {
        if (button === fire || (step === 4 && button === turbo)) {
          warning = '请换一个按键'
          return null
        }
        if (step === 3) turbo = button
        else special = button
      }
      step++
      return null
    }
    if (held) {
      held = button !== -1
      return null
    }
    if (s.axes.length !== center.length) return null
    const d = minus(s.axes, center)
    const h = dot(horizontal, horizontal),
      v = dot(forward, forward),
      c = dot(horizontal, forward)
    const x = dot(d, horizontal),
      y = dot(d, forward),
      det = h * v - c * c
    return {
      x: response((x * v - y * c) / det, 0.1),
      y: response((y * h - x * c) / det, 0.1),
      fire: !!s.buttons[fire],
      turbo: !!s.buttons[turbo],
      special: !!s.buttons[special] || !!s.shake,
    }
  }
  return {
    sample,
    get hint() {
      return warning || steps[step] || '松开按键'
    },
    get ready() {
      return step === steps.length && !held
    },
  }
}
