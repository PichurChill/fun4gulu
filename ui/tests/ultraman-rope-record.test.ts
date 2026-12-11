import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dayKey,
  loadJournal,
  trainingDates,
  combinedBook,
  addPractice,
  cycleDay,
  cleanCycles,
  roundClock,
  type RopeBook,
  freshRun,
  emptyDay,
  recordHop,
  total,
  parseBook,
  validGoal,
} from '../src/games/ultraman-rope/record.ts'

test('合作可同时完成各自的一跳；双摇按一跳两分；相同事件不重复入账', () => {
  const run = freshRun(),
    day = emptyDay(100)
  assert.ok(recordHop(run, day, 0, 1000, true))
  assert.ok(recordHop(run, day, 1, 1000, false))
  assert.ok(!recordHop(run, day, 0, 1000, true))
  assert.deepEqual(run.jumps, [1, 1])
  assert.equal(run.points, 3)
  assert.equal(day.points, 3)
  assert.equal(total(day.jumps), 2)
  assert.ok(recordHop(run, day, 0, 1550, false))
  assert.equal(run.best, 2)
  assert.ok(recordHop(run, day, 0, 3550, false))
  assert.equal(run.streaks[0], 1)
})

test('场次归零不抹掉当日记录；损坏的一天不破坏其余历史', () => {
  const day = emptyDay(25)
  recordHop(freshRun(), day, 0, 0, false)
  recordHop(freshRun(), day, 1, 0, true)
  const key = dayKey(new Date(2026, 0, 2, 0, 1))
  assert.equal(key, '2026-01-02')
  assert.deepEqual(day.jumps, [1, 1])
  const parsed = parseBook(JSON.parse(JSON.stringify({ [key]: day, '2026-01-03': { points: -1 } })))
  assert.deepEqual(Object.keys(parsed), [key])
  assert.deepEqual(parsed[key], day)
  assert.ok(validGoal(3000))
  assert.ok(!validGoal(3001))
  assert.ok(!validGoal(0))
})

test('午夜切分练习时间、不重复计场，旧格式保留', () => {
  const book: RopeBook = {}
  const midnight = new Date(2026, 1, 17).getTime()
  addPractice(book, midnight - 1234, midnight + 876, 100, true)
  addPractice(book, midnight + 1000, midnight + 2000, 100, false)
  assert.equal(book['2026-02-16']?.elapsed, 1234)
  assert.equal(book['2026-02-16']?.sessions, 1)
  assert.equal(book['2026-02-17']?.elapsed, 1876)
  assert.equal(book['2026-02-17']?.sessions, 0)
  assert.equal(roundClock(125990), '02:05')
  const legacy = { jumps: [10, 0], points: 12, best: 5, goal: 100 }
  assert.deepEqual(parseBook({ '2026-02-15': legacy })['2026-02-15'], {
    ...legacy,
    elapsed: 0,
    sessions: 0,
  })
})
test('百日周期按自然日，不受小时数和夏令时影响', () => {
  assert.equal(cycleDay('2026-01-01', '2026-04-10'), 100)
  assert.equal(cycleDay('2026-01-01', '2026-04-11'), 101)
  assert.deepEqual(cleanCycles(['broken'], '2026-01-01'), ['2026-01-01'])
  assert.deepEqual(cleanCycles(['2026-04-11', '2026-01-01', '2026-04-11'], ''), [
    '2026-01-01',
    '2026-04-11',
  ])
})

test('稀疏训练日和同日开新周期分别记账，旧版记录仍可回顾', () => {
  const a = { ...emptyDay(100), jumps: [1, 0] as [number, number], points: 2 }
  const b = { ...emptyDay(100), jumps: [0, 1] as [number, number], points: 1 }
  const cycles = loadJournal(
    null,
    { '2026-01-01': a, '2026-12-10': b },
    ['2026-01-01'],
    '2026-12-10',
  )
  assert.equal(trainingDates(cycles[0]!.book).length, 2)
  cycles.push({ start: '2026-12-10', book: { '2026-12-10': a } })
  assert.equal(combinedBook(cycles)['2026-12-10']!.points, 3)
  assert.equal(cycles[1]!.book['2026-12-10']!.points, 2)
})
