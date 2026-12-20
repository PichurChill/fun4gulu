import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
import { Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { SOLO_HERO_MAX_HP, UltramanGameEngine } = load('../src/games/ultraman/engine.ts')
const { KaijuEncounter } = load('../src/games/ultraman/encounter.ts')
const { MONSTER_WAVES } = load('../src/games/ultraman/monsters.ts')
const { UltraAudio } = load('../src/games/ultraman/audio.ts')

function fixture(waveIndex) {
  const noop = () => {}
  const engine = Object.create(UltramanGameEngine.prototype)
  Object.assign(engine, {
    waveIndex, heroHp: 90, heroMaxHp: SOLO_HERO_MAX_HP, monsterHp: 0, monsterMaxHp: 180,
    score: 0, defeatedCount: 0, finisherKillCount: 0, phase: 'fighting',
    hero: { currentX: 0, triggerAction: noop },
    kaiju: {
      encounter: new KaijuEncounter(), root: { visible: true }, getTargetCenter: () => new Vector3(),
    },
    arena: { groundImpact: noop, getTheme: () => 'city', setCosmicMode: noop },
    effects: {
      setBeamClash: noop, spawnDebris: noop, spawnEnergyShockSphere: noop,
      spawnImpactRing: noop, spawnBurst: noop, spawnHitFlash: noop, flashDynamicLight: noop,
    },
    audio: {
      playExplosion: noop, setDangerAlarm: noop, setChargeHum: noop,
      playFootstep: noop, setAmbience: noop, playVictory: noop,
    },
    addHitStop: noop, stopHeroBeamCast: noop, emitHud: noop,
    loadWave(index) { this.nextWave = index },
  })
  return engine
}

for (const last of [false, true]) {
  test(last ? '终结技击败最终怪兽后先展示击破再进入合影' : '普通击败等倒地和击破展示完成再回血换关', () => {
    const engine = fixture(last ? MONSTER_WAVES.length - 1 : 0)
    engine.battleStage = last ? 'finisher-beam' : 'melee'
    engine.onMonsterDefeated(last)
    assert.equal(engine.phase, 'wave-clear')
    assert.equal(engine.battleStage, 'melee')
    assert.equal(engine.defeatedCount, 1)
    assert.equal(engine.finisherKillCount, Number(last))
    engine.advanceEncounter(1, false)
    engine.stepWaveClear(1)
    assert.equal(engine.waveTransitionTimer, 0)
    engine.advanceEncounter(0.06, false)
    assert.equal(engine.skillBannerKey, 'bannerWaveClear')
    engine.stepWaveClear(2.5)
    assert.equal(engine.phase, 'wave-clear')
    assert.equal(engine.kaiju.root.visible, true)
    assert.equal(engine.nextWave, undefined)
    assert.equal(engine.heroHp, 90)
    engine.stepWaveClear(0.11)
    if (last) {
      assert.equal(engine.phase, 'victory')
      assert.equal(engine.kaiju.root.visible, false)
      assert.equal(engine.nextWave, undefined)
    } else {
      assert.equal(engine.nextWave, 1)
      assert.equal(engine.heroHp, 125)
    }
  })
}

test('选角播放对应战吼，预览另一名玩家不会改变战斗角色', () => {
  const audio = new UltraAudio()
  const samples = []
  audio.unlock = () => {}
  audio.playSample = key => samples.push(key)
  for (const id of ['tiga', 'taro', 'zero']) audio.playHeroSelection(id)
  assert.deepEqual(samples, ['voice-tiga', 'voice-taro', 'voice-shuwat'])
  assert.equal(audio.heroId, 'tiga')
})
