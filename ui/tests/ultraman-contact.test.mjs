import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
import { Group, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { UltramanGameEngine } = load('../src/games/ultraman/engine.ts')
const { UltramanSplitPvpEngine } = load('../src/games/ultraman/pvpEngine.ts')
const { HeroController } = load('../src/games/ultraman/hero.ts')
const { KaijuEncounter } = load('../src/games/ultraman/encounter.ts')
const { MONSTER_WAVES } = load('../src/games/ultraman/monsters.ts')
const { ConfirmedPunchChain } = load('../src/games/ultraman/punchChain.ts')
const { STRIKE_TIMING, CAMERA_STRIKE_PHASE, KEYBOARD_STRIKE_PHASE } = load('../src/games/ultraman/strikeTiming.ts')
const { ImpactClock } = load('../src/games/ultraman/impactClock.ts')

test('split fighters release once at their own extension frame and lose interrupted strikes', () => {
  const engine = Object.create(UltramanSplitPvpEngine.prototype)
  const releases = []
  const fighters = [0, 1].map(slot => ({
    slot, hp: 100, profile: { burstColor: 0xffffff },
    hero: {
      isStrikeRecovering: () => false,
      triggerStrike(action) { this.action = action; this.progress = 0 },
      getAction() { return this.action },
      getStrikeContactInfo() { return { progress: this.progress } },
      getKnucklePosition: () => new Vector3(),
      getFootOrigin: () => new Vector3(),
      getTargetCenter: () => new Vector3(),
    },
    effects: {
      isHeroBeamActive: () => false,
      spawnPunchWave: () => releases.push([slot, 'punch']),
      spawnKickWave: () => releases.push([slot, 'kick']),
      spawnBurst() {}, spawnMeleeSlash() {},
    },
  }))
  Object.assign(engine, {
    phase: 'fighting', splitMode: 'versus', combatStyle: 'melee-only', fighters,
    getDamageMul: () => 1, audio: { playSwing() {} }, showFighterBanner() {},
  })
  engine.executePunch(0, 'left')
  engine.executeKick(1, 'right', true)
  function advance(progress) {
    for (const fighter of fighters) {
      fighter.hero.progress = progress
      engine.releaseStrike(fighter)
    }
  }
  advance(CAMERA_STRIKE_PHASE.peak - 0.01)
  assert.deepEqual(releases, [])
  advance(CAMERA_STRIKE_PHASE.peak)
  assert.deepEqual(releases, [[1, 'kick']])
  advance(KEYBOARD_STRIKE_PHASE.peak)
  advance(0.9)
  assert.deepEqual(releases, [[1, 'kick'], [0, 'punch']])

  engine.executePunch(0, 'right')
  fighters[0].hero.action = 'hit'
  advance(0.1)
  fighters[0].hero.action = 'punch-right'
  advance(0.5)
  assert.equal(fighters[0].pendingStrike, null)
  assert.equal(releases.length, 2)
})

test('impact time integrates identically at 20, 60 and 120 Hz without stacking simultaneous hits', () => {
  for (const fps of [20, 60, 120]) {
    const clock = new ImpactClock()
    clock.hit(0.068)
    clock.hit(0.014)
    let elapsed = 0
    for (let i = 0; i < fps; i++) elapsed += clock.advance(1 / fps)
    assert.ok(Math.abs(elapsed - (1 - 0.068 * 0.84)) < 1e-10)
    assert.equal(clock.recoil, 0)
  }
})

test('attack guidance lasts through the contact frame for each windup and disappears on interruption', () => {
  for (const practice of [true, false]) {
    for (const attack of ['melee-high', 'charge', 'fireball']) {
      const encounter = new KaijuEncounter()
      encounter.forceAttack(attack, 0)
      let previous = 0
      let strike = false
      for (let i = 0; i < 180; i++) {
        const event = encounter.advance(1 / 60, true, 1, 0, MONSTER_WAVES[0], undefined, 1, practice)
        if (event === 'strike') {
          strike = true
          assert.equal(encounter.warningProgress, null)
          assert.ok(previous > 0.98)
          break
        }
        assert.ok(encounter.warningProgress > previous)
        previous = encounter.warningProgress
      }
      assert.ok(strike)
      encounter.forceAttack(attack, 0)
      encounter.enter('staggered')
      assert.equal(encounter.warningProgress, null)
    }
  }
})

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
      isKick: false, strength: isFinisher ? 1 : 0.68, action, previousPoint: new Vector3(0, 2, 3), previousProgress: 0.17,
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

test('camera punches retain only the latest intent and never fire after expiry or a stage change', () => {
  const fired = []
  let recovering = true
  const engine = Object.assign(Object.create(UltramanGameEngine.prototype), {
    elapsedTime: 0, manualPunchCycle: 0, gameMode: 'practice',
    hero: { isStrikeRecovering: () => recovering, isRecoveringFromCameraStrike: () => recovering },
    effects: { isHeroBeamActive: () => false },
    executePunch: (...args) => fired.push(args),
  })
  const jab = { punch: 'left', punchStyle: 'jab', punchHeight: 'high', punchPower: 0.85 }
  engine.dispatchCameraStrike(jab, null)
  engine.elapsedTime = 0.05
  engine.dispatchCameraStrike({ ...jab, punch: 'right', punchStyle: 'hook', punchHeight: 'low' }, null)
  engine.flushCombatInput(true)
  assert.deepEqual(fired, [])
  recovering = false
  engine.elapsedTime = 0.14
  engine.flushCombatInput(true)
  engine.flushCombatInput(true)
  assert.deepEqual(fired, [['right', 'hook', 0.85, 'low', true]])
  assert.equal(engine.manualPunchCycle, 0)
  for (const freeCombat of [true, false]) {
    recovering = true
    engine.dispatchCameraStrike(jab, null)
    if (freeCombat) engine.elapsedTime += 0.16
    recovering = false
    engine.flushCombatInput(freeCombat)
    engine.flushCombatInput(true)
    assert.equal(fired.length, 1)
  }
})

test('solo jab preserves the full contact sweep and accepts a fast follow-up even on a miss', () => {
  const hero = new HeroController(new Group())
  for (const instant of [true, false]) {
    hero.triggerBattlePunch('punch-left', instant, 'mid')
    hero.actionTime = hero.getStrikeWindow()[1] * hero.actionDuration
    assert.equal(hero.isStrikeRecovering(), true)
    hero.actionTime = instant ? 0.19 : 0.26
    hero.cameraStrikeRecovery = 0
    assert.equal(hero.isStrikeRecovering(), false)
    hero.triggerBattlePunch('punch-heavy', instant, 'high')
    hero.actionTime = instant ? 0.19 : 0.26
    assert.equal(hero.isStrikeRecovering(), true)
  }
})

test('kick buffer follows the last input, and defensive actions cancel it', () => {
  const kicks = []
  let locked = true
  const e = Object.assign(Object.create(UltramanGameEngine.prototype), {
    phase: 'fighting', battleStage: 'melee', elapsedTime: 0,
    effects: { isHeroBeamActive: () => false },
    hero: { isRecoveringFromCameraStrike: () => locked, triggerAction() {} },
    executeKick: (...args) => kicks.push(args),
  })
  const punch = { punch: 'left', punchStyle: 'jab', punchPower: 1, punchHeight: 'high', kickStyle: 'roundhouse' }
  for (const cancel of [() => e.setManualGuard(true), () => e.setManualLean(-1), () => {}]) {
    locked = true
    e.dispatchCameraStrike(punch, null)
    e.dispatchCameraStrike(punch, 'right')
    cancel()
    locked = false
    e.flushCombatInput(true)
    e.flushCombatInput(true)
    e.setManualGuard(false)
  }
  assert.deepEqual(kicks, [['right', 'roundhouse', true]])
})

test('lateral recoil follows the striking hand, respects the strongest hit and returns to center', () => {
  const clock = new ImpactClock()
  clock.hit(0.068, 'left')
  clock.hit(0.014, 'right')
  clock.advance(0.05)
  const left = clock.lateralRecoil
  assert.ok(left < 0)
  clock.advance(0.2)
  assert.ok(clock.lateralRecoil === 0)
  clock.hit(0.068, 'right')
  clock.advance(0.05)
  assert.equal(clock.lateralRecoil, -left)
  clock.reset()
  assert.equal(clock.lateralRecoil, 0)
})

test('knuckle trail duration follows time at different refresh rates and resets on same-hand chains', () => {
  const { BattleEffects } = load('../src/games/ultraman/effects.ts')
  for (const hz of [20, 30, 60, 120]) {
    let t = 0
    const hero = {
      getStrikeContactInfo: () => ({ limb: 'handL', progress: t }),
      getKnucklePosition: () => new Vector3(t, 0, 0),
    }
    const trail = {
      active: false, fade: 0, history: Array.from({ length: 10 }, () => new Vector3()),
      mesh: { material: { uniforms: { uColor: { value: { setHex() {} } }, uFade: {} } } },
    }
    const effects = Object.assign(Object.create(BattleEffects.prototype), {
      limbTrails: new Map(['handL','handR','footL','footR'].map(key => [key, key === 'handL' ? trail : { fade: 0 }])),
      writeRibbonGeometry() {},
    })
    for (let frame = 0; frame <= hz / 5; frame++) {
      t = frame / hz
      effects.updateLimbTrails(hero, 0, 1 / hz)
    }
    // 八段完整采样间隔加上从最近一次采样到当前帧的余量。
    assert.ok(trail.sampleAge >= 0 && trail.sampleAge < 1 / 80)
    for (let i = 1; i < trail.history.length; i++) {
      const age = t - trail.history[i].x
      assert.ok(Math.abs(age - (i - 1) / 80 - trail.sampleAge) < 1e-6)
    }
    t = 0.01
    effects.updateLimbTrails(hero, 0, 1 / hz)
    assert.ok(trail.history.every(p => p.x === 0.01))
  }
})

test('体感腿法直接驱动招式，键盘单独轮换，顶膝与回旋踢按真实招式结算', () => {
  const { e, hero, calls } = fixture()
  Object.assign(e, {
    gameMode: 'practice', battleStage: 'melee', practiceMasteredSet: new Set(),
    manualKickCycle: 0, lastMoveSeq: 0, heroProfile: { baseDamageMul: 1 }, counterBonusTimer: 0,
    effects: { ...e.effects, isHeroBeamActive: () => false, spawnBurst() {}, spawnImpactRing() {} },
    deflectNearbyFireballs: () => false,
  })
  hero.getLegStrikeOrigin = () => new Vector3(0, 6, 0)
  for (const [camera, style, action] of [
    [true, 'roundhouse', 'roundhouse-left'], [true, 'roundhouse', 'roundhouse-left'],
    [true, 'knee', 'knee-left'], [false, 'frontKick', 'kick-right'],
    [false, 'roundhouse', 'roundhouse-right'], [false, 'knee', 'knee-right'],
  ]) {
    hero.actionTime = 1
    hero.cameraStrikeRecovery = 0
    if (camera) e.dispatchCameraStrike({ kickStyle: style }, 'left')
    else e.triggerManualKick()
    assert.equal(hero.getAction(), action)
    assert.equal(e.lastMoveKey, style)
    hero.actionTime = hero.actionDuration * 0.3
    e.resolveMeleeContact()
    assert.equal(calls.filter(c => c[0] === 'triggerHitReaction').at(-1)[4], style)
  }
  assert.equal(e.combo, 6)
  assert.deepEqual([...e.practiceMasteredSet], ['roundhouse', 'knee', 'frontKick'])
})
