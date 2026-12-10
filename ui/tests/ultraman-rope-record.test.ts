import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dayKey,
  freshRun,
  emptyDay,
  recordHop,
  total,
  parseBook,
  validGoal,
} from '../src/games/ultraman-rope/record.ts'

test('合作可同时完成各自的一跳；双摇按一跳两分；长按或单次震荡不刷分', () => {
  const run = freshRun(),
    day = emptyDay(100)
  assert.ok(recordHop(run, day, 0, 1000, true))
  assert.ok(recordHop(run, day, 1, 1000, false))
  assert.ok(!recordHop(run, day, 0, 1050, true))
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
