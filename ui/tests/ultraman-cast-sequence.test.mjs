import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'

const { UltramanGameEngine } = createJiti(import.meta.url)('../src/games/ultraman/engine.ts')

function fixture() {
  const engine = Object.create(UltramanGameEngine.prototype)
  const calls = []
  const invoke = label => (...args) => { calls.push([label, ...args]) }
  Object.assign(engine, {
    phase: 'fighting',
    battleStage: 'melee',
    combatStyle: 'full',
    gameMode: 'story',
    heroProfile: { id: "tiga", bannerKey: "Tiga", baseDamageMul: 1 },
    energy: 100,
    monsterHp: 180,
    waveIndex: 0,
    stageTimer: 0,
    canStartBeam: () => true,
    audio: { playHeroBeamPrime: invoke('prime'), playHeroBeamContact: invoke('contact-audio') },
    hero: { currentX: 1, triggerAction: invoke('pose'), getAction: () => 'combat' },
    kaiju: { encounter: { enter: invoke('monster-pose'), attack: 'fireball', state: 'idle' } },
    effects: { startHeroBeam: invoke('visual-cast') },
    startHeroBeamAudio: invoke('launch-audio'),
    applyDamageToMonster: invoke('damage'),
    onMonsterDefeated: invoke('defeat'),
    recordPlayerMove() {},
    showBanner() {},
    emitHud() {},
  })
  return { engine, calls, cues: () => calls.find(([key]) => key === 'visual-cast')[3] }
}

test('ordinary beam charges, launches its audio, and only then gives actual damage at visual contact', () => {
  const { engine, calls, cues } = fixture()
  engine.executeBeam()
  assert.deepEqual(calls.map(([key]) => key), ['pose', 'prime', 'visual-cast'])
  cues().onLaunch()
  assert.deepEqual(calls.at(-1).slice(0, 2), ["launch-audio", true])
  assert.ok(Math.abs(calls.at(-1)[2] - 1.68) < 1e-9)
  cues().onContact()
  assert.deepEqual(calls.slice(-2), [
    ['contact-audio', true],
    ['damage', 38, '#38e8ff', true, 'beam'],
  ])
  assert.equal(engine.beamDamageTicksRemaining, 4)
  assert.equal(engine.beamTickTimer, 0.24)
})

test('cinematic finisher starts the monster reaction and drains actual health only after visual arrival', () => {
  const { engine, calls, cues } = fixture()
  Object.assign(engine, { battleStage: 'finisher-beam', finisherBeamFired: false, finisherContactHp: null })
  engine.fireFinisherSuperBeam()
  cues().onLaunch()
  engine.stepCombat(0.25, 0.25)
  assert.equal(engine.monsterHp, 180)
  assert.ok(!calls.some(([key]) => key === 'monster-pose'))
  cues().onContact()
  assert.deepEqual(calls.slice(-2), [['monster-pose', 'finisher-hit'], ['contact-audio', true]])
  engine.stepCombat(0.88, 0.88)
  assert.equal(engine.monsterHp, 90)
  engine.stepCombat(0.88, 0.88)
  assert.equal(engine.monsterHp, 0)
  assert.deepEqual(calls.at(-1), ['defeat', true])
})
