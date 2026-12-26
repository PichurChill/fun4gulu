import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type Pilot = 'jett' | 'dizzy'
const white = 0xfffaff,
  ink = 0x263454,
  gold = 0xffac18

// 经度零点朝向机鼻。直接在机身经纬线上绘制窗框、眼神和分色线。
function paint(heli: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 3072
  canvas.height = 1536
  const c = canvas.getContext('2d')!
  c.translate(1536, 768)
  c.scale(1536 / Math.PI, 1536 / Math.PI)
  function path(d: string, fill: string, stroke?: string, width = 0.012) {
    const shape = new Path2D(d)
    c.fillStyle = fill
    c.fill(shape)
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke(shape)
    }
  }
  function oval(x: number, y: number, a: number, b: number, color: string) {
    c.beginPath()
    c.ellipse(x, y, a, b, 0, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  }
  const trim = heli ? '#c01668' : '#831428'
  c.fillStyle = heli ? '#ff62ae' : '#f91926'
  c.fillRect(-3.2, -1.6, 6.4, 3.2)
  path(
    heli
      ? 'M-3.2 .12 H-1 Q-.75 .12 -.52 .04 Q0 -.04 .52 .04 Q.75 .12 1 .12 H3.2 V1.6 H-3.2Z'
      : 'M-3.2 .28 Q0 .17 3.2 .28 V1.6 H-3.2Z',
    '#fffaff',
  )
  const windshield = heli
    ? 'M-.67 -.14 Q-.71 -.66 -.6 -.7 Q0 -.82 .6 -.7 Q.71 -.66 .67 -.14 Q.67 -.07 .6 -.08 Q0 -.17 -.6 -.08 Q-.67 -.07 -.67 -.14Z'
    : 'M-.72 -.19 C-.76 -.95 .76 -.95 .72 -.19 Q.72 -.09 .58 -.1 Q0 -.16 -.58 -.1 Q-.72 -.09 -.72 -.19Z'
  path(windshield, heli ? '#ffb7d9' : '#75cafa', trim, 0.055)
  path(windshield, heli ? '#ffb7d9' : '#75cafa', heli ? '#ec2788' : '#2e80c1', 0.024)
  c.save()
  c.clip(new Path2D(windshield))
  path(
    'M-.78 -.28 Q-.52 -.76 0 -.48 Q.52 -.76 .78 -.28 V0 H-.78Z',
    '#ffffff',
    heli ? '#dc7aa9' : '#458cd1',
  )
  for (const s of [-1, 1]) {
    const x = s * 0.266
    oval(x, -0.294, 0.145, 0.155, heli ? '#4d1644' : '#123655')
    oval(x, -0.282, 0.129, 0.142, heli ? '#c22486' : '#109ee6')
    oval(x, -0.31, 0.11, 0.118, '#11172c')
    oval(x - 0.038, -0.368, 0.042, 0.042, 'white')
    oval(x + 0.059, -0.258, 0.018, 0.018, '#defbff')
    if (heli) {
      c.save()
      c.scale(s, 1)
      path('M.33 -.41 L.45 -.46 L.38 -.36 L.45 -.38 L.38 -.31Z', '#42113e')
      c.restore()
    }
  }
  c.restore()
  if (heli) {
    path('M0 -.77 C-.32 -.58 -.056 -.55 0 -.65 C.056 -.55 .32 -.58 0 -.77Z', '#df1879')
    path('M-.062 .045 Q0 .02 .062 .045 L.075 .088 H-.075Z', trim)
  } else oval(0, 0.15, 0.052, 0.052, '#202b42')
  path(
    heli
      ? 'M-.25 .32 Q0 .4 .25 .32 Q0 .7 -.25 .32Z'
      : 'M-.42 .353 Q0 .51 .42 .353 Q0 .66 -.42 .353Z',
    '#36142a',
  )
  path(
    heli
      ? 'M-.143 .427 Q0 .39 .143 .427 Q0 .55 -.143 .427Z'
      : 'M-.16 .477 Q0 .46 .16 .477 Q0 .544 -.16 .477Z',
    '#fa5871',
  )
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    if (heli) {
      c.fillStyle = trim
      path('M.865 -.61 L1.14 -.61 L1.045 -.21 H.91Z', '#ffacd4', trim, 0.03)
      for (let j = 0; j < 4; j++) c.fillRect(0.916, -0.54 + j * 0.075, 0.119, 0.015)
    } else {
      oval(0.79, 0.055, 0.075, 0.068, trim)
      oval(0.79, 0.055, 0.06, 0.05, '#ffac14')
      oval(0.78, 0.04, 0.031, 0.015, '#fff2ab')
      for (let j = 0; j < 4; j++) oval(0.9, -0.51 + j * 0.09, 0.036, 0.031, '#55122c')
    }
    c.restore()
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function shell(heli: boolean) {
  const geo = new T.SphereGeometry(1, 160, 96, -Math.PI / 2)
  const p = geo.attributes.position!
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i),
      y = p.getY(i),
      x = p.getX(i)
    const curve = (v: number) => Math.sign(v) * Math.abs(v) ** (heli ? 0.81 : 0.97)
    p.setXYZ(i, curve(x) * (1 + 0.1 * z), curve(y) * 0.96, curve(z) * (z > 0 ? 1.14 : 1.36))
  }
  geo.computeVertexNormals()
  return new T.Mesh(geo, new T.MeshStandardMaterial({ map: paint(heli), roughness: 0.34 }))
}

export function aircraft(id: Pilot) {
  const heli = id === 'dizzy'
  const body = heli ? 0xff59a5 : 0xf31823,
    trim = heli ? 0xd81270 : 0xb40e21
  const root = new T.Group()
  root.name = id
  root.add(shell(heli))
  const rotor = new T.Group(),
    tail = new T.Group()
  root.add(rotor, tail)
  const fans: T.Group[] = []
  const paints = new Map<number, T.MeshStandardMaterial>()
  function add(g: T.BufferGeometry, col: number, x: number, y: number, z: number, parent = root) {
    if (!paints.has(col))
      paints.set(
        col,
        new T.MeshStandardMaterial({
          color: col,
          roughness: 0.32,
          metalness: col === ink ? 0.32 : 0.05,
        }),
      )
    const m = new T.Mesh(g, paints.get(col))
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  function oval(
    col: number,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    d: number,
    parent = root,
  ) {
    const m = add(new T.SphereGeometry(1, 40, 24), col, x, y, z, parent)
    m.scale.set(a, b, d)
    return m
  }
  function box(
    col: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
    parent = root,
  ) {
    return add(new RoundedBoxGeometry(w, h, d, 4, r), col, x, y, z, parent)
  }
  function tube(col: number, x: number, y: number, z: number, a: number, b: number, h: number) {
    const m = add(new T.CylinderGeometry(a, b, h, 48), col, x, y, z)
    m.rotation.x = Math.PI / 2
    return m
  }
  function fin(points: number[][], depth: number, x: number, y: number, z: number) {
    const shape = new T.Shape(points.map(([a, b]) => new T.Vector2(a!, b!)))
    const m = add(
      new T.ExtrudeGeometry(shape, {
        depth,
        bevelSegments: 5,
        bevelSize: 0.04,
        bevelThickness: 0.04,
      }),
      body,
      x,
      y,
      z,
    )
    return m
  }
  if (heli) {
    rotor.position.set(0, 1.34, 0)
    add(new T.CylinderGeometry(0.09, 0.13, 0.46, 32), ink, 0, 1.09, 0)
    oval(trim, 0, -0.02, 0, 0.29, 0.11, 0.29, rotor)
    oval(white, 0, 0.065, 0, 0.17, 0.067, 0.17, rotor)
    tube(body, 0, 0.11, -1.9, 0.42, 0.13, 2.22).rotation.x += 0.15
    tail.position.set(0.125, 0.54, -2.88)
    oval(trim, 0, 0.54, -2.88, 0.105, 0.5, 0.235).rotation.x = -0.38
    // 尾桨的白色护圈与高对比桨尖
    add(new T.TorusGeometry(0.444, 0.032, 10, 48), white, 0.127, 0.54, -2.88).rotation.y =
      Math.PI / 2
    oval(white, 0, 0, 0, 0.11, 0.1, 0.1, tail)
    box(body, 0, 0.29, -2.46, 1.12, 0.087, 0.27, 0.04)
  } else {
    fin(
      [
        [-0.69, 0],
        [0.11, 0.86],
        [0.43, 0.88],
        [0.44, 0],
      ],
      0.105,
      -0.05,
      0.47,
      -1.15,
    ).rotation.y = Math.PI / 2
    box(body, 0, 0.32, -1.32, 1.78, 0.115, 0.46, 0.055)
    tube(trim, 0, 0.03, -1.26, 0.48, 0.39, 0.45)
    tube(ink, 0, 0.03, -1.5, 0.35, 0.345, 0.05)
    tube(0xff8631, 0, 0.03, -1.535, 0.26, 0.26, 0.04)
    tube(0xffed93, 0, 0.03, -1.558, 0.16, 0.16, 0.03)
  }
  for (const s of [-1, 1]) {
    if (heli) {
      box(0xffe4f2, 1.18 * s, 0, 0, 2.13, 0.059, 0.195, 0.029, rotor).rotation.y = 0.032 * s
      box(trim, 2.14 * s, 0, -0.069, 0.22, 0.065, 0.198, 0.03, rotor)
      box(white, 0, s * 0.21, 0, 0.056, 0.34, 0.086, 0.026, tail)
      box(trim, 0, s * 0.375, 0, 0.058, 0.072, 0.087, 0.018, tail)
      oval(white, s * 0.39, 0.196, -2.46, 0.038, 0.135, 0.028)
      oval(white, s * 0.52, 0.858, -0.68, 0.215, 0.209, 0.12)
      oval(trim, s * 0.52, 0.858, -0.71, 0.18, 0.175, 0.128)
      oval(body, s * 0.52, 0.853, -0.22, 0.304, 0.294, 0.565)
      tube(white, s * 0.52, 0.86, 0.246, 0.228, 0.24, 0.079)
      tube(trim, s * 0.52, 0.86, 0.299, 0.207, 0.207, 0.025)
      for (let j = -3; j <= 3; j++)
        box(
          body,
          s * 0.52 + j * 0.05,
          0.86,
          0.317,
          0.018,
          2 * Math.sqrt(0.04 - (j * 0.05) ** 2),
          0.019,
          0.008,
        )
      box(white, s * 0.774, -0.89, -0.06, 0.128, 0.14, 1.67, 0.064)
      oval(white, s * 0.774, -0.824, 0.755, 0.068, 0.072, 0.204).rotation.x = -0.47
      for (const z of [-0.49, 0.42])
        box(trim, s * 0.745, -0.69, z, 0.084, 0.41, 0.128, 0.039).rotation.z = s * 0.22
    } else {
      const wing = fin(
        [
          [0, 0.27],
          [1.96, -0.11],
          [1.96, -0.39],
          [0, -0.56],
        ],
        0.075,
        0,
        0.825,
        -0.02,
      )
      wing.rotation.x = Math.PI / 2
      wing.scale.x = s
      box(white, s * 1.69, 0.748, -0.23, 0.105, 0.088, 0.33, 0.035)
      box(white, s * 0.69, 0.322, -1.32, 0.092, 0.129, 0.45, 0.042)
      oval(body, s * 1.991, 0.75, -0.27, 0.132, 0.132, 0.268)
      oval(gold, s * 1.991, 0.75, -0.107, 0.124, 0.104, 0.132)
      box(white, s * 1.991, 0.75, -0.212, 0.27, 0.032, 0.32, 0.016)
    }
    const x = s * 1.005,
      y = heli ? -0.24 : -0.19
    box(body, x, y, -0.23, 0.48, 0.59, 1.18, 0.215)
    box(trim, x, y, -0.58, 0.487, 0.6, 0.103, 0.051)
    box(white, x, y, -0.438, 0.489, 0.603, 0.09, 0.044)
    if (!heli) {
      tube(ink, x, y, 0.348, 0.163, 0.207, 0.105)
      tube(0x586781, x, y, 0.406, 0.069, 0.069, 0.05)
      const fan = new T.Group()
      fan.position.set(x, y, 0.401)
      root.add(fan)
      fans.push(fan)
      for (let j = 0; j < 8; j++) {
        const a = (j * Math.PI) / 4
        box(
          0x627088,
          0.109 * Math.cos(a),
          0.109 * Math.sin(a),
          0,
          0.095,
          0.022,
          0.013,
          0.006,
          fan,
        ).rotation.z = a + 0.3
      }
      oval(white, s * 0.61, -0.68, -0.23, 0.266, 0.277, 0.76)
    }
    // 后舱灯和包边在追飞视角下标记机身左右位置。
    tube(trim, x, y, -0.787, 0.187, 0.177, 0.081)
    tube(white, x, y, -0.832, 0.15, 0.14, 0.024)
    tube(heli ? 0xf82583 : gold, x, y, -0.849, 0.112, 0.107, 0.025)
    oval(white, s * 1.246, y, -0.088, 0.015, 0.179, 0.179)
    if (heli) {
      for (const angle of [0, Math.PI / 2])
        box(trim, s * 1.266, y, -0.088, 0.012, 0.23, 0.078, 0.006).rotation.x = angle
    } else {
      for (let j = -1; j <= 1; j++)
        box(
          body,
          s * 1.264,
          y + j * 0.057,
          -0.09,
          0.012,
          0.031,
          0.183 - Math.abs(j) * 0.03,
          0.006,
        ).rotation.x = 0.28
    }
  }
  return { root, rotor, tail, fans }
}
