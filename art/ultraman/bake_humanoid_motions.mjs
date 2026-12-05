import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from '../../ui/node_modules/three/build/three.module.js'
import { GLTFLoader } from '../../ui/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from '../../ui/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'

// 输入为 Mesh2Motion 的 CC0 动作，版本 342da14956893dab0d2a4687588c2ce09f423e01。
// node art/ultraman/bake_humanoid_motions.mjs <GLB目录>
const directory = process.argv[2]
assert(directory, '请传入源 GLB 目录')
const SOURCE_BONES = {
  hip: 'pelvis', spineLower: 'spine_01', spineChest: 'spine_03', neckUpper: 'neck_01', head: 'head',
  Collar_L: 'clavicle_l', UpperArm_L: 'upperarm_l', LowerArm_L: 'lowerarm_l', Hand_L: 'hand_l',
  Collar_R: 'clavicle_r', UpperArm_R: 'upperarm_r', LowerArm_R: 'lowerarm_r', Hand_R: 'hand_r',
  Thigh_L: 'thigh_l', Shin_L: 'calf_l', Foot_L: 'foot_l', Toe_L: 'ball_l',
  Thigh_R: 'thigh_r', Shin_R: 'calf_r', Foot_R: 'foot_r', Toe_R: 'ball_r',
}
const files = [
  'fighting-left-jab', 'fighting-right-jab', 'punch-cross', 'kick-front', 'kick-roundhouse',
  'dodge-left', 'dodge-right', 'hit-chest', 'hit-head', 'hit-knockback', 'defend', 'fighting-idle',
  'jump-2', 'kneel', 'crouch-idle', 'victory-fist-pump',
]
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const fps = 30
const quantize = (value) => Math.round(value * 32767)
const clips = {}
let legLength = 0

for (const file of files) {
  const bytes = await readFile(join(directory, `${file}.glb`))
  const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
  const [clip] = animations
  assert(clip && animations.length === 1, `${file} 应包含一个动作`)
  function bone(name) {
    const node = scene.getObjectByName(name)
    assert(node?.isBone, `${file} 缺少骨骼 ${name}`)
    return node
  }
  const links = Object.entries(SOURCE_BONES).map(([key, name]) => {
    const node = bone(name)
    return { key, node, inverseRest: node.getWorldQuaternion(new Quaternion()).invert(), samples: [] }
  })
  const world = (name) => bone(name).getWorldPosition(new Vector3())
  const hipRest = world('pelvis')
  const length = world('thigh_l').distanceTo(world('calf_l')) + world('calf_l').distanceTo(world('foot_l'))
  if (legLength === 0) legLength = length
  assert(Math.abs(length - legLength) < 1e-4, `${file} 的骨长与源骨架不一致`)

  const mixer = new AnimationMixer(scene)
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const count = Math.ceil(clip.duration * fps) + 1
  const hip = []
  const probes = []
  for (let index = 0; index < count; index++) {
    const time = clip.duration * index / (count - 1)
    mixer.setTime(time)
    scene.updateMatrixWorld(true)
    for (const { node, inverseRest, samples } of links) {
      const delta = node.getWorldQuaternion(new Quaternion()).multiply(inverseRest).normalize()
      samples.push(...delta.toArray().map(quantize))
    }
    hip.push(...world('pelvis').sub(hipRest).divideScalar(legLength).toArray().map(quantize))
    probes.push(Object.fromEntries(['hand_l', 'hand_r', 'ball_l', 'ball_r'].map((name) => [name, world(name)])))
  }

  const peaks = {}
  for (const name of ['hand_l', 'hand_r', 'ball_l', 'ball_r']) {
    const peak = probes.reduce((best, point, index) => point[name].z > probes[best][name].z ? index : best, 0)
    peaks[name] = [Math.round(peak * clip.duration / (count - 1) * 1000), ...probes[peak][name].toArray().map(n => Number(n.toFixed(2)))]
  }
  console.log(file, clip.duration.toFixed(3), JSON.stringify(peaks))
  clips[file] = { duration: clip.duration, count, hip, joints: Object.fromEntries(links.map(({ key, samples }) => [key, samples])) }
}
await writeFile(resolve('ui/src/games/ultraman/humanoidMotions.json'), `${JSON.stringify(clips)}\n`)
