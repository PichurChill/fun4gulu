export interface Point {
  x: number
  y: number
}
interface Landmark extends Point {
  visibility?: number
}

// 镜像预览中，较靠右的手腕压低时向右滚转。
export function steer(points: Landmark[], aspect: number): Point | null {
  const l = points[11],
    r = points[12],
    a = points[15],
    b = points[16]
  if (!l || !r || !a || !b || [l, r, a, b].some((p) => (p.visibility ?? 1) < 0.5)) return null
  const width = Math.abs(l.x - r.x)
  if (!width || Math.abs(a.x - b.x) < width * 1.55) return null
  const span = width * aspect
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  return {
    x: clamp((Math.sign(b.x - a.x) * (a.y - b.y)) / span),
    y: clamp((a.y + b.y - l.y - r.y) / span),
  }
}
export const course = [
  [0, 0],
  [-0.78, 0],
  [0.76, 0],
  [0, -0.72],
  [0, 0.75],
  [-0.68, 0.62],
  [-0.68, -0.64],
  [0.72, -0.62],
  [0.74, 0.63],
  [0, 0],
  [-0.78, 0.32],
  [0.7, -0.59],
] as const
export const interval = 3
export function target(index: number, lane: number): Point {
  const [x, y] = course[index]!
  return { x: lane === 1 ? -x : x, y }
}

export const viewHeight = 20 * Math.tan(Math.PI / 9)
// 判分和投影共用同一套世界坐标，按机身中心是否穿过圆环内沿计算。
export function flightSpace(aspect: number, dual: boolean) {
  const width = viewHeight * aspect
  return {
    dx: Math.min(width * (dual ? 0.155 : 0.32), viewHeight * 0.42),
    dy: viewHeight * 0.239,
    radius: Math.min(1.13, width * (dual ? 0.103 : 0.2)),
  }
}
export function hit(player: Point, goal: Point, aspect: number, dual: boolean) {
  const { dx, dy, radius } = flightSpace(aspect, dual)
  return Math.hypot((player.x - goal.x) * dx, (player.y - goal.y) * dy) <= radius * 0.914
}
