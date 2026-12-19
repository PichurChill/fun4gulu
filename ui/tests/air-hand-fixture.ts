import type { Handedness, Landmark, TrackedHand } from '../src/games/air-piano/piano-fingers.ts'

export function handFixture(
  handedness: Handedness,
  curls: readonly number[] = [0, 0, 0, 0, 0],
  x = 0.5,
  y = 0.55,
  zoom = 1,
  roll = 0,
  tilt = 0,
): TrackedHand {
  const points: Landmark[] = [{ x: 0, y: 0, z: 0 }]
  const bases = [-0.042, -0.043, -0.012, 0.018, 0.045]
  const sizes = [0.067, 0.075, 0.084, 0.071, 0.055]
  for (let finger = 0; finger < 5; finger++) {
    const angle = curls[finger] ?? 0
    const bx = bases[finger]!
    const by = finger === 0 ? -0.015 : -0.07
    for (let j = 0; j < 4; j++) {
      const d = (j / 3) * sizes[finger]!
      points.push({
        x: bx - (finger === 0 ? d * 0.65 : 0),
        y: by - d * Math.cos(angle * Math.max(0, j - Number(finger === 0)) * 0.5),
        z: d * Math.sin(angle * Math.max(0, j - Number(finger === 0)) * 0.5),
      })
    }
  }
  return {
    handedness,
    aspect: 1,
    points: points.map((point) => {
      const px = point.x * (handedness === 'Left' ? -1 : 1)
      const py = point.y * Math.cos(tilt) - point.z * Math.sin(tilt)
      const pz = point.y * Math.sin(tilt) + point.z * Math.cos(tilt)
      return {
        x: x + zoom * (px * Math.cos(roll) - py * Math.sin(roll)),
        y: y + zoom * (px * Math.sin(roll) + py * Math.cos(roll)),
        z: pz * zoom,
      }
    }),
  }
}
