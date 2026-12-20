import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
import { PerspectiveCamera, Vector3 } from 'three'

const { frameGroundFight, fitFightSilhouettes } = createJiti(import.meta.url)('../src/games/ultraman/fightCamera.ts')

test('fight camera keeps both bodies in view and shows enough separation in landscape and portrait', () => {
  for (const aspect of [16 / 9, 852 / 393, 393 / 852]) {
    for (const [heroX, heroZ, kaijuX, kaijuZ, extent, height] of [
      [0, 7.4, 0, 0, 5, 16.8], [-5.5, 7.4, 2, 0, 5, 16.8], [5.5, 11.2, -1, -11, 17, 19.2],
    ]) {
      const pos = new Vector3(), target = new Vector3()
      const fov = frameGroundFight(pos, target, aspect, heroX, heroZ, kaijuX, kaijuZ, extent, height)
      const cam = new PerspectiveCamera(fov + Math.max(0, (1.18 - aspect) * 14), aspect, 0.5, 450)
      cam.position.copy(pos)
      cam.lookAt(target)
      cam.updateMatrixWorld()
      for (const [x, y, z] of [
        [heroX, 0, heroZ], [heroX, 14, heroZ], [kaijuX, 0, kaijuZ], [kaijuX, height, kaijuZ],
      ]) {
        const point = new Vector3(x, y, z).project(cam)
        assert.ok(Math.abs(point.x) < 0.91 && Math.abs(point.y) < 0.84,
          `out of frame: ${aspect} ${[x, y, z]} -> ${point.toArray()}`)
      }
      if (heroX === kaijuX) {
        const near = new Vector3(heroX, 8, heroZ).project(cam)
        const far = new Vector3(kaijuX, 8, kaijuZ).project(cam)
        assert.ok(far.x - near.x > 0.06, 'hero and kaiju should not share the screen axis')
      }
    }
  }
})

const { frameHeroBeam } = createJiti(import.meta.url)('../src/games/ultraman/beamCamera.ts')

test('standard beam shot keeps the emitting hand and chest impact in frame at melee and finishing distances', () => {
  for (const aspect of [1.27, 16 / 9, 430 / 932]) {
    for (const [casterZ, targetZ] of [[7.4, 2], [7.4, -26], [12, -16.5]]) {
      for (const side of [-1, 1]) {
        const caster = new Vector3(side * -4.5, 0, casterZ)
        const hit = new Vector3(0, 10.5, targetZ)
        const pos = new Vector3(), look = new Vector3()
        const fov = frameHeroBeam(pos, look, caster, hit, aspect, side)
        const cam = new PerspectiveCamera(fov + Math.max(0, (1.18 - aspect) * 14), aspect, 0.5, 450)
        cam.position.copy(pos)
        cam.lookAt(look)
        cam.updateMatrixWorld()
        for (const point of [caster.clone(), caster.clone().setY(14), hit.clone(), hit.clone().setY(17)]) {
          const screen = point.clone().project(cam)
          assert.ok(Math.abs(screen.x) < 0.85 && Math.abs(screen.y) < 0.89,
            `incorrect beam framing: ${aspect} ${point.toArray()} ${screen.toArray()}`)
        }
      }
    }
  }
})

test('silhouette fit restores actual wide extremities without swinging the camera axis', () => {
  const heroX = -3, heroZ = 7.4, bossX = 1.7, bossZ = -6
  const silhouette = [
    new Vector3(-11.6, 4, 7), new Vector3(11.9, 7, 8),
    new Vector3(-1, 18.5, 2), new Vector3(0, 0, 2),
  ]
  const pos = new Vector3(), look = new Vector3()
  const aspect = 0.48
  const fov = frameGroundFight(pos, look, aspect, heroX, heroZ, bossX, bossZ, 15, 19.2)
    + Math.max(0, (1.18 - aspect) * 14)
  const cam = new PerspectiveCamera(fov, aspect, 0.5, 450)
  const targets = silhouette.map(p => p.clone().add(new Vector3(bossX, 0, bossZ)))
  function project() {
    cam.position.copy(pos)
    cam.lookAt(look)
    cam.updateMatrixWorld()
    return targets.map(p => p.clone().project(cam))
  }
  assert.ok(project().some(p => Math.abs(p.x) > 1))
  const direction = look.clone().sub(pos).normalize()
  fitFightSilhouettes(pos, look, aspect, fov, heroX, heroZ, bossX, bossZ, silhouette)
  assert.ok(look.clone().sub(pos).normalize().distanceTo(direction) < 1e-10)
  assert.ok(project().every(p => Math.abs(p.x) <= 0.95 && Math.abs(p.y) <= 0.861), JSON.stringify(project()))
})

test('贴身格斗镜头露出胸甲接触面，普通退步不会让镜头左右摇摆', () => {
  for (const aspect of [16 / 9, 393 / 852]) {
    const pos = new Vector3(), look = new Vector3()
    const fov = frameGroundFight(pos, look, aspect, 0, 7.6, 0, -0.6, 3.6, 16.8)
    const cam = new PerspectiveCamera(fov + Math.max(0, (1.18 - aspect) * 14), aspect, 0.5, 450)
    cam.position.copy(pos)
    cam.lookAt(look)
    cam.updateMatrixWorld()
    const separation = new Vector3(0, 8, 3).project(cam).x - new Vector3(0, 8, 7.6).project(cam).x
    assert.ok(separation > (aspect > 1 ? 0.14 : 0.32))
    const shoulderAngle = Math.atan2(pos.x, pos.z - 7.6)
    frameGroundFight(pos, look, aspect, 0, 7.6, 0, -3.35, 3.6, 16.8)
    assert.ok(Math.abs(shoulderAngle - Math.atan2(pos.x, pos.z - 7.6)) < 0.01)
  }
})
