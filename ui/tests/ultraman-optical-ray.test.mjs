import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, Scene, Vector3 } from 'three'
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

function makeEffects() {
  const { BattleEffects } = createJiti(import.meta.url)('../src/games/ultraman/effects.ts')
  // Only the two original procedural sprite textures need a canvas in this logic test.
  const paint = new Proxy({}, {get: (_,key) => key === 'createRadialGradient' || key === 'createLinearGradient'
    ? () => ({addColorStop(){}}) : () => {}})
  const saved = globalThis.document
  globalThis.document = {createElement: () => ({getContext: () => paint})}
  try { return new BattleEffects(new Scene()) }
  finally { if (saved === undefined) delete globalThis.document; else globalThis.document = saved }
}

test('surface light and sparks wait for beam travel, follow contact, and stop after release', () => {
  const fx = makeEffects()
  const arm = [v(0,6,0),v(0,8,0)], target=v(10,7,0), eye=v(3,10,12)
  const tick = dt => fx.update(dt,0,arm,target,target,arm[1],undefined,eye)
  fx.startHeroBeam(true,1.25)
  tick(.05)
  assert.equal(fx.heroImpactSprite.visible,false)
  assert.equal(fx.sparkCursor,0)
  assert.equal(fx.opticalRay.mesh.material.uniforms.uContact.value,0)
  tick(.10) // A slow frame crosses the contact instant.
  assert.equal(fx.heroImpactSprite.visible,true)
  assert.equal(fx.opticalRay.mesh.material.uniforms.uContact.value,1)
  assert.equal(fx.opticalRay.mesh.material.uniforms.uSuper.value,1)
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

test('sparks pack only living GPU instances and reliably face the lens', () => {
  const fx = makeEffects(), mesh = fx.sparkInstMesh
  const arm = [v(0,6,0),v(0,8,0)], target=v(10,7,0), eye=v(3,10,12)
  const tick = dt => fx.update(dt,0,arm,target,target,arm[1],undefined,eye)
  const normal = v(0,0,1), center = v(4,3,2), matrix = new Matrix4()
  assert.equal(mesh.count,0)
  fx.spawnBurst(center,0xffffff,3,16,1)
  Object.assign(fx.sparkPool[0], { vx: 6, vy: 0, vz: 0 })
  tick(.02)
  assert.equal(mesh.count,3)
  assert.deepEqual(mesh.instanceMatrix.updateRanges.map(r => [r.start,r.count]), [[0,48]])
  assert.deepEqual(mesh.instanceColor.updateRanges.map(r => [r.start,r.count]), [[0,9]])
  mesh.getMatrixAt(0,matrix)
  normal.transformDirection(matrix)
  assert.ok(normal.dot(eye.clone().sub(center).normalize()) > 0.28)
  fx.sparkPool[1].life = fx.sparkPool[1].maxLife
  tick(.02)
  assert.equal(mesh.count,2)
  assert.equal(mesh.instanceMatrix.updateRanges[0].count,32)
  fx.clearAllDynamic()
  assert.equal(mesh.count,0)
  assert.equal(fx.debrisMesh.count,0)
  fx.dispose()
})

test('cued cast stays in preparation until pose settles, then contact follows release once', () => {
  const fx = makeEffects()
  const arm = [v(0,6,0),v(0,8,0)], target=v(10,7,0), eye=v(3,10,12)
  const tick = dt => fx.update(dt,0,arm,target,target,arm[1],undefined,eye)
  const events=[]
  const cues = {onLaunch: () => events.push('launch'), onContact: () => events.push('contact')}
  fx.startHeroBeam(true,1.25,cues)
  tick(.08)
  tick(0)
  assert.deepEqual(events,[])
  assert.equal(fx.opticalRay.mesh.visible,false)
  assert.equal(fx.heroMuzzleSprite.visible,true)
  tick(.05)
  assert.deepEqual(events,['launch'])
  assert.equal(fx.heroImpactSprite.visible,false)
  tick(.10)
  tick(.10)
  assert.deepEqual(events,['launch','contact'])
  fx.startHeroBeam(false,1.2,{windup:.08,...cues})
  tick(.02)
  fx.stopHeroBeam()
  tick(.5)
  assert.deepEqual(events,['launch','contact'])
  fx.startHeroBeam(false,1.2,cues)
  fx.setBeamClash(true,.5)
  tick(.08)
  assert.equal(fx.clashGroup.visible,false)
  tick(.13)
  assert.equal(fx.clashGroup.visible,true)
  assert.deepEqual(events,['launch','contact','launch'])
  fx.setBeamClash(false,.5)
  fx.startHeroBeam(true,1.2,cues)
  tick(.30)
  assert.deepEqual(events,['launch','contact','launch','launch','contact'])
  fx.dispose()
})

test('observed Zeperion/Solgent colors override energy tiers without recoloring other forms', () => {
  const fx = makeEffects()
  const tint = () => fx.opticalRay.mesh.material.uniforms.uTint.value.getHex()
  const dyna = { id: 'dyna', beamColor: 0x60a5fa, beamSuperColor: 0xfff3a8 }
  fx.setHeroTheme(dyna)
  for (const superRay of [false,true]) {
    fx.startHeroBeam(superRay)
    assert.equal(tint(),0x007dff)
  }
  fx.setHeroTheme({ ...dyna, beamColor: 0xff6b3d, beamSuperColor: 0xffd166 })
  fx.startHeroBeam(true)
  assert.equal(tint(),0xffd166)
  fx.setHeroTheme({ ...dyna, id:'tiga' },true)
  fx.startHeroBeam(true)
  assert.equal(tint(),0xdce7f2)
  fx.dispose()
})

test('projectile trails sample the same path during slow frames, high refresh and hit stops', () => {
  const start = v(0, 8, -15), target = v(0, 8, 9), eye = v(4, 10, 18)
  for (const hz of [20, 30, 60, 120]) {
    const fx = makeEffects()
    fx.spawnKaijuFireball(start, target, 0xffaa33, 10, 24)
    const tick = dt => fx.update(dt, 0, [start, start], target, start, target, undefined, eye)
    for (let frame = 0; frame < hz * 0.2; frame++) {
      tick(1 / hz)
      tick(0)
    }
    assert.equal(fx.sparkCursor, 16)
    for (let i = 0; i < 16; i++) {
      const p = fx.sparkPool[i], birth = (Math.floor(i / 2) + 1) / 42
      assert.ok(Math.abs(p.z - (start.z + 24 * birth)) < 1e-6)
      assert.ok(Math.abs(p.life - (0.2 - birth)) < 1e-6)
    }
    const p = fx.sparkPool[0], matrix = new Matrix4()
    fx.sparkInstMesh.getMatrixAt(0, matrix)
    assert.ok(Math.abs(matrix.elements[13] - (p.y + p.vy * p.life - 0.5 * p.gravity * p.life ** 2)) < 1e-5)
    assert.equal(fx.sparkInstMesh.material.forceSinglePass, true)
    fx.dispose()
  }
})

test('disc charges and independent throws share three batches until teardown', () => {
  const fx = makeEffects(), origin = v(1, 7, 3), target = v(-1, 7, -10)
  fx.updateChargePreview(0, origin, 0.6, origin, 2)
  const preview = fx.chargeDiscPreview
  assert.equal(preview.children.length, 3)
  let releases = 0
  for (const mesh of preview.children) {
    mesh.geometry.addEventListener('dispose', () => releases++)
    mesh.material.addEventListener('dispose', () => releases++)
  }
  fx.updateChargePreview(0, origin, 0, origin, 3)
  for (let i = 0; i < 2; i++) fx.spawnUltraDisc(origin, target, 20)
  for (const { mesh } of fx.projectiles) {
    assert.ok(mesh.visible)
    assert.equal(mesh.scale.x, 1)
    assert.equal(mesh.rotation.y, 0)
    assert.notEqual(mesh, preview)
    mesh.children.forEach((part, i) => {
      assert.equal(part.geometry, preview.children[i].geometry)
      assert.equal(part.material, preview.children[i].material)
    })
  }
  fx.clearAllDynamic()
  assert.equal(releases, 0)
  fx.dispose()
  assert.equal(releases, 6)
})
