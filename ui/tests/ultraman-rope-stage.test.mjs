import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
const load = createJiti(import.meta.url)
const { Jumper, stagePose } = load('../src/games/ultraman-rope/stage.ts')
const { HERO_PROFILES } = load('../src/games/ultraman/heroes.ts')
const { GLTFLoader } = load('three/addons/loaders/GLTFLoader.js')

test('演员直接采用这一帧的腾空高度和绳角，丢失时立即收绳落地', () => {
  assert.equal(stagePose(null).lift, 0)
  for (const angle of [Math.PI, Math.PI * 3]) {
    const pose = stagePose({ angle, taut: 1, lift: 0.25, bend: 0 })
    assert.equal(pose.angle, angle)
    assert.ok(pose.lift > 0.4)
    assert.ok(stagePose({ angle, taut: 1, lift: 0, bend: 0 }).lift > 0)
  }
  assert.equal(stagePose(null).taut, 0)
})

test('单双人位置连续渲染时，真实模型靴底逐帧跟随起跳并落回地面', async () => {
  const loader = new GLTFLoader().register(parser => ({
    name: 'rope-test-materials',
    beforeRoot() { parser.json.materials = parser.json.materials?.map(({ name }) => ({ name })) },
  }))
  for (const [index, id] of Object.keys(HERO_PROFILES).entries()) {
    const slot = index % 2
    const bytes = await readFile(new URL('../public' + HERO_PROFILES[id].modelUrl, import.meta.url))
    const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
    const actor = new Jumper(id, scene, slot)
    for (let frame = 0; frame < 90; frame++) {
      actor.group.position.x = frame < 30 ? 0 : slot === 0 ? -1.03 : 1.03
      const phase = (frame % 15) / 15
      const motion = frame < 20 || frame >= 70 ? null : {
        lift: 0.25 * Math.sin(phase * Math.PI), bend: 0.3, angle: 4 * Math.PI * phase, taut: 1,
      }
      actor.setMotion(motion, frame / 30)
      actor.update((frame + 1) / 30)
      actor.group.updateMatrixWorld(true)
      const error = actor.contact.bottomY() - stagePose(motion).lift
      assert.ok(Math.abs(error) < 0.0001, id + ' frame ' + frame + ' sole error ' + error)
    }
    const pose = { bend: 0, angle: 0, taut: 1, lift: 0 }
    actor.setMotion(pose, 4)
    actor.update(4)
    const knee = scene.getObjectByName('Shin_L'), chest = scene.getObjectByName('hip')
    const kneeRest = knee.quaternion.clone(), hipRest = chest.quaternion.clone()
    actor.setMotion({ ...pose, bend: 0.8, lift: 0.2 }, 4.08)
    actor.update(4.12)
    assert.ok(Math.abs(actor.contact.bottomY() - stagePose({ ...pose, lift: 0.1 }).lift) < 0.0001)
    actor.update(4.16)
    assert.ok(knee.quaternion.angleTo(kneeRest) > 0.4)
    assert.ok(chest.quaternion.angleTo(hipRest) > 0.03)
    const apex = knee.quaternion.clone()
    actor.update(5)
    assert.ok(knee.quaternion.angleTo(apex) < 0.0001)
    actor.setMotion(null, 5)
    actor.update(5)
    assert.ok(Math.abs(actor.contact.bottomY()) < 0.0001)
    actor.dispose()
  }
})
