import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  alpine,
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
