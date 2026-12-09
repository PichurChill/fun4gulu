import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { createJiti } from 'jiti'

const { OpticalRay, RAY_TRAVEL } = createJiti(import.meta.url)('../src/games/ultraman/opticalRay.ts')
const v = (x,y,z) => new Vector3(x,y,z)

test('emission and contact stay anchored while the camera cuts to either side', () => {
  const ray = new OpticalRay(), origin=v(-2,8,4), end=v(2,10,-7)
  const geometry = ray.mesh.geometry, material = ray.mesh.material
  for (const eye of [v(15,15,16), v(-20,10,5), origin, end]) {
    ray.set(origin,end,[v(-2,7,4),v(-2,9,4)],eye,.5,1,true,false)
    ray.mesh.updateMatrixWorld()
    assert.ok(ray.mesh.localToWorld(v(-.5,0,0)).distanceTo(origin) < 1e-6)
    assert.ok(ray.mesh.localToWorld(v(.5,0,0)).distanceTo(end) < 1e-6)
    assert.ok(ray.mesh.quaternion.toArray().every(Number.isFinite))
    assert.equal(ray.mesh.geometry,geometry)
    assert.equal(ray.mesh.material,material)
  }
  assert.equal(geometry.index.count,6)
  assert.equal(material.forceSinglePass,true)
  ray.dispose()
})

test('Gaia point emission remains slim; arm exposure widens super but not along its length', () => {
  const ray=new OpticalRay(), a=v(0,8,0), b=v(10,8,0), eye=v(0,8,12)
  const forearm=[v(0,7,0),v(0,9,0)]
  ray.set(a,b,[a,a],eye,RAY_TRAVEL,1,false,false)
  const headWidth=ray.mesh.scale.y
  ray.set(a,b,forearm,eye,RAY_TRAVEL,1,false,false)
  const armWidth=ray.mesh.scale.y
  ray.set(a,b,forearm,eye,.8,.55,true,false)
  assert.ok(ray.mesh.scale.y>armWidth && armWidth>headWidth)
  assert.equal(ray.mesh.scale.x,10)
  assert.equal(ray.mesh.material.uniforms.uGain.value,.55)
  ray.set(a,a,forearm,eye,0,1,false,false)
  assert.equal(ray.mesh.visible,false)
  ray.dispose()
})

test('surface light and sparks wait for beam travel, follow contact, and stop after release', async () => {
  const { Scene } = await import('three')
  const { BattleEffects } = createJiti(import.meta.url)('../src/games/ultraman/effects.ts')
  // Only the two original procedural sprite textures need a canvas in this logic test.
  const paint = new Proxy({}, {get: (_,key) => key === 'createRadialGradient' || key === 'createLinearGradient'
    ? () => ({addColorStop(){}}) : () => {}})
  const saved = globalThis.document
  globalThis.document = {createElement: () => ({getContext: () => paint})}
  let fx
  try { fx = new BattleEffects(new Scene()) }
  finally { if (saved === undefined) delete globalThis.document; else globalThis.document = saved }
  const arm = [v(0,6,0),v(0,8,0)], target=v(10,7,0), eye=v(3,10,12)
  const tick = dt => fx.update(dt,0,arm,target,target,arm[1],undefined,eye)
  fx.startHeroBeam(true,1.25)
  tick(.05)
  assert.equal(fx.heroImpactSprite.visible,false)
  assert.equal(fx.sparkCursor,0)
  tick(.10) // A slow frame crosses the contact instant.
  assert.equal(fx.heroImpactSprite.visible,true)
  assert.equal(fx.sparkCursor,13)
  assert.ok(fx.heroImpactSprite.position.distanceTo(target) < 1e-6)
  target.x += 2
  tick(.16)
  assert.ok(fx.heroImpactSprite.position.distanceTo(target) < 1e-6)
  assert.ok(fx.impactLight.position.distanceTo(target) < 1.41)
  assert.ok(fx.impactLight.intensity > 0)
  tick(1)
  assert.equal(fx.isHeroBeamActive(),false)
  assert.equal(fx.heroBeamGroup.visible,false)
  tick(.01)
  assert.equal(fx.impactLight.intensity,0)
  fx.dispose()
})
