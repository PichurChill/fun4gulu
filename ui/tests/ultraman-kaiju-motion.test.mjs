import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { Group, Scene, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { KaijuController, MONSTER_WAVES } = load('../src/games/ultraman/monsters.ts')

// Exercise the production controller transform and shader-uniform path without a GPU.
function fixture(state = 'hit') {
  const k = new KaijuController(new Scene(), true)
  k.model = new Group()
  k.spec = MONSTER_WAVES[0]
  k.snapToPosition(0, -6)
  k.encounter.enter(state)
  const step = (dt, clock = k.encounter.time + dt) => {
    k.encounter.time += dt
    k.update(dt, clock, 0)
  }
  return { k, step }
}

test('body contact loads quickly, scales with force and settles without sliding afterwards', () => {
  function sample(strength) {
    const { k, step } = fixture()
    k.triggerHitReaction(strength, 'left', 'mid')
    step(0.08)
    const displacement = -6 - k.root.position.z
    step(0.28)
    assert.ok(Math.abs(-6 - k.root.position.z) < 0.0001)
    return displacement
  }
  assert.ok(sample(1) > sample(0.6) * 1.45)
})

test('high and low reactions have different silhouette; beam pressure never borrows a previous jab side', () => {
  const { k, step } = fixture()
  k.triggerHitReaction(1, 'left', 'high')
  step(0.08)
  assert.ok(k.root.rotation.x < 0 && k.root.rotation.y > 0)
  k.triggerHitReaction(1, 'right', 'low')
  step(0.08)
  assert.ok(k.root.position.y < 0 && k.root.rotation.x > 0 && k.root.rotation.y < 0)
  k.receiveBeamPulse()
  step(0.02)
  assert.equal(Math.abs(k.root.rotation.y), 0)
  assert.equal(Math.abs(k.root.rotation.z), 0)
})

test('blocked punch stays on guard, no damage flash, and shield tell wins over enrage', () => {
  const { k, step } = fixture('guarding')
  k.encounter.enraged = true
  k.receiveGuardContact('left')
  step(0.05)
  assert.equal(k.encounter.state, 'guarding')
  assert.equal(k.hitFlash, 0)
  assert.equal(k.root.position.z, -6)
  assert.equal(k.uRimColor.value.getHex(), 0x60a5fa)
  assert.ok(k.uRimStrength.value > 1.2)
  step(0.23)
  assert.equal(k.uRimStrength.value, 1.2)
})

test('attack warning grows monotonically to contact anticipation, independent of global clock', () => {
  const { k, step } = fixture('windup')
  let previous = 0
  for (let i = 0; i < 24; i++) {
    step(0.06, 500 - i)
    assert.ok(k.uRimStrength.value >= previous)
    previous = k.uRimStrength.value
  }
  assert.ok(previous > 2)
})

test('beam impact follows animated body-space anchor rather than gameplay front extent', () => {
  const { k } = fixture()
  const chest = new Group()
  k.root.add(chest)
  k.beamAnchorFrame = chest
  k.beamAnchor.set(0, 9, 0.5)
  chest.position.z = 1.5
  k.frontExtentZ = 12
  const out = new Vector3()
  assert.equal(k.getBeamImpactPoint(out), out)
  assert.equal(out.z, -4)
  assert.ok(k.getTargetCenter().z > out.z + 5)
  chest.position.z -= 0.8
  assert.ok(Math.abs(k.getBeamImpactPoint(out).z - (-4.8)) < 0.0001)
})

test('同一落点的横扫、前蹬、上勾和顶膝带动不同部位，破防追击仍有退步', () => {
  function sample(style, side = 'left', state = 'hit') {
    const { k, step } = fixture(state)
    k.triggerHitReaction(1, side, 'mid', style)
    step(0.075)
    const early = k.reaction
    step(0.14)
    const late = k.reaction
    step(0.4)
    assert.equal(k.root.position.z, -6)
    assert.equal(k.reaction.bend, 0)
    return { early, late }
  }
  const kick = sample('frontKick')
  const sweep = sample('roundhouse')
  assert.ok(kick.late.retreat > 2.5 && kick.late.retreat > kick.early.retreat)
  assert.ok(sweep.early.twist > kick.early.twist * 5)
  assert.equal(sweep.early.twist, -sample('roundhouse', 'right').early.twist)
  assert.ok(sample('uppercut').early.head < -0.45)
  assert.ok(sample('chop').early.head > 0.3)
  assert.ok(sample('knee').late.clutch > 0.45)
  for (const state of ['staggered', 'recovering', 'stunned']) {
    assert.equal(sample('frontKick', 'left', state).late.retreat, kick.late.retreat)
  }
})

test('连打从当前姿态衔接，光线和倒地接管动作', () => {
  const { k, step } = fixture()
  k.triggerHitReaction(1, 'left', 'high', 'hook')
  step(0.14)
  const pose = k.root.rotation.clone()
  const z = k.root.position.z
  k.triggerHitReaction(1, 'right', 'mid', 'uppercut')
  step(0)
  assert.ok(k.root.rotation.equals(pose))
  assert.equal(k.root.position.z, z)
  k.receiveBeamPulse()
  step(0.04)
  assert.equal(k.reaction.retreat, 0)
  k.triggerHitReaction(1, 'left', 'mid', 'frontKick')
  k.encounter.enter('dying')
  step(0.12)
  assert.equal(k.reaction.retreat, 0)
})
