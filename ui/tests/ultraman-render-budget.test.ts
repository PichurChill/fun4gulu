import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BattleRenderBudget,
  renderSettings,
  resolveQualitySettings,
  shouldRenderBattleFrame,
} from '../src/games/ultraman/renderBudget.ts'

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

test('高速移动端保留约 60 次绘制，60/90Hz 不跳帧，桌面不受影响', () => {
  let last = -Infinity
  let frames = 0
  for (let i = 0; i < 120; i++) {
    const now = i * 1000 / 120
    if (!shouldRenderBattleFrame('balanced', 1000 / 120, now - last)) continue
    last = now
    frames++
  }
  assert.equal(frames, 60)
  for (const ms of [1000 / 90, 1000 / 60, 32]) {
    assert.equal(shouldRenderBattleFrame('balanced', ms, ms), true)
  }
  assert.equal(shouldRenderBattleFrame('desktop', 8.33, 8.33), true)
})

test('画质档位：手机超清跑满原生像素，高清均衡清晰，流畅关闭辉光，桌面不降质', () => {
  const autoPhone = resolveQualitySettings('auto', 'balanced', 932, 430, 3)
  assert.deepEqual(autoPhone, renderSettings('balanced', 932, 430, 3))

  const smoothPhone = resolveQualitySettings('performance', 'quality', 932, 430, 3)
  assert.equal(smoothPhone.dpr, 1)
  assert.equal(smoothPhone.bloom, 0)

  const hdPhone = resolveQualitySettings('high', 'performance', 932, 430, 3)
  assert.equal(hdPhone.dpr, 2)
  assert.equal(hdPhone.shadowMs, 0)
  assert.ok(hdPhone.bloom > 0)

  const ultraPhone = resolveQualitySettings('ultra', 'performance', 844, 390, 3)
  assert.equal(ultraPhone.dpr, 3)
  assert.equal(ultraPhone.shadowMs, 0)
  assert.equal(ultraPhone.bloom, 0.5)

  const ultraProMax = resolveQualitySettings('ultra', 'performance', 932, 430, 3)
  assert.ok(ultraProMax.dpr > 2.99)
  assert.equal(ultraProMax.shadowMs, 0)

  const ultraDesktop = resolveQualitySettings('ultra', 'desktop', 1920, 1080, 2)
  assert.deepEqual(ultraDesktop, { dpr: 2, bloom: 0.5, shadowMs: 0 })
})
