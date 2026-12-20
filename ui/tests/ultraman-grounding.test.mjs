import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
import { Scene, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { GLTFLoader } = load('three/addons/loaders/GLTFLoader.js')
const { HeroController } = load('../src/games/ultraman/hero.ts')
const { HERO_PROFILES } = load('../src/games/ultraman/heroes.ts')
const { KaijuController, MONSTER_WAVES } = load('../src/games/ultraman/monsters.ts')
const { UltramanGameEngine } = load('../src/games/ultraman/engine.ts')
const motionLibrary = JSON.parse(await readFile(new URL('../src/games/ultraman/humanoidMotions.json', import.meta.url)))

// Actual shipping meshes, skeletons, authored motion and controller; omit texture decoding in Node.
const loader = new GLTFLoader().register(parser => ({
  name: 'grounding-test-materials',
  beforeRoot() { parser.json.materials = parser.json.materials?.map(({ name }) => ({ name })) },
}))

async function model(spec) {
  const data = await readFile(new URL('../public' + spec.modelUrl, import.meta.url))
  return { ...spec, modelUrl: 'data:model/gltf-binary;base64,' + data.toString('base64') }
}

test('real rigs: close-range punches, kicks and knees reach the torso across horns, narrow bodies and tentacles', async () => {
  const scene = new Scene()
  const hero = new HeroController(scene, { motionLibrary })
  const kaiju = new KaijuController(scene, true)
  await hero.load(loader, await model(HERO_PROFILES.gaia))
  const engine = Object.assign(Object.create(UltramanGameEngine.prototype), { hero, kaiju })
  for (const wave of MONSTER_WAVES) {
    await kaiju.spawn(loader, await model(wave))
    const z = kaiju.getMeleeStageZ(7.6)
    kaiju.snapToPosition(0, z)
    kaiju.setStageAnchor(z, 7.6, 0)
    kaiju.encounter.enter('idle')
    for (const instant of [false, true]) {
      for (const [action, height, cross] of [
        ['punch-left', 'mid'], ['punch-heavy', 'mid'], ['uppercut-left', 'high'],
        ['punch-left', 'low'], ['punch-right', 'high'], ['punch-right', 'mid', true],
        ['hook-left', 'low'], ['hook-right', 'high'], ['chop-right', 'high'], ['palm-left', 'mid'],
        ['kick-left'], ['kick-right'], ['roundhouse-left'], ['roundhouse-right'], ['knee-left'], ['knee-right'],
      ]) {
        hero.setSideConfig(1, 0, 7.6)
        hero.resetPose()
        let time = 0
        const step = () => {
          time += 1 / 60
          kaiju.update(1 / 60, time, 0)
          hero.setMinSafeWorldZ(kaiju.getFrontSurfaceZ() + 2.55)
          hero.setLookTarget(kaiju.getTargetCenter('high'))
          hero.update(1 / 60, time, false, time * 1000, 1 / 60)
        }
        for (let i = 0; i < 30; i++) step()
        const isKick = !height
        if (isKick) hero.triggerBattleKick(action, instant)
        else hero.triggerBattlePunch(action, instant, height, cross)
        const side = action.endsWith('left') ? 'left' : 'right'
        engine.pendingMeleeStrike = {
          action, isKick, previousProgress: 0,
          previousPoint: kaiju.root.worldToLocal(isKick ? hero.getLegStrikeOrigin(side) : hero.getKnucklePosition(side)),
        }
        let contacts = 0
        engine.applyDamageToMonster = () => contacts++
        for (let i = 0; i < 30 && engine.pendingMeleeStrike; i++) {
          step()
          engine.resolveMeleeContact()
        }
        assert.equal(contacts, 1, `${wave.id}/${action}/${height}/${instant}`)
      }
    }
  }
  hero.dispose()
  kaiju.clearCurrentModel()
})

test('机械哥莫拉破防会低头偏转，头角不越过英雄站位，实战与靶场均在硬直结束前起身', async () => {
  const k = new KaijuController(new Scene(), true)
  await k.spawn(loader, await model(MONSTER_WAVES.find(w => w.id === 'gomora-mecha')))
  const heroZ = 7.6
  const z = k.getMeleeStageZ(heroZ)
  k.snapToPosition(0, z)
  k.setStageAnchor(z, heroZ, 0)
  const p = new Vector3()
  const body = k.model.getObjectByName('body')
  for (const practice of [false, true]) {
    k.encounter.reset()
    k.encounter.forceAttack('melee-high', 0)
    assert.equal(k.encounter.receiveHit(52, 'heavy', k.spec, 'frontKick').counterInterrupted, true)
    k.triggerHitReaction(1, 'left', 'mid', 'frontKick')
    const frames = practice ? 81 : 117
    for (let frame = 1; frame < frames; frame++) {
      k.encounter.advance(1 / 60, true, 1, 0, k.spec, undefined, 1, practice)
      k.update(1 / 60, frame / 60, 0)
      assert.equal(k.state, 'staggered')
      if (frame === 12) assert.ok(k.currentZ < z - 2)
      if (frame === Math.floor(frames / 2)) {
        const head = k.rig.head.getWorldPosition(p)
        assert.ok(head.y < 14 && Math.abs(head.x) > 1.5)
      }
      if (frame % 4 !== 0) continue
      k.root.updateMatrixWorld(true)
      for (let i = 0; i < body.geometry.attributes.position.count; i++) {
        body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld)
        if (Math.abs(p.x) < 2 && p.y > 9) assert.ok(p.z < heroZ, 'frame ' + frame)
      }
    }
    assert.ok(Math.abs(k.root.position.y) < 0.02 && Math.abs(k.root.rotation.x) < 0.01)
    k.encounter.advance(1 / 60 + 1e-8, true, 1, 0, k.spec, undefined, 1, practice)
    assert.equal(k.state, 'idle')
  }
  k.clearCurrentModel()
})

function lowestMeshPoint(model) {
  const v = new Vector3()
  let min = Infinity
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      min = Math.min(min, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y)
    }
  })
  return min
}

test('actual roster: grounded poses plant a visible sole, explicit jump clears it and lands', async t => {
  for (const [id, profile] of Object.entries(HERO_PROFILES)) await t.test(id, async () => {
    const hero = new HeroController(new Scene(), { motionLibrary })
    await hero.load(loader, await model(profile))
    let elapsed = 0
    function step(frames) {
      for (let i = 0; i < frames; i++) hero.update(1/60, elapsed += 1/60, false)
    }
    for (const action of ['idle', 'punch-left', 'kick-right', 'roundhouse-left', 'uppercut-left', 'hit-heavy', 'beam']) {
      if (action !== 'idle') hero.triggerAction(action, 0.6, true)
      for (const frames of [4, 8, 8, 8, 7]) {
        step(frames)
        const ground = lowestMeshPoint(hero.model)
        assert.ok(Math.abs(ground) < 0.085, id + '/' + action + ' skin bottom y=' + ground)
        assert.equal(hero.root.position.y, 0)
      }
      step(7)
    }
    hero.triggerAction('jump', 0.6)
    step(18)
    assert.ok(lowestMeshPoint(hero.model) > 1, 'jump apex clears ground')
    step(32)
    assert.ok(Math.abs(lowestMeshPoint(hero.model)) < 0.085, 'lands back on soles')
    hero.dispose()
  })
})

test('high, body and cross punches move the actual knuckle on both sides', async () => {
  const hero = new HeroController(new Scene(), { motionLibrary })
  await hero.load(loader, await model(HERO_PROFILES.gaia))
  for (const side of ['left', 'right']) {
    const strike = (height, cross = false) => {
      hero.resetPose()
      let time = 0
      const step = () => hero.update(1 / 60, time += 1 / 60, false, time * 1000)
      for (let i = 0; i < 30; i++) step()
      hero.triggerBattlePunch('punch-' + side, true, height, cross)
      for (let i = 0; i < 6; i++) step()
      return hero.getKnucklePosition(side)
    }
    const mid = strike('mid')
    assert.ok(strike('high').y > mid.y + 0.5)
    assert.ok(strike('low').y < mid.y - 0.5)
    assert.ok((strike('mid', true).x - mid.x) * (side === 'left' ? 1 : -1) > 0.3)
  }
  hero.dispose()
})

test('alternating camera jabs at five per second release once each at 30 and 60 Hz', async () => {
  const hero = new HeroController(new Scene(), { motionLibrary })
  await hero.load(loader, await model(HERO_PROFILES.gaia))
  for (const hz of [30, 60]) {
    hero.resetPose()
    const swings = []
    const engine = Object.assign(Object.create(UltramanGameEngine.prototype), {
      hero, heroProfile: HERO_PROFILES.gaia, phase: 'fighting', gameMode: 'mocap-test',
      manualPunchCycle: 0, effects: { isHeroBeamActive: () => false },
      audio: { playSwing: side => swings.push(side) }, recordPlayerMove() {}, emitHud() {},
    })
    const sides = ['left', 'right', 'left', 'right', 'left', 'right']
    for (let frame = 0; frame < hz * 2; frame++) {
      engine.elapsedTime = frame / hz
      const side = sides[frame * 5 / hz]
      if (side) engine.dispatchCameraStrike({ punch: side, punchStyle: 'jab', punchHeight: 'mid', punchPower: 0.8 }, null)
      engine.flushCombatInput(true)
      hero.update(1 / hz, engine.elapsedTime, false, engine.elapsedTime * 1000)
      engine.resolveSwing()
    }
    assert.deepEqual(swings, sides)
    assert.equal(hero.getAction(), 'idle')
  }
  hero.dispose()
})

test('successive triples preserve alternating input through impact stops and recovery', async () => {
  const { ImpactClock } = load('../src/games/ultraman/impactClock.ts')
  const { ConfirmedPunchChain } = load('../src/games/ultraman/punchChain.ts')
  const hero = new HeroController(new Scene(), { motionLibrary })
  await hero.load(loader, await model(HERO_PROFILES.gaia))
  for (const hz of [20, 30, 60, 120]) {
    hero.resetPose()
    const hits = []
    const engine = Object.assign(Object.create(UltramanGameEngine.prototype), {
      hero, heroProfile: HERO_PROFILES.gaia, phase: 'fighting', battleStage: 'melee', gameMode: 'practice',
      impacts: new ImpactClock(), punchChain: new ConfirmedPunchChain(), manualPunchCycle: 0,
      effects: { isHeroBeamActive: () => false, spawnMeleeSlash() {} },
      kaiju: { root: new Scene(), getFrontSurfaceZ: () => 0, traceStrike: () => ({ point: new Vector3() }) },
      audio: { playSwing() {} }, recordPlayerMove() {}, emitHud() {}, deflectNearbyFireballs: () => false,
      applyDamageToMonster(_damage, _color, _critical, _impact, { strike, side }) {
        hits.push([side, strike.punchLink])
        hero.confirmStrikeContact(strike.isFinisher)
        this.punchChain.confirm(strike.punchLink, side, this.elapsedTime, strike.isFinisher)
        this.addHitStop(strike.isFinisher ? 0.068 : 0.036 * strike.strength, side)
      },
    })
    const expected = Array.from({length: 12}, (_, i) => [i % 2 ? 'right' : 'left', i % 3 + 1])
    for (let frame = 0; frame < hz * 3; frame++) {
      engine.elapsedTime = frame / hz
      const input = expected[frame * 5 / hz]
      if (input) engine.dispatchCameraStrike({ punch: input[0], punchStyle: 'jab', punchHeight: 'mid', punchPower: 1 }, null)
      engine.flushCombatInput(true)
      hero.update(engine.impacts.advance(1 / hz), engine.elapsedTime, false, engine.elapsedTime * 1000, 1 / hz)
      engine.resolveSwing()
      engine.resolveMeleeContact()
    }
    assert.deepEqual(hits, expected, hz + ' Hz, hits ' + JSON.stringify(hits))
  }
  hero.dispose()
})

test('monster strikes drive weighted leg chains, articulated appendages and mirrored shoulders', async () => {
  const k = new KaijuController(new Scene(), true)
  const { STRIKE_CONTACT_TIME } = load('../src/games/ultraman/encounter.ts')
  for (const wave of MONSTER_WAVES) {
    await k.spawn(loader, await model(wave))
    const r = k.rig
    const weighted = new Set()
    for (const mesh of k.meshes) {
      if (!mesh.isSkinnedMesh) continue
      const { skinIndex, skinWeight } = mesh.geometry.attributes
      for (let i = 0; i < skinIndex.count; i++) {
        for (let j = 0; j < 4; j++) {
          if (skinWeight.getComponent(i, j) > 0) weighted.add(mesh.skeleton.bones[skinIndex.getComponent(i, j)])
        }
      }
    }
    assert.ok(weighted.size, wave.id)
    const moving = []
    if ([...weighted].some(b => b.name === '左足D')) {
      moving.push(r.thighL, r.thighR, r.shinL, r.shinR)
    }
    if (['gamedon', 'trigaron'].includes(wave.id)) moving.push(r.frontL, r.frontR, r.frontKneeL, r.frontKneeR)
    if (wave.id === 'gudon') {
      assert.equal(r.whipL.length + r.whipR.length, 16)
      moving.push(r.foreL, r.foreR, ...r.whipL, ...r.whipR)
    }
    if (wave.id === 'ganq') {
      assert.equal(r.tentacles.length, 8)
      moving.push(...r.tentacles)
    }
    if (wave.id === 'golza') moving.push(r.tail[6])
    if (wave.id === 'melba' || wave.id === 'doragory') moving.push(r.wingsL[0], r.wingsR[0])
    const fire = ['verokron', 'doragory'].includes(wave.id)
    if (fire) moving.push(r.jaw)
    for (const b of moving) assert.ok(weighted.has(b), wave.id + ' ' + b?.name)
    k.snapToPosition(0, -6)
    k.encounter.forceAttack(fire ? 'fireball' : 'melee-high', 0)
    k.encounter.time = k.encounter.windupDuration
    k.update(0.25, 1, 0)
    const before = moving.map(b => b.quaternion.clone())
    k.encounter.enter('attack')
    k.encounter.time = STRIKE_CONTACT_TIME
    k.update(STRIKE_CONTACT_TIME, 1 + STRIKE_CONTACT_TIME, 0)
    moving.forEach((b, i) => assert.ok(before[i].angleTo(b.quaternion) > 0.001, wave.id + ' ' + b.name))
    if (['ganq', 'zetton'].includes(wave.id)) {
      k.encounter.enter('idle')
      k.update(0.4, 2, 0)
      const x = bone => k.root.worldToLocal(bone.getWorldPosition(new Vector3())).x
      assert.ok(x(r.foreL) < x(r.armL) && x(r.foreR) > x(r.armR), wave.id)
    }
  }
})

test('changing kaiju releases the shared bone texture exactly once', async () => {
  const k = new KaijuController(new Scene(), true)
  await k.spawn(loader, await model(MONSTER_WAVES.find(w => w.id === 'golza')))
  const meshes = k.meshes.filter(m => m.isSkinnedMesh)
  assert.ok(meshes.length > 1)
  const skeleton = meshes[0].skeleton
  skeleton.computeBoneTexture()
  let released = 0
  skeleton.boneTexture.addEventListener('dispose', () => released++)
  k.clearCurrentModel()
  assert.equal(released, 1)
  assert.equal(skeleton.boneTexture, null)
})

test('单人直拳贴近肩线，顶膝取膝关节且支撑脚贴地', async () => {
  const hero = new HeroController(new Scene(), { motionLibrary })
  await hero.load(loader, await model(HERO_PROFILES.tiga))
  for (const instant of [true, false]) for (const side of ['left', 'right']) {
    const suffix = side === 'left' ? 'L' : 'R'
    let t = 0
    const step = () => hero.update(1 / 60, t += 1 / 60, false)
    const settle = () => {
      hero.resetPose()
      for (let i = 0; i < 30; i++) step()
    }
    settle()
    hero.triggerBattlePunch('punch-' + side, instant, 'mid')
    do {
      step()
      const fist = hero.getKnucklePosition(side)
      const shoulder = hero.logical.get('upperArm' + suffix).getWorldPosition(new Vector3())
      assert.ok(fist.y > shoulder.y - 1.25)
      assert.ok(fist.x * (side === 'left' ? -1 : 1) > 0)
    } while (hero.getStrikeContactInfo().progress < hero.getStrikeWindow()[1])

    settle()
    hero.triggerBattleKick('knee-' + side, instant)
    while (hero.getStrikeContactInfo().progress < hero.getStrikeWindow()[1]) step()
    const knee = hero.getLegStrikeOrigin(side)
    const ankle = hero.getFootOrigin(side)
    assert.equal(hero.getStrikeContactInfo().limb, 'knee' + suffix)
    assert.ok(knee.y > ankle.y + 1 && knee.z < ankle.z - 0.5)
    assert.ok(Math.abs(lowestMeshPoint(hero.model)) < 0.085)
  }
  hero.dispose()
})
