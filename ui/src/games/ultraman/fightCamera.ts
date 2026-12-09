import { MathUtils } from 'three'
import type { Vector3 } from 'three'

/** Low shoulder angle, solving from the stage positions rather than a shot at Z=0.
 * Follow the fight in depth without following hit-pose bob or actual jumps. */
export function frameGroundFight(
  camera: Vector3,
  look: Vector3,
  aspect: number,
  heroX: number,
  stageHeroZ: number,
  kaijuX: number,
  kaijuZ: number,
  kaijuExtent: number,
  kaijuHeight: number,
): number {
  const wide = MathUtils.smoothstep(aspect, 0.68, 1.4)
  const tall = 1 - MathUtils.smoothstep(aspect, 0.46, 0.93)
  const depth = Math.max(0, stageHeroZ - kaijuZ)
  const giant = MathUtils.clamp((kaijuExtent - 6) * 0.48, 0, 6.2)
  // Bias to one side of the hero so both limbs and the kaiju windup are readable.
  const shoulder = MathUtils.lerp(5.0, 9.8, wide)
  camera.set(
    heroX * 0.58 + kaijuX * 0.10 + shoulder,
    8.7 + tall * 1.4 + giant * 0.20,
    stageHeroZ + 21.1 + tall * 4.4 + giant * 0.5 + Math.min(depth * 0.15, 4),
  )
  look.set(
    heroX * 0.40 + kaijuX * 0.32,
    7.8 + tall * 0.3 + Math.max(0, kaijuHeight - 16) * 0.29,
    stageHeroZ - depth * 0.44,
  )
  return 46 + giant * 0.4
}
