import { Object3D, SkinnedMesh, Vector3 } from 'three'
import type { HeroAction } from './types'

/** Only moves that intentionally take both feet off the ground own the height channel. */
export function hasAerialArc(action: HeroAction) {
  return action === 'jump' || action === 'jump-kick' || action === 'backflip-land'
}

type Contact = { mesh: SkinnedMesh; vertex: number }

// The center plus eight slanted support directions capture the bottom and edges of each
// curved boot, including heel/toe for rolling contact. Do not assume Toe_L is a sole.
const directions = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [
  0.8 * Math.cos(i * Math.PI / 4), 0.8 * Math.sin(i * Math.PI / 4),
])] as [number, number][]

export class BootContact {
  private readonly point = new Vector3()
  private readonly contacts: Contact[]
  private readonly chain = new Set<Object3D>()
  private readonly soles = new Set<SkinnedMesh>()

  constructor(model: Object3D, leftFoot: Object3D, rightFoot: Object3D) {
    const best = [directions.map(() => Infinity), directions.map(() => Infinity)]
    const candidates: (Contact | undefined)[][] = [[], []]
    const feet = new Map<Object3D, number>()
    leftFoot.traverse(bone => feet.set(bone, 0))
    rightFoot.traverse(bone => feet.set(bone, 1))
    model.traverse(object => {
      const mesh = object as SkinnedMesh
      if (!mesh.isSkinnedMesh) return
      const { skinWeight, skinIndex } = mesh.geometry.attributes
      const sides = mesh.skeleton.bones.map(bone => feet.get(bone))
      if (!skinWeight || !skinIndex || !sides.some(side => side !== undefined)) return
      for (let i = 0; i < skinWeight.count; ++i) {
        let strongest = 0
        for (let k = 1; k < 4; k++) {
          if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, strongest)) strongest = k
        }
        const side = sides[skinIndex.getComponent(i, strongest)]
        if (side === undefined) continue
        const p = mesh.getVertexPosition(i, this.point).applyMatrix4(mesh.matrixWorld)
        for (let j = 0; j < directions.length; j++) {
          const [dx, dz] = directions[j]!
          const score = p.y + dx * p.x + dz * p.z
          if (score < best[side]![j]!) {
            best[side]![j] = score
            candidates[side]![j] = { mesh, vertex: i }
          }
        }
      }
    })
    if (!candidates[0]![0] || !candidates[1]![0]) throw new Error('[HeroRig] Missing skinned boot sole')
    this.contacts = []
    for (const options of candidates) for (const c of options) {
      if (c && !this.contacts.some(v => v.mesh === c.mesh && v.vertex === c.vertex)) this.contacts.push(c)
    }
    // 按父到子记录鞋底采样点的真实影响骨，包括跨踝混合权重。
    const include = (node: Object3D) => {
      if (this.chain.has(node)) return
      if (node.parent) include(node.parent)
      this.chain.add(node)
    }
    for (const { mesh, vertex } of this.contacts) {
      this.soles.add(mesh)
      if (mesh.parent) include(mesh.parent)
      const { skinWeight, skinIndex } = mesh.geometry.attributes
      for (let i = 0; i < 4; i++) {
        if (skinWeight!.getComponent(vertex, i) > 0) include(mesh.skeleton.bones[skinIndex!.getComponent(vertex, i)]!)
      }
    }
  }

  /** Final posed geometry, not a bind-pose box; at most 18 vertices, no frame allocations. */
  bottomY() {
    for (const node of this.chain) node.updateWorldMatrix(false, false)
    for (const mesh of this.soles) mesh.updateMatrixWorld(true)
    let y = Infinity
    for (const { mesh, vertex } of this.contacts) {
      y = Math.min(y, mesh.getVertexPosition(vertex, this.point).applyMatrix4(mesh.matrixWorld).y)
    }
    return y
  }
}
