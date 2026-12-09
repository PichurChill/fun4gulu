import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BattleRenderBudget, renderSettings } from '../src/games/ultraman/renderBudget.ts'

test('iPhone 大视口只使用像素预算，台式机保持原渲染配置', () => {
  const pixels = 430 * 932
  const phone = renderSettings('balanced', 430, 932, 3)
  assert.ok(phone.dpr ** 2 * pixels <= 760_000)
  assert.equal(phone.dpr, 1.25)
  assert.ok(phone.dpr ** 2 < 2 ** 2 * 0.4)
  const landscape = renderSettings('performance', 932, 430, 3)
  assert.equal(landscape.bloom, 0)
  assert.deepEqual(renderSettings('desktop', 1920, 1080, 3), { dpr: 2, bloom: 0.5, shadowMs: 0 })
})

test('瞬间卡顿不换档，持续超时降档，稳定恢复才升档', () => {
  const budget = new BattleRenderBudget(true)
  assert.equal(budget.tier, 'balanced')
  budget.observe(130)
  for (let i = 0; i < 40; i++) budget.observe(17)
  assert.equal(budget.tier, 'balanced')
  for (let i = 0; i < 75; i++) budget.observe(30)
  assert.equal(budget.tier, 'performance')
  for (let i = 0; i < 180; i++) budget.observe(16.7)
  assert.equal(budget.tier, 'performance')
  for (let i = 0; i < 180; i++) budget.observe(16.7)
  assert.equal(budget.tier, 'balanced')
})

test('后台恢复的长间隔不进入掉帧统计，桌面不动态换档', () => {
  const budget = new BattleRenderBudget(true)
  const desktop = new BattleRenderBudget(false)
  for (let i = 0; i < 100; i++) {
    budget.observe(1000)
    desktop.observe(30)
  }
  assert.equal(budget.tier, 'balanced')
  assert.equal(desktop.tier, 'desktop')
})
