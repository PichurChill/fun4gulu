import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJiti } from 'jiti'
import { Box3, BoxGeometry, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Texture, Vector3 } from 'three'

const load = createJiti(import.meta.url)
const { ArenaManager } = load('../src/games/ultraman/environment.ts')

function build(castShadow = false) {
  const arena = Object.create(ArenaManager.prototype)
  Object.assign(arena, {
    fixtures: new Group(), stageInstancedMeshes: [], staticInstanceBatches: [],
    staticInstanceFrustum: new Frustum(), staticInstanceProjection: new Matrix4(),
    staticInstanceWorldBounds: new Box3(),
  })
  const source = new Group()
  const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())
  mesh.position.x = 0.75
  source.add(mesh)
  const second = mesh.clone()
  second.position.y = 0.4
  source.add(second)
  arena.placeAssetBatch(source, [
    { x: 0, y: 0, z: -10, rotY: 0 },
    { x: 25, y: 0, z: -10, rotY: 0 },
  ], castShadow)
  return { arena, camera: new PerspectiveCamera(42, 1, 0.1, 100) }
}

test('keeps material batches together and restores original matrices when the camera pans', () => {
  const { arena, camera } = build()
  const instances = arena.stageInstancedMeshes
  const originals = instances.map(m => Array.from(m.instanceMatrix.array))
  assert.equal(instances.length, 2)
  arena.cullStaticInstances(camera)
  assert.ok(instances.every(m => m.count === 1))
  const versions = instances.map(m => m.instanceMatrix.version)
  arena.cullStaticInstances(camera)
  assert.deepEqual(instances.map(m => m.instanceMatrix.version), versions)
  camera.position.x = 25
  arena.cullStaticInstances(camera)
  instances.forEach((m, i) => assert.deepEqual(Array.from(m.instanceMatrix.array.slice(0, 16)), originals[i].slice(16)))
  camera.position.set(12.5, 0, 35)
  arena.cullStaticInstances(camera)
  instances.forEach((m, i) => {
    assert.equal(m.count, 2)
    assert.deepEqual(Array.from(m.instanceMatrix.array), originals[i])
  })
})

test('offscreen casters remain available to the shadow pass', () => {
  const { arena, camera } = build(true)
  arena.cullStaticInstances(camera)
  assert.ok(arena.stageInstancedMeshes.every(m => m.count === 2))
})

test('foreground props clear the actor sightline and return when behind the actor', () => {
  const { arena, camera } = build()
  arena.cullStaticInstances(camera, [new Vector3(0, 0, -18)])
  assert.ok(arena.stageInstancedMeshes.every(mesh => mesh.count === 0))
  arena.cullStaticInstances(camera, [new Vector3(0, 0, -4)])
  assert.ok(arena.stageInstancedMeshes.every(mesh => mesh.count === 1))
})

test('mobile preload skips replaced props and facade towers keep one textured batch', () => {
  const arena = Object.assign(Object.create(ArenaManager.prototype), {
    mobile: true, stageDisposableGeos: [], stageDisposableMats: [],
    fixtures: new Group(), stageInstancedMeshes: [], staticInstanceBatches: [],
  })
  const mobile = arena.preloadUrls()
  assert.equal(mobile.length, 7)
  assert.ok(mobile.some(url => url.endsWith('building_ruined_hq.glb')))
  assert.ok(!mobile.some(url => /tower_|pylon|vehicle|rubble/.test(url)))
  const debris = arena.concreteDebris()
  assert.equal(debris.geometry.index.count / 3, 60)
  const map = new Texture()
  const tower = arena.facadeTower(map, 15.4, 53.73, 17.1, 0xacc7dc)
  arena.placeAssetBatch(tower, [{ x: 0, y: 0, z: -50, rotY: 0 }, { x: 40, y: 0, z: -20, rotY: 1 }])
  assert.equal(arena.stageInstancedMeshes.length, 1)
  assert.equal(tower.material.map, map)
  assert.equal(tower.geometry.index.count, 36)
  assert.ok(Math.abs(arena.staticInstanceBatches[0].bounds[0].min.y) < 1e-5)
  arena.mobile = false
  assert.equal(arena.preloadUrls().length, 12)
})
