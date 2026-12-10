/** A physical hop is always one repetition, even for a double-under. Points count rope passes. */
export type Slot = 0 | 1
export type Duo<T> = [T, T]
export interface RopeDay {
  jumps: Duo<number>
  points: number
  best: number
  goal: number
}
export type RopeBook = Record<string, RopeDay>
export interface RopeRun {
  jumps: Duo<number>
  points: number
  streaks: Duo<number>
  best: number
  last: Duo<number>
}

export const DEFAULT_GOAL = 100
export const GOALS = [10, 25, 50, 100, 200, 300, 500, 1000, 2000, 3000]
export const freshRun = (): RopeRun => ({
  jumps: [0, 0],
  points: 0,
  streaks: [0, 0],
  best: 0,
  last: [-Infinity, -Infinity],
})
export const emptyDay = (goal: number): RopeDay => ({ jumps: [0, 0], points: 0, best: 0, goal })
export const total = (jumps: Duo<number>) => jumps[0] + jumps[1]
export function dayKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export const validGoal = (v: unknown): v is number =>
  Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 3000
const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
export function parseBook(raw: unknown): RopeBook {
  const book: RopeBook = {}
  if (!raw || typeof raw !== 'object') return book
  for (const [k, v] of Object.entries(raw)) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(k) ||
      !v ||
      !Array.isArray(v.jumps) ||
      v.jumps.length !== 2 ||
      !v.jumps.every(count) ||
      !count(v.points) ||
      !count(v.best) ||
      !validGoal(v.goal)
    )
      continue
    book[k] = { jumps: [v.jumps[0], v.jumps[1]], points: v.points, best: v.best, goal: v.goal }
  }
  return book
}

export function recordHop(
  run: RopeRun,
  day: RopeDay,
  slot: Slot,
  now: number,
  double: boolean,
): boolean {
  const delta = now - run.last[slot]
  // Suppress contact bounce and held-control repeat while allowing independent, simultaneous co-op.
  if (!Number.isFinite(now) || delta < 250) return false
  const points = double ? 2 : 1
  run.streaks[slot] = delta <= 1600 ? run.streaks[slot] + 1 : 1
  run.last[slot] = now
  run.jumps[slot]++
  run.points += points
  run.best = Math.max(run.best, run.streaks[slot])
  day.jumps[slot]++
  day.points += points
  day.best = Math.max(day.best, run.streaks[slot])
  return true
}
