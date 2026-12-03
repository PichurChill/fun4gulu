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
  const x = side * CAMERA_SIDE_X
  const depth = impact.z - caster.z
  const cameraAdvance = showBothArms
    ? MathUtils.lerp(12.8, 14.4, portrait)
    : MathUtils.lerp(5.2, 9.5, portrait)
  const advance = Math.min(Math.abs(depth) * 0.43, cameraAdvance)
  position.set(x, 8.2 + caster.y * 0.4, caster.z + Math.sign(depth) * advance)

  const casterYaw = Math.atan2(caster.x - x, caster.z - position.z)
  const impactYaw = Math.atan2(impact.x - x, impact.z - position.z)
  const sweep = yawDelta(casterYaw, impactYaw)
  const distance = Math.hypot(x - caster.x, advance)
  const halfHeight = MathUtils.lerp(10.1, 10.8, portrait) + (showBothArms ? 1.5 : 0)
  const fov = MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(halfHeight / distance)), 47, 69)
  const horizontalHalfFov = Math.atan(Math.tan(MathUtils.degToRad(fov / 2)) * aspect)
  const aimLimit = Math.min(horizontalHalfFov * (showBothArms ? 0.2 : 0.58), MathUtils.degToRad(25))
  const aimYaw = casterYaw + MathUtils.clamp(sweep * (showBothArms ? 0.18 : 0.45), -aimLimit, aimLimit)
  look.set(
    x + Math.sin(aimYaw) * distance,
    caster.y + 7.2,
    position.z + Math.cos(aimYaw) * distance,
  )
  return fov
}

/** 同侧斜拍双人，沿前方拉开观察距离，避免一侧角色盖住另一侧。 */
export function frameTeamBeam(
  position: Vector3,
  look: Vector3,
  first: Vector3,
  second: Vector3,
  impact: Vector3,
  aspect: number,
  side: 1 | -1,
): number {
  const portrait = MathUtils.clamp((1.15 - aspect) / 0.6, 0, 1)
  const spread = Math.abs(first.x - second.x)
  const advance = 14.8 + spread * 0.34 + portrait * (4.5 + spread * 0.18)
  const x = side * CAMERA_SIDE_X
  const z = (first.z + second.z) * 0.5 - advance
  position.set(x, 9.1, z)

  const firstYaw = Math.atan2(first.x - x, first.z - z)
  const secondYaw = Math.atan2(second.x - x, second.z - z)
  const centerYaw = firstYaw + yawDelta(firstYaw, secondYaw) * 0.5
  const impactYaw = Math.atan2(impact.x - x, impact.z - z)
  const aimYaw = centerYaw + yawDelta(centerYaw, impactYaw) * 0.2 * (1 - portrait)
  look.set(
    x + Math.sin(aimYaw) * advance,
    (first.y + second.y) * 0.5 + 7.6,
    z + Math.cos(aimYaw) * advance,
  )
  return 55
}
