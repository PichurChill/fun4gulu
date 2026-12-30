import * as T from 'three'

// 在建模时烘焙色阶和底部遮蔽。位置共用接缝，不需要实时阴影贴图。
type Section = [height: number, radius: number, tint: number]
export function profile(rings: Section[], sides: number, roughness: number, teeth = 0) {
  const xyz: number[] = [],
    colors: number[] = [],
    faces: number[] = []
  const tone = new T.Color()
  rings.forEach(([y, r, tint], j) => {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides
      const ridge = Math.sin(3 * a + 0.2) + 0.62 * Math.cos(5 * a + 0.7) + 0.39 * Math.sin(8 * a)
      const rad = r * (1 + roughness * (ridge + 0.32 * Math.sin(j * 2 + a * 4)))
      const height = y + r * (teeth * (i % 2) + roughness * 0.31 * Math.sin(i * 5 + j))
      xyz.push(rad * Math.cos(a), height, rad * Math.sin(a))
      tone.setHex(tint).multiplyScalar(1 + roughness * ridge)
      colors.push(tone.r, tone.g, tone.b)
      if (!j) continue
      const k = (j - 1) * sides + i,
        n = (j - 1) * sides + ((i + 1) % sides)
      faces.push(k, k + sides, n, n, k + sides, n + sides)
    }
  })
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  return geo
}
export const boulder = () =>
  profile(
    [
      [-0.96, 0, 0x385780],
      [-0.5, 0.91, 0x577596],
      [0.1, 1, 0x94b9c0],
      [0.68, 0.82, 0xd0e6dc],
      [0.88, 0.48, 0xfff6dc],
      [0.94, 0, 0xffffee],
    ],
    11,
    0.14,
  )
// 山脊向一侧偏移，雪线随岩壁起伏。相邻峰通过不同朝向组合。
export function alpine() {
  const geo = profile(
    [
      [-0.5, 1, 0x20345c],
      [-0.22, 0.83, 0x305486],
      [-0.02, 0.69, 0x4675a6],
      [0.12, 0.57, 0x568ac1],
      [0.17, 0.51, 0x95bdec],
      [0.19, 0.5, 0xeaffff],
      [0.29, 0.36, 0xb3d9fc],
      [0.39, 0.21, 0xf1ffff],
      [0.47, 0.11, 0xfffafa],
      [0.5, 0, 0xffffff],
    ],
    22,
    0.17,
  )
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const a = ((i % 22) * Math.PI) / 11,
      y = p.getY(i)
    const ridge = Math.sin(5 * a) * 0.036 + Math.sin(9 * a + 0.4) * 0.055
    p.setXYZ(
      i,
      p.getX(i) + 0.47 * y,
      y + ridge * (1 - 4 * y * y),
      p.getZ(i) + 0.14 * Math.sin(5 * y),
    )
  }
  geo.computeVertexNormals()
  return geo
}
export const evergreen = () =>
  profile(
    [
      [-0.45, 0, 0x072449],
      [-0.41, 0.88, 0x094557],
      [-0.31, 1, 0x166270],
      [-0.26, 0.94, 0x8ac9f2],
      [-0.22, 0.96, 0xeafaff],
      [-0.14, 0.86, 0xffffff],
      [0.05, 0.59, 0xb7daff],
      [0.32, 0.23, 0xd5edff],
      [0.49, 0.08, 0xffffff],
      [0.5, 0, 0xffffff],
    ],
    20,
    0.102,
    0.105,
  )
export const mesa = () =>
  profile(
    [
      [-0.5, 1, 0x723144],
      [-0.4, 0.91, 0xc95b37],
      [-0.32, 0.87, 0xff9550],
      [-0.3, 0.78, 0xb04a34],
      [-0.23, 0.76, 0xe37742],
      [-0.13, 0.76, 0xe97e44],
      [-0.11, 0.8, 0xffbb63],
      [-0.085, 0.78, 0xff9746],
      [-0.06, 0.66, 0x8b3636],
      [0.08, 0.64, 0xd25235],
      [0.19, 0.62, 0xf28b4d],
      [0.21, 0.59, 0xffbf72],
      [0.24, 0.55, 0x9c3c33],
      [0.39, 0.53, 0xd95936],
      [0.42, 0.56, 0xff9d46],
      [0.47, 0.55, 0xf68643],
      [0.49, 0.44, 0xffc66e],
      [0.5, 0, 0xffaf5a],
    ],
    17,
    0.115,
  )
export function canopy() {
  const base = profile(
    [
      [-0.85, 0, 0x194064],
      [-0.56, 0.79, 0x347665],
      [-0.1, 0.97, 0x6db475],
      [0.44, 0.86, 0xb8ea7f],
      [0.78, 0.53, 0xf8fb94],
      [0.94, 0, 0xfffcc2],
    ],
    10,
    0.1,
  )
  const lobes: Placements = new Map()
  const list = []
  for (let j = 0; j < 8; j++) {
    const a = j * 2.4,
      r = j === 7 ? 0 : 0.52,
      scale = 0.49 + 0.12 * Math.cos(j * 7)
    const y = j === 7 ? 0.48 : 0.21 * Math.sin(j * 4) - 0.14
    list.push({
      matrix: new T.Matrix4()
        .makeRotationY(a)
        .scale(new T.Vector3(scale, scale * 1.15, scale))
        .setPosition(r * Math.cos(a), y, r * Math.sin(a)),
      color: new T.Color().setScalar(0.76 + 0.44 * y),
    })
  }
  lobes.set(base, list)
  return packScenery(lobes)
}
export function frond() {
  const p: number[] = [],
    c: number[] = [],
    faces: number[] = []
  for (let i = 0; i <= 24; i++) {
    const t = i / 24,
      w = Math.sin(Math.PI * t) ** 0.66 * (i % 3 === 1 ? 0.29 : 1)
    for (let k = -1; k <= 1; k++) {
      p.push(2 * t - 1, 0.48 * Math.sin(t * Math.PI) - t * 0.69 - 0.29 * Math.abs(k) * w, k * w)
      c.push(0.15 + t * 0.84, 0.39 + 0.56 * t + (k === 0 ? 0.12 : 0), 0.44 + t * 0.28)
    }
    if (i)
      for (let k = 0; k < 2; k++) {
        const n = (i - 1) * 3 + k
        faces.push(n, n + 1, n + 3, n + 1, n + 4, n + 3)
      }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3))
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}

// 对一起移动的小块景物一次性展开索引，保留实例色。大批同形物体仍走实例化。
export type Placements = Map<T.BufferGeometry, { matrix: T.Matrix4; color: T.Color }[]>
export function packScenery(batch: Placements) {
  let count = 0,
    indices = 0
  batch.forEach((list, geo) => {
    count += list.length * geo.getAttribute('position').count
    indices += list.length * geo.index!.count
  })
  const packed = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const normals = new T.BufferAttribute(new Int16Array(count * 3), 3, true)
  const colors = new T.BufferAttribute(new Uint8Array(count * 3), 3, true)
  const index = count > 65535 ? new Uint32Array(indices) : new Uint16Array(indices)
  const normalMatrix = new T.Matrix3(),
    p = new T.Vector3()
  let v = 0,
    k = 0
  batch.forEach((list, geometry) => {
    const xyz = geometry.getAttribute('position'),
      normal = geometry.getAttribute('normal'),
      tint = geometry.getAttribute('color')
    for (const { matrix, color } of list) {
      normalMatrix.getNormalMatrix(matrix)
      for (const n of geometry.index!.array) index[k++] = v + n
      for (let j = 0; j < xyz.count; j++, v++) {
        p.fromBufferAttribute(xyz, j).applyMatrix4(matrix)
        positions.setXYZ(v, p.x, p.y, p.z)
        p.fromBufferAttribute(normal, j).applyNormalMatrix(normalMatrix)
        normals.setXYZ(v, p.x, p.y, p.z)
        colors.setXYZ(
          v,
          Math.min(1, color.r * (tint ? tint.getX(j) : 1)),
          Math.min(1, color.g * (tint ? tint.getY(j) : 1)),
          Math.min(1, color.b * (tint ? tint.getZ(j) : 1)),
        )
      }
    }
  })
  packed.setAttribute('position', positions)
  packed.setAttribute('normal', normals)
  packed.setAttribute('color', colors)
  packed.setIndex(new T.BufferAttribute(index, 1))
  return packed
}
