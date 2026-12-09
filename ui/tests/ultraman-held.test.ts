import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HeldControls, holdKeys } from '../src/games/ultraman/heldControls.ts'

test('按住防守配合另一只手出拳或键盘，只有所有防守来源松开才撤防', () => {
  const inputs = new HeldControls()
  inputs.press(7, 'guard')
  assert.equal(inputs.release('KeyJ'), false)
  inputs.press('ShiftLeft', holdKeys.ShiftLeft!)
  inputs.release(7)
  assert.ok(inputs.has('guard'))
  inputs.release('ShiftLeft')
  assert.equal(inputs.has('guard'), false)
})

test('移动、蓄力和焦点丢失都按输入来源结算', () => {
  const inputs = new HeldControls()
  inputs.press(1, 'left'); inputs.press(2, 'right')
  assert.equal(inputs.lean, 0)
  inputs.release(2); assert.equal(inputs.lean, -1)
  assert.ok(inputs.press(3, 'beam'))
  assert.equal(inputs.press('Space', holdKeys.Space!), false)
  inputs.release(3); assert.ok(inputs.has('beam'))
  inputs.clear()
  assert.equal(inputs.has('beam'), false); assert.equal(inputs.lean, 0)
})
