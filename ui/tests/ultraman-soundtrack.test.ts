import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ULTRA_TRACK_KEYS,
  randomUltraTrack,
  rotateUltraTrack,
} from '../src/games/ultraman/soundtrack.ts'

test('每次打完换歌会避开当前曲目，且能覆盖全部曲库', () => {
  for (const current of ULTRA_TRACK_KEYS) {
    for (const r of [0, 0.25, 0.5, 0.75, 0.9999]) {
      const next = rotateUltraTrack(current, () => r)
      assert.notEqual(next, current)
      assert.ok((ULTRA_TRACK_KEYS as readonly string[]).includes(next))
    }
  }
})

test('玩家手动静音战斗曲（off）时打完仍保持关闭', () => {
  assert.equal(rotateUltraTrack('off', () => 0.3), 'off')
})

test('randomUltraTrack 不传排除项时可正常抽取首尾曲目', () => {
  assert.equal(randomUltraTrack(undefined, () => 0), ULTRA_TRACK_KEYS[0])
  assert.equal(
    randomUltraTrack(undefined, () => 0.999999),
    ULTRA_TRACK_KEYS[ULTRA_TRACK_KEYS.length - 1],
  )
})
