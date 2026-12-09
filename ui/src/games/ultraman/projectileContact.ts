import type { Vector3 } from 'three'

/** Earliest intersection of a segment with an axis-aligned volume. */
export function boxContact(
  a: Vector3, b: Vector3,
  minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number,
): number | null {
  let enter = 0
  let exit = 1
  function clip(start: number, end: number, min: number, max: number) {
    const d = end - start
    if (Math.abs(d) < 1e-9) return start >= min && start <= max
    const t0 = (min - start) / d
    const t1 = (max - start) / d
    enter = Math.max(enter, Math.min(t0, t1))
    exit = Math.min(exit, Math.max(t0, t1))
    return enter <= exit
  }
  return clip(a.x, b.x, minX, maxX) && clip(a.y, b.y, minY, maxY) && clip(a.z, b.z, minZ, maxZ)
    ? enter : null
}

/** Relative motion: both shots move during the same normalized frame. */
export function shotContact(a: Vector3, b: Vector3, c: Vector3, d: Vector3, radius: number): number | null {
  const x = a.x - c.x, y = a.y - c.y, z = a.z - c.z
  const vx = b.x - d.x - x, vy = b.y - d.y - y, vz = b.z - d.z - z
  const k = x * x + y * y + z * z - radius * radius
  if (k <= 0) return 0
  const v = vx * vx + vy * vy + vz * vz
  if (v < 1e-9) return null
  const p = x * vx + y * vy + z * vz
  const discriminant = p * p - v * k
  if (p >= 0 || discriminant < 0) return null
  const t = (-p - Math.sqrt(discriminant)) / v
  return t <= 1 ? Math.max(0, t) : null
}

export function heroFireballContact(
  a: Vector3, b: Vector3, x: number, y: number, z: number, crouched: boolean, radius: number,
) {
  const halfWidth = (crouched ? 1.6 : 1.5) + radius
  return boxContact(a, b, x - halfWidth, x + halfWidth, y + 0.45 - radius,
    y + (crouched ? 6.9 : 13.8) + radius, z - 1.3 - radius, z + 1.3 + radius)
}
