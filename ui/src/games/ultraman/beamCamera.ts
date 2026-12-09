import { MathUtils } from 'three'
import type { Vector3 } from 'three'

// 城市主干道的路缘以内，避开灯杆和横向指示牌。
const CAMERA_SIDE_X = 12.6

function yawDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

/** 侧前方低机位。优先留出角色全身，再沿光束方向分配画面空间。 */
export function frameHeroBeam(
  position: Vector3,
  look: Vector3,
  caster: Vector3,
  impact: Vector3,
  aspect: number,
  side: 1 | -1,
  showBothArms = false,
): number {
  const portrait = MathUtils.clamp((1.2 - aspect) / 0.65, 0, 1)
  if (!showBothArms) {
    // The launch is a two-subject shot, not a caster close-up. On phones
    // turn toward the shot axis instead of cropping the monster off the side.
    const depth = Math.abs(caster.z - impact.z)
    const x = side * MathUtils.lerp(CAMERA_SIDE_X, 11.8, portrait)
    // Grounded mid-range effects read best from the open side of the L pose.
    // Keep the deeper shoulder shot on phones and for long-range finishers.
    const sideRead = MathUtils.smoothstep(aspect, 1.02, 1.36) *
      (1 - MathUtils.smoothstep(depth, 8, 18))
    const back = 13 + portrait * 9 + Math.min(3, depth * 0.14) - 5.2 * sideRead
    position.set(x, 8.9 + portrait * 0.7, caster.z + back)
    look.set(
      MathUtils.lerp(caster.x, impact.x, 0.50),
      MathUtils.lerp(8.0, Math.max(8.0, impact.y), 0.42),
      MathUtils.lerp(caster.z, impact.z, MathUtils.lerp(0.40, 0.37, portrait)),
    )
    // Fit the near hero's head and feet, keeping spare space for the hit.
    const distance = position.distanceTo(caster)
    return MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(11.8 / distance)), 50, 66)
  }
  const x = side * CAMERA_SIDE_X
  const depth = impact.z - caster.z
  const cameraAdvance = MathUtils.lerp(12.8, 14.4, portrait)
  const advance = Math.min(Math.abs(depth) * 0.43, cameraAdvance)
  position.set(x, 8.2 + caster.y * 0.4, caster.z + Math.sign(depth) * advance)

  const casterYaw = Math.atan2(caster.x - x, caster.z - position.z)
  const impactYaw = Math.atan2(impact.x - x, impact.z - position.z)
  const sweep = yawDelta(casterYaw, impactYaw)
  const distance = Math.hypot(x - caster.x, advance)
  const halfHeight = MathUtils.lerp(10.1, 10.8, portrait) + 1.5
  const fov = MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(halfHeight / distance)), 47, 69)
  const horizontalHalfFov = Math.atan(Math.tan(MathUtils.degToRad(fov / 2)) * aspect)
  const aimLimit = Math.min(horizontalHalfFov * 0.2, MathUtils.degToRad(25))
  const aimYaw = casterYaw + MathUtils.clamp(sweep * 0.18, -aimLimit, aimLimit)
  look.set(
    x + Math.sin(aimYaw) * distance,
    caster.y + 7.2,
    position.z + Math.cos(aimYaw) * distance,
  )
  return fov
}
