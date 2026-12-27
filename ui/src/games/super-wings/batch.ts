import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// 仅合并机身同材质部件，旋翼和尾桨保留各自的转轴。模型源文件仍可逐件编辑。
export function batchHull(root: T.Group) {
  const batches = new Map<T.Material, T.Mesh[]>()
  for (const child of root.children) {
    if (!(child instanceof T.Mesh)) continue
    if (!batches.has(child.material)) batches.set(child.material, [])
    batches.get(child.material)!.push(child)
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue
    const geometry = mergeGeometries(
      parts.map((part) => {
        part.updateMatrix()
        const g = part.geometry.clone().applyMatrix4(part.matrix)
        g.deleteAttribute('uv')
        if (!g.index) g.setIndex(Array.from({ length: g.attributes.position!.count }, (_, i) => i))
        return g
      }),
    )
    if (!geometry) throw Error('机身部件无法合并')
    root.remove(...parts)
    root.add(new T.Mesh(geometry, material))
  }
}
