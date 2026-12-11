import { MathUtils, Object3D, Quaternion, Vector3 } from 'three'
import poses from './jumpPoses.json'

const lateral = new Vector3(1, 0, 0)
const groundKnee = poses.Shin_L[0]! - poses.Thigh_L[0]!
const tuckedKnee = poses.Shin_L[2]! - poses.Thigh_L[2]!

/** Retarget Mesh2Motion's planted, extended and tucked poses onto the model's bind axes. */
export class RopeJumpRig {
  private joints: { bone: Object3D; rest: Quaternion; axis: Vector3; pitch: number[] }[] = []
  private rotation = new Quaternion()
  constructor(model: Object3D) {
    const curves = new Map<Object3D, number[]>()
    for (const [name, pitch] of Object.entries(poses)) {
      const bone = model.getObjectByName(name)
      if (!bone) throw new Error('跳绳动作缺少骨骼：' + name)
      curves.set(bone, pitch)
    }
    for (const [bone, pitch] of curves) {
      let parent = bone.parent
      while (parent && !curves.has(parent)) parent = parent.parent
      const inherited = parent && curves.get(parent)
      this.joints.push({
        bone,
        rest: bone.quaternion.clone().normalize(),
        axis: lateral.clone().applyQuaternion(bone.getWorldQuaternion(new Quaternion()).invert()).normalize(),
        pitch: pitch.map((value, i) => value - (inherited?.[i] ?? 0)),
      })
    }
  }
  apply(knee: number, lift: number) {
    const air = MathUtils.smoothstep(lift, 0, 0.28)
    const load = (1 - air) * Math.min(1, knee / groundKnee)
    const tuck = air * Math.min(1, knee / tuckedKnee)
    const extension = air - tuck
    for (const { bone, rest, axis, pitch } of this.joints) {
      const rotation = load * pitch[0]! + extension * pitch[1]! + tuck * pitch[2]!
      bone.quaternion.copy(rest).multiply(this.rotation.setFromAxisAngle(axis, rotation))
    }
  }
}
