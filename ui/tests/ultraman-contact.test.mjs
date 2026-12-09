import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
import { Group, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { UltramanGameEngine } = load('../src/games/ultraman/engine.ts')
const { HeroController } = load('../src/games/ultraman/hero.ts')
const { KaijuEncounter } = load('../src/games/ultraman/encounter.ts')
const { MONSTER_WAVES } = load('../src/games/ultraman/monsters.ts')
const { ConfirmedPunchChain } = load('../src/games/ultraman/punchChain.ts')
const { STRIKE_TIMING } = load('../src/games/ultraman/strikeTiming.ts')

// Exercise actual sweep dispatch, rules, hit-confirm and recovery without WebGL/audio.
function fixture() {
  const e = Object.create(UltramanGameEngine.prototype)
  const calls = []
  const output = new Proxy({}, { get: (_, key) => (...args) => calls.push([key, ...args]) })
  const hero = Object.create(HeroController.prototype)
  Object.assign(hero, { getKnucklePosition: () => new Vector3(0, 2, 0) })
  Object.assign(e, {
    phase: 'fighting', gameMode: 'story', waveIndex: 0, monsterHp: 1000, monsterMaxHp: 1000,
    heroProfile: { beamColor: 0xabc, burstColor: 0xbcf }, hero, elapsedTime: 1,
    combo: 0, maxCombo: 0, score: 0, punchChain: new ConfirmedPunchChain(),
    arena: output, audio: output, effects: output, addHitStop: output.addHitStop,
    showBanner: output.showBanner, gainEnergy: output.gainEnergy, emitHud() {},
    spawnFloatingAtWorld: output.spawnFloatingAtWorld,
    kaiju: {
      root: new Group(), encounter: new KaijuEncounter(), triggerHitReaction: output.triggerHitReaction, receiveGuardContact: output.receiveGuardContact,
      traceStrike: () => ({ height: 'mid', point: new Vector3() }),
    },
  })
  function punch(side, opts = {}) {
    const link = e.punchChain.begin(side, e.elapsedTime)
    const isFinisher = link === 3 || opts.style === 'uppercut'
    const action = 'punch-' + side
    const timing = STRIKE_TIMING[action]
    Object.assign(hero, {
      action, actionTime: timing.keyboard * 0.45, actionDuration: timing.keyboard,
      strikeChainTime: timing.keyboard * timing.chain, actionInstant: false, cameraStrikeRecovery: 0,
    })
    e.kaiju.traceStrike = opts.whiff ? () => null : () => ({ height: 'mid', point: new Vector3() })
    e.pendingMeleeStrike = {
      punchLink: link, damage: 30, impact: isFinisher ? 'heavy' : 'light',
      style: opts.style ?? 'jab', color: '#fff', isCritical: isFinisher, isFinisher,
      isKick: false, action, previousPoint: new Vector3(0, 2, 3), previousProgress: 0.17,
    }
    e.resolveMeleeContact() // Simulate a slow frame spanning the entire contact window.
    e.resolveMeleeContact() // Only one result is allowed per swing.
    return link
  }
  return { e, hero, calls, punch }
}

test('two alternating contacts prime one finisher; a raw uppercut is not a triple', () => {
  const { e, punch, calls } = fixture()
  assert.deepEqual(['left', 'right', 'left', 'right'].map(side => punch(side)), [1, 2, 3, 1])
  assert.equal(e.combo, 4)
  assert.equal(e.monsterHp, 880)
  assert.equal(calls.filter(c => c[0] === 'showBanner' && c[1] === 'bannerTriple').length, 1)
  punch('right', { style: 'uppercut' })
  assert.equal(calls.filter(c => c[0] === 'showBanner' && c[1] === 'bannerTriple').length, 1)
})

test('clean hit opens an earlier follow-up; missing after one link gets no reward and breaks it', () => {
  const { e, hero, punch, calls } = fixture()
  punch('left')
  hero.actionTime = hero.actionDuration * 0.55
  assert.equal(hero.isStrikeRecovering(), false)
  calls.length = 0
  punch('right', { whiff: true })
  hero.actionTime = hero.actionDuration * 0.55
  assert.equal(hero.isStrikeRecovering(), true)
  assert.equal(e.punchChain.count(e.elapsedTime), 0)
  assert.equal(e.combo, 1)
  assert.equal(e.monsterHp, 970)
  assert.deepEqual(calls, [])
  assert.equal(punch('left'), 1)
})

test('guard/illusion apply chip without hitstop, body recoil, energy or a faster follow-up', () => {
  for (const [state, hp, sound] of [['guarding', 990, 'playGuardBlock'], ['illusion', 992, 'playDeflect']]) {
    const { e, hero, calls, punch } = fixture()
    e.kaiju.encounter.enter(state)
    punch('left')
    assert.equal(e.monsterHp, hp)
    assert.equal(e.combo, 0)
    assert.equal(e.punchChain.count(e.elapsedTime), 0)
    assert.ok(calls.some(c => c[0] === sound))
    assert.equal(calls.some(c => c[0] === 'receiveGuardContact'), state === 'guarding')
    assert.ok(!calls.some(c => ['triggerHitReaction', 'gainEnergy', 'playImpact', 'addHitStop'].includes(c[0])))
    hero.actionTime = hero.actionDuration * 0.55
    assert.equal(hero.isStrikeRecovering(), true)
  }
})

test('block breaker really staggers, interrupts a vulnerable windup, but not a charge', () => {
  const { e, punch, calls } = fixture()
  e.kaiju.encounter.enter('guarding')
  punch('left', { style: 'chop' })
  assert.equal(e.kaiju.encounter.state, 'staggered')
  assert.ok(calls.some(c => c[0] === 'showBanner' && c[1] === 'bannerGuardBreak'))
  for (const [attack, after] of [['melee', 'staggered'], ['charge', 'windup']]) {
    e.kaiju.encounter.forceAttack(attack, 0)
    punch('right', { style: 'uppercut' })
    assert.equal(e.kaiju.encounter.state, after)
  }
})

test('disc interrupts windup but shield, absorption and decoy resolve their own rules instead', () => {
  const fighter = new KaijuEncounter()
  const boss = id => MONSTER_WAVES.find(s => s.id === id)
  fighter.forceAttack('melee', 0)
  assert.equal(fighter.receiveHit(30, 'disc', boss('zetton')).counterInterrupted, true)
  assert.equal(fighter.state, 'staggered')
  fighter.forceAttack('charge', 0)
  assert.equal(fighter.receiveHit(30, 'disc', boss('gomora-mecha')).counterInterrupted, false)
  assert.equal(fighter.state, 'windup')
  for (const kind of ['disc', 'bolt']) {
    fighter.enter('guarding')
    const shield = fighter.receiveHit(30, kind, boss('zetton'))
    assert.equal(shield.reflectedByShield, true)
    assert.equal(shield.counterInterrupted, false)
    assert.equal(fighter.state, 'guarding')
    fighter.enter('absorbing')
    const eye = fighter.receiveHit(30, kind, boss('ganq'))
    assert.equal(eye.absorbed, true)
    assert.equal(eye.counterInterrupted, false)
    assert.equal(fighter.state, 'absorbing')
  }
  fighter.enter('illusion')
  const decoy = fighter.receiveHit(30, 'disc', boss('baltan'))
  assert.equal(decoy.illusionBroken, true)
  assert.equal(decoy.counterInterrupted, false)
})

test('waiting too long or repeating the same hand resets the string', () => {
  const { e, punch } = fixture()
  assert.equal(punch('right'), 1)
  assert.equal(punch('right'), 1)
  assert.equal(punch('left'), 2)
  e.elapsedTime += 2
  assert.equal(punch('right'), 1)
})

test('a continuous ray reflected by Zetton queues a single retaliatory fireball', () => {
  const { e, calls } = fixture()
  e.waveIndex = MONSTER_WAVES.findIndex(s => s.id === 'zetton')
  e.kaiju.encounter.enter('guarding')
  e.kaiju.getAttackEmitOrigin = () => new Vector3(0, 8, 0)
  e.beamDamageTicksRemaining = 4
  e.applyDamageToMonster(30, '#fff', true, 'beam')
  assert.equal(e.beamDamageTicksRemaining, 0)
  assert.equal(e.monsterHp, 1000)
  assert.equal(calls.filter(c => c[0] === 'spawnKaijuFireball').length, 1)
  assert.equal(calls.filter(c => c[0] === 'stopHeroBeam').length, 2) // visual and audible streams both stop
})
