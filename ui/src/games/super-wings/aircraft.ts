import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type Pilot = 'jett' | 'dizzy'
type Section = [number, number, number, number]
type V = T.Vector3
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const { sin, cos, PI, abs, pow } = Math
const mix = T.MathUtils.lerp
const white = 0xfffcfa,
  ink = 0x101b30,
  steel = 0x637088

// 水平截面依次记录高度、半宽、前缘和后缘。肩线、额头和机鼻分别控制。
const jett: Section[] = [
  [-1, 0, 0.24, 0.24],
  [-0.97, 0.29, 0.64, -0.24],
  [-0.88, 0.53, 0.99, -0.59],
  [-0.72, 0.75, 1.26, -0.89],
  [-0.5, 0.91, 1.445, -1.08],
  [-0.27, 0.994, 1.51, -1.21],
  [-0.1, 1, 1.49, -1.24],
  [0.08, 0.967, 1.405, -1.22],
  [0.25, 0.89, 1.21, -1.18],
  [0.48, 0.815, 1.032, -1.12],
  [0.67, 0.734, 0.85, -1.055],
  [0.82, 0.594, 0.624, -0.928],
  [0.926, 0.39, 0.405, -0.71],
  [0.98, 0.216, 0.175, -0.488],
  [1, 0, -0.14, -0.14],
]
const dizzy: Section[] = [
  [-0.99, 0, 0.16, 0.16],
  [-0.975, 0.34, 0.77, -0.48],
  [-0.91, 0.646, 1.106, -0.896],
  [-0.78, 0.824, 1.303, -1.13],
  [-0.57, 0.918, 1.403, -1.241],
  [-0.36, 0.937, 1.41, -1.27],
  [-0.15, 0.923, 1.351, -1.26],
  [0.08, 0.892, 1.256, -1.239],
  [0.34, 0.841, 1.116, -1.198],
  [0.57, 0.775, 0.959, -1.123],
  [0.704, 0.702, 0.817, -1.018],
  [0.772, 0.59, 0.64, -0.876],
  [0.82, 0.394, 0.423, -0.63],
  [0.846, 0, -0.104, -0.104],
]

function hull(profile: Section[], heli: boolean) {
  const exponent = heli ? 3.35 : 2.18
  // 截面之间三次插值，避免机鼻出现分段折线。
  function sample(y: number) {
    const i = Math.max(
      1,
      profile.findIndex((row) => row[0] >= y),
    )
    const a = profile[i - 1]!,
      b = profile[i]!,
      prev = profile[Math.max(i - 2, 0)]!,
      next = profile[Math.min(i + 1, profile.length - 1)]!
    const h = b[0] - a[0],
      t = (y - a[0]) / h
    function at(k: 1 | 2 | 3) {
      const m = (b[k] - prev[k]) / (b[0] - prev[0])
      const n = (next[k] - a[k]) / (next[0] - a[0])
      return mix(a[k], b[k], t * t * (3 - 2 * t)) + h * t * (1 - t) * ((1 - t) * m - t * n)
    }
    const front = at(2),
      rear = at(3)
    return { width: at(1), depth: (front - rear) / 2, z: (front + rear) / 2 }
  }
  function skin(angle: number, y: number, lift = 0) {
    const p = sample(y),
      x = sin(angle),
      z = cos(angle)
    const f = pow(pow(abs(x), exponent) + pow(abs(z), exponent), -1 / exponent)
    return v(x * (p.width + lift) * f, y, p.z + z * (p.depth + lift) * f)
  }
  function front(x: number, y: number, lift = 0) {
    const p = sample(y)
    const f = pow(Math.max(0, 1 - pow(abs(x / p.width), exponent)), 1 / exponent)
    return v(x, y, p.z + p.depth * f + lift)
  }
  function side(s: number, z: number, y: number, lift = 0) {
    const p = sample(y)
    const f = pow(Math.max(0, 1 - pow(abs((z - p.z) / p.depth), exponent)), 1 / exponent)
    return v(s * (p.width * f + lift), y, z)
  }
  return { skin, front, side }
}

// 曲面网格按外轮廓与机身贴合，窗框、舱盖和徽标都使用独立几何。
function grid(n: number, m: number, point: (u: number, t: number) => V, reverse = false) {
  const g = new T.BufferGeometry(),
    xyz: number[] = [],
    faces: number[] = [],
    ids: number[] = []
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      const p = point(i / n, j / m)
      // 合并闭合曲面的首尾及极点，避免退化三角面和接缝上的黑线。
      const k = ids.length
      const same = (index: number) => {
        const start = ids[index]! * 3
        return (
          abs(xyz[start]! - p.x) + abs(xyz[start + 1]! - p.y) + abs(xyz[start + 2]! - p.z) < 1e-7
        )
      }
      if (i > 0 && same(k - 1)) ids.push(ids[k - 1]!)
      else if (j > 0 && same(k - n - 1)) ids.push(ids[k - n - 1]!)
      else if (i === n && same(k - n)) ids.push(ids[k - n]!)
      else {
        ids.push(xyz.length / 3)
        xyz.push(p.x, p.y, p.z)
      }
    }
  function triangle(a: number, b: number, c: number) {
    if (a !== b && a !== c && b !== c) faces.push(a, reverse ? c : b, reverse ? b : c)
  }
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i,
        b = a + n + 1
      triangle(ids[a]!, ids[a + 1]!, ids[b]!)
      triangle(ids[b]!, ids[a + 1]!, ids[b + 1]!)
    }
  g.setIndex(faces)
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.computeVertexNormals()
  return g
}

export function aircraft(id: Pilot) {
  const heli = id === 'dizzy',
    profile = heli ? dizzy : jett
  const { skin, front, side } = hull(profile, heli)
  const body = heli ? 0xfa63bb : 0xf52911,
    trim = heli ? 0xcf197b : 0xab180f
  const root = new T.Group(),
    rotor = new T.Group(),
    tail = new T.Group()
  root.name = heli ? '小爱' : '乐迪'
  rotor.name = '主旋翼'
  tail.name = '尾桨'
  const materials = new Map<number, T.MeshStandardMaterial>()
  function add(name: string, geo: T.BufferGeometry, color: number, p = v(0, 0, 0), parent = root) {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: color === body ? 0.235 : 0.34,
          metalness: color === steel ? 0.46 : 0.03,
          side: T.DoubleSide,
        }),
      )
    const mesh = new T.Mesh(geo, materials.get(color))
    mesh.name = name
    mesh.position.copy(p)
    parent.add(mesh)
    return mesh
  }
  const sphere = new T.SphereGeometry(1, 40, 24)
  function oval(name: string, color: number, p: V, a: number, b: number, c: number, parent = root) {
    const m = add(name, sphere, color, p, parent)
    m.scale.set(a, b, c)
    return m
  }
  function box(
    name: string,
    color: number,
    p: V,
    a: number,
    b: number,
    c: number,
    r: number,
    parent = root,
  ) {
    return add(name, new RoundedBoxGeometry(a, b, c, 4, r), color, p, parent)
  }
  function axis(name: string, color: number, p: V, a: number, b: number, h: number, parent = root) {
    return add(name, new T.CylinderGeometry(a, b, h, 48), color, p, parent)
  }
  function line(name: string, color: number, points: V[], radius: number, parent = root) {
    return add(
      name,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points),
        Math.max(16, points.length * 2),
        radius,
        10,
      ),
      color,
      v(0, 0, 0),
      parent,
    )
  }
  const seq = (n: number, fn: (t: number) => V) =>
    Array.from({ length: n + 1 }, (_, i) => fn(i / n))
  const seam = (angle: number) =>
    heli ? -0.235 + 0.155 * Math.exp(-pow(abs(angle) / 0.78, 4)) : -0.267 + 0.032 * cos(angle)
  const bottom = profile[0]![0],
    top = profile[profile.length - 1]![0]
  for (const upper of [true, false]) {
    add(
      upper ? '彩色机身' : '白色机腹',
      grid(160, upper ? 80 : 55, (u, t) => {
        const a = (u - 0.5) * 2 * PI
        const y = upper
          ? mix(seam(a), top, sin((t * PI) / 2))
          : mix(bottom, seam(a), 1 - cos((t * PI) / 2))
        return skin(a, y)
      }),
      upper ? body : white,
    )
  }
  line(
    '分色接缝',
    heli ? 0xd95198 : 0xc72c1a,
    seq(160, (u) => {
      const a = (u - 0.5) * 2 * PI
      return skin(a, seam(a), 0.001)
    }),
    0.004,
  )
  // 风挡为拱形上缘和圆角下缘，分层嵌入机头。
  const w = heli ? 0.632 : 0.641
  function windowEdge(u: number) {
    const a = abs(u)
    const base = heli ? 0.041 - 0.038 * a * a : 0.239 - 0.061 * a * a
    const roof = heli ? 0.587 - 0.051 * a * a : 0.781 - 0.049 * a * a
    const f = pow(Math.max(0, 1 - pow(a, heli ? 6 : 2.24)), heli ? 0.24 : 0.55)
    const lower = base + (heli ? 0.16 : 0.105) * (1 - pow(Math.max(0, 1 - pow(a, 8)), 0.31))
    const upper = mix(base + (heli ? 0.16 : 0.105), roof, f)
    return { lower, upper }
  }
  function glass(scale: number, lift: number, color: number, name: string) {
    add(
      name,
      grid(96, 24, (u, t) => {
        const k = sin((u - 0.5) * PI),
          { lower, upper } = windowEdge(k)
        return front(w * k * scale, mix(heli ? 0.286 : 0.44, mix(lower, upper, t), scale), lift)
      }),
      color,
    )
  }
  glass(1.045, 0.007, heli ? 0xc22477 : 0x8a2a26, '窗框外沿')
  glass(1.027, 0.014, heli ? 0xec288c : 0xc5d6ea, '驾驶舱窗框')
  glass(0.954, 0.022, heli ? 0x8f255e : 0x527497, '玻璃嵌条')
  glass(0.927, 0.029, 0xf7fdff, '眼窗')
  add(
    '遮阳眉',
    grid(88, 12, (u, t) => {
      const k = sin((u - 0.5) * PI),
        { lower, upper } = windowEdge(k)
      const mid = mix(lower, upper, (heli ? 0.57 : 0.59) + 0.17 * sin(PI * abs(k)))
      return front(k * w * 0.927, mix(heli ? 0.286 : 0.44, mix(mid, upper, t), 0.927), 0.035)
    }),
    heli ? 0xffbedf : 0x28b8f5,
  )
  // 贴合曲率的虹膜和瞳孔，眼睛在侧视角也不脱离风挡。
  for (const s of [-1, 1]) {
    const x = s * (heli ? 0.208 : 0.22),
      y = heli ? 0.219 : 0.389
    const radius = heli ? 0.124 : 0.119
    function disc(name: string, col: number, r: number, z: number) {
      add(
        name,
        grid(
          48,
          6,
          (u, t) =>
            front(
              x + r * t * cos(2 * PI * u),
              y + r * t * sin(2 * PI * u),
              z + 0.007 * (1 - t * t),
            ),
          true,
        ),
        col,
      )
    }
    disc('虹膜外圈', heli ? 0x541440 : 0x133555, radius, 0.041)
    disc('虹膜', heli ? 0x8a126e : 0x006696, radius * 0.91, 0.046)
    disc('瞳孔', 0x040914, radius * 0.702, 0.053)
    oval('眼神光', 0xffffff, front(x + 0.048, y + 0.051, 0.065), 0.015, 0.015, 0.009)
    if (heli)
      line(
        '睫毛',
        0x48102f,
        [front(x + s * 0.062, y + 0.091, 0.046), front(x + s * 0.099, y + 0.147, 0.05)],
        0.011,
      )
  }
  if (heli) {
    for (const s of [-1, 1])
      oval('眉心花瓣', 0xe7248d, front(s * 0.058, 0.497, 0.045), 0.075, 0.062, 0.026).rotation.z =
        s * 0.48
    box('鼻灯', 0xb42060, front(0, -0.131, 0.012), 0.166, 0.073, 0.052, 0.025).rotation.x = -0.37
    box('鼻灯透镜', 0xf6488a, front(0, -0.139, 0.036), 0.131, 0.044, 0.025, 0.012).rotation.x =
      -0.37
  } else {
    oval('鼻锥底座', 0x0b304b, front(0, -0.119, 0.006), 0.075, 0.075, 0.041)
    axis('鼻锥', 0x10293d, front(0, -0.119, 0.067), 0.029, 0.064, 0.094).rotation.x = PI / 2
    oval('鼻锥圆头', 0x10293d, front(0, -0.119, 0.111), 0.03, 0.03, 0.02)
  }
  function mouth(name: string, col: number, w: number, base: number, h: number, lift: number) {
    add(
      name,
      grid(60, 10, (u, t) => {
        const k = 2 * u - 1,
          f = 1 - k * k
        return front(k * w, base - f * ((heli ? 0.043 : 0.08) + h * (1 - t)), lift)
      }),
      col,
    )
  }
  mouth(
    '笑口轮廓',
    0x371524,
    heli ? 0.261 : 0.379,
    heli ? -0.44 : -0.462,
    heli ? 0.136 : 0.095,
    0.009,
  )
  mouth('口腔', 0x68162c, heli ? 0.235 : 0.344, heli ? -0.459 : -0.481, heli ? 0.098 : 0.062, 0.014)
  mouth('下齿', 0xfff9ee, heli ? 0.148 : 0.24, heli ? -0.523 : -0.537, heli ? 0.049 : 0.022, 0.021)
  // 薄翼以一系列椭圆翼型放样，左右翼保持相同的外法线方向。
  function wing(
    name: string,
    s: number,
    x: number,
    y: number,
    z: number,
    length: number,
    chord: number,
    sweep: number,
    thick: number,
    parent = root,
    color = body,
  ) {
    const m = add(
      name,
      grid(
        48,
        32,
        (u, t) => {
          const a = 2 * PI * u,
            r = (1 - 0.56 * t) * Math.sqrt(1 - T.MathUtils.clamp((t - 0.93) / 0.07, 0, 1) ** 2)
          return v(s * (x + t * length), y + thick * r * sin(a), z - sweep * t + chord * r * cos(a))
        },
        s > 0,
      ),
      color,
      v(0, 0, 0),
      parent,
    )
    return m
  }
  // 徽章和收纳舱沿侧面延伸，避免伸出机腹的外挂发动机。
  for (const s of [-1, 1]) {
    const name = s > 0 ? '右' : '左'
    const panel = (u: number, t: number, lift: number) => {
      const k = 2 * u - 1
      const radius = pow(Math.max(0, 1 - k ** 6), 0.25)
      const y = heli ? -0.103 + k * 0.405 : -0.134 + k * 0.357
      const z = (heli ? -0.052 : 0.21) + (0.5 - t) * radius * (heli ? 0.88 : 0.72) - k * 0.05
      return side(s, z, y, lift + 0.028 * radius * sin(t * PI))
    }
    add(
      name + '收纳舱',
      grid(44, 44, (u, t) => panel(u, t, 0.012), s > 0),
      body,
    )
    const loop = [...seq(40, (u) => panel(u, 0, 0.007)), ...seq(40, (u) => panel(1 - u, 1, 0.007))]
    line(name + '舱门缝', trim, loop, 0.008)
    if (heli) {
      for (const [size, col, lift] of [
        [0.21, white, 0.046],
        [0.18, 0xf02688, 0.052],
      ] as const) {
        add(
          '爱心徽记',
          grid(
            64,
            8,
            (u, t) => {
              const a = u * PI * 2
              const z = -0.04 + t * size * sin(a) ** 3
              const y =
                -0.085 +
                (t * size * (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a))) / 16
              return side(s, z, y, lift)
            },
            s > 0,
          ),
          col,
        )
      }
      for (const dir of [-1, 1])
        for (let j = 0; j < 2; j++) {
          const z = -0.04 + dir * (0.246 - j * 0.014),
            y = -0.077 - j * 0.051
          line(
            '心翼',
            white,
            [side(s, z, y, 0.044), side(s, z + dir * (0.078 - j * 0.023), y + 0.02, 0.039)],
            0.015,
          )
        }
      for (let i = 0; i < 3; i++)
        line(
          '后通风口',
          trim,
          [side(s, -0.64, 0.43 + i * 0.073, 0.008), side(s, -0.806, 0.43 + i * 0.073, 0.008)],
          0.018,
        )
      add(
        name + '梯形风口',
        grid(
          16,
          8,
          (u, t) => skin(s * (0.78 + u * (0.115 + 0.164 * t)), 0.1 + 0.356 * t, 0.014),
          s < 0,
        ),
        trim,
      )
      for (let j = 0; j < 5; j++)
        line(
          '散热栅',
          0xffabd7,
          seq(8, (u) => skin(s * (0.81 + (0.074 + 0.028 * j) * u), 0.147 + j * 0.065, 0.018)),
          0.018,
        )
    } else {
      for (let j = 0; j < 3; j++) {
        const y = -0.03 - j * 0.114,
          z = 0.24 - j * 0.055
        add(
          '翼章',
          grid(
            12,
            7,
            (u, t) => side(s, z + (0.5 - u) * (0.31 - j * 0.057) + t * 0.027, y + t * 0.089, 0.046),
            s < 0,
          ),
          white,
        )
      }
      const a = 0.805 * s
      // 凹槽与条纹灯罩沿机头法线渐变，避免正面看见突出机身的球形灯座。
      add(
        '航灯凹槽',
        grid(
          48,
          10,
          (u, t) =>
            skin(
              a + 0.104 * t * cos(u * PI * 2),
              0.041 + 0.078 * t * sin(u * PI * 2),
              0.003 + 0.009 * t * t,
            ),
          true,
        ),
        0x89180e,
      )
      add(
        '琥珀灯罩',
        grid(
          48,
          12,
          (u, t) =>
            skin(
              a + s * 0.018 + 0.065 * t * cos(u * PI * 2),
              0.041 + 0.061 * t * sin(u * PI * 2),
              0.012 + 0.021 * (1 - t * t),
            ),
          true,
        ),
        0xff8c04,
      )
      for (let j = -2; j <= 2; j++) {
        const x = j * 0.32
        line(
          '透镜棱线',
          0xffbe38,
          seq(10, (t) => {
            const y = Math.sqrt(1 - x * x) * (t * 2 - 1)
            return skin(
              a + s * 0.018 + x * 0.065,
              0.041 + y * 0.061,
              0.013 + 0.021 * (1 - x * x - y * y),
            )
          }),
          0.003,
        )
      }
      for (let j = 0; j < 4; j++) {
        const y = 0.303 + 0.077 * j
        add(
          name + '三角通风孔',
          grid(8, 5, (u, t) => skin(s * (0.981 + 0.136 * u * t), y + 0.066 * t, 0.009), s < 0),
          0x571d1b,
        )
      }
    }
    const shoulder = heli ? 1.2 : 1.35
    line(
      name + '机身分件线',
      heli ? 0xe3459a : 0xd32310,
      seq(36, (t) => skin(s * shoulder, mix(heli ? 0.296 : 0.244, heli ? 0.733 : 0.812, t), 0.003)),
      0.004,
    )
  }
  if (heli) {
    root.add(rotor, tail)
    rotor.position.set(0, 1.417, -0.123)
    box('旋翼整流罩', body, v(0, 0.836, -0.143), 0.827, 0.454, 1.36, 0.207)
    axis('主轴底座', trim, v(0, 1.054, -0.123), 0.19, 0.223, 0.061)
    axis('主轴', white, v(0, 1.234, -0.123), 0.044, 0.052, 0.34)
    axis('旋翼毂', trim, v(0, 0, 0), 0.237, 0.237, 0.085, rotor)
    oval('旋翼顶盖', body, v(0, 0.038, 0), 0.236, 0.066, 0.236, rotor)
    for (let i = 0; i < 4; i++) {
      const blade = new T.Group()
      blade.name = '主桨叶' + (i + 1)
      blade.rotation.y = (i * PI) / 2
      rotor.add(blade)
      box('桨叶根部', trim, v(0.249, 0, 0), 0.167, 0.052, 0.145, 0.021, blade)
      box('桨叶', white, v(0.945, 0, 0), 1.49, 0.039, 0.139, 0.019, blade)
      box('桨叶锁扣', 0xbebbd4, v(0.664, 0, 0), 0.042, 0.047, 0.142, 0.019, blade)
      box('粉色桨尖', 0xe72592, v(1.827, 0, 0), 0.44, 0.046, 0.144, 0.022, blade)
    }
    axis('尾梁', body, v(0, 0.369, -1.688), 0.318, 0.135, 1.48).rotation.x = PI / 2 + 0.13
    tail.position.set(0.198, 0.484, -2.385)
    axis('尾轴', trim, v(0, 0.484, -2.385), 0.072, 0.072, 0.43).rotation.z = PI / 2
    oval('尾桨毂', white, v(0, 0, 0), 0.062, 0.1, 0.1, tail)
    for (const s of [-1, 1]) {
      box('尾桨叶', body, v(0, s * 0.257, 0), 0.042, 0.464, 0.123, 0.02, tail)
      box('尾桨尖', white, v(0, s * 0.451, 0), 0.047, 0.094, 0.124, 0.02, tail)
      wing('尾翼', s, 0.042, 0.471, -1.755, 0.831, 0.149, 0.13, 0.042)
      box('端板', body, v(0.851 * s, 0.468, -1.859), 0.044, 0.555, 0.16, 0.022).rotation.x = -0.205
      box('尾翼端标', white, v(0.851 * s, 0.204, -1.803), 0.048, 0.088, 0.165, 0.021).rotation.x =
        -0.205
      const x = s * 0.526
      oval('顶部引擎舱', body, v(x, 0.779, -0.162), 0.286, 0.286, 0.93)
      axis('进气口包边', white, v(x, 0.784, 0.538), 0.245, 0.252, 0.058).rotation.x = PI / 2
      oval('网罩', 0xb31268, v(x, 0.784, 0.557), 0.233, 0.24, 0.194)
      for (let j = -6; j <= 6; j++) {
        const dx = j * 0.034,
          r = Math.sqrt(1 - (dx / 0.233) ** 2)
        line(
          '网罩筋',
          0xe92a8b,
          seq(15, (t) =>
            v(
              x + dx,
              0.784 + r * 0.24 * sin((t - 0.5) * PI),
              0.557 + r * 0.194 * cos((t - 0.5) * PI),
            ),
          ),
          0.008,
        )
      }
      axis('引擎尾圈', white, v(x, 0.78, -0.89), 0.203, 0.186, 0.085).rotation.x = PI / 2
      oval('引擎后盖', trim, v(x, 0.78, -0.902), 0.181, 0.182, 0.126)
      line(
        '起落滑橇',
        0xe22188,
        [
          v(s * 0.708, -1.19, -0.773),
          v(s * 0.708, -1.19, 0),
          v(s * 0.708, -1.19, 0.683),
          v(s * 0.708, -1.173, 0.79),
          v(s * 0.708, -1.084, 0.855),
        ],
        0.053,
      )
      for (const [y, z] of [
        [-1.19, -0.773],
        [-1.084, 0.855],
      ] as const)
        oval('滑橇圆头', 0xe22188, v(s * 0.708, y, z), 0.053, 0.053, 0.053)
      for (const z of [-0.476, 0.56])
        line(
          '滑橇支柱',
          0xe22188,
          [v(s * 0.61, -0.805, z), v(s * 0.689, -1.022, z), v(s * 0.708, -1.183, z)],
          0.042,
        )
    }
  } else {
    // 飞行时轮组收起，后部保留两组独立喷口和上扬垂尾。
    for (const s of [-1, 1]) {
      wing('主翼', s, 0.163, 0.764, -0.108, 1.782, 0.441, 0.322, 0.101)
      const x = s * 1.973
      oval('翼尖整流罩', body, v(x, 0.765, -0.43), 0.126, 0.126, 0.243)
      oval('翼尖腰线', white, v(x, 0.752, -0.428), 0.127, 0.021, 0.247)
      oval('翼尖灯', 0xff9320, v(x, 0.711, -0.411), 0.108, 0.081, 0.209)
      wing('水平尾翼', s, 0.31, -0.057, -1.282, 0.747, 0.253, 0.126, 0.048)
      box('后置发动机舱', body, v(s * 0.365, 0.122, -1.238), 0.72, 0.92, 1.034, 0.213)
      const fin = new T.Shape()
      fin.moveTo(-0.34, 0)
      fin.lineTo(0.128, 0.589)
      fin.quadraticCurveTo(0.163, 0.63, 0.211, 0.63)
      fin.lineTo(0.299, 0.63)
      fin.lineTo(0.335, 0)
      const rudder = add(
        '垂直尾翼',
        new T.ExtrudeGeometry(fin, {
          depth: 0.035,
          bevelSize: 0.027,
          bevelThickness: 0.026,
          bevelSegments: 5,
        }),
        body,
        v(s * 0.44 - 0.018, 0.546, -1.253),
      )
      rudder.rotation.y = PI / 2
      rudder.rotation.z = -s * 0.11
      for (const [r, z, col] of [
        [0.293, -1.742, 0x8f221a],
        [0.256, -1.782, steel],
        [0.216, -1.803, ink],
        [0.163, -1.818, 0x293440],
        [0.101, -1.835, 0x111b2b],
      ] as const)
        axis('同心喷口', col, v(s * 0.363, 0.043, z), r, r, 0.047).rotation.x = PI / 2
      for (let j = 0; j < 3; j++)
        box('尾部格栅', trim, v(s * 0.363, 0.371 + j * 0.05, -1.743), 0.342, 0.027, 0.043, 0.013)
    }
    const aerial = new T.Shape()
    aerial.moveTo(-0.113, 0)
    aerial.lineTo(0.063, 0.186)
    aerial.lineTo(0.105, 0.186)
    aerial.lineTo(0.125, 0)
    add(
      '机顶天线',
      new T.ExtrudeGeometry(aerial, {
        depth: 0.036,
        bevelSegments: 4,
        bevelSize: 0.015,
        bevelThickness: 0.014,
      }),
      body,
      v(-0.018, 0.974, -0.062),
    ).rotation.y = PI / 2
  }
  return { root, rotor, tail }
}
