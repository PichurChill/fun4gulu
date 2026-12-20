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
  // 贴身时沿原镜距绕肩，给膝肘和怪兽的受击面留出侧向视角。
  const shoulder = MathUtils.lerp(12, 19, wide)
  const behind = 21.1 + tall * 4.4 + giant * 0.5 + Math.min(depth * 0.15, 4)
  const angle = (1 - MathUtils.smoothstep(depth - kaijuExtent, 8, 16)) * MathUtils.degToRad(15)
  const sin = Math.sin(angle), cos = Math.cos(angle)
  camera.set(
    heroX * 0.58 + kaijuX * 0.10 + shoulder * cos + behind * sin,
    8.7 + tall * 1.4 + giant * 0.20,
    stageHeroZ + behind * cos - shoulder * sin,
  )
  look.set(
    heroX * 0.40 + kaijuX * 0.32,
    7.8 + tall * 0.3 + Math.max(0, kaijuHeight - 16) * 0.29,
    stageHeroZ - depth * 0.44,
  )
  return 46 + giant * 0.4
}

// A stable framing envelope includes enough headroom for a normal hop, but is
// intentionally independent of the current animation/IK pose.
const HERO_PROFILE: ReadonlyArray<Readonly<[number, number, number]>> = [
  [-2.9, 8.0, 0], [2.9, 8.0, 0], [0, 16.2, 0], [0, 0, 1.0],
]

/**
 * The shoulder angle tells the story; keep that axis and only dolly far enough
 * to bring the outer silhouettes inside the shot. Points are rig-local samples
 * prepared on model load (not a per-frame Box3 of animated geometry).
 */
export function fitFightSilhouettes(
  camera: Vector3,
  look: Vector3,
  aspect: number,
  verticalFov: number,
  heroX: number,
  heroZ: number,
  kaijuX: number,
  kaijuZ: number,
  kaijuProfile: readonly Vector3[],
): void {
  const dx = look.x - camera.x
  const dy = look.y - camera.y
  const dz = look.z - camera.z
  const span = Math.hypot(dx, dy, dz)
  const plane = Math.hypot(dx, dz)
  if (plane < 0.001) return
  const fx = dx / span, fy = dy / span, fz = dz / span
  const rx = -dz / plane, rz = dx / plane
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy
  const tangent = Math.tan(MathUtils.degToRad(verticalFov * 0.5))
  const apertureX = tangent * aspect * 0.94
  const invY = 1 / (tangent * 0.86)
  let retreatY = 0
  let minTruck = -Infinity, maxTruck = Infinity
  for (let i = 0; i < HERO_PROFILE.length + kaijuProfile.length; i++) {
    let x: number, y: number, z: number
    if (i < HERO_PROFILE.length) {
      const p = HERO_PROFILE[i]!
      x = heroX + p[0]; y = p[1]; z = heroZ + p[2]
    } else {
      const p = kaijuProfile[i - HERO_PROFILE.length]!
      x = kaijuX + p.x; y = p.y; z = kaijuZ + p.z
    }
    x -= camera.x; y -= camera.y; z -= camera.z
    const sx = x * rx + z * rz
    const sy = Math.abs(x * ux + y * uy + z * uz)
    const depth = x * fx + y * fy + z * fz
    retreatY = Math.max(retreatY, sy * invY - depth)
    minTruck = Math.max(minTruck, sx - apertureX * depth)
    maxTruck = Math.min(maxTruck, sx + apertureX * depth)
  }
  // Re-center an asymmetrical silhouette first, without panning/rotating the
  // shoulder axis or zooming away simply because a boss reaches to one side.
  const maxShift = 3.2
  const retreatX = Math.max(
    (minTruck - maxTruck) / (2 * apertureX),
    (minTruck - maxShift) / apertureX,
    (-maxShift - maxTruck) / apertureX,
  )
  // Preserve readable body size even in extremely narrow embedded viewports.
  const retreat = Math.min(11, Math.max(retreatY, retreatX))
  const left = minTruck - apertureX * retreat
  const right = maxTruck + apertureX * retreat
  const truck = MathUtils.clamp(
    left <= right ? MathUtils.clamp(0, left, right) : (left + right) * 0.5,
    -maxShift, maxShift,
  )
  camera.set(camera.x + rx * truck - fx * retreat, camera.y - fy * retreat, camera.z + rz * truck - fz * retreat)
  look.x += rx * truck
  look.z += rz * truck
}
