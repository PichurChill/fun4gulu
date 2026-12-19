export interface FingerPoint {
  x: number
  y: number
}
export interface FingerSample extends FingerPoint {
  time: number
}

export function keyAt(x: number): number | null {
  return Number.isFinite(x) && x >= -1e-8 && x <= 1 + 1e-8
    ? Math.max(0, Math.min(4, Math.floor(x * 5)))
    : null
}
