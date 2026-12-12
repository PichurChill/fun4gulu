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

test('real rigs: close-range punches reach the torso across horns, narrow bodies and tentacles', async () => {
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
      for (const action of ['punch-left', 'punch-heavy', 'uppercut-left']) {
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
        hero.triggerStrike(action, instant)
        const side = action.endsWith('left') ? 'left' : 'right'
        engine.pendingMeleeStrike = {
          action, isKick: false, previousProgress: 0,
          previousPoint: kaiju.root.worldToLocal(hero.getKnucklePosition(side)),
        }
        let contacts = 0
        engine.applyDamageToMonster = () => contacts++
        for (let i = 0; i < 30 && engine.pendingMeleeStrike; i++) {
          step()
          engine.resolveMeleeContact()
        }
        assert.equal(contacts, 1, `${wave.id}/${action}/${instant}`)
      }
    }
  }
  hero.dispose()
  kaiju.clearCurrentModel()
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
