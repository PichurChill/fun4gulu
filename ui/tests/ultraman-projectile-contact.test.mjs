import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { Group, Scene, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { UltramanGameEngine } = load('../src/games/ultraman/engine.ts')
const { KaijuController } = load('../src/games/ultraman/monsters.ts')
const { heroFireballContact, shotContact } = load('../src/games/ultraman/projectileContact.ts')
const v = (x, y, z) => new Vector3(x, y, z)

function shot(kind, pos, vel, opts = {}) {
  return { kind, pos, vel, damage: 18, fromHero: kind !== 'kaiju-fireball',
    radius: 2.9, age: 0, maxAge: 2, hitTriggered: false, ...opts }
}
function engine(shots) {
  const e = Object.create(UltramanGameEngine.prototype)
  const calls = []
  const kaiju = new KaijuController(new Scene(), true)
  kaiju.snapToPosition(0, -12)
  kaiju.hurtBoxes.mid.set(v(-2, 6, -2), v(2, 11, 2))
  const noOp = () => {}
  Object.assign(e, {
    phase: 'fighting', battleStage: 'ranged', hero: { root: new Group(), action: 'idle', getAction() { return this.action } }, kaiju, score: 0,
    dodgedProjectiles: new WeakSet(), manualDodgeStep: null,
    effects: { projectiles: shots, spawnBurst: noOp, spawnImpactRing: noOp },
    audio: { playDeflect: () => calls.push(['shatter']) },
    gainEnergy: noOp, spawnFloatingAtWorld: noOp,
    applyAttackOnHero: (...args) => calls.push(['hero', ...args]),
    applyDamageToMonster: (...args) => calls.push(['kaiju', ...args]),
    triggerPerfectDodge: () => calls.push(['dodge']),
  })
  return { e, calls }
}

test('flying shot crosses both body faces in one tick and still hits only once', () => {
  const fireball = shot('kaiju-fireball', v(0, 9, -5), v(0, 0, 60))
  const { e, calls } = engine([fireball])
  e.resolveProjectileContacts(0.2)
  e.resolveProjectileContacts(0.2)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['hero', 18, 'fireball', 0])
})

test('lateral and vertical offsets miss; crouching can slip below an elevated trajectory', () => {
  assert.equal(heroFireballContact(v(8, 9, -5), v(8, 9, 5), 0, 0, 0, false, 1), null)
  assert.equal(heroFireballContact(v(0, 19, -5), v(0, 19, 5), 0, 0, 0, false, 1), null)
  assert.equal(heroFireballContact(v(0, 10, -5), v(0, 10, 5), 0, 0, 0, true, 1), null)
  const near = shot('kaiju-fireball', v(4, 9, -5), v(0, 0, 60))
  const { e, calls } = engine([near])
  e.resolveProjectileContacts(0.2)
  assert.deepEqual(calls, [], 'passive wide miss is not a rewarded dodge')
  e.hero.action = 'dodge-right'
  e.resolveProjectileContacts(0.2)
  assert.deepEqual(calls, [['dodge']])
  assert.equal(near.hitTriggered, false, 'dodge does not abruptly remove the visual')
  e.hero.root.position.x = 4
  e.resolveProjectileContacts(0.2)
  assert.deepEqual(calls, [['dodge']], 'no repeat reward or late contact from the same shot')
})

test('kaiju contact is not depth-only and expired shots cannot hit', () => {
  const central = shot('palm-bolt', v(0, 9, 0), v(0, 0, -80))
  const wide = shot('palm-bolt', v(9, 9, 0), v(0, 0, -80))
  const expired = shot('palm-bolt', v(0, 9, 0), v(0, 0, -80), { age: 1.98 })
  const { e, calls } = engine([central, wide, expired])
  e.resolveProjectileContacts(0.2)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'kaiju')
  assert.equal(calls[0][5].height, 'mid')
})

test('opposing shots intercept between samples; different heights do not', () => {
  assert.equal(shotContact(v(0, 0, 0), v(0, 0, -10), v(0, 6, -10), v(0, 6, 0), 2), null)
  const a = shot('ultra-disc', v(0, 9, 0), v(0, 0, -60))
  const b = shot('kaiju-fireball', v(0, 9, -9), v(0, 0, 60))
  const { e, calls } = engine([a, b])
  e.resolveProjectileContacts(0.16)
  assert.deepEqual(calls.map(c => c[0]), ['shatter', 'kaiju'])
  assert.equal(b.hitTriggered, true)

  const bolt = shot('palm-bolt', v(0, 9, 0), v(0, 0, -60))
  const enemy = shot('kaiju-fireball', v(0, 9, -9), v(0, 0, 60))
  const trade = engine([bolt, enemy])
  trade.e.resolveProjectileContacts(0.16)
  assert.deepEqual(trade.calls, [['shatter']])
  assert.equal(bolt.hitTriggered, true)
})
