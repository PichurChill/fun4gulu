import { weatherMap } from '../src/games/super-wings/atmosphere.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  alpine,
  mesa,
  boulder,
  canopy,
  evergreen,
  frond,
  packScenery,
  type Placements,
} from '../src/games/super-wings/landscape.ts'
import { towers } from '../src/games/super-wings/facade.ts'

test('地貌合批保留实例位置、三角形与非等比缩放后的法线', () => {
  const shapes = [alpine(), boulder(), evergreen(), canopy(), frond(), new T.BoxGeometry()]
  const batch: Placements = new Map()
  const color = new T.Color(0.51, 0.6, 0.8)
  for (const geo of shapes)
    batch.set(
      geo,
      [1, 2].map((k) => ({
        color,
        matrix: new T.Matrix4()
          .makeRotationY(k)
          .scale(new T.Vector3(0.7, 3, 1.6))
          .setPosition(k, -k, k * 2),
      })),
    )
  const packed = packScenery(batch)
  assert.equal(
    packed.index!.count,
    shapes.reduce((n, g) => n + 2 * g.index!.count, 0),
  )
  let offset = 0
  for (const [g, list] of batch)
    for (const { matrix } of list) {
      const ref = g.clone().applyMatrix4(matrix)
      for (let i = 0; i < ref.getAttribute('position').count; i++, offset++) {
        for (const attr of ['position', 'normal']) {
          const a = new T.Vector3().fromBufferAttribute(packed.getAttribute(attr), offset)
          const b = new T.Vector3().fromBufferAttribute(ref.getAttribute(attr), i)
          assert.ok(a.distanceTo(b) < 0.00005)
        }
        const red = g.hasAttribute('color') ? g.getAttribute('color').getX(i) : 1
        assert.ok(Math.abs(packed.getAttribute('color').getX(offset) - red * color.r) < 1 / 255)
      }
    }
  assert.equal(offset, packed.getAttribute('position').count)
  for (const i of packed.index!.array) assert.ok(i < offset)
})
test('四种楼面共用单一绘制批次，纹理坐标不跨列且随楼层循环', () => {
  const parent = new T.Group(),
    material = new T.MeshLambertMaterial()
  const walls = towers(parent, material)
  for (let i = 0; i < 4; i++) walls.add(i * 4, 0, 4 + i, i, 4 + i)
  walls.finish()
  assert.equal(parent.children.length, 1)
  const mesh = parent.children[0] as T.Mesh
  assert.equal(mesh.material, material)
  const uv = mesh.geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    const style = Math.floor(i / 24)
    assert.equal(Math.floor(uv.getX(i) * 4), style)
    assert.ok(uv.getY(i) === 0 || uv.getY(i) === (4 + style) / 4)
  }
})

test('地貌截面在环形接缝处闭合，顶点和法线均为有限值', () => {
  for (const geo of [mesa(), alpine(), canopy(), evergreen(), frond()]) {
    for (const attr of ['position', 'normal', 'color']) {
      const buffer = geo.getAttribute(attr)
      assert.equal(buffer.count, geo.getAttribute('position').count)
      assert.ok(buffer.array.every(Number.isFinite))
    }
    const indices = geo.getIndex()!
    assert.equal(indices.count % 3, 0)
    assert.ok(indices.array.every((i) => i < geo.getAttribute('position').count))
  }
  const index = mesa().getIndex()!
  assert.deepEqual([...index.array.slice(16 * 6, 17 * 6)], [16, 33, 0, 0, 33, 17])
})
test('各场景共用可平铺的四通道水纹，切换关卡时图案保持一致', () => {
  const a = weatherMap(),
    b = weatherMap()
  assert.equal(a.wrapS, T.RepeatWrapping)
  assert.equal(a.wrapT, T.RepeatWrapping)
  assert.ok(a.generateMipmaps)
  assert.deepEqual(a.image.data, b.image.data)
  for (let c = 0; c < 4; c++) {
    const levels = new Set<number>()
    for (let j = c; j < a.image.data.length; j += 4) levels.add(a.image.data[j]!)
    assert.ok(levels.size > 128)
  }
  a.dispose()
  b.dispose()
})
