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

test('mobile props pack vertex colors in template space and keep lit signs separate', () => {
  const { MeshStandardMaterial } = load('three')
  const arena = Object.assign(Object.create(ArenaManager.prototype), {
    stageDisposableGeos: [], stageDisposableMats: [],
  })
  const source = new Group()
  source.position.x = 24
  const map = new Texture()
  const parts = [{ color: 0xff0000 }, { color: 0x00ff00 }, { emissive: 0xff7700 }, { map }]
  parts.forEach((params, i) => {
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial(params))
    mesh.position.x = i * 2
    source.add(mesh)
  })
  const group = arena.mobileScenery(source)
  assert.equal(group.children.length, 3)
  const solid = group.children.find(o => o.material.vertexColors && o.material.isMeshLambertMaterial)
  assert.equal(solid.geometry.index.count, 72)
  assert.equal(solid.geometry.attributes.color.getX(0), 1)
  assert.equal(solid.geometry.attributes.color.getY(24), 1)
  assert.ok(group.children.some(o => o.material.map === map))
  assert.ok(group.children.some(o => o.material.isMeshBasicMaterial))
  assert.deepEqual(new Box3().setFromObject(group).max.toArray(), [6.5, 0.5, 0.5])
  assert.equal(source.children[0].geometry.attributes.color, undefined)
})

test('mobile glow renders six passes with one full-size output and no HDR scene writeback', () => {
  const { MobileBloomOutput } = load('../src/games/ultraman/mobileBloom.ts')
  const pass = new MobileBloomOutput()
  const read = { texture: new Texture() }, targets = []
  const renderer = {
    setRenderTarget(target) { targets.push(target) },
    render(mesh) {
      const target = targets.at(-1)
      if (target) {
        for (const u of Object.values(mesh.material.uniforms)) assert.notEqual(u.value, target.texture)
      } else assert.equal(mesh.material.uniforms.image.value, read.texture)
    },
  }
  for (const width of [253, 1, 360]) {
    targets.length = 0
    pass.setSize(width, 110)
    pass.render(renderer, {}, read)
    assert.equal(targets.length, 6)
    assert.equal(targets[0].width, width)
    assert.equal(targets.at(-1), null)
    assert.ok(targets.slice(0, -1).every(t => t !== read && t.width > 0 && !t.depthBuffer))
  }
  pass.dispose()
})
