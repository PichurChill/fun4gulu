import { impactEnvelope, kaijuBodyMotion, REST_REACTION, sampleKaijuStrike, sampleMeleeReaction } from './kaijuMotion'
import * as THREE from 'three'
import { loadGltfCached } from './assetCache'
import { releaseModel } from './releaseModel'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KaijuEncounter, strikeExtension, STRIKE_CONTACT_TIME } from './encounter'
import type { KickStyle, MonsterSpec, PunchStyle, StrikeHeight } from './types'

function opponent(
  id: string, maxHp: number, targetHeight: number, defaultTheme: MonsterSpec['defaultTheme'],
  armorMaterial: MonsterSpec['armorMaterial'], accentColor: number, attacks: MonsterSpec['attacks'],
): MonsterSpec {
  return {
    id, modelUrl: `/models/ultraman/${id}.glb`, maxHp, targetHeight, defaultTheme, armorMaterial,
    accentColor, attacks, baseZ: -1.6, attackDamage: 20, attackInterval: 3.2,
  }
}

export const MONSTER_WAVES: MonsterSpec[] = [
  {
    id: 'gomora-mecha',
    modelUrl: '/models/ultraman/gomora-mecha.glb',
    maxHp: 950,
    targetHeight: 16.8,
    baseZ: -1.2,
    accentColor: 0xff5a2c,
    attacks: ['melee', 'charge', 'fireball', 'melee-low', 'dark-beam'],
    attackDamage: 14,
    attackInterval: 3.8,
    defaultTheme: 'city',
    armorMaterial: 'metal',
    facingOffsetY: 0,
  },
  {
    id: 'baltan',
    modelUrl: '/models/ultraman/baltan.glb',
    maxHp: 1100,
    targetHeight: 16.0,
    baseZ: -1.4,
    accentColor: 0x38bdf8,
    attacks: ['illusion', 'melee-high', 'fireball', 'melee'],
    attackDamage: 15,
    attackInterval: 3.6,
    defaultTheme: 'seaside',
    armorMaterial: 'chitin',
    facingOffsetY: 0,
  },
  {
    id: 'zetton',
    modelUrl: '/models/ultraman/zetton.glb',
    maxHp: 1300,
    targetHeight: 17.4,
    baseZ: -1.5,
    accentColor: 0xff9f1c,
    attacks: ['fireball', 'melee-high', 'melee-low', 'dark-beam'],
    attackDamage: 17,
    attackInterval: 3.4,
    defaultTheme: 'city',
    armorMaterial: 'chitin',
    facingOffsetY: 0,
  },
  {
    id: 'ganq',
    modelUrl: '/models/ultraman/ganq.glb',
    maxHp: 1450,
    targetHeight: 16.8,
    baseZ: -1.6,
    accentColor: 0xb048ff,
    attacks: ['fireball', 'melee-low', 'dark-beam', 'melee-high'],
    attackDamage: 18,
    attackInterval: 3.4,
    defaultTheme: 'mountain',
    armorMaterial: 'eldritch',
    isStaticMesh: false,
    facingOffsetY: 0,
  },
  {
    id: 'gatanothor',
    modelUrl: '/models/ultraman/gatanothor.glb',
    maxHp: 1750,
    targetHeight: 19.2,
    baseZ: -2.2,
    accentColor: 0xa855f7,
    attacks: ['melee-high', 'melee-low', 'dark-beam', 'fireball'],
    attackDamage: 20,
    attackInterval: 3.2,
    defaultTheme: 'volcano',
    armorMaterial: 'eldritch',
    facingOffsetY: 0,
  },
  opponent('gomora2005', 1750, 16.8, 'mountain', 'flesh', 0xf89152, ['melee-low', 'charge', 'melee', 'fireball']),
  opponent('redKing2', 1750, 16.4, 'mountain', 'flesh', 0xf2bd70, ['melee', 'charge', 'melee-low', 'melee-high']),
  opponent('melba', 1750, 16.2, 'seaside', 'chitin', 0x72cbec, ['melee-high', 'charge', 'fireball', 'melee']),
  opponent('keronia', 1750, 16, 'city', 'flesh', 0x6bd264, ['melee-low', 'fireball', 'melee', 'melee-high']),
  opponent('gudon', 1775, 16.5, 'mountain', 'chitin', 0xc3844f, ['melee', 'melee-high', 'charge', 'melee-low']),
  opponent('baltan2', 1775, 16, 'seaside', 'chitin', 0x57c6fa, ['illusion', 'melee-high', 'fireball', 'melee']),
  opponent('pandon', 1775, 16, 'volcano', 'flesh', 0xff6024, ['fireball', 'melee-high', 'melee', 'melee-low']),
  opponent('earthGaron', 1800, 17, 'city', 'metal', 0x43b3ed, ['charge', 'fireball', 'melee-high', 'dark-beam']),
  opponent('eleking', 1800, 17, 'seaside', 'flesh', 0xffda64, ['dark-beam', 'melee-low', 'fireball', 'melee-high']),
  opponent('redKing3', 1800, 17, 'mountain', 'flesh', 0xeba450, ['melee-high', 'charge', 'melee-low', 'melee']),
  opponent('geronimon', 1800, 17, 'mountain', 'flesh', 0xca5965, ['melee-high', 'fireball', 'charge', 'dark-beam']),
  opponent('golza', 1825, 17, 'volcano', 'chitin', 0xd05443, ['charge', 'melee-low', 'fireball', 'dark-beam']),
  opponent('gamedon', 1825, 16, 'seaside', 'chitin', 0x63dfdf, ['melee-low', 'charge', 'melee-high', 'fireball']),
  opponent('trigaron', 1825, 16, 'mountain', 'flesh', 0xf6d046, ['melee', 'charge', 'melee-low', 'fireball']),
  opponent('rekiness', 1825, 16, 'city', 'chitin', 0x88afff, ['melee-high', 'fireball', 'charge', 'melee']),
  opponent('valgeness', 1850, 16, 'volcano', 'metal', 0xf97442, ['dark-beam', 'charge', 'melee-high', 'melee']),
  opponent('shepardon', 1850, 17, 'mountain', 'chitin', 0x45badd, ['dark-beam', 'melee-high', 'charge', 'melee']),
  opponent('verokron', 1850, 17, 'city', 'chitin', 0xff603c, ['fireball', 'melee-high', 'charge', 'fireball']),
  opponent('doragory', 1850, 17, 'mountain', 'chitin', 0xa7cb59, ['melee', 'melee-low', 'charge', 'fireball']),
  opponent('gomora', 1850, 17, 'city', 'flesh', 0xea814a, ['melee', 'charge', 'melee-low', 'dark-beam']),
  opponent('lunatyx', 1850, 17, 'seaside', 'flesh', 0xffc069, ['charge', 'melee-high', 'fireball', 'melee-low']),
  opponent('reibrad', 1875, 15, 'city', 'eldritch', 0x7788ff, ['dark-beam', 'fireball', 'melee-high', 'charge']),
  opponent('rivalMax', 1875, 14, 'city', 'metal', 0xf56545, ['melee-high', 'charge', 'fireball', 'dark-beam']),
  opponent('ultramanX', 1875, 14, 'mountain', 'metal', 0x44ccff, ['melee', 'dark-beam', 'melee-high', 'charge']),
  opponent('ruebe', 1900, 14, 'seaside', 'metal', 0xfbc461, ['melee-low', 'charge', 'melee-high', 'dark-beam']),
  opponent('rivalSaga', 1900, 14, 'city', 'metal', 0x7cdaff, ['charge', 'dark-beam', 'melee-high', 'fireball']),
  opponent('fiveKing', 1925, 18, 'volcano', 'chitin', 0xb788ee, ['melee-high', 'fireball', 'dark-beam', 'charge']),
  opponent('darkZagi', 1950, 15, 'volcano', 'eldritch', 0xf84450, ['melee', 'charge', 'melee-high', 'dark-beam']),
  opponent('belial', 1975, 15, 'city', 'eldritch', 0xea4f92, ['melee-high', 'dark-beam', 'melee-low', 'charge']),
  opponent('atrocious', 2000, 16, 'volcano', 'eldritch', 0xbd53f7, ['dark-beam', 'charge', 'melee-high', 'fireball']),
]

const normalizeBoneKey = (name: string) => name.normalize('NFKC').replace(/[ ._-]/g, '').toLowerCase()

interface MonsterRig {
  hips: THREE.Bone | null
  chest: THREE.Bone | null
  head: THREE.Bone | null
  armL: THREE.Bone | null
  armR: THREE.Bone | null
  foreL: THREE.Bone | null
  foreR: THREE.Bone | null
  jaw: THREE.Bone | null
  handL: THREE.Bone | null
  handR: THREE.Bone | null
  clawL: THREE.Bone | null
  clawR: THREE.Bone | null
  thighL: THREE.Bone | null
  thighR: THREE.Bone | null
  shinL: THREE.Bone | null
  shinR: THREE.Bone | null
  frontL: THREE.Bone | null
  frontR: THREE.Bone | null
  frontKneeL: THREE.Bone | null
  frontKneeR: THREE.Bone | null
  whipL: THREE.Bone[]
  whipR: THREE.Bone[]
  tail: THREE.Bone[]
  tentacles: THREE.Bone[]
  wingsL: THREE.Bone[]
  wingsR: THREE.Bone[]
}

/**
 * 高清怪兽 3D 骨骼与特摄交互控制器：
 * - 高清源模骨架（Bip001 / MMDCharizard / PMX 日文骨 / GanQ 21 骨）
 * - 部位+方向受击反馈（打头仰头甩脸、打胸震颤、打腿踉跄）+ 顿帧期间 48Hz 高频肉体微抖
 * - 巴尔坦三体幻影分身、海帕杰顿波状吸光护盾、加恩Q 紫瞳吸能环专属可视化
 */
export class KaijuController {
  public readonly root = new THREE.Group()
  private model: THREE.Object3D | null = null
  private loadGeneration = 0
  private spec: MonsterSpec | null = null
  private rig: MonsterRig | null = null
  private joints = new Map<THREE.Bone, {
    rest: THREE.Quaternion
    previous: THREE.Quaternion
    parentInverse: THREE.Quaternion
    bind: THREE.Quaternion
  }>()
  private leftSign = 1
  private jointAngles = new THREE.Euler()
  private jointDelta = new THREE.Quaternion()
  private meshes: THREE.Mesh[] = []

  // 共享着色器 Uniform（轮廓能量气场与受击闪光）
  private readonly uRimColor = { value: new THREE.Color(0xff6b35) }
  private readonly uRimStrength = { value: 0 }
  private readonly uHitFlash = { value: 0 }

  // 专属机制可视化道具：巴尔坦双幻影分身 & 杰顿/加恩Q 身前能量波形盾环
  private illusionMaterial: THREE.MeshBasicMaterial | null = null
  private illusionClones: THREE.Object3D[] = []
  private readonly specialBarrierMesh: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>

  public readonly encounter = new KaijuEncounter()
  private get state() {
    return this.encounter.state
  }
  private get stateTime() {
    return this.encounter.time
  }
  private get currentAttack() {
    return this.encounter.attack
  }
  public currentX = 0
  public currentZ = -1.6
  public stageTargetZ: number | null = null
  public stageTargetX: number | null = null
  private smoothStageZ = -1.6

  // 受击方向与部位
  private beamPressure = 0
  private recoilSide = 0
  private recoilHeight: StrikeHeight = 'mid'
  private meleeStyle?: PunchStyle | KickStyle
  private reaction = REST_REACTION
  private previousReaction = REST_REACTION
  private impactAge = 1
  private impactStrength = 0
  private guardContact = false
  public hitFlash = 0

  private readonly upperDirection = new THREE.Vector3()
  private readonly foreDirection = new THREE.Vector3()
  private readonly restDirection = new THREE.Vector3()
  private readonly shoulderPoint = new THREE.Vector3()
  private readonly parentInverse = new THREE.Matrix4()
  private readonly alignment = new THREE.Quaternion()
  private stepPhase = 0
  private patrolPhase = 0
  private readonly hurtBoxes = { low: new THREE.Box3(), mid: new THREE.Box3(), high: new THREE.Box3() }
  private readonly hitRegions = [
    { low: new THREE.Box3(), mid: new THREE.Box3(), high: new THREE.Box3() },
    this.hurtBoxes,
    { low: new THREE.Box3(), mid: new THREE.Box3(), high: new THREE.Box3() },
  ]
  private modelHeight = 17
  /** Bind-pose outer silhouettes, not the unstable per-frame collider. */
  public readonly framingProfile: THREE.Vector3[] = []
  private readonly beamAnchor = new THREE.Vector3()
  private beamAnchorFrame: THREE.Object3D = this.root
  /** 躯干碰撞面；头角等完整轮廓另外参与取景和分段命中检测。 */
  public frontExtentZ = 3.8
  private lungeOffsetZ = 0
  private heroAnchorZ = 8.6

  constructor(private readonly scene: THREE.Scene, private readonly useActingMotion = false) {
    this.root.name = 'KaijuRoot'
    this.scene.add(this.root)

    // 怪兽身前波状屏障/吸能环（杰顿波状盾 / 加恩Q 紫瞳吸能漩涡）
    this.specialBarrierMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 7.6, 36),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0x38bdf8) },
          uMode: { value: 0 }, // 0=杰顿波状向外护盾, 1=加恩Q向内吸能漩涡
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uMode;
          varying vec2 vUv;
          void main() {
            vec2 q = (vUv - 0.5) * 2.0;
            float r = length(q);
            if (r > 1.0 || r < 0.08) discard;
            float dir = uMode > 0.5 ? 1.0 : -1.0;
            float wave = 0.5 + 0.5 * sin(r * 22.0 + dir * uTime * 16.0);
            float ang = atan(q.y, q.x);
            float hex = 0.72 + 0.28 * sin(ang * 6.0 + uTime * 3.0 * dir);
            float edge = smoothstep(0.12, 0.35, r) * (1.0 - smoothstep(0.78, 1.0, r));
            float rim = exp(-pow(max(abs(r - 0.88) * 18.0, 0.0001), 2.0));
            float alpha = (wave * 0.42 * hex + rim * 0.75) * edge;
            vec3 col = mix(uColor * 1.25, vec3(1.5, 1.6, 1.8), rim * 0.6);
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
          }
        `,
      }),
    )
    this.specialBarrierMesh.visible = false
    this.root.add(this.specialBarrierMesh)
  }

  public getSpec(): MonsterSpec | null {
    return this.spec
  }

  public setStageAnchor(targetZ: number | null, heroZ = 8.4, targetX: number | null = null) {
    this.stageTargetZ = targetZ
    this.heroAnchorZ = heroZ
    this.stageTargetX = targetX
  }

  public snapToPosition(x: number, z: number) {
    this.currentX = x
    this.currentZ = z
    this.smoothStageZ = z
    this.stageTargetZ = z
    this.stageTargetX = x
    this.lungeOffsetZ = 0
    this.root.position.set(x, 0, z)
    this.root.updateMatrixWorld(true)
  }

  public async spawn(loader: GLTFLoader, spec: MonsterSpec): Promise<void> {
    this.clearCurrentModel()
    const generation = this.loadGeneration
    this.spec = spec
    this.uRimColor.value.setHex(spec.accentColor)
    this.uRimStrength.value = 0
    this.uHitFlash.value = 0

    const gltf = await loadGltfCached(loader, spec.modelUrl)
    const model = gltf.scene
    if (generation !== this.loadGeneration) {
      releaseModel(model)
      return
    }
    this.model = model

    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const rawHeight = Math.max(0.001, box.max.y - box.min.y)
    const center = box.getCenter(new THREE.Vector3())
    const scale = spec.targetHeight / rawHeight
    model.scale.multiplyScalar(scale)
    model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale)
    if (spec.facingOffsetY) {
      model.rotation.y = spec.facingOffsetY
    }

    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.root.scale.setScalar(1)
    this.root.add(model)
    this.root.updateMatrixWorld(true)

    const scaledBox = new THREE.Box3().setFromObject(model)
    this.modelHeight = Math.max(8, scaledBox.max.y - scaledBox.min.y)

    const nodeMap = new Map<string, THREE.Bone>()
    const whipL: THREE.Bone[] = []
    const whipR: THREE.Bone[] = []
    const tailBones: THREE.Bone[] = []
    const tentacleBones: THREE.Bone[] = []
    const wingsL: THREE.Bone[] = []
    const wingsR: THREE.Bone[] = []

    model.traverse((node) => {
      if ((node as THREE.Bone).isBone) {
        const bone = node as THREE.Bone
        const key = normalizeBoneKey(bone.name)
        nodeMap.set(key, bone)
        if (/^(tail|尻尾|しっぽ)\d*$/.test(key)) tailBones.push(bone)
        if (
          /^[lr]?tentacle\d*$/.test(key) ||
          (spec.id === 'gatanothor' && /^Bone0(18|19|20|22|26|28|30|32|33|34|35|37)/i.test(bone.name))
        ) {
          tentacleBones.push(bone)
        }
        if (/^whip\d*l$/.test(key)) whipL.push(bone)
        if (/^whip\d*r$/.test(key)) whipR.push(bone)
        if (/^(左wing\d*|wing\d*l|羽[01]左|左腰羽)$/.test(key)) wingsL.push(bone)
        if (/^(右wing\d*|wing\d*r|羽[01]右|右腰羽)$/.test(key)) wingsR.push(bone)
      }
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        this.meshes.push(mesh)
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.roughness = THREE.MathUtils.clamp(m.roughness, 0.24, 0.82)
            m.metalness = Math.min(0.68, m.metalness)
            this.injectKaijuRimShader(m)
          }
        }
      }
    })

    const pick = (...names: string[]): THREE.Bone | null => {
      for (const n of names) {
        const found = nodeMap.get(normalizeBoneKey(n))
        if (found) return found
      }
      return null
    }

    this.rig = {
      hips: pick('KOSHI', 'センター', '下半身', 'Bip001 Pelvis', 'center', 'lowerbody', 'all'),
      chest: pick('MUNE', '上半身2', '上半身', 'Bip001 Spine1', 'Bip001 Spine', 'upperbody', 'chest'),
      head: pick('ATAMA', 'KAO', '頭', 'Bip001 Head', 'head', 'KUBI', '首', 'Bip001 Neck', 'neck'),
      armL: pick('L_ZYOUWAN', '腕.L', '左腕', 'Bip001 L UpperArm', 'arm.L', 'L upper arm'),
      armR: pick('R_ZYOUWAN', '腕.R', '右腕', 'Bip001 R UpperArm', 'arm.R', 'R upper arm'),
      foreL: pick('L_UDE', 'ひじ.L', '左ひじ', 'Bip001 L Forearm', 'elbow.L', 'L forearm'),
      foreR: pick('R_UDE', 'ひじ.R', '右ひじ', 'Bip001 R Forearm', 'elbow.R', 'R forearm'),
      jaw: pick('jaw', 'lowerjaw', '顎', 'あご'),
      handL: pick('L_TE', '手首.L', '左手首', 'Bip001 L Hand', 'wrist.L', 'L tentacle 01', 'whipL'),
      handR: pick('R_TE', '手首.R', '右手首', 'Bip001 R Hand', 'wrist.R', 'R tentacle 01', 'whipR'),
      clawL: pick('L_TUME', 'pincer.L', 'Bip001 L Finger0', 'Bip001 L Finger1'),
      clawR: pick('R_TUME', 'pincer.R', 'Bip001 R Finger0', 'Bip001 R Finger1'),
      thighL: pick('L_MOMO', 'L_Thigh', '足.L', '左足D', '左足', 'Bip001 L Thigh', 'leg.L', 'L thight'),
      thighR: pick('R_MOMO', 'R_Thigh', '足.R', '右足D', '右足', 'Bip001 R Thigh', 'leg.R', 'R thight'),
      shinL: pick('L_SUNE', 'L_Leg', 'ひざ.L', '左ひざD', '左ひざ', 'Bip001 L Calf', 'knee.L', 'L calf'),
      shinR: pick('R_SUNE', 'R_Leg', 'ひざ.R', '右ひざD', '右ひざ', 'Bip001 R Calf', 'knee.R', 'R calf'),
      frontL: pick('左前足D'),
      frontR: pick('右前足D'),
      frontKneeL: pick('左前ひざD'),
      frontKneeR: pick('右前ひざD'),
      whipL,
      whipR,
      tail: tailBones,
      tentacles: tentacleBones,
      wingsL,
      wingsR,
    }

    // 模型正面已对齐 +Z。保存绑定姿态，将统一的身体转角换算到每根骨的父空间。
    const { armL, armR } = this.rig
    this.leftSign = armL && armR && armL.matrixWorld.elements[12] < armR.matrixWorld.elements[12] ? -1 : 1
    for (const bone of Object.values(this.rig).flat()) {
      if (!bone || this.joints.has(bone)) continue
      const bind = bone.getWorldQuaternion(new THREE.Quaternion())
      this.joints.set(bone, {
        rest: bone.quaternion.clone(),
        previous: bone.quaternion.clone(),
        parentInverse: bone.quaternion.clone().multiply(bind.clone().invert()),
        bind,
      })
    }

    // 按真实躯干骨骼水平归中，避免长尾（哥莫拉）或大壳（加坦杰厄）把本体推偏
    const torsoAnchor = this.rig.hips ?? this.rig.chest
    if (torsoAnchor) {
      this.root.updateMatrixWorld(true)
      const anchorWorld = torsoAnchor.getWorldPosition(new THREE.Vector3())
      model.position.x -= anchorWorld.x
      model.position.z -= anchorWorld.z
      this.root.updateMatrixWorld(true)
    }

    const alignedBox = new THREE.Box3().setFromObject(model)
    // 按模型实际顶点测量三段受击区。此时根节点为单位变换，盒子保存在怪兽局部空间。
    for (const region of this.hitRegions) {
      for (const box of Object.values(region)) box.makeEmpty()
    }
    const vertex = new THREE.Vector3()
    const chestY = alignedBox.min.y + this.modelHeight * 0.57
    // Keep each extreme's actual depth, avoiding a huge fake near corner
    // for the big shell and forward tentacles.
    const framing = [
      new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
      new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
    ]
    const framingScores = framing.map(() => -Infinity)
    let bestChest = -Infinity
    this.beamAnchor.set(0, chestY, 0)
    for (const mesh of this.meshes) {
      const count = mesh.geometry.getAttribute('position').count
      for (let i = 0; i < count; i++) {
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
        for (let j = 0; j < framing.length; ++j) {
          const score = j === 0 ? vertex.x : j === 1 ? -vertex.x
            : j === 2 ? vertex.x + vertex.z * 0.60 : j === 3 ? -vertex.x + vertex.z * 0.60
              : j === 4 ? vertex.y : -vertex.y
          if (score > framingScores[j]!) {
            framingScores[j] = score
            framing[j]!.copy(vertex)
          }
        }
        const h = (vertex.y - alignedBox.min.y) / this.modelHeight
        // 躯干与两翼分别取界，避免侧面伸出的长触手把正面整片空气变成命中区。
        const region = this.hitRegions[vertex.x < -2.9 ? 0 : vertex.x > 2.9 ? 2 : 1]!
        region[h < 0.44 ? 'low' : h < 0.7 ? 'mid' : 'high'].expandByPoint(vertex)
        // Prefer a real forward vertex close to the central chest, not the
        // furthest shell edge, claw or horn used for collision stand-off.
        const x = Math.abs(vertex.x) / this.modelHeight
        const y = Math.abs(vertex.y - chestY) / this.modelHeight
        const score = Math.min(0.42, vertex.z / this.modelHeight) - x * 2.8 - y * 3.1
        if (score > bestChest && h >= 0.44 && h < 0.7) {
          bestChest = score
          this.beamAnchor.copy(vertex)
        }
      }
    }
    this.framingProfile.length = 0
    for (let i = 0; i < framing.length; i++) {
      if (framingScores[i] === -Infinity) continue
      const p = framing[i]!
      // A little room for animated claws and broad stance changes.
      p.x *= 1.05
      p.z += 0.45
      this.framingProfile.push(p)
    }
    this.beamAnchorFrame = this.rig.chest ?? this.root
    this.beamAnchor.z += 0.10 // Place sparks immediately outside the surface.
    this.beamAnchorFrame.worldToLocal(this.beamAnchor)
    this.frontExtentZ = this.hurtBoxes.mid.max.z

    // 为巴尔坦星人预构建 2 个半透明青色幻影分身网格（仅在 illusion 状态显示）
    if (spec.attacks.includes('illusion')) {
      this.buildIllusionClones(model)
    }

    this.currentX = 0
    this.currentZ = spec.baseZ
    this.smoothStageZ = spec.baseZ
    this.stageTargetZ = null
    this.stageTargetX = null
    this.lungeOffsetZ = 0
    this.beamPressure = 0
    this.impactStrength = 0
    this.meleeStyle = undefined
    this.reaction = REST_REACTION
    this.guardContact = false
    this.recoilSide = 0
    this.hitFlash = 0
    this.patrolPhase = 0
    this.stepPhase = 0
    this.encounter.reset()
    this.root.visible = true
    this.root.scale.setScalar(1)
    this.root.position.set(0, 18, spec.baseZ - 12)
    this.root.rotation.set(0, 0, 0)
  }

  private buildIllusionClones(sourceModel: THREE.Object3D) {
    const holoMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: false,
    })
    this.illusionMaterial = holoMat
    for (let i = 0; i < 2; i++) {
      const cloneGroup = new THREE.Group()
      sourceModel.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const srcMesh = node as THREE.Mesh
          const ghost = new THREE.Mesh(srcMesh.geometry, holoMat)
          ghost.scale.copy(sourceModel.scale)
          ghost.position.copy(sourceModel.position)
          cloneGroup.add(ghost)
        }
      })
      cloneGroup.visible = false
      this.root.add(cloneGroup)
      this.illusionClones.push(cloneGroup)
    }
  }

  private injectKaijuRimShader(mat: THREE.MeshStandardMaterial) {
    mat.customProgramCacheKey = () => 'kaiju-fresnel-rim-v3'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = this.uRimColor
      shader.uniforms.uRimStrength = this.uRimStrength
      shader.uniforms.uHitFlash = this.uHitFlash
      shader.fragmentShader =
        'uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uHitFlash;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 kViewDir = normalize( vViewPosition + vec3( 0.0001 ) );
          float kNdotV = clamp( abs( dot( normalize( normal ), kViewDir ) ), 0.0, 1.0 );
          float kFresnel = pow( max( 1.0 - kNdotV, 0.0001 ), 2.2 );
          outgoingLight += uRimColor * ( kFresnel * uRimStrength );
          outgoingLight += vec3( 0.24, 0.10, 0.04 ) * ( kFresnel * uHitFlash );
          #include <opaque_fragment>
          `,
        )
    }
  }

  public clearCurrentModel() {
    this.loadGeneration++
    for (const c of this.illusionClones) this.root.remove(c)
    this.illusionMaterial?.dispose()
    this.illusionMaterial = null
    this.illusionClones = []
    this.specialBarrierMesh.visible = false

    if (this.model) {
      this.root.remove(this.model)
      releaseModel(this.model)
      this.model = null
    }
    this.joints.clear()
    this.meshes = []
    this.rig = null
    this.beamAnchorFrame = this.root
  }

  /** Beam pressure is sustained; it must not reuse the direction of the previous punch. */
  public receiveBeamPulse() {
    this.impactStrength = 0
    this.meleeStyle = undefined
    this.reaction = REST_REACTION
    this.beamPressure = Math.min(1, this.beamPressure + 0.32)
    this.hitFlash = Math.max(this.hitFlash, 0.3)
  }

  public triggerHitReaction(
    strength = 1,
    side?: 'left' | 'right',
    height: StrikeHeight = 'mid',
    style?: PunchStyle | KickStyle,
  ) {
    this.previousReaction = this.reaction
    this.meleeStyle = style
    this.beamPressure = 0
    this.recoilSide = side === 'left' ? 1 : side === 'right' ? -1 : 0
    this.recoilHeight = height
    this.impactStrength = THREE.MathUtils.clamp(strength, 0, 1)
    this.impactAge = 0
    this.guardContact = false
    this.hitFlash = Math.min(1, Math.max(this.hitFlash, strength))
  }

  /** A blocked swing compresses the forearms without spending the body-hit flash or stagger. */
  public receiveGuardContact(side?: 'left' | 'right') {
    this.meleeStyle = undefined
    this.guardContact = true
    this.impactAge = 0
    this.impactStrength = 0.64
    this.recoilSide = side === 'left' ? 1 : side === 'right' ? -1 : 0
  }

  /** 兼容旧调用 */
  public triggerHitFlash(strength = 1, side?: 'left' | 'right') {
    this.triggerHitReaction(strength, side, 'mid')
  }

  /** 选关预览需给两边模型留出展台空间。 */
  public getRecommendedSafeZ(heroZ: number, gap = 3.2): number {
    return Math.min(-1.8, heroZ - (this.frontExtentZ + gap))
  }

  /** 对齐中段受击面，保留出拳踏步和怪兽突进的空间。 */
  public getMeleeStageZ(heroZ: number): number {
    return heroZ - this.frontExtentZ - 4.6
  }

  public getFrontSurfaceZ(): number {
    const pitchForward =
      this.root.rotation.x > 0
        ? Math.sin(this.root.rotation.x) * this.modelHeight * 0.28
        : 0
    return this.root.position.z + this.frontExtentZ + pitchForward
  }

  /** 按打击高度返回胸口/头面/下盘受击靶点世界坐标（紧贴怪兽前端外甲表面，不再陷进巨型怪兽腹腔） */
  public getTargetCenter(height: StrikeHeight = 'mid'): THREE.Vector3 {
    const ratio = height === 'high' ? 0.76 : height === 'low' ? 0.34 : 0.56
    const surfaceOffset = Math.max(2.2, this.frontExtentZ * 0.84)
    return new THREE.Vector3(
      this.root.position.x,
      this.root.position.y + this.modelHeight * ratio,
      this.root.position.z + surfaceOffset,
    )
  }

  /** Anchored to the animated chest instead of the broader gameplay hurt volumes. */
  public getBeamImpactPoint(out = new THREE.Vector3()): THREE.Vector3 {
    return this.beamAnchorFrame.localToWorld(out.copy(this.beamAnchor))
  }

  /** 扫描有效帧内拳脚轨迹，取最先碰到的部位；起点已在盒内也算接触。 */
  public traceStrike(from: THREE.Vector3, to: THREE.Vector3, radius: number) {
    const delta = to.clone().sub(from)
    const length = delta.length()
    const ray = new THREE.Ray(from, delta.normalize())
    const point = new THREE.Vector3()
    const bounds = new THREE.Box3()
    let nearest = Infinity
    let contact: { height: StrikeHeight; point: THREE.Vector3; fraction: number } | null = null
    for (const region of this.hitRegions) {
      for (const height of ['low', 'mid', 'high'] as const) {
        const body = region[height]
        if (body.isEmpty()) continue
        bounds.copy(body).expandByScalar(radius)
        if (bounds.containsPoint(from)) point.copy(from)
        else if (!length || !ray.intersectBox(bounds, point)) continue
        const distance = point.distanceTo(from)
        if (distance > length || distance >= nearest) continue
        nearest = distance
        contact = { height, point: this.root.localToWorld(body.clampPoint(point, new THREE.Vector3())), fraction: length > 0 ? distance / length : 0 }
      }
    }
    return contact
  }

  public getAttackEmitOrigin(): THREE.Vector3 {
    const frontSurface = this.getFrontSurfaceZ()
    if (this.rig?.head) {
      const p = this.rig.head.getWorldPosition(new THREE.Vector3())
      p.z = Math.max(p.z + 2.0, frontSurface + 0.4)
      return p
    }
    return new THREE.Vector3(
      this.root.position.x,
      this.root.position.y + this.modelHeight * 0.68,
      Math.max(this.root.position.z + 2.6, frontSurface + 0.4),
    )
  }

  public update(dt: number, elapsedTime: number, heroX: number) {
    if (!this.model || !this.spec) return

    this.patrolPhase += dt

    for (const [bone, { rest }] of this.joints) {
      bone.quaternion.copy(rest)
    }

    this.impactAge += dt
    const impact = impactEnvelope(this.impactAge, this.impactStrength, this.guardContact)
    const directed = this.state === 'dying' || this.state === 'grapple' || this.state === 'thrown' || this.state === 'finisher-hit'
    const bodyHit = this.guardContact || this.meleeStyle ? 0 : impact
    this.reaction = this.meleeStyle && !directed
      ? sampleMeleeReaction(this.meleeStyle, this.recoilHeight, this.recoilSide, this.impactStrength,
          this.impactAge, this.previousReaction)
      : REST_REACTION
    const reaction = this.reaction
    const brace = this.guardContact && this.state === 'guarding' ? impact : 0
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4.8)
    this.uHitFlash.value = this.hitFlash
    this.uRimColor.value.setHex(this.spec.accentColor)

    // 专属能量屏障/吸能环可视控制
    const showBarrier =
      (this.state === 'guarding' && this.spec.id === 'zetton') || this.state === 'absorbing'
    this.specialBarrierMesh.visible = showBarrier
    if (showBarrier) {
      this.specialBarrierMesh.position.set(0, this.modelHeight * 0.54, this.frontExtentZ + 0.9)
      this.specialBarrierMesh.material.uniforms.uTime!.value = elapsedTime
      const isAbsorb = this.state === 'absorbing'
      this.specialBarrierMesh.material.uniforms.uMode!.value = isAbsorb ? 1 : 0
      this.specialBarrierMesh.material.uniforms.uColor!.value.setHex(
        isAbsorb ? 0xc084fc : 0x38bdf8,
      )
    }

    // 巴尔坦三体分身幻影显隐与左右闪烁环绕
    const showIllusion = this.state === 'illusion' && this.illusionClones.length === 2
    if (showIllusion) {
      const spread = Math.min(1, this.stateTime / 0.32) * 8.4
      if (this.illusionMaterial) this.illusionMaterial.opacity = 0.46 + 0.12 * Math.sin(elapsedTime * 5)
      for (let idx = 0; idx < this.illusionClones.length; idx++) {
        const clone = this.illusionClones[idx]!
        clone.visible = true
        clone.position.set(idx === 0 ? -spread : spread, Math.sin(elapsedTime * 8 + idx * 2) * 0.4, -1.2)
      }
    } else {
      for (const c of this.illusionClones) c.visible = false
    }

    if (this.state === 'windup') {
      const load = THREE.MathUtils.smoothstep(this.stateTime, 0, this.encounter.windupDuration)
      const isHigh = this.currentAttack === 'melee-high'
      const isLow = this.currentAttack === 'melee-low'
      this.uRimColor.value.setHex(isHigh ? 0xf59e0b : isLow ? 0x38bdf8 : 0xff521b)
      this.uRimStrength.value = 0.65 + load * 1.5
    } else if (this.state === 'finisher-hit') {
      // Contact light comes from the actual beam. Don't trace every edge of
      // the monster in red while its armor and recoil should stay readable.
      this.uRimColor.value.setHex(0xe5e9ed)
      this.uRimStrength.value = 0.18 + 0.16 * Math.exp(-this.stateTime * 6)
    } else if (this.state === 'grapple') {
      this.uRimColor.value.setHex(0xff6b2b)
      this.uRimStrength.value = 1.15 + Math.sin(elapsedTime * 18) * 0.35
    } else if (this.state === 'absorbing') {
      this.uRimColor.value.setHex(0xc084fc)
      this.uRimStrength.value = 1.55 + Math.sin(elapsedTime * 18) * 0.45
    } else if (this.state === 'illusion') {
      this.uRimColor.value.setHex(0x38bdf8)
      this.uRimStrength.value = 1.2 + Math.sin(elapsedTime * 5) * 0.22
    } else if (this.state === 'guarding') {
      this.uRimColor.value.setHex(0x60a5fa)
      this.uRimStrength.value = 1.2 + brace * 0.6
    } else if (this.state === 'stunned' || this.state === 'staggered') {
      this.uRimColor.value.setHex(0xfacc15)
      this.uRimStrength.value = 0.72 + Math.sin(elapsedTime * 14) * 0.38
    } else if (this.state === 'roaring' || this.encounter.enraged) {
      this.uRimStrength.value = this.state === 'roaring' ? 1.8 : 0.6 + Math.sin(elapsedTime * 2.4) * 0.15
    } else {
      this.uRimStrength.value = 0.24
    }

    const desiredBaseZ = this.stageTargetZ ?? this.spec.baseZ
    this.smoothStageZ += (desiredBaseZ - this.smoothStageZ) * (1 - Math.exp(-dt * 5.5))
    const baseZ = this.smoothStageZ

    let slump = 0
    let chargeStep = 0
    let stride = 0
    let posY = 0
    let pitchX = 0
    let rollZ = 0
    let yawY = 0

    if (this.state === 'entering') {
      const t = Math.min(1, this.stateTime / 1.15)
      const easeOut = 1 - Math.pow(1 - t, 3)
      posY = (1 - easeOut) * 18
      this.currentZ = THREE.MathUtils.lerp(baseZ - 12, baseZ, easeOut)
      this.currentX = 0
      pitchX = (1 - easeOut) * 0.16
    } else if (this.state === 'dying') {
      const t = Math.min(1, this.stateTime / 1.05)
      pitchX = -1.43 * t * t
      rollZ = 0.27 * Math.sin((t * Math.PI) / 2)
      posY = 0.6 * t
    } else if (this.state === 'grapple') {
      const targetX = this.stageTargetX ?? heroX
      this.currentX += (targetX - this.currentX) * (1 - Math.exp(-dt * 12))
      const tremble = Math.sin(elapsedTime * 34) * 0.035
      this.lungeOffsetZ += (0 - this.lungeOffsetZ) * (1 - Math.exp(-dt * 12))
      this.currentZ = baseZ + Math.sin(elapsedTime * 22) * 0.12
      posY = Math.abs(Math.sin(elapsedTime * 14)) * 0.18
      pitchX = 0.12 + Math.sin(elapsedTime * 16) * 0.03
      rollZ = tremble
      yawY = 0
    } else if (this.state === 'thrown') {
      const t = Math.min(1, this.stateTime / 1.05)
      const fly = Math.min(1, t / 0.72)
      const easeOut = 1 - Math.pow(1 - fly, 2.5)
      const bounce = t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 1.4 : 0
      this.currentZ = THREE.MathUtils.lerp(baseZ, baseZ - 14.5, easeOut)
      posY = Math.sin(fly * Math.PI) * 7.8 + bounce
      pitchX = -0.95 * easeOut - Math.sin(fly * Math.PI) * 0.55
      rollZ = 0.32 * easeOut
      yawY = 0.25 * easeOut
    } else if (this.state === 'stunned') {
      const sway = Math.sin(elapsedTime * 4.5)
      this.lungeOffsetZ *= Math.exp(-6 * dt)
      this.currentZ = baseZ + this.lungeOffsetZ
      pitchX = 0.36 + sway * 0.06
      rollZ = sway * 0.15
      posY = -1.15
      yawY = Math.atan2(heroX - this.currentX, Math.max(4, this.heroAnchorZ - this.currentZ))
    } else if (this.state === 'finisher-hit') {
      // 先屈膝顶住光束，再逐渐向后滑；终结时由死亡动作接管。
      const pressure = THREE.MathUtils.smoothstep(this.stateTime, 0, 1.7)
      this.lungeOffsetZ = -3.8 * pressure
      this.currentZ = baseZ + this.lungeOffsetZ
      pitchX = 0.12 - pressure * 0.38
      rollZ = pressure * 0.09
      posY = -0.35 * pressure
      yawY = Math.atan2(heroX - this.currentX, Math.max(4, this.heroAnchorZ - this.currentZ))
    } else {
      const flank = this.stageTargetX !== null ? 0 : this.spec.attacks.includes('illusion') ? 3.2 : 1.5
      const illusionX =
        this.state === 'illusion' ? this.encounter.illusionRealSlot * 4.6 : null
      const stalkingX =
        illusionX !== null
          ? illusionX
          : this.stageTargetX !== null
            ? this.stageTargetX
            : heroX * 0.48 + Math.cos(this.patrolPhase * 0.52) * flank
      const targetPatrolX =
        this.state === 'attack' || this.state === 'windup'
          ? this.stageTargetX !== null
            ? this.stageTargetX
            : this.encounter.targetX * 0.55
          : this.state === 'idle' || this.state === 'illusion'
            ? stalkingX
            : this.currentX
      const dx = (targetPatrolX - this.currentX) * (1 - Math.exp(-dt * 3.4))
      this.currentX += dx
      this.stepPhase += Math.abs(dx) * 1.85
      stride = Math.min(1, Math.abs(dx) / Math.max(1e-4, dt * 2.8))
      // Breathing belongs in the ribcage, not the entire planted figure.
      posY = 0
      yawY = Math.atan2(heroX - this.currentX, Math.max(4.5, this.heroAnchorZ - this.currentZ))

      if (this.state === 'hit') {
        const p = bodyHit
        // 按受击部位差异化反应：打头猛仰头、打胸后弓、打腿下沉
        pitchX = this.recoilHeight === 'high' ? -0.24 * p : this.recoilHeight === 'low' ? 0.15 * p : -0.19 * p
        posY += this.recoilHeight === 'low' ? -0.85 * p : 0
        this.lungeOffsetZ = -(this.recoilHeight === 'mid' ? 1.35 : 0.92) * p
        rollZ = this.recoilSide * 0.14 * p
      } else if (this.state === 'staggered' || this.state === 'recovering') {
        const broken = this.state === 'staggered'
        if (this.useActingMotion) {
          // 先承受冲量，再屈膝折腰。髋部后坐，让长角随低头偏向身侧。
          const t = this.stateTime / this.encounter.recoveryDuration(this.state)
          slump = (broken ? 1 : 0.4) * THREE.MathUtils.smoothstep(t, broken ? 0.1 : 0, 0.36)
            * (1 - THREE.MathUtils.smoothstep(t, 0.56, 1))
          pitchX = -0.08 * slump
          rollZ = -0.07 * slump
          posY -= 1.4 * slump
        } else {
          const duration = broken ? 1.85 : 0.8
          const bend = Math.sin(Math.PI * Math.min(1, this.stateTime / duration)) ** 0.55
          pitchX = (broken ? 0.52 : 0.22) * bend
          rollZ = (broken ? 0.18 : -0.08) * bend
          posY -= bend * (broken ? 1.5 : 0.45)
        }
        this.lungeOffsetZ *= Math.exp(-7 * dt)
      } else if (this.state === 'roaring' || this.state === 'guarding' || this.state === 'absorbing') {
        const roar = this.state === 'roaring'
        const lift = Math.sin(Math.PI * Math.min(1, this.stateTime / (roar ? 1.05 : 1.6)))
        pitchX = roar ? -0.34 * lift : this.state === 'absorbing' ? -0.14 * lift : 0.18 * lift
        posY += lift * (roar ? 0.65 : -0.35)
        this.lungeOffsetZ *= Math.exp(-7 * dt)
      } else if (this.state === 'windup' || this.state === 'attack') {
        const windingUp = this.state === 'windup'
        const extension = windingUp ? 0 : strikeExtension(this.stateTime)
        const load = windingUp ? Math.min(1, this.stateTime / this.encounter.windupDuration)
          : this.stateTime < STRIKE_CONTACT_TIME ? 1 - extension : 0
        const low = this.currentAttack === 'melee-low'
        const charge = this.currentAttack === 'charge'
        const maxReach = this.heroAnchorZ - this.frontExtentZ - 2.75 - baseZ
        if (charge) chargeStep = extension - load
        const reach = this.encounter.isMeleeLike(this.currentAttack)
          ? Math.max(0, Math.min(charge ? 5.6 : 4.2, maxReach)) : 1.2
        this.lungeOffsetZ = (low ? 0 : charge ? -2.4 : -1.5) * load + reach * extension
        pitchX = (low ? 0.28 : charge ? 0.34 : -0.24) * load
          + (low ? 0.36 : this.encounter.isMeleeLike(this.currentAttack) ? 0.22 : 0.12) * extension
        if (low) posY -= 1.2 * load + extension
      } else {
        this.lungeOffsetZ += (0 - this.lungeOffsetZ) * Math.min(1, dt * 6.5)
      }
      // 物理硬防穿模安全锁：无论怪兽如何冲刺/前探，实体前表面永不越过英雄安全面
      const hardMaxZ = this.heroAnchorZ - (this.frontExtentZ + 2.55)
      this.currentZ = Math.min(baseZ + this.lungeOffsetZ, hardMaxZ)
    }

    this.beamPressure = Math.max(0, this.beamPressure - dt * 0.7)
    if (this.state === 'hit' && this.beamPressure > 0) {
      pitchX = -0.24 * this.beamPressure
      posY -= 0.55 * this.beamPressure
      this.currentZ = baseZ - this.beamPressure * 2.8
      this.lungeOffsetZ = this.currentZ - baseZ
    }
    // 受击位移叠加在战斗站位上，破防和收招期间的追击同样能传到重心。
    this.currentZ -= reaction.retreat
    posY -= reaction.bend * 1.45
    this.root.position.set(this.currentX, posY, this.currentZ)
    this.root.rotation.set(
      pitchX + reaction.pitch,
      yawY + reaction.yaw + this.recoilSide * bodyHit * (this.recoilHeight === 'high' ? 0.17 : 0.1),
      rollZ + reaction.roll + this.recoilSide * bodyHit * 0.06,
    )

    if (this.rig) {
      const bodyMotion = this.useActingMotion ? kaijuBodyMotion(this.state, this.stateTime, this.currentAttack) : 0
      const sweep = this.currentAttack === 'melee-high' ? 0.25 : this.currentAttack === 'melee-low' ? -0.2 : 0
      const breath = Math.sin(elapsedTime * 2.4)
      const rig = this.rig
      this.turn(rig.chest,
        breath * 0.045 + slump * 0.23 + reaction.chest + (this.recoilHeight === 'mid' ? -bodyHit * 0.26 : 0) + brace * 0.13,
        sweep * bodyMotion + slump * 0.32 + reaction.twist, -this.recoilSide * bodyHit * 0.09)
      const snap = this.recoilHeight === 'high' ? bodyHit * 0.55 : bodyHit * 0.16
      this.turn(rig.head, slump * 0.29 + reaction.head - snap * 0.65 - bodyMotion * 0.12,
        Math.sin(elapsedTime * 1.4) * 0.09 + reaction.face + this.recoilSide * snap - sweep * bodyMotion * 0.52)

      const step = Math.sin(this.stepPhase) * stride + chargeStep + reaction.step * 0.44
      const crouch =
        (this.state === 'staggered' && !this.useActingMotion) || this.state === 'stunned'
          ? 0.48
          : this.state === 'guarding' || this.state === 'grapple' || ((this.state === 'windup' || this.state === 'attack') && this.currentAttack === 'melee-low')
            ? 0.32
            : 0.12 + slump * 0.36
      const buckle = this.recoilHeight === 'low' ? bodyHit * 0.36 : 0
      const leftBuckle = buckle * (this.recoilSide < 0 ? 0.3 : 1) + reaction.bend * (this.recoilSide === this.leftSign ? 1 : 0.45)
      const rightBuckle = buckle * (this.recoilSide > 0 ? 0.3 : 1) + reaction.bend * (this.recoilSide === -this.leftSign ? 1 : 0.45)
      const weightTransfer = bodyMotion * (this.currentAttack === 'charge' ? 0.24 : 0.12)
      this.turn(rig.thighL, -crouch - leftBuckle - step * 0.28 - weightTransfer)
      this.turn(rig.thighR, -crouch - rightBuckle + step * 0.28 + weightTransfer)
      this.turn(rig.shinL, crouch + leftBuckle + Math.max(0, step) * 0.42 + weightTransfer)
      this.turn(rig.shinR, crouch + rightBuckle + Math.max(0, -step) * 0.42 - weightTransfer)

      if (rig.frontL && rig.frontR) {
        // 四足对角交替着地，蓄力时屈肘，扑击时伸爪。
        const reach = Math.max(0, bodyMotion) * 0.52
        const fold = crouch + Math.max(0, -bodyMotion) * 0.23
        this.turn(rig.frontL, fold + leftBuckle + step * 0.32 - reach)
        this.turn(rig.frontR, fold + rightBuckle - step * 0.32 - reach)
        this.turn(rig.frontKneeL, -fold - leftBuckle - Math.max(0, -step) * 0.38)
        this.turn(rig.frontKneeR, -fold - rightBuckle - Math.max(0, step) * 0.38)
      } else {
        this.poseArm(rig.armL, rig.foreL, rig.handL, this.leftSign, breath, brace, slump)
        this.poseArm(rig.armR, rig.foreR, rig.handR, -this.leftSign, breath, brace, slump)
      }

      const open =
        this.state === 'roaring'
          ? Math.sin((Math.PI * this.stateTime) / 1.05)
          : this.state === 'grapple' || this.state === 'finisher-hit' || this.state === 'absorbing'
            ? 0.72 + 0.25 * Math.sin(elapsedTime * 18)
            : 0
      const charging = this.state === 'windup' ? Math.min(1, this.stateTime / this.encounter.windupDuration) : 0
      const fire = this.currentAttack === 'fireball' || this.currentAttack === 'dark-beam'
      this.turn(rig.jaw, Math.max(open, fire ? charging : 0) * 0.55 + Math.max(0, bodyMotion) * 0.23)
      const pincers = this.state === 'windup' ? charging : open
      this.turn(rig.clawL, 0, 0, pincers * 0.55)
      this.turn(rig.clawR, 0, 0, -pincers * 0.55)

      rig.tail.forEach((b, idx) => {
        const sway = Math.sin(elapsedTime * 2.4 - idx * 0.42) * (0.045 + idx * 0.01)
        this.turn(b, 0, sway - bodyMotion * Math.cos(idx * 0.42) * (0.06 + Math.abs(sweep) * 0.3))
      })
      const tentacleAmp = this.state === 'attack' || this.state === 'windup' ? 0.22 : 0.1
      rig.tentacles.forEach((b, idx) => {
        this.turn(b, Math.cos(elapsedTime * 2.8 + idx * 0.4) * tentacleAmp * 0.85 +
          bodyMotion * (this.currentAttack === 'melee-low' ? 0.28 : -0.24), 0,
          Math.sin(elapsedTime * 3.4 + idx * 0.55) * tentacleAmp + sweep * bodyMotion * Math.cos(idx * 0.55))
      })
      for (const side of [1, -1]) {
        const whip = side > 0 ? rig.whipL : rig.whipR
        whip.forEach((b, idx) => {
          const wave = Math.sin(elapsedTime * 4 - idx * 0.62)
          this.turn(b, wave * 0.06 - bodyMotion * 0.14 * Math.cos(idx * 0.48), side * sweep * bodyMotion * 0.36)
        })
        const wings = side > 0 ? rig.wingsL : rig.wingsR
        const flap = this.state === 'windup' || this.state === 'roaring' ? 0.16 : 0.06
        wings.forEach((b, idx) => {
          this.turn(b, 0, side * (Math.sin(elapsedTime * 4.2 - idx * 0.3) * flap + bodyMotion * 0.12))
        })
      }

      const blend = 1 - Math.exp(-dt * 18)
      for (const [bone, { previous }] of this.joints) {
        previous.slerp(bone.quaternion, blend)
        bone.quaternion.copy(previous)
      }
    }

    // 碰撞仅用根变换，发射点按需读取骨链，整棵骨架由渲染器统一刷新。
    this.root.updateWorldMatrix(true, false)
  }

  private turn(bone: THREE.Bone | null, x: number, y = 0, z = 0) {
    if (!bone) return
    const joint = this.joints.get(bone)!
    this.jointDelta.setFromEuler(this.jointAngles.set(x, y, z))
    bone.quaternion.copy(joint.parentInverse).multiply(this.jointDelta).multiply(joint.bind)
  }

  private poseArm(
    arm: THREE.Bone | null,
    fore: THREE.Bone | null,
    hand: THREE.Bone | null,
    side: number,
    breath: number,
    brace: number,
    slump: number,
  ) {
    if (!arm || !fore || !hand) return
    const upper = this.upperDirection.set(side * 0.58, -0.72, 0.34)
    const lower = this.foreDirection.set(-side * 0.22, 0.35 + breath * 0.1, 0.96)
    if (this.state === 'grapple') {
      upper.set(side * 0.24, -0.16, 0.96)
      lower.set(side * 0.08, -0.18, 0.98)
    } else if (this.state === 'thrown' || this.state === 'finisher-hit') {
      upper.set(side * 0.85, 0.48, 0.22)
      lower.set(side * 0.72, 0.62, 0.32)
    } else if (this.state === 'guarding' || this.state === 'absorbing') {
      upper.set(side * 0.36, -0.35, 0.86)
      const compress = brace * (this.recoilSide && this.recoilSide !== side ? 0.45 : 1)
      upper.z -= compress * 0.31
      lower.set(-side * (0.55 + compress * 0.15), 0.78, 0.22 - compress * 0.24)
    } else if (this.useActingMotion && (this.state === 'windup' || this.state === 'attack')) {
      sampleKaijuStrike(this.state, this.currentAttack, this.stateTime, side, upper, lower)
    } else if (this.state === 'windup') {
      const p = Math.min(1, this.stateTime / this.encounter.windupDuration)
      if (this.currentAttack === 'melee-high') {
        upper.set(side * 0.78, 0.62 * p, -0.35 * p)
        lower.set(side * 0.45, 0.85 * p, 0.25)
      } else if (this.currentAttack === 'melee-low') {
        upper.set(side * 0.65, -0.85, -0.35 * p)
        lower.set(side * 0.4, -0.72, 0.6)
      } else if (this.currentAttack !== 'melee' || side > 0) {
        upper.y += p * 0.8
        upper.z -= p * 0.75
        lower.y += p * 0.65
      }
    } else if (this.state === 'attack') {
      const p = strikeExtension(this.stateTime)
      if (this.currentAttack === 'melee-high') {
        // 高位横扫挥臂（从外向内扫过头顶高度）
        upper.set(side * (0.7 - p * 1.25), 0.45, 0.35 + p * 0.85)
        lower.set(-side * p * 0.9, 0.38, 0.88)
      } else if (this.currentAttack === 'melee-low') {
        // 低位贴地猛扫
        upper.set(side * (0.6 - p * 0.85), -0.68, 0.4 + p * 0.9)
        lower.set(-side * 0.35, -0.58, 0.95)
      } else if (this.currentAttack !== 'melee' || side > 0) {
        upper.set(side * (0.58 - p * 0.46), -0.74 + p * 0.87, 0.32 + p)
        lower.set(-side * 0.12, 0.35 * (1 - p), 1)
      }
    } else if (this.state === 'roaring') {
      const p = Math.sin((Math.PI * this.stateTime) / 1.05)
      upper.y += p * 1.35
      lower.set(side * 0.6, 0.86, 0.35)
    } else if (this.useActingMotion && (this.state === 'staggered' || this.state === 'recovering')) {
      lower.x += side * 0.5 * slump
      lower.y -= 1.15 * slump
      lower.z -= 0.59 * slump
    } else if (this.state === 'staggered' || this.state === 'stunned' || this.state === 'dying') {
      lower.set(side * 0.28, -0.8, 0.37)
    }
    const { arms, clutch } = this.reaction
    const fling = arms * (side === this.recoilSide ? 1 : 0.65)
    upper.x += side * (fling * 0.48 - clutch * 0.55)
    upper.y += fling * 0.95
    upper.z += clutch * 0.68 - fling * 0.94
    lower.x += side * (fling * 0.62 - clutch * 0.96)
    lower.y += fling * 0.32 - clutch * 0.85
    this.aimSegment(arm, fore, upper)
    this.aimSegment(fore, hand, lower)
  }

  private aimSegment(bone: THREE.Bone, tip: THREE.Bone, direction: THREE.Vector3) {
    const parent = bone.parent
    if (!parent) return
    tip.getWorldPosition(this.restDirection)
    if (tip.parent !== bone) bone.updateWorldMatrix(true, false)
    this.restDirection.sub(this.shoulderPoint.setFromMatrixPosition(bone.matrixWorld))
    if (this.restDirection.lengthSq() < 1e-8) return
    this.parentInverse.copy(parent.matrixWorld).invert()
    this.restDirection.transformDirection(this.parentInverse)
    direction.transformDirection(this.root.matrixWorld).transformDirection(this.parentInverse)
    bone.quaternion.premultiply(this.alignment.setFromUnitVectors(this.restDirection, direction))
  }
}
