/** Jumps measure physical repetitions. Points measure passes towards the daily goal. */
export type Slot = 0 | 1
export type Duo<T> = [T, T]
export interface RopeDay {
  jumps: Duo<number>
  points: number
  best: number
  goal: number
  elapsed: number
  sessions: number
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
export const emptyDay = (goal: number): RopeDay => ({
  jumps: [0, 0],
  points: 0,
  best: 0,
  goal,
  elapsed: 0,
  sessions: 0,
})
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
    book[k] = {
      jumps: [v.jumps[0], v.jumps[1]],
      points: v.points,
      best: v.best,
      goal: v.goal,
      elapsed: count(v.elapsed) ? v.elapsed : 0,
      sessions: count(v.sessions) ? v.sessions : 0,
    }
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
  // The detector already validates each cycle; a second rate limit drops fast repetitions.
  if (!Number.isFinite(now) || delta <= 0) return false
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

export const CYCLE_DAYS = 100
function ordinal(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN
  return Date.parse(key + 'T00:00:00Z') / 86_400_000
}
export function cycleDay(start: string, day: string) {
  return ordinal(day) - ordinal(start) + 1
}
export function cleanCycles(raw: unknown, fallback: string) {
  return Array.isArray(raw) &&
    raw.length &&
    raw.every((k) => typeof k === 'string' && Number.isFinite(ordinal(k)))
    ? [...new Set(raw as string[])].sort()
    : [fallback]
}
export function roundClock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return (
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  )
}
export function addPractice(
  book: RopeBook,
  from: number,
  to: number,
  goal: number,
  newSession: boolean,
) {
  if (!(to > from)) return
  for (let at = from; at < to; ) {
    const date = new Date(at)
    const key = dayKey(date)
    date.setHours(24, 0, 0, 0)
    const end = Math.min(to, date.getTime())
    const entry = book[key] ?? (book[key] = emptyDay(goal))
    entry.elapsed += end - at
    if (newSession) {
      entry.sessions++
      newSession = false
    }
    at = end
  }
}

export interface RopeCycle {
  start: string
  book: RopeBook
}

export function loadJournal(
  raw: unknown,
  legacy: RopeBook,
  starts: string[],
  today: string,
): RopeCycle[] {
  if (
    Array.isArray(raw) &&
    raw.length &&
    raw.every((row) => row && Number.isFinite(ordinal(row.start)) && row.book)
  ) {
    return raw.map((row) => ({ start: row.start, book: parseBook(row.book) }))
  }
  const cycles = (starts.length ? starts : [today]).map((start) => ({
    start,
    book: {} as RopeBook,
  }))
  for (const [date, record] of Object.entries(legacy)) {
    const cycle = cycles.filter((c) => c.start <= date).at(-1) ?? cycles[0]!
    cycle.book[date] = record
  }
  return cycles
}

export const trainingDates = (book: RopeBook) =>
  Object.keys(book)
    .filter((key) => book[key]!.points > 0)
    .sort()

export function combinedBook(cycles: RopeCycle[]): RopeBook {
  const result: RopeBook = {}
  for (const cycle of cycles)
    for (const [key, day] of Object.entries(cycle.book)) {
      const entry = (result[key] ??= emptyDay(day.goal))
      entry.jumps[0] += day.jumps[0]
      entry.jumps[1] += day.jumps[1]
      entry.points += day.points
      entry.elapsed += day.elapsed
      entry.sessions += day.sessions
      entry.best = Math.max(entry.best, day.best)
      entry.goal = day.goal
    }
  return result
}
