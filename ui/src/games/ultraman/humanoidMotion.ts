import { Bone, MathUtils, Object3D, Quaternion, Vector3 } from 'three'
import { CAMERA_STRIKE_PHASE, KEYBOARD_STRIKE_PHASE } from './strikeTiming'
import type { HeroAction, HeroStance } from './types'

interface MotionClip {
  duration: number
  count: number
  hip: number[]
  joints: Record<string, number[]>
}

export type HumanoidMotionLibrary = Record<string, MotionClip>

export interface MotionCue {
  name: string
  mirror?: true
  /** 源动作的最远伸展时刻，单位秒。 */
  contact?: number
  end?: number
  /** 只取下肢支撑，保留招式手型。 */
  legsOnly?: true
  /** 需要由招式姿态控制的手臂，避免源动作覆盖护架。 */
  authoredArms?: 'L' | 'R' | 'both'
}

const FIGHTING_IDLE: MotionCue = { name: 'fighting-idle', legsOnly: true }
const BRACE: MotionCue = { name: 'defend', legsOnly: true }
const CROUCH: MotionCue = { name: 'crouch-idle', legsOnly: true }
const JUMP: MotionCue = { name: 'jump-2', legsOnly: true }
const LEFT_DRIVE: MotionCue = { name: 'fighting-left-jab', legsOnly: true, contact: 0.421 }
const RIGHT_DRIVE: MotionCue = { name: 'fighting-right-jab', legsOnly: true, contact: 0.333 }
const LEFT_HEAVY_DRIVE: MotionCue = { name: 'punch-cross', legsOnly: true, mirror: true, contact: 0.359 }
const RIGHT_HEAVY_DRIVE: MotionCue = { name: 'punch-cross', legsOnly: true, contact: 0.359 }
const LEFT_FRONT: MotionCue = { name: 'kick-front', contact: 0.40, end: 1.066667, authoredArms: 'both' }
const RIGHT_FRONT: MotionCue = { ...LEFT_FRONT, mirror: true }
const LEFT_ROUNDHOUSE: MotionCue = { name: 'kick-roundhouse', contact: 0.423, authoredArms: 'both' }
const RIGHT_ROUNDHOUSE: MotionCue = { ...LEFT_ROUNDHOUSE, mirror: true }

const MOTIONS = {
  'knee-left': undefined,
  'knee-right': undefined,
  'pose-intro': FIGHTING_IDLE,
  transform: BRACE,
  'punch-left': { name: LEFT_DRIVE.name, contact: LEFT_DRIVE.contact, authoredArms: 'R' },
  'punch-right': { name: RIGHT_DRIVE.name, contact: RIGHT_DRIVE.contact, authoredArms: 'L' },
  'hook-left': LEFT_HEAVY_DRIVE,
  'hook-right': RIGHT_HEAVY_DRIVE,
  'uppercut-left': LEFT_HEAVY_DRIVE,
  'uppercut-right': RIGHT_HEAVY_DRIVE,
  'chop-left': LEFT_DRIVE,
  'chop-right': RIGHT_DRIVE,
  'punch-heavy-left': { name: LEFT_HEAVY_DRIVE.name, mirror: true, contact: LEFT_HEAVY_DRIVE.contact, authoredArms: 'R' },
  'punch-heavy': { name: RIGHT_HEAVY_DRIVE.name, contact: RIGHT_HEAVY_DRIVE.contact, authoredArms: 'L' },
  'combo-1': { name: RIGHT_DRIVE.name, contact: RIGHT_DRIVE.contact, authoredArms: 'L' },
  'combo-2': LEFT_HEAVY_DRIVE,
  'combo-3': RIGHT_HEAVY_DRIVE,
  'combo-4': LEFT_DRIVE,
  'combo-5': RIGHT_ROUNDHOUSE,
  'palm-left': LEFT_DRIVE,
  'palm-right': RIGHT_DRIVE,
  'dodge-left': { name: 'dodge-left', legsOnly: true },
  'dodge-right': { name: 'dodge-right', legsOnly: true },
  'crouch-dodge': CROUCH,
  jump: JUMP,
  'jump-kick': { ...RIGHT_FRONT, legsOnly: true },
  'kick-left': LEFT_FRONT,
  'kick-right': RIGHT_FRONT,
  'roundhouse-left': LEFT_ROUNDHOUSE,
  'roundhouse-right': RIGHT_ROUNDHOUSE,
  guard: BRACE,
  'guard-parry': BRACE,
  disc: RIGHT_HEAVY_DRIVE,
  grapple: BRACE,
  'grapple-throw': RIGHT_HEAVY_DRIVE,
  'backflip-land': JUMP,
  'cinematic-taunt': FIGHTING_IDLE,
  'beam-spread': BRACE,
  beam: BRACE,
  'photon-edge': BRACE,
  hit: { name: 'hit-chest' },
  'hit-left': { name: 'hit-head', legsOnly: true, mirror: true },
  'hit-right': { name: 'hit-head', legsOnly: true },
  // Grounded heavy hit: authored recoil drives the torso; a falling clip would bury it below the planted boots.
  'hit-heavy': BRACE,
  defeat: { name: 'kneel', legsOnly: true },
  victory: { name: 'victory-fist-pump', legsOnly: true },
} satisfies Record<Exclude<HeroAction, 'idle'>, MotionCue | undefined>

const STANCES: Record<HeroStance, MotionCue> = {
  relaxed: FIGHTING_IDLE,
  combat: FIGHTING_IDLE,
  'high-guard': BRACE,
  guard: BRACE,
  crouch: CROUCH,
  'beam-ready': BRACE,
  'disc-ready': BRACE,
  'spread-ready': BRACE,
  'transform-ready': BRACE,
  'type-ready': BRACE,
}

const LEG_BONES = /^(Thigh|Shin|Foot|Toe)_[LR]$/
const ARM_BONES = /^(?:Collar|UpperArm|LowerArm|Hand)_([LR])$/
const CURVE_SCALE = 1 / 32767

export function usesAuthoredArm(cue: MotionCue | undefined, side: 'L' | 'R'): boolean {
  return cue?.legsOnly === true || cue?.authoredArms === 'both' || cue?.authoredArms === side
}

export function getHumanoidMotion(action: HeroAction, stance: HeroStance, battlePunch = false): MotionCue | undefined {
  if (battlePunch) {
    if (action === 'punch-left') return LEFT_DRIVE
    if (action === 'punch-right') return RIGHT_DRIVE
    if (action === 'punch-heavy-left') return LEFT_HEAVY_DRIVE
    if (action === 'punch-heavy') return RIGHT_HEAVY_DRIVE
  }
  return action === 'idle' ? STANCES[stance] : MOTIONS[action]
}

/** 正常和体感瞬发都把源动作的最大伸展对齐到原有接触窗口。 */
function sampleTime(cue: MotionCue, clip: MotionClip, progress: number, instant: boolean) {
  const end = cue.end ?? clip.duration
  if (cue.contact === undefined) return progress * end
  const peak = (instant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE).peak
  if (progress <= peak) {
    const start = instant ? cue.contact * 0.45 : 0
    return MathUtils.lerp(start, cue.contact, progress / peak)
  }
  return MathUtils.lerp(cue.contact, end, (progress - peak) / (1 - peak))
}

function sampleQuaternion(values: number[], index: number, output: Quaternion) {
  const start = index * 4
  return output.set(values[start]!, values[start + 1]!, values[start + 2]!, values[start + 3]!).normalize()
}

/** 源四元数存的是相对静息姿态的全身空间旋转，按目标角色自身的骨轴和尺寸重定向。 */
export class HumanoidMotionBinding {
  private readonly links: { bone: Bone; rest: Quaternion; source: string; side?: 'L' | 'R' }[] = []
  private readonly hip: Bone
  private readonly hipRest: Vector3
  private readonly legLength: number
  private readonly rootRotation = new Quaternion()
  private readonly rotation = new Quaternion()
  private readonly nextRotation = new Quaternion()
  private readonly parentRotation = new Quaternion()
  private readonly position = new Vector3()
  private readonly nextPosition = new Vector3()

  constructor(
    private readonly root: Object3D,
    private readonly library: HumanoidMotionLibrary,
    bones: ReadonlyMap<string, Bone>,
  ) {
    const requireBone = (name: string) => {
      const bone = bones.get(name)
      if (!bone) throw new Error(`动作骨架缺少 ${name}`)
      return bone
    }
    this.hip = requireBone('hip')
    this.hipRest = root.worldToLocal(this.hip.getWorldPosition(new Vector3()))
    const thigh = requireBone('Thigh_L').getWorldPosition(new Vector3())
    const shin = requireBone('Shin_L').getWorldPosition(new Vector3())
    const foot = requireBone('Foot_L').getWorldPosition(new Vector3())
    this.legLength = thigh.distanceTo(shin) + shin.distanceTo(foot)
    const inverseRoot = root.getWorldQuaternion(new Quaternion()).invert()
    const names = new Set(Object.keys(library['kick-front']!.joints))
    for (const name of names) requireBone(name)
    root.traverse((node) => {
      if (node instanceof Bone && names.has(node.name)) {
        const side = ARM_BONES.exec(node.name)?.[1] as 'L' | 'R' | undefined
        this.links.push({ bone: node, rest: inverseRoot.clone().multiply(node.getWorldQuaternion(new Quaternion())), source: node.name, side })
      }
    })
  }

  public duration(cue: MotionCue) {
    return cue.end ?? this.library[cue.name]!.duration
  }

  public apply(cue: MotionCue, progress: number, instant: boolean, weight: number, airborne: boolean) {
    const clip = this.library[cue.name]!
    const frame = Math.min(clip.count - 1, sampleTime(cue, clip, progress, instant) / clip.duration * (clip.count - 1))
    const index = Math.floor(frame)
    const next = Math.min(clip.count - 1, index + 1)
    const fraction = frame - index
    const pelvis = (i: number, out: Vector3) => out.fromArray(clip.hip, i * 3)
    pelvis(index, this.position).lerp(pelvis(next, this.nextPosition), fraction)
    this.position.multiplyScalar(this.legLength * CURVE_SCALE)
    if (cue.mirror) this.position.x *= -1
    // 腾空高度由游戏位移控制，源动画只提供收腿和落地姿态。
    if (airborne) this.position.y = 0
    this.position.add(this.hipRest)
    this.root.localToWorld(this.position)
    this.hip.parent!.worldToLocal(this.position)
    this.hip.position.lerp(this.position, weight)

    this.root.getWorldQuaternion(this.rootRotation)
    for (const { bone, rest, source, side } of this.links) {
      if ((cue.legsOnly && !LEG_BONES.test(source)) || (side && usesAuthoredArm(cue, side))) continue
      const key = cue.mirror ? source.replace(/_([LR])$/, (_, side) => side === 'L' ? '_R' : '_L') : source
      const values = clip.joints[key]!
      sampleQuaternion(values, index, this.rotation).slerp(sampleQuaternion(values, next, this.nextRotation), fraction)
      if (cue.mirror) this.rotation.set(this.rotation.x, -this.rotation.y, -this.rotation.z, this.rotation.w)
      bone.parent!.getWorldQuaternion(this.parentRotation).invert()
      this.rotation.premultiply(this.rootRotation).multiply(rest).premultiply(this.parentRotation)
      bone.quaternion.slerp(this.rotation, weight)
    }
  }
}
