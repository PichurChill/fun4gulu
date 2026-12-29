export interface Point {
  x: number
  y: number
}
export interface Landmark extends Point {
  z?: number
  visibility?: number
}

// 以双肩的左右顺序为基准，手腕交叉时 reach 为负，镜像后符号不变。
export function armPose(points: Landmark[], aspect: number) {
  const l = points[11],
    r = points[12],
    a = points[15],
    b = points[16]
  if (!l || !r || !a || !b || [l, r, a, b].some((p) => (p.visibility ?? 1) < 0.5)) return null
  const width = Math.abs(l.x - r.x)
  if (!width) return null
  const span = width * aspect
  const midY = (l.y + r.y) / 2
  const left = (a.y - midY) / span,
    right = (b.y - midY) / span
  const reach = (a.x - b.x) / (l.x - r.x)
  // 收窄双臂时，用双腕都离开肩线判定升降，避免单手转向误判。
  const lift = Math.max(left, right) < -0.2 || Math.min(left, right) > 0.2
  const roll = Math.sign(r.x - l.x) * (left - right)
  return { l, r, a, b, width, span, left, right, reach, lift, roll }
}

export function steer(points: Landmark[], aspect: number, preparing = false): Point | null {
  const pose = armPose(points, aspect)
  if (!pose) return null
  const { reach, lift, roll, left, right } = pose
  if (reach < 1.55 && (preparing || !lift || reach < 0)) return null
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  return { x: clamp(roll), y: clamp(left + right) }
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

export const destinations = ['彩虹港', '红岩峡谷', '极光雪镇']
const itinerary = ['parcel', 'parcel', 'storm', 'parcel', 'storm', 'drop'] as const
export type Objective = 'star' | (typeof itinerary)[number]
export const objective = (index: number, express: boolean): Objective =>
  express ? itinerary[index % itinerary.length]! : 'star'
export const instructions = {
  parcel: '穿过金环，接住包裹',
  storm: '飞出红圈，躲开雷云',
  drop: '飞进蓝环，送达包裹',
  star: '对准星环，变绿就能得分',
}
export const manifest = () => ({ cargo: 0, delivered: 0, avoided: 0, lost: 0 })
export type Cargo = ReturnType<typeof manifest>

// 雷云占据上一个包裹所在的位置，接到包裹后必须主动转向。
export function destination(index: number, lane: number, progress: number, express: boolean) {
  if (!express) return target(index, lane, progress)
  if (objective(index, true) === 'storm') return target(index - 1, lane)
  return target(index, lane, progress)
}
export function delivery(state: Cargo, kind: Exclude<Objective, 'star'>, aligned: boolean) {
  switch (kind) {
    case 'parcel':
      if (!aligned) return { points: 0, message: '错过包裹' }
      state.cargo++
      return { points: 50, message: '接到包裹' }
    case 'storm':
      if (!aligned) {
        state.avoided++
        return { points: 75, message: '成功躲避' }
      }
      if (!state.cargo) return { points: 0, message: '撞上雷云' }
      state.cargo--
      state.lost++
      return { points: 0, message: '丢失 1 件' }
    case 'drop': {
      if (!state.cargo) return { points: 0, message: '没有包裹' }
      if (!aligned) return { points: 0, message: '未投递' }
      const count = state.cargo
      state.delivered += count
      state.cargo = 0
      return { points: count * 200, message: '送达 ' + count + ' 件' }
    }
  }
}
