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
export const alpine = () =>
  profile(
    [
      [-0.5, 1, 0x344989],
      [-0.16, 0.74, 0x4666ad],
      [0.08, 0.51, 0x728cc4],
      [0.13, 0.47, 0xa1c8ff],
      [0.15, 0.46, 0xe6ffff],
      [0.35, 0.19, 0xffffff],
      [0.5, 0, 0xffffff],
    ],
    16,
    0.22,
    0.12,
  )
export const evergreen = () =>
  profile(
    [
      [-0.5, 0, 0x0b3754],
      [-0.47, 1, 0x0d5263],
      [-0.34, 0.89, 0x25848a],
      [-0.32, 0.92, 0xa2c9f3],
      [-0.24, 0.87, 0xe0f6ff],
      [0.5, 0, 0xffffff],
    ],
    16,
    0.043,
    0.085,
  )
export const canopy = () =>
  profile(
    [
      [-0.9, 0, 0x254676],
      [-0.7, 0.71, 0x427d86],
      [-0.2, 1, 0x7bba90],
      [0.43, 0.89, 0xc9ef88],
      [0.84, 0.48, 0xfffc9b],
      [0.98, 0, 0xfffcc2],
    ],
    12,
    0.095,
  )
export function frond() {
  const p: number[] = [],
    c: number[] = [],
    faces: number[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10,
      w = Math.sin(Math.PI * t) ** 0.66 * (i % 2 ? 0.65 : 1)
    for (let k = -1; k <= 1; k++) {
      p.push(2 * t - 1, 0.55 * Math.sin(t * Math.PI) - t * 0.56 - 0.22 * Math.abs(k) * w, k * w)
      c.push(0.25 + t * 0.69, 0.6 + 0.39 * t, 0.38 + t * 0.21)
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
