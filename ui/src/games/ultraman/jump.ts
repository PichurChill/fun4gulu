import type { PoseLandmark } from './types'

function visible(point?: PoseLandmark): point is PoseLandmark {
  return (
    !!point &&
    (point.visibility ?? 1) >= 0.45 &&
    point.x >= 0 &&
    point.x <= 1 &&
    point.y >= 0 &&
    point.y <= 1
  )
}

export function canTrackFeet(points: PoseLandmark[] | null): boolean {
  return !!points && [23, 24, 25, 26, 27, 28, 31, 32].every((index) => visible(points[index]))
}
