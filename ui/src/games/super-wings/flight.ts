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

export const stages = ['晴空海湾', '珊瑚群岛', '落日航道']
export const course = [
  [0, 0],
  [-0.62, 0],
  [0.6, 0],
  [0.15, -0.64],
  [0, 0.6],
  [0, 0],
  [-0.62, 0.45],
  [-0.65, -0.58],
  [0.14, -0.74],
  [0.66, -0.24],
  [0.52, 0.56],
  [-0.4, 0.56],
  [-0.61, -0.28],
  [0.2, -0.62],
  [0.62, 0.14],
  [0.25, 0.68],
  [-0.5, 0.27],
  [0, 0],
] as const
export const route = (index: number) => Math.floor(index / 6)
export const duration = (index: number) => [3.2, 2.7, 2.35][route(index)]!

export function target(index: number, lane: number, progress = 1): Point {
  const [x, y] = course[index]!
  // 最后一段沿弧线漂移，在穿越前稳定，留出修正时间。
  const drift = route(index) === 2 ? Math.sin(Math.PI * Math.min(1, progress / 0.82)) : 0
  return {
    x: (lane === 1 ? -1 : 1) * (x + (index % 2 ? -0.23 : 0.23) * drift),
    y: y - 0.12 * drift,
  }
}

export const viewHeight = 20 * Math.tan(Math.PI / 9)
export function flightSpace(aspect: number, dual: boolean) {
  const width = viewHeight * aspect
  const radius = Math.min(1.13, width * (dual ? 0.103 : 0.2))
  return {
    dx: Math.min(width * (dual ? 0.155 : 0.32), viewHeight * 0.42),
    dy: Math.min(viewHeight * 0.239, radius * 1.9),
    radius,
  }
}

export function gatePosition(p: Point, aspect: number, lane: number, dual: boolean) {
  const { dx, dy } = flightSpace(aspect, dual)
  const center = dual ? (lane ? 1 : -1) * 0.244 * viewHeight * aspect : 0
  return { x: center + p.x * dx, y: -0.35 - p.y * dy }
}

// 用相机到判分平面的距离还原射线上的位置，避免靠近时环心漂移。
export const cameraZ = 10
export function gateProjection(p: Point, progress: number) {
  const z = -18 * (1 - progress)
  const k = 1 - z / cameraZ
  return { x: p.x * k, y: p.y * k, z }
}
export function offset(player: Point, goal: Point, aspect: number, dual: boolean) {
  const { dx, dy, radius } = flightSpace(aspect, dual)
  return Math.hypot((player.x - goal.x) * dx, (player.y - goal.y) * dy) / radius
}
export const inside = 0.914
export function hit(player: Point, goal: Point, aspect: number, dual: boolean) {
  return offset(player, goal, aspect, dual) <= inside
}
export const newRecord = () => ({ rings: 0, points: 0, combo: 0, best: 0, perfect: 0 })
export function award(
  record: ReturnType<typeof newRecord>,
  p: Point,
  goal: Point,
  aspect: number,
  dual: boolean,
) {
  if (!hit(p, goal, aspect, dual)) {
    record.combo = 0
    return 0
  }
  const perfect = offset(p, goal, aspect, dual) <= 0.36
  record.rings++
  record.combo++
  record.best = Math.max(record.best, record.combo)
  if (perfect) record.perfect++
  const points = 100 + (perfect ? 50 : 0) + (record.combo % 3 === 0 ? 50 : 0)
  record.points += points
  return points
}
