import { getHumanoidMotion, HumanoidMotionBinding, usesAuthoredArm, type HumanoidMotionLibrary, type MotionCue } from './humanoidMotion'
import * as THREE from 'three'
import { BootContact, hasAerialArc } from './bootContact'
import { loadGltfCached } from './assetCache'
import {
  DeadzoneArmFollower,
  resolveResponsivePunchSpec,
  type CombatFeelMode,
  type PunchAimBias,
} from './combatFeel'
import { releaseModel } from './releaseModel'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { FingerChain, HeroFormSpec, HeroProfile, SuitRemapMode } from './heroes'
import {
  blendHeroPose,
  clonePoseFrame,
  evaluateActionPose,
  getPoseBlendDuration,
  slerpTuple,
} from './poseLibrary'
import type { ArmPose, HeroPoseFrame, Vec3Tuple } from './poseLibrary'
import { CAMERA_STRIKE_PHASE, KEYBOARD_STRIKE_PHASE, STRIKE_TIMING, type TimedStrike } from './strikeTiming'
import type { HeroAction, HeroStance, LiveBodyPose, StrikeHeight } from './types'

const CAMERA_STRIKE_PAUSE = 0.14
const tmpV1 = new THREE.Vector3()
const tmpV2 = new THREE.Vector3()
const tmpV3 = new THREE.Vector3()
const tmpV4 = new THREE.Vector3()
const tmpV5 = new THREE.Vector3()
const tmpV6 = new THREE.Vector3()
const tmpV7 = new THREE.Vector3()
const tmpV8 = new THREE.Vector3()
const tmpV9 = new THREE.Vector3()
const tmpV10 = new THREE.Vector3()
const tmpElbowOut = new THREE.Vector3()
const tmpPoseV1 = new THREE.Vector3()
const tmpPoseV2 = new THREE.Vector3()
const tmpPoseV3 = new THREE.Vector3()
const tmpPoseV4 = new THREE.Vector3()
const WORLD_UP = new THREE.Vector3(0, 1, 0)
const tmpQ1 = new THREE.Quaternion()
const tmpQ2 = new THREE.Quaternion()
const tmpQ3 = new THREE.Quaternion()
const tmpQ4 = new THREE.Quaternion()
const tmpQ5 = new THREE.Quaternion()
const tmpQ6 = new THREE.Quaternion()
const jointPosition = new THREE.Vector3()
const jointScale = new THREE.Vector3()

// 子骨已刷新整条父链，直接读取同一次求解中的世界旋转。
function readWorldRotation(node: THREE.Object3D, out: THREE.Quaternion) {
  node.matrixWorld.decompose(jointPosition, out, jointScale)
  return out
}

function setVec3FromTuple(out: THREE.Vector3, t: Vec3Tuple): THREE.Vector3 {
  return out.set(t[0], t[1], t[2])
}

/**
 * 离屏像素级战衣色相重映射（仅在加载英雄模型时生成一次并缓存）
 */
function buildRemappedSuitTexture(baseTex: THREE.Texture, mode: SuitRemapMode): THREE.Texture {
  if (mode === 'original') return baseTex
  const img = baseTex.image as (HTMLImageElement | ImageBitmap | HTMLCanvasElement) | undefined
  if (!img || !('width' in img) || img.width <= 0 || img.height <= 0) return baseTex

  const w = img.width
  const h = img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return baseTex

  ctx.drawImage(img as CanvasImageSource, 0, 0, w, h)
  const imageData = ctx.getImageData(0, 0, w, h)
  const d = imageData.data

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!
    const g = d[i + 1]!
    const b = d[i + 2]!
    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)
    const sat = maxC - minC
    if (sat < 20) continue

    if (mode === 'all-red') {
      if (b > g + 12 && b > r * 0.52 && g < b * 0.78) {
        const lum = Math.max(r, b)
        d[i] = Math.min(255, Math.round(lum * 1.18 + 14))
        d[i + 1] = Math.round(Math.min(g, lum * 0.28) * 0.55)
        d[i + 2] = Math.round(Math.min(r, g) * 0.35)
      } else if (r > b + 18 && r > g + 18 && g < r * 0.54) {
        d[i] = Math.min(255, Math.round(r * 1.08 + 6))
        d[i + 1] = Math.round(g * 0.78)
        d[i + 2] = Math.round(b * 0.72)
      }
    } else if (mode === 'all-violet') {
      if (r > b + 14 && r > g + 14 && g < r * 0.54) {
        d[i] = Math.round(r * 0.46 + b * 0.24)
        d[i + 1] = Math.round(g * 0.75 + r * 0.14)
        d[i + 2] = Math.min(255, Math.round(r * 1.04 + 18))
      } else if (b > g + 10 && g < b * 0.8) {
        d[i] = Math.round(r * 0.85)
        d[i + 2] = Math.min(255, Math.round(b * 1.1 + 10))
      }
    } else if (mode === 'all-cobalt') {
      if (r > b + 14 && r > g + 14 && g < r * 0.54) {
        d[i] = Math.round(r * 0.16)
        d[i + 1] = Math.round(r * 0.45 + g * 0.35)
        d[i + 2] = Math.min(255, Math.round(r * 1.08 + 20))
      }
    }
  }

  ctx.putImageData(imageData, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = baseTex.flipY
  tex.colorSpace = baseTex.colorSpace
  tex.wrapS = baseTex.wrapS
  tex.wrapT = baseTex.wrapT
  tex.anisotropy = baseTex.anisotropy
  tex.needsUpdate = true
  return tex
}

export interface HeroControllerOptions {
  /** 阵营朝向：1 = 南端驻守 +baseZ 面朝 -Z；-1 = 北端驻守 -baseZ 面朝 +Z（双人对战 P2） */
  sideSign?: 1 | -1
  /** 站位距中心基准距离（正数，实际世界 Z = sideSign * baseZ） */
  baseZ?: number
  motionLibrary?: HumanoidMotionLibrary
}

export interface StrikeContactInfo {
  active: boolean
  limb: 'handL' | 'handR' | 'footL' | 'footR' | 'kneeL' | 'kneeR' | null
  progress: number
}

/**
 * 奥特曼第三人称分层骨骼与特摄武术动力链控制器：
 * - 真解剖发力链（双脚抓地 → 蹬地转胯 → 多节脊柱拧腰 → 锁骨送肩 → 肘背极向量约束防拧 → 铁拳/手刀）
 * - 头部全程 Look-At 死锁目标，告别木偶甩头
 * - 实时动捕英雄体态美化层（自动挺胸开肩、约束肘膝极角、横向迈步防滑冰）
 * - 皮套 Fresnel 轮廓光与受击/蓄力边缘泛光着色器
 */
export class HeroController {
  public readonly root = new THREE.Group()
  public sideSign: 1 | -1
  public baseZ: number
  private targetBaseZ: number
  private homeX = 0
  private leanRange = 5.5
  private baseYaw: number
  /** 结算转身等整体旋转期间的临时朝向偏移，让所有局部肢体向量自动跟随身体朝向零反关节扭曲 */
  private arenaYawOffset = 0

  private model: THREE.Object3D | null = null
  private readonly motionLibrary?: HumanoidMotionLibrary
  private motionBinding: HumanoidMotionBinding | null = null
  private modelBaseY = 0
  private profile: HeroProfile | null = null
  private loadGen = 0
  private bones = new Map<string, THREE.Bone>()
  private logical = new Map<string, THREE.Bone>()
  private restQuats = new Map<THREE.Bone, THREE.Quaternion>()
  private smoothBoneQuats = new Map<THREE.Bone, THREE.Quaternion>()
  private restPositions = new Map<THREE.Bone, THREE.Vector3>()
  private boneTips = new Map<THREE.Bone, THREE.Vector3>()
  private boneRefNormals = new Map<THREE.Bone, THREE.Vector3>()
  private fingerCurlAxes = new Map<THREE.Bone, THREE.Vector3>()
  private fingerBladeQuats = new Map<THREE.Bone, THREE.Quaternion>()
  private fingerCurlScales: Record<'L' | 'R', number> = { L: 1, R: 1 }
  private footRestRelQuats = new Map<'L' | 'R', THREE.Quaternion>()

  private timerMaterials: THREE.MeshStandardMaterial[] = []
  private eyeMaterials: THREE.MeshStandardMaterial[] = []

  // 皮套共享 Fresnel 轮廓光与蓄力/受击脉冲 Uniform
  private uHeroRimColor = { value: new THREE.Color(0x38e8ff) }
  private readonly uHeroRimStrength = { value: 0.22 }
  private readonly uHeroHitFlash = { value: 0 }
  private heroHitFlash = 0
  private counterAuraActive = false

  private formSilverEntries: { mat: THREE.MeshStandardMaterial; baseColor: THREE.Color }[] = []
  private formSuitEntries: {
    mat: THREE.MeshStandardMaterial
    baseColor: THREE.Color
    originalMap: THREE.Texture | null
    remappedMaps: Map<SuitRemapMode, THREE.Texture>
  }[] = []
  private derivedTextures: THREE.Texture[] = []
  private currentForm: HeroFormSpec | null = null
  private bootContact: BootContact | null = null

  public currentX = 0
  private targetX = 0
  private lateralResponse = 18
  private lateralSpeed = 0
  private strideCycle = 0
  private action: HeroAction = 'idle'
  private actionTime = 0
  private actionDuration = 0.35
  private actionInstant = false
  private cameraStrikeRecovery = 0
  private strikeChainTime = 0
  private punchHeight: StrikeHeight | null = null
  private crossPunch = false
  private combatFeelMode: CombatFeelMode = 'classic'
  private readonly deadzoneFollower = new DeadzoneArmFollower()
  private activePunchAim: PunchAimBias | null = null
  private activePunchSide: 'left' | 'right' | null = null
  private responsiveCrossCancelAt = 0
  private responsiveSameCancelAt = 0
  private beamChargeVisual = 0
  private discChargeVisual = 0
  private discChargeSide: 'left' | 'right' = 'right'
  private beamArmSide: 'left' | 'right' = 'right'
  private isGuarding = false
  private victoryAscent = 0

  private combatLungeZ = 0
  private combatVaultY = 0
  private minSafeWorldZ = -Infinity

  /** 视线锁定的敌方目标世界坐标（null 时正视前方） */
  private lookTargetWorld: THREE.Vector3 | null = null

  /** 预设姿态与动作 CrossFade 状态机（所有动作均为预设流畅曲线，绝不直灌噪声骨骼） */
  private stance: HeroStance = 'combat'
  private stanceCrouchDepth = 0
  private currentPoseFrame: HeroPoseFrame | null = null
  private blendFromPose: HeroPoseFrame | null = null
  private blendElapsed = 0
  private blendDuration = 0
  private lastLivePoseTime = -Infinity

  constructor(scene: THREE.Scene, opts?: HeroControllerOptions) {
    this.motionLibrary = opts?.motionLibrary
    this.sideSign = opts?.sideSign ?? 1
    this.baseZ = opts?.baseZ ?? 13.2
    this.targetBaseZ = this.baseZ
    this.baseYaw = this.sideSign === 1 ? Math.PI : 0

    this.root.name = this.sideSign === 1 ? 'UltraHeroRootP1' : 'UltraHeroRootP2'
    this.root.position.set(0, 0, this.sideSign * this.baseZ)
    this.root.rotation.set(0, this.baseYaw, 0)
    scene.add(this.root)
  }

  private resetPoseBlend() {
    this.currentPoseFrame = null
    this.blendFromPose = null
    this.blendElapsed = 0
    this.blendDuration = 0
  }

  private beginPoseBlend(duration: number) {
    if (!this.currentPoseFrame || duration <= 0.005) return
    this.blendFromPose = clonePoseFrame(this.currentPoseFrame)
    this.blendElapsed = 0
    this.blendDuration = duration
  }

  public get worldZ(): number {
    return this.root.position.z
  }

  public get homeWorldZ(): number {
    return this.sideSign * this.baseZ
  }

  public getTargetCenter(): THREE.Vector3 {
    return new THREE.Vector3(
      this.currentX,
      this.root.position.y + 8.8,
      this.root.position.z - 0.6 * this.sideSign,
    )
  }

  /** 设置英雄锁视目标世界坐标（用于头部实时盯紧怪兽或对手） */
  public setLookTarget(worldPos: THREE.Vector3 | null) {
    if (!worldPos) {
      this.lookTargetWorld = null
      return
    }
    if (!this.lookTargetWorld) this.lookTargetWorld = worldPos.clone()
    else this.lookTargetWorld.copy(worldPos)
  }

  /** 受击皮套闪红反馈 */
  public triggerHurtFlash(strength = 1) {
    this.heroHitFlash = Math.min(1, Math.max(this.heroHitFlash, strength))
  }

  /** 光之反击增伤窗口开关（点亮全身耀眼金蓝轮廓光） */
  public setCounterAura(active: boolean) {
    this.counterAuraActive = active
  }

  public getStrikeWindow(): readonly [number, number] {
    const phase = this.actionInstant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    return [phase.start, phase.end]
  }

  /** 查询当前招式是否处于真实物理接触窗口（Active Hit Frame）及发力肢体 */
  public getStrikeContactInfo(): StrikeContactInfo {
    if (this.actionDuration <= 0) return { active: false, limb: null, progress: 0 }
    const p = THREE.MathUtils.clamp(this.actionTime / this.actionDuration, 0, 1)
    const [start, end] = this.getStrikeWindow()
    const active = p >= start && p <= end
    switch (this.action) {
      case 'punch-heavy-left':
      case 'punch-left':
      case 'palm-left':
      case 'hook-left':
      case 'uppercut-left':
      case 'chop-left':
      case 'combo-2':
      case 'combo-4':
        return { active, limb: 'handL', progress: p }
      case 'punch-right':
      case 'palm-right':
      case 'hook-right':
      case 'uppercut-right':
      case 'chop-right':
      case 'punch-heavy':
      case 'combo-1':
      case 'combo-3':
        return { active, limb: 'handR', progress: p }
      case 'knee-left':
        return { active, limb: 'kneeL', progress: p }
      case 'knee-right':
        return { active, limb: 'kneeR', progress: p }
      case 'kick-left':
      case 'roundhouse-left':
        return { active, limb: 'footL', progress: p }
      case 'kick-right':
      case 'roundhouse-right':
      case 'jump-kick':
      case 'combo-5':
        return { active, limb: 'footR', progress: p }
      default:
        return { active: false, limb: null, progress: p }
    }
  }

  private injectHeroRimShader(mat: THREE.MeshStandardMaterial) {
    mat.customProgramCacheKey = () => 'ultra-hero-rim-v1'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHeroRimColor = this.uHeroRimColor
      shader.uniforms.uHeroRimStrength = this.uHeroRimStrength
      shader.uniforms.uHeroHitFlash = this.uHeroHitFlash
      shader.fragmentShader =
        'uniform vec3 uHeroRimColor;\nuniform float uHeroRimStrength;\nuniform float uHeroHitFlash;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 hViewDir = normalize( vViewPosition + vec3( 0.0001 ) );
          float hNdotV = clamp( abs( dot( normalize( normal ), hViewDir ) ), 0.0, 1.0 );
          float hFresnel = pow( max( 1.0 - hNdotV, 0.0001 ), 2.5 );
          outgoingLight += uHeroRimColor * ( hFresnel * uHeroRimStrength );
          outgoingLight += vec3( 0.28, 0.06, 0.04 ) * ( hFresnel * uHeroHitFlash );
          #include <opaque_fragment>
          `,
        )
    }
  }

  public async load(loader: GLTFLoader, profile: HeroProfile): Promise<void> {
    const gen = ++this.loadGen
    if (this.profile?.id === profile.id && this.model) return
    const gltf = await loadGltfCached(loader, profile.modelUrl)
    if (gen !== this.loadGen) {
      releaseModel(gltf.scene)
      return
    }
    this.unloadModel()
    this.profile = profile
    this.uHeroRimColor.value.setHex(profile.accentColor)
    const model = gltf.scene
    this.model = model

    this.root.position.set(0, 0, this.sideSign * this.baseZ)
    this.root.rotation.set(0, this.baseYaw + profile.facingYaw, 0)

    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const height = Math.max(0.001, box.max.y - box.min.y)
    const center = box.getCenter(new THREE.Vector3())
    const scale = 13.5 / height
    model.scale.multiplyScalar(scale)
    this.modelBaseY = -box.min.y * scale
    model.position.set(-center.x * scale, this.modelBaseY, -center.z * scale)
    this.root.add(model)
    this.root.updateMatrixWorld(true)

    this.timerMaterials = []
    this.eyeMaterials = []
    this.formSilverEntries = []
    this.formSuitEntries = []
    this.derivedTextures = []
    this.currentForm = null

    const staticAttachments: THREE.Mesh[] = []

    const neededRemaps = new Set<SuitRemapMode>()
    if (profile.forms) {
      for (const f of profile.forms) {
        if (f.suitRemap !== 'original') neededRemaps.add(f.suitRemap)
      }
    }

    model.traverse((node) => {
      if ((node as THREE.Bone).isBone) {
        const bone = node as THREE.Bone
        this.bones.set(bone.name, bone)
        this.restQuats.set(bone, bone.quaternion.clone())
        this.smoothBoneQuats.set(bone, bone.quaternion.clone())
        this.restPositions.set(bone, bone.position.clone())
      }
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh
        if (!(mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          staticAttachments.push(mesh)
        }
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            const hasOrmMaps = !!(m.metalnessMap || m.roughnessMap)
            m.envMapIntensity = 1.38
            if (m.emissiveMap) {
              m.emissive.setHex(0xffffff)
              m.emissiveIntensity = 1.05
            }
            const matches = (names: string[]) =>
              names.some((n) => m.name.includes(n) || mesh.name.includes(n))
            const isTimer = profile.timerMaterialNames.includes(m.name)
            const isEye = profile.eyeMaterialNames.includes(m.name)

            if (profile.formBodyMaterials && matches(profile.formBodyMaterials.silver)) {
              if (!hasOrmMaps) {
                m.roughness = Math.min(m.roughness, 0.25)
                m.metalness = Math.max(m.metalness, 0.72)
              }
              m.envMapIntensity = 1.54
              this.formSilverEntries.push({ mat: m, baseColor: m.color.clone() })
              this.injectHeroRimShader(m)
            } else if (profile.formBodyMaterials && matches(profile.formBodyMaterials.suit)) {
              if (!hasOrmMaps) {
                m.roughness = 0.42
                m.metalness = 0.16
              }
              const remappedMaps = new Map<SuitRemapMode, THREE.Texture>()
              if (m.map) {
                remappedMaps.set('original', m.map)
                for (const mode of neededRemaps) {
                  const derived = buildRemappedSuitTexture(m.map, mode)
                  remappedMaps.set(mode, derived)
                  if (derived !== m.map) this.derivedTextures.push(derived)
                }
              }
              this.formSuitEntries.push({
                mat: m,
                baseColor: m.color.clone(),
                originalMap: m.map,
                remappedMaps,
              })
              this.injectHeroRimShader(m)
            } else if (isTimer) {
              if (
                !mesh.name.includes('Shield') &&
                !mesh.name.includes('Ring') &&
                !mesh.name.includes('rim')
              ) {
                this.timerMaterials.push(m)
                m.emissive = new THREE.Color(profile.accentColor)
                m.emissiveIntensity = Math.min(1.45, profile.timerIdleIntensity)
                m.roughness = 0.12
              }
            } else if (isEye) {
              this.eyeMaterials.push(m)
              if (m.emissiveMap) {
                m.emissive.setHex(0xffffff)
              } else {
                m.emissive = new THREE.Color(0xffe699)
              }
              m.emissiveIntensity = 0.92
              m.roughness = 0.14
            } else if (/gold|amber/i.test(m.name)) {
              if (!hasOrmMaps) {
                m.roughness = Math.min(m.roughness, 0.22)
                m.metalness = Math.max(m.metalness, 0.84)
              }
              m.envMapIntensity = 1.56
              this.injectHeroRimShader(m)
            } else if (/crystal/i.test(m.name)) {
              m.envMapIntensity = 1.62
              m.roughness = Math.min(m.roughness, 0.1)
            } else {
              if (!hasOrmMaps && !/rim/i.test(m.name)) {
                m.roughness = 0.42
                m.metalness = 0.2
              }
              this.injectHeroRimShader(m)
            }
          }
        }
      }
    })

    if (profile.relinkBones) {
      for (const [parentName, childName] of profile.relinkBones) {
        const parent = this.bones.get(parentName)
        const child = this.bones.get(childName)
        if (!parent || !child || child.parent === parent) continue
        parent.attach(child)
        this.restQuats.set(child, child.quaternion.clone())
        this.smoothBoneQuats.set(child, child.quaternion.clone())
        this.restPositions.set(child, child.position.clone())
      }
      this.root.updateMatrixWorld(true)
    }

    if (staticAttachments.length > 0 && this.bones.size > 0) {
      this.root.updateMatrixWorld(true)
      const headBone = this.bones.get(profile.bones.head ?? '')
      const armCandidates = [
        this.bones.get(profile.bones.lowerArmL),
        this.bones.get(profile.bones.handL),
        this.bones.get(profile.bones.lowerArmR),
        this.bones.get(profile.bones.handR),
      ].filter((b): b is THREE.Bone => !!b)

      for (const part of staticAttachments) {
        const boxCenter = new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3())
        if (/jiao|horn|crest|helmet|crown|lens/i.test(part.name) && headBone) {
          headBone.attach(part)
        } else if (/shouzhuo|bracelet|wrist/i.test(part.name) && armCandidates.length > 0) {
          let bestBone = armCandidates[0]!
          let minDist = Infinity
          for (const cand of armCandidates) {
            const d = cand.getWorldPosition(new THREE.Vector3()).distanceTo(boxCenter)
            if (d < minDist) {
              minDist = d
              bestBone = cand
            }
          }
          bestBone.attach(part)
        }
      }
      this.root.updateMatrixWorld(true)
    }

    this.logical.clear()
    for (const [key, actualName] of Object.entries(profile.bones)) {
      if (!actualName || key === 'fingersL' || key === 'fingersR') continue
      const bone = this.bones.get(actualName)
      if (bone) this.logical.set(key, bone)
    }

    const requiredLimbs = [
      'upperArmL', 'lowerArmL', 'handL',
      'upperArmR', 'lowerArmR', 'handR',
      'thighL', 'shinL', 'footL',
      'thighR', 'shinR', 'footR',
      'head', 'spineLower', 'spineChest',
    ] as const
    const missing = requiredLimbs.filter((key) => !this.logical.has(key))
    if (missing.length > 0) {
      throw new Error(`[HeroRig] ${profile.id} 模型缺少关键骨骼映射: ${missing.join(', ')}`)
    }
    for (const [sideName, fingers] of [
      ['fingersL', profile.bones.fingersL],
      ['fingersR', profile.bones.fingersR],
    ] as const) {
      for (const chainName of ['index', 'pinky', 'thumb'] as const) {
        if (!fingers[chainName].some((n) => this.bones.has(n))) {
          throw new Error(`[HeroRig] ${profile.id} 模型 ${sideName}.${chainName} 手指骨链全部缺失`)
        }
      }
    }

    this.root.updateMatrixWorld(true)
    const armLX = this.logical.get('upperArmL')!.getWorldPosition(new THREE.Vector3()).x * this.sideSign
    const armRX = this.logical.get('upperArmR')!.getWorldPosition(new THREE.Vector3()).x * this.sideSign
    if (armLX >= armRX) {
      throw new Error(
        `[HeroRig] ${profile.id} 左右肢体骨骼映射颠倒: armLX=${armLX.toFixed(3)}, armRX=${armRX.toFixed(3)}`,
      )
    }

    this.calibrateBoneTips(model, profile)
    this.calibrateLimbNormalsAndFingers(profile)

    this.bootContact = new BootContact(model, this.logical.get('footL')!, this.logical.get('footR')!)
    this.setForm(profile.forms?.[0] ?? null)
    if (this.motionLibrary) {
      this.motionBinding = new HumanoidMotionBinding(this.root, this.motionLibrary, this.bones)
    }
  }

  private calibrateBoneTips(model: THREE.Object3D, profile: HeroProfile) {
    this.root.updateMatrixWorld(true)
    const b = profile.bones

    const directPairs: [string | undefined, string | undefined][] = [
      [b.collarL, b.upperArmL],
      [b.upperArmL, b.lowerArmL],
      [b.lowerArmL, b.handL],
      [b.handL, b.fingersL.mid[0] ?? b.fingersL.index[0]],
      [b.collarR, b.upperArmR],
      [b.upperArmR, b.lowerArmR],
      [b.lowerArmR, b.handR],
      [b.handR, b.fingersR.mid[0] ?? b.fingersR.index[0]],
      [b.thighL, b.shinL],
      [b.shinL, b.footL],
      [b.thighR, b.shinR],
      [b.shinR, b.footR],
      [b.spineLower, b.spineUpper],
      [b.spineUpper, b.spineChest],
      [b.spineChest, b.neckLower ?? b.neckUpper ?? b.head],
      [b.neckLower, b.neckUpper ?? b.head],
      [b.neckUpper, b.head],
    ]

    for (const [parentName, childName] of directPairs) {
      if (!parentName || !childName) continue
      const pBone = this.bones.get(parentName)
      const cBone = this.bones.get(childName)
      if (!pBone || !cBone) continue
      cBone.updateWorldMatrix(true, false)
      pBone.updateWorldMatrix(true, false)
      const childWorld = cBone.getWorldPosition(new THREE.Vector3())
      this.boneTips.set(pBone, pBone.worldToLocal(childWorld))
    }

    let tips: Record<string, [number, number, number]> = {}
    model.traverse((node) => {
      const data = (node.userData?.bone_tips ?? null) as Record<string, [number, number, number]> | null
      if (data) tips = data
    })

    for (const bone of this.bones.values()) {
      if (this.boneTips.has(bone)) continue
      const tailArr = tips[bone.name]
      if (tailArr) {
        const worldTail = model.localToWorld(new THREE.Vector3(tailArr[0], tailArr[1], tailArr[2]))
        this.boneTips.set(bone, bone.worldToLocal(worldTail))
        continue
      }
      const childBones = bone.children.filter(
        (c) => (c as THREE.Bone).isBone && !/twist1/i.test(c.name),
      )
      if (childBones.length > 0) {
        const avg = new THREE.Vector3()
        for (const c of childBones) {
          c.updateWorldMatrix(true, false)
          avg.add(c.getWorldPosition(new THREE.Vector3()))
        }
        avg.divideScalar(childBones.length)
        this.boneTips.set(bone, bone.worldToLocal(avg))
      }
    }
  }

  private calibrateLimbNormalsAndFingers(profile: HeroProfile) {
    this.boneRefNormals.clear()
    this.fingerCurlAxes.clear()
    this.fingerBladeQuats.clear()
    this.fingerCurlScales = { L: 1, R: 1 }
    this.footRestRelQuats.clear()
    this.root.updateMatrixWorld(true)

    const b = profile.bones
    const worldFront = new THREE.Vector3(0, 0, -this.sideSign)
    const worldBack = new THREE.Vector3(0, 0, this.sideSign)

    for (const legName of [b.thighL, b.shinL, b.thighR, b.shinR]) {
      const legBone = this.bones.get(legName)
      if (!legBone) continue
      const wq = legBone.getWorldQuaternion(new THREE.Quaternion())
      const localFront = worldFront.clone().applyQuaternion(wq.invert()).normalize()
      this.boneRefNormals.set(legBone, localFront)
    }

    for (const armName of [b.upperArmL, b.upperArmR]) {
      const armBone = this.bones.get(armName)
      if (!armBone) continue
      const wq = armBone.getWorldQuaternion(new THREE.Quaternion())
      const localBack = worldBack.clone().applyQuaternion(wq.invert()).normalize()
      this.boneRefNormals.set(armBone, localBack)
    }

    const rootQuatInv = this.root.getWorldQuaternion(new THREE.Quaternion()).invert()
    for (const [side, footName] of [
      ['L', b.footL],
      ['R', b.footR],
    ] as const) {
      const footBone = this.bones.get(footName)
      if (!footBone) continue
      const footWorldQ = footBone.getWorldQuaternion(new THREE.Quaternion())
      this.footRestRelQuats.set(side, rootQuatInv.clone().multiply(footWorldQ))
    }

    for (const side of ['L', 'R'] as const) {
      const handName = side === 'L' ? b.handL : b.handR
      const forearmName = side === 'L' ? b.lowerArmL : b.lowerArmR
      const fingerRig = side === 'L' ? b.fingersL : b.fingersR

      const handBone = this.bones.get(handName)
      const forearmBone = this.bones.get(forearmName)
      const indexRoot = this.bones.get(fingerRig.index[0] ?? '')
      const pinkyRoot = this.bones.get(fingerRig.pinky[0] ?? '')
      if (!handBone || !indexRoot || !pinkyRoot) continue

      const handPos = handBone.getWorldPosition(new THREE.Vector3())
      const indexPos = indexRoot.getWorldPosition(new THREE.Vector3())
      const pinkyPos = pinkyRoot.getWorldPosition(new THREE.Vector3())
      const knuckleMid = indexPos.clone().add(pinkyPos).multiplyScalar(0.5)

      const handDirWorld = knuckleMid.sub(handPos).normalize()
      const pinkyToIndex = indexPos.clone().sub(pinkyPos).normalize()

      const palmInWorld =
        side === 'L'
          ? new THREE.Vector3().crossVectors(handDirWorld, pinkyToIndex)
          : new THREE.Vector3().crossVectors(pinkyToIndex, handDirWorld)
      if (palmInWorld.lengthSq() < 1e-6) continue
      palmInWorld.normalize()
      if (palmInWorld.y > 0) {
        palmInWorld.negate()
      }

      if (forearmBone) {
        const foreWq = forearmBone.getWorldQuaternion(new THREE.Quaternion())
        const localPalm = palmInWorld.clone().applyQuaternion(foreWq.invert()).normalize()
        this.boneRefNormals.set(forearmBone, localPalm)
      }
      {
        const handWq = handBone.getWorldQuaternion(new THREE.Quaternion())
        const localHandPalm = palmInWorld.clone().applyQuaternion(handWq.invert()).normalize()
        this.boneRefNormals.set(handBone, localHandPalm)
      }

      const mid0 = this.bones.get(fingerRig.mid[0] ?? '')
      const mid1 = this.bones.get(fingerRig.mid[1] ?? '')
      const mid2 = this.bones.get(fingerRig.mid[2] ?? '')
      if (mid0 && mid1) {
        const p0 = mid0.getWorldPosition(new THREE.Vector3())
        const p1 = mid1.getWorldPosition(new THREE.Vector3())
        const midDirWorld = p1.clone().sub(p0).normalize()
        if (mid2) {
          const p2 = mid2.getWorldPosition(new THREE.Vector3())
          const midNextWorld = p2.sub(p1).normalize()
          const preBend = midDirWorld.angleTo(midNextWorld)
          this.fingerCurlScales[side] = preBend > 0.18 ? 1.0 : 1.42
        } else {
          this.fingerCurlScales[side] = 1.46
        }

        const adductBoneToward = (b0Name: string | undefined, b1Name: string | undefined, ratio: number) => {
          if (!b0Name || !b1Name) return
          const b0 = this.bones.get(b0Name)
          const b1 = this.bones.get(b1Name)
          if (!b0 || !b1 || !b0.parent) return
          b0.updateWorldMatrix(true, false)
          b1.updateWorldMatrix(true, false)
          const curDir = b1.getWorldPosition(new THREE.Vector3()).sub(b0.getWorldPosition(new THREE.Vector3()))
          if (curDir.lengthSq() < 1e-7) return
          curDir.normalize()
          const desDir = curDir.clone().lerp(midDirWorld, ratio).normalize()
          const deltaW = new THREE.Quaternion().setFromUnitVectors(curDir, desDir)
          const newWorldQ = deltaW.multiply(b0.getWorldQuaternion(new THREE.Quaternion()))
          const parentInv = b0.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
          const bladeLocalQ = parentInv.multiply(newWorldQ)
          this.fingerBladeQuats.set(b0, bladeLocalQ)
          b0.quaternion.copy(bladeLocalQ)
          b0.updateWorldMatrix(false, true)
        }

        adductBoneToward(fingerRig.index[0], fingerRig.index[1], 0.88)
        adductBoneToward(fingerRig.ring[0], fingerRig.ring[1], 0.88)
        adductBoneToward(fingerRig.pinky[0], fingerRig.pinky[1], 0.9)
        adductBoneToward(fingerRig.thumb[1], fingerRig.thumb[2], 0.25)
        handBone.updateWorldMatrix(false, true)
      }

      for (const chain of [fingerRig.index, fingerRig.mid, fingerRig.ring, fingerRig.pinky]) {
        this.calibrateFingerChainAxes(chain, palmInWorld)
      }

      const indexToPinky = pinkyToIndex.clone().negate()
      const thumbTargetWorld = palmInWorld
        .clone()
        .multiplyScalar(0.34)
        .addScaledVector(indexToPinky, 0.88)
        .normalize()
      this.calibrateFingerChainAxes(fingerRig.thumb, thumbTargetWorld)

      for (const [bone, rq] of this.restQuats) {
        bone.quaternion.copy(rq)
      }
      handBone.updateWorldMatrix(false, true)
    }
  }

  private calibrateFingerChainAxes(chain: FingerChain, targetInwardWorld: THREE.Vector3) {
    const validBones = chain
      .map((n) => this.bones.get(n))
      .filter((b): b is THREE.Bone => !!b)
    if (validBones.length === 0) return

    let lastSegDir = new THREE.Vector3(0, -1, 0)
    for (let i = 0; i < validBones.length; i++) {
      const bone = validBones[i]!
      const pos = bone.getWorldPosition(new THREE.Vector3())
      const nextBone = validBones[i + 1]
      if (nextBone) {
        const nextPos = nextBone.getWorldPosition(new THREE.Vector3())
        const d = nextPos.sub(pos)
        if (d.lengthSq() > 1e-7) {
          lastSegDir = d.normalize()
        }
      }
      const axisWorld = new THREE.Vector3().crossVectors(lastSegDir, targetInwardWorld)
      if (axisWorld.lengthSq() < 1e-6) continue
      axisWorld.normalize()
      const boneWq = bone.getWorldQuaternion(new THREE.Quaternion())
      const axisLocal = axisWorld.applyQuaternion(boneWq.invert()).normalize()
      this.fingerCurlAxes.set(bone, axisLocal)
    }
  }

  private unloadModel() {
    this.motionBinding = null
    if (!this.model) return
    for (const entry of this.formSuitEntries) {
      entry.mat.map = entry.originalMap
    }
    for (const tex of this.derivedTextures) {
      tex.dispose()
    }
    this.derivedTextures = []

    this.bootContact = null
    this.root.remove(this.model)
    releaseModel(this.model)
    this.model = null
    this.bones.clear()
    this.logical.clear()
    this.restQuats.clear()
    this.smoothBoneQuats.clear()
    this.restPositions.clear()
    this.boneTips.clear()
    this.boneRefNormals.clear()
    this.fingerCurlAxes.clear()
    this.fingerBladeQuats.clear()
    this.footRestRelQuats.clear()
    this.timerMaterials = []
    this.eyeMaterials = []
    this.formSilverEntries = []
    this.formSuitEntries = []
    this.currentForm = null
  }

  public dispose() {
    this.loadGen++
    this.unloadModel()
    this.root.parent?.remove(this.root)
  }

  public setStageBaseZ(z: number, instant = false) {
    this.targetBaseZ = z
    if (instant) this.baseZ = z
  }

  /** 动态调整阵营朝向与横向站位中心（供双人 PvP 对打与 Co-op 并肩打怪无缝切换） */
  public setSideConfig(sideSign: 1 | -1, homeX = 0, baseZ?: number) {
    const changed = this.sideSign !== sideSign
    this.sideSign = sideSign
    this.baseYaw = sideSign === 1 ? Math.PI : 0
    this.homeX = homeX
    if (typeof baseZ === 'number') {
      this.baseZ = baseZ
      this.targetBaseZ = baseZ
    }
    this.currentX = homeX
    this.targetX = homeX
    if (changed) {
      this.resetPoseBlend()
    }
    this.root.position.set(this.currentX, 0, this.sideSign * this.baseZ)
    this.root.rotation.set(0, this.baseYaw + (this.profile?.facingYaw ?? 0), 0)
  }

  public setLeanRange(range: number) {
    this.leanRange = range
  }

  public setMinSafeWorldZ(z: number) {
    this.minSafeWorldZ = z
  }

  public setLean(lean: number, manual = false) {
    const moveMul = (this.profile?.baseMoveMul ?? 1) * (this.currentForm?.moveMul ?? 1)
    const rawX = this.homeX + this.sideSign * THREE.MathUtils.clamp(lean, -1, 1) * this.leanRange * moveMul
    this.targetX = THREE.MathUtils.clamp(rawX, -10.4, 10.4)
    this.lateralResponse = manual ? 8 : 18
  }

  public setForm(form: HeroFormSpec | null) {
    this.currentForm = form
    this.uHeroRimColor.value.setHex(form?.accentColor ?? this.profile?.accentColor ?? 0x38e8ff)
    for (const entry of this.formSilverEntries) {
      if (!form) {
        entry.mat.color.copy(entry.baseColor)
      } else {
        entry.mat.color.setRGB(
          entry.baseColor.r * form.silverScale[0],
          entry.baseColor.g * form.silverScale[1],
          entry.baseColor.b * form.silverScale[2],
        )
      }
    }
    for (const entry of this.formSuitEntries) {
      entry.mat.color.copy(entry.baseColor)
      const targetMap = form
        ? entry.remappedMaps.get(form.suitRemap) ?? entry.originalMap
        : entry.originalMap
      if (entry.mat.map !== targetMap) {
        entry.mat.map = targetMap
        entry.mat.needsUpdate = true
      }
    }
  }

  /** 获取综合蓄力/防御状态后的当前有效持续姿态 */
  public getEffectiveStance(): HeroStance {
    if (this.isGuarding) return 'guard'
    if (this.beamChargeVisual > 0.08) return 'beam-ready'
    if (this.discChargeVisual > 0.08) return 'disc-ready'
    return this.stance
  }

  public getStance(): HeroStance {
    return this.getEffectiveStance()
  }

  /** 设置由动作识别匹配到的持续基础姿态（自动触发姿态级平滑 CrossFade） */
  public setStance(stance: HeroStance, crouchDepth = 0) {
    this.stanceCrouchDepth = THREE.MathUtils.clamp(crouchDepth, 0, 1)
    const prevEffective = this.getEffectiveStance()
    this.stance = stance
    const nextEffective = this.getEffectiveStance()
    if (this.action === 'idle' && nextEffective !== prevEffective) {
      this.beginPoseBlend(getPoseBlendDuration('idle', nextEffective))
    }
  }

  public setGuard(active: boolean) {
    const prevEffective = this.getEffectiveStance()
    this.isGuarding = active
    const nextEffective = this.getEffectiveStance()
    if (this.action === 'idle' && nextEffective !== prevEffective) {
      this.beginPoseBlend(getPoseBlendDuration('idle', nextEffective))
    }
  }

  public setBeamCharge(progress: number, side: 'left' | 'right' = 'right') {
    const prevEffective = this.getEffectiveStance()
    this.beamChargeVisual = THREE.MathUtils.clamp(progress, 0, 1)
    this.beamArmSide = side
    const nextEffective = this.getEffectiveStance()
    if (this.action === 'idle' && nextEffective !== prevEffective) {
      this.beginPoseBlend(getPoseBlendDuration('idle', nextEffective))
    }
  }

  public setDiscCharge(progress: number, side: 'left' | 'right' | null) {
    const prevEffective = this.getEffectiveStance()
    this.discChargeVisual = THREE.MathUtils.clamp(progress, 0, 1)
    if (side) this.discChargeSide = side
    const nextEffective = this.getEffectiveStance()
    if (this.action === 'idle' && nextEffective !== prevEffective) {
      this.beginPoseBlend(getPoseBlendDuration('idle', nextEffective))
    }
  }

  /** 同步追踪心跳与光线主臂侧（经典模式纯预设；跟手模式送入强死区跟随器驱动待机护架微调） */
  public setLiveBodyPose(pose: LiveBodyPose | null, now: number) {
    if (pose?.active) {
      this.lastLivePoseTime = now
      this.beamArmSide = pose.beamArmSide
      if (this.combatFeelMode === 'responsive') {
        this.deadzoneFollower.feed(pose, now)
      }
    } else {
      this.lastLivePoseTime = -Infinity
      if (this.combatFeelMode === 'responsive') {
        this.deadzoneFollower.reset()
      }
    }
  }

  public setCombatFeelMode(mode: CombatFeelMode) {
    if (this.combatFeelMode === mode) return
    this.combatFeelMode = mode
    this.deadzoneFollower.reset()
    this.activePunchAim = null
    this.activePunchSide = null
    this.responsiveCrossCancelAt = 0
    this.responsiveSameCancelAt = 0
  }

  public isLiveTracking(now: number): boolean {
    return now - this.lastLivePoseTime < 650
  }

  public triggerStrike(action: TimedStrike, instant = false) {
    const timing = STRIKE_TIMING[action]
    const duration = instant ? timing.camera : timing.keyboard
    this.triggerAction(action, duration, instant)
    this.strikeChainTime = duration * timing.chain
  }

  /** 跟手模式出拳：跳过空前摇、支持连续三维方向偏置与左右极速换手打断 */
  public triggerResponsivePunch(
    action: TimedStrike,
    height: StrikeHeight,
    aimBias: PunchAimBias | null,
    cross = false,
  ) {
    const timing = STRIKE_TIMING[action]
    const heavy = action.startsWith('punch-heavy') || action.startsWith('uppercut-')
    const spec = resolveResponsivePunchSpec(timing.camera, heavy, aimBias?.speedMul ?? 1)
    this.triggerAction(action, spec.duration, true)
    this.actionTime = spec.startTime
    this.blendDuration = Math.min(this.blendDuration, spec.blendDuration)
    this.strikeChainTime = spec.sameHandCancelAt
    this.cameraStrikeRecovery = Math.max(0, spec.crossHandCancelAt - spec.startTime)
    this.responsiveCrossCancelAt = spec.crossHandCancelAt
    this.responsiveSameCancelAt = spec.sameHandCancelAt
    this.activePunchAim = aimBias
    this.activePunchSide = action.endsWith('-left') ? 'left' : 'right'
    this.punchHeight = height
    this.crossPunch = cross
  }

  /** 跟手模式判断是否允许立即打断当前后摇接下一拳（必须已过峰值，保证上一拳伤害不吞） */
  public canInterruptPunch(nextSide: 'left' | 'right'): boolean {
    if (this.action === 'idle') return true
    if (this.combatFeelMode !== 'responsive' || this.activePunchSide === null) {
      return !this.isRecoveringFromCameraStrike()
    }
    const minPeakTime = this.actionDuration * CAMERA_STRIKE_PHASE.peak
    const cancelAt =
      nextSide !== this.activePunchSide ? this.responsiveCrossCancelAt : this.responsiveSameCancelAt
    return this.actionTime >= Math.max(minPeakTime, cancelAt)
  }

  /** 单人战斗的快拳在接触窗结束后留出回弹，重击保留更长的重心恢复。 */
  public triggerBattlePunch(action: TimedStrike, instant: boolean, height: StrikeHeight, cross = false) {
    const timing = STRIKE_TIMING[action]
    const heavy = action.startsWith('punch-heavy') || action.startsWith('uppercut-')
    const duration = instant ? timing.camera * 0.66 : timing.keyboard * 0.68
    this.triggerAction(action, duration, instant)
    const phase = instant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    this.strikeChainTime = duration * (phase.end + (heavy ? 0.3 : 0.16))
    // 起手的下潜、引肘、举刀须在接触前看清，不能被整段换姿混合吃掉。
    this.blendDuration = Math.min(this.blendDuration, duration * phase.start)
    this.punchHeight = height
    this.crossPunch = cross
  }

  /** 踢击保留支撑腿回收阶段，命中后仍可提前接拳。 */
  public triggerBattleKick(action: TimedStrike, instant: boolean) {
    const timing = STRIKE_TIMING[action]
    const duration = (instant ? timing.camera : timing.keyboard) * 0.8
    this.triggerAction(action, duration, instant)
    const phase = instant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    this.strikeChainTime = duration * (phase.end + (action.startsWith('roundhouse') ? 0.38 : 0.32))
  }

  public isStrikeRecovering(): boolean {
    return this.actionTime < this.strikeChainTime
  }

  /** A clean contact allows a follow-up after extension; blocks and whiffs use
   * the original recovery. Keep enough recoil on a kick or finisher to read it. */
  public confirmStrikeContact(heavy: boolean) {
    const phase = this.actionInstant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    // 轻拳的命中停顿已提供触感，打击窗结束即可换手。重拳和腿法需多留回收时间。
    const { limb } = this.getStrikeContactInfo()
    const kick = limb === 'footL' || limb === 'footR' || limb === 'kneeL' || limb === 'kneeR'
    const retractAt = phase.end + (kick ? 0.20 : heavy ? 0.10 : 0)
    this.strikeChainTime = Math.min(this.strikeChainTime, this.actionDuration * retractAt)
    this.cameraStrikeRecovery = Math.min(this.cameraStrikeRecovery, Math.max(0, this.strikeChainTime - this.actionTime))
  }

  public triggerAction(action: HeroAction, duration: number, instant = false) {
    this.strikeChainTime = 0
    this.punchHeight = null
    this.crossPunch = false
    this.activePunchAim = null
    this.activePunchSide = null
    this.responsiveCrossCancelAt = 0
    this.responsiveSameCancelAt = 0
    const blendDur = getPoseBlendDuration(action, this.getEffectiveStance(), instant)
    this.beginPoseBlend(blendDur)
    this.action = action
    this.actionTime = 0
    this.actionDuration = duration
    this.actionInstant = instant
    if (instant) {
      const { limb } = this.getStrikeContactInfo()
      // 拳击到达打击极点后即可顺畅取消接下一拳，实现行云流水的左右连打
      this.cameraStrikeRecovery =
        limb === 'handL' || limb === 'handR'
          ? duration * CAMERA_STRIKE_PHASE.end
          : action === 'jump'
            ? duration * 0.45
            : duration * 0.56 + CAMERA_STRIKE_PAUSE * 0.4
    }
    if (action === 'victory') {
      this.victoryAscent = 0
    }
    if (action === 'hit' || action === 'hit-left' || action === 'hit-right' || action === 'hit-heavy') {
      this.triggerHurtFlash(action === 'hit-heavy' ? 1.0 : 0.78)
    }
  }

  public resetPose() {
    this.action = 'idle'
    this.actionTime = 0
    this.actionInstant = false
    this.cameraStrikeRecovery = 0
    this.strikeChainTime = 0
    this.arenaYawOffset = 0
    this.currentX = this.homeX
    this.targetX = this.homeX
    this.lateralSpeed = 0
    this.strideCycle = 0
    this.combatLungeZ = 0
    this.combatVaultY = 0
    this.beamChargeVisual = 0
    this.discChargeVisual = 0
    this.isGuarding = false
    this.stance = 'combat'
    this.stanceCrouchDepth = 0
    this.victoryAscent = 0
    this.heroHitFlash = 0
    this.lastLivePoseTime = -Infinity
    this.resetPoseBlend()
    for (const [bone, rq] of this.restQuats) {
      this.smoothBoneQuats.set(bone, rq.clone())
    }
    if (this.model) {
      this.model.position.y = this.modelBaseY
    }
    this.root.position.set(this.homeX, 0, this.sideSign * this.baseZ)
    this.root.rotation.set(0, this.baseYaw + (this.profile?.facingYaw ?? 0), 0)
  }

  public getAction(): HeroAction {
    return this.action
  }

  public getActionTime(): number {
    return this.actionTime
  }

  public isRecoveringFromCameraStrike(): boolean {
    return this.isStrikeRecovering() || this.cameraStrikeRecovery > 0
  }

  private aimBoneWorld(
    boneName: string,
    worldDir: THREE.Vector3,
    weight = 1,
    desiredNormalWorld?: THREE.Vector3,
  ) {
    const bone = this.bones.get(boneName)
    if (!bone) return
    const tipLocal = this.boneTips.get(bone)
    if (!tipLocal) return
    // 只更新当前骨链。下一关节求解时会读取最新父变换，平滑后再统一更新整棵骨架。
    bone.updateWorldMatrix(true, false)
    const currentDir = tmpV2.copy(tipLocal).applyMatrix4(bone.matrixWorld)
      .sub(tmpV1.setFromMatrixPosition(bone.matrixWorld))
    if (currentDir.lengthSq() < 1e-6) return
    currentDir.normalize()

    const desiredDir = tmpV3.copy(worldDir)
    if (desiredDir.lengthSq() < 1e-6) return
    desiredDir.normalize()

    const worldQuat = readWorldRotation(bone, tmpQ1)
    const delta = tmpQ2.setFromUnitVectors(currentDir, desiredDir)
    const targetWorldQuat = delta.multiply(worldQuat)

    if (desiredNormalWorld) {
      const refLocal = this.boneRefNormals.get(bone)
      if (refLocal) {
        const curNorm = tmpV4.copy(refLocal).applyQuaternion(targetWorldQuat)
        curNorm.addScaledVector(desiredDir, -curNorm.dot(desiredDir))
        const desNorm = tmpV5.copy(desiredNormalWorld)
        desNorm.addScaledVector(desiredDir, -desNorm.dot(desiredDir))
        if (curNorm.lengthSq() > 1e-5 && desNorm.lengthSq() > 1e-5) {
          curNorm.normalize()
          desNorm.normalize()
          const cross = tmpV1.crossVectors(curNorm, desNorm)
          const rollAngle = Math.atan2(desiredDir.dot(cross), curNorm.dot(desNorm))
          tmpQ3.setFromAxisAngle(desiredDir, rollAngle)
          targetWorldQuat.premultiply(tmpQ3)
        }
      }
    }

    const parentWorldQuat = bone.parent
      ? readWorldRotation(bone.parent, tmpQ3)
      : tmpQ3.identity()
    const targetLocalQuat = parentWorldQuat.invert().multiply(targetWorldQuat)

    if (weight >= 0.999) {
      bone.quaternion.copy(targetLocalQuat)
    } else {
      bone.quaternion.slerp(targetLocalQuat, THREE.MathUtils.clamp(weight, 0, 1))
    }
  }

  private aimBoneArena(
    boneName: string,
    arenaDir: THREE.Vector3,
    weight = 1,
    arenaNormal?: THREE.Vector3,
  ) {
    const s = this.sideSign
    tmpV6.set(arenaDir.x * s, arenaDir.y, arenaDir.z * s)
    if (Math.abs(this.arenaYawOffset) > 1e-4) {
      tmpV6.applyAxisAngle(WORLD_UP, this.arenaYawOffset)
    }
    if (arenaNormal) {
      tmpV7.set(arenaNormal.x * s, arenaNormal.y, arenaNormal.z * s)
      if (Math.abs(this.arenaYawOffset) > 1e-4) {
        tmpV7.applyAxisAngle(WORLD_UP, this.arenaYawOffset)
      }
      this.aimBoneWorld(boneName, tmpV6, weight, tmpV7)
    } else {
      this.aimBoneWorld(boneName, tmpV6, weight)
    }
  }

  /** 根据肘弯平面与掌心朝向构造无拧扯大臂肘背法线（兼顾解剖顺畅与零麻花扭曲） */
  private computeElbowBackNormalArena(
    upperArena: THREE.Vector3,
    lowerArena: THREE.Vector3,
    palmArena: THREE.Vector3,
    side: 'L' | 'R',
    out: THREE.Vector3,
  ): THREE.Vector3 {
    tmpV8.copy(upperArena).normalize()
    tmpV9.copy(lowerArena).normalize()
    const sideDir = side === 'L' ? -1 : 1
    // 基础三头肌自然朝向（手臂高举时顺势转向外后方，跟随肩袖自然外旋）
    const highLift = THREE.MathUtils.smoothstep(tmpV8.y, 0.25, 0.85)
    out
      .set(
        sideDir * THREE.MathUtils.lerp(0.32, 0.62, highLift),
        THREE.MathUtils.lerp(-0.44, -0.18, highLift),
        THREE.MathUtils.lerp(0.83, 0.76, highLift),
      )
      .normalize()

    // 1. 若肘部存在明显弯曲，大臂肘背必须对准弯曲平面外侧（-lower 投影）
    tmpV10.copy(tmpV9).negate()
    tmpV10.addScaledVector(tmpV8, -tmpV10.dot(tmpV8))
    const sinLen = tmpV10.length()
    if (sinLen >= 0.2) {
      tmpV10.divideScalar(sinLen)
      const bendBlend = THREE.MathUtils.clamp((sinLen - 0.2) / 0.32, 0, 1)
      out.lerp(tmpV10, bendBlend).normalize()
    } else {
      // 2. 手臂接近伸直（如高举神光棒/举光轮/直拳极点）：顺应掌心期望反推零拧转肘背，防止肩/肘拧麻花
      if (side === 'R') {
        tmpV10.crossVectors(palmArena, tmpV8)
      } else {
        tmpV10.crossVectors(tmpV8, palmArena)
      }
      if (tmpV10.lengthSq() > 0.04) {
        tmpV10.normalize()
        // 仅在推算出的肘背不反向翻到胸前时混合，保持肩膀自然外旋
        if (tmpV10.dot(out) > -0.25) {
          out.lerp(tmpV10, 0.72).normalize()
        }
      }
    }
    return out
  }

  /** 将前臂掌心法线约束在相对大臂零扭转基准的 ±52° 解剖安全区，避免单骨前臂在肘部拧出细腰麻花 */
  private clampForearmPalmToElbow(
    upperArena: THREE.Vector3,
    lowerArena: THREE.Vector3,
    elbowBackArena: THREE.Vector3,
    desiredPalmArena: THREE.Vector3,
    side: 'L' | 'R',
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const lDir = tmpV9.copy(lowerArena).normalize()
    // 依据静息 A-pose 不变量推导当前肘背对应的零扭转基准掌心方向
    if (side === 'R') {
      tmpV8.crossVectors(upperArena, elbowBackArena)
    } else {
      tmpV8.crossVectors(elbowBackArena, upperArena)
    }
    // 投影到垂直于前臂的方向平面
    tmpV8.addScaledVector(lDir, -tmpV8.dot(lDir))
    if (tmpV8.lengthSq() < 1e-5) {
      return out.copy(desiredPalmArena).normalize()
    }
    tmpV8.normalize()

    tmpV10.copy(desiredPalmArena)
    tmpV10.addScaledVector(lDir, -tmpV10.dot(lDir))
    if (tmpV10.lengthSq() < 1e-5) {
      return out.copy(tmpV8)
    }
    tmpV10.normalize()

    const cross = tmpV1.crossVectors(tmpV8, tmpV10)
    const twist = Math.atan2(lDir.dot(cross), tmpV8.dot(tmpV10))
    const maxForearmTwist = 0.92 // ~52°：足够表现立掌/反拳/手刀，绝不把肘窝蒙皮拧成细腰
    const clampedTwist = THREE.MathUtils.clamp(twist, -maxForearmTwist, maxForearmTwist)
    return out.copy(tmpV8).applyAxisAngle(lDir, clampedTwist).normalize()
  }

  /** 统一驱动完整单侧臂链（锁骨肩肱联动 → 大臂含肘背法线防拧 → 前臂限扭防麻花 → 手腕旋正掌心） */
  private driveArenaArmChain(
    side: 'L' | 'R',
    upperArena: THREE.Vector3,
    lowerArena: THREE.Vector3,
    palmArena: THREE.Vector3,
    curlAmount: number,
    splayAmount = 0,
  ) {
    if (!this.profile) return
    const b = this.profile.bones
    const uNorm = tmpV8.copy(upperArena).normalize()
    this.driveCollarForArm(side === 'L' ? b.collarL : b.collarR, side, uNorm)

    const elbowBack = this.computeElbowBackNormalArena(upperArena, lowerArena, palmArena, side, tmpElbowOut)
    const forearmPalm = this.clampForearmPalmToElbow(
      upperArena,
      lowerArena,
      elbowBack,
      palmArena,
      side,
      tmpPoseV4,
    )
    this.aimBoneArena(side === 'L' ? b.upperArmL : b.upperArmR, upperArena, 1, elbowBack)
    this.aimBoneArena(side === 'L' ? b.lowerArmL : b.lowerArmR, lowerArena, 1, forearmPalm)
    this.aimBoneArena(side === 'L' ? b.handL : b.handR, lowerArena, 0.65, palmArena)
    this.curlHandFingers(side, {
      thumb: curlAmount,
      index: curlAmount,
      mid: curlAmount,
      ring: curlAmount,
      pinky: curlAmount,
      splay: splayAmount,
    })
  }

  private applyArenaEulerDelta(boneName: string | undefined, yaw: number, pitch: number, roll: number) {
    if (!boneName) return
    if (Math.abs(yaw) < 1e-4 && Math.abs(pitch) < 1e-4 && Math.abs(roll) < 1e-4) return
    const bone = this.bones.get(boneName)
    if (!bone || !bone.parent) return
    const s = this.sideSign
    tmpV2.set(s, 0, 0)
    tmpV3.set(0, 0, s)
    if (Math.abs(this.arenaYawOffset) > 1e-4) {
      tmpV2.applyAxisAngle(WORLD_UP, this.arenaYawOffset)
      tmpV3.applyAxisAngle(WORLD_UP, this.arenaYawOffset)
    }
    tmpQ4.setFromAxisAngle(tmpV1.set(0, 1, 0), yaw)
    tmpQ5.setFromAxisAngle(tmpV2, -pitch)
    tmpQ6.setFromAxisAngle(tmpV3, roll)
    tmpQ4.multiply(tmpQ5).multiply(tmpQ6)

    const curWorldQ = bone.getWorldQuaternion(tmpQ1)
    const targetWorldQ = tmpQ4.multiply(curWorldQ)
    const parentInv = readWorldRotation(bone.parent, tmpQ2).invert()
    bone.quaternion.copy(parentInv.multiply(targetWorldQ))
  }

  /** 分级驱动脊柱链（腰→腹→胸），让扭转与前俯呈现人类弹性弧线 */
  private driveSpineChain(yaw: number, pitch: number, roll: number) {
    if (!this.profile) return
    const b = this.profile.bones
    const spineChain = [b.spineLower, b.spineUpper, b.spineChest].filter(
      (n): n is string => !!n && this.bones.has(n),
    )
    const weights =
      spineChain.length === 3
        ? [0.28, 0.34, 0.38]
        : spineChain.length === 2
          ? [0.44, 0.56]
          : [1.0]
    for (let i = 0; i < spineChain.length; i++) {
      const w = weights[i]!
      this.applyArenaEulerDelta(spineChain[i], yaw * w, pitch * w, roll * w)
    }
  }

  /** 让颈部与头部死锁目标（反向抵消躯干拧转角，出拳/闪避时眼神始终死盯怪兽） */
  private driveHeadLookLock(counterYaw: number, counterPitch: number, counterRoll: number, weight = 0.82) {
    if (!this.profile) return
    const b = this.profile.bones
    const headBone = this.logical.get('head')
    let targetYaw = 0
    let targetPitch = 0
    if (this.lookTargetWorld && headBone) {
      const headPos = headBone.getWorldPosition(tmpV1)
      const dx = (this.lookTargetWorld.x - headPos.x) * this.sideSign
      const dy = this.lookTargetWorld.y - headPos.y
      const dz = (this.lookTargetWorld.z - headPos.z) * this.sideSign
      const forward = Math.max(2.5, -dz)
      // 阵营空间：-dx 表示向左，对应正 yaw
      targetYaw = THREE.MathUtils.clamp(Math.atan2(-dx, forward), -0.52, 0.52)
      targetPitch = THREE.MathUtils.clamp(Math.atan2(-dy, forward), -0.34, 0.28)
    }

    const yaw = THREE.MathUtils.clamp((targetYaw - counterYaw) * weight, -0.78, 0.78)
    const pitch = THREE.MathUtils.clamp((targetPitch - counterPitch) * weight, -0.45, 0.4)
    const roll = THREE.MathUtils.clamp(-counterRoll * 0.65, -0.32, 0.32)

    const chain = [b.neckLower, b.neckUpper, b.head].filter(
      (n): n is string => !!n && this.bones.has(n),
    )
    const weights = chain.length === 3 ? [0.22, 0.34, 0.44] : chain.length === 2 ? [0.4, 0.6] : [1.0]
    for (let i = 0; i < chain.length; i++) {
      const w = weights[i]!
      this.applyArenaEulerDelta(chain[i], yaw * w, pitch * w, roll * w)
    }
  }

  /** 肩肱节律锁骨联动（全部基于英雄自身朝向系，转身 180°/360° 与高举手臂零反压） */
  private driveCollarForArm(collarName: string | undefined, side: 'L' | 'R', armDirArena: THREE.Vector3) {
    if (!collarName) return
    const lift = THREE.MathUtils.clamp((armDirArena.y + 0.28) / 1.16, -0.15, 1)
    const highBoost = THREE.MathUtils.smoothstep(armDirArena.y, 0.35, 0.95) * 0.16
    const reach = THREE.MathUtils.clamp((-armDirArena.z - 0.12) / 0.85, -0.18, 1)
    const sideDir = side === 'R' ? 1 : -1
    const collarRoll = sideDir * (lift * 0.24 + highBoost)
    const collarYaw = sideDir * reach * 0.18
    this.applyArenaEulerDelta(collarName, collarYaw, 0, collarRoll)
  }

  private alignStandingFeetAndGround(extraJumpY = 0, orientFeet = true) {
    if (!this.profile || !this.model) return
    if (orientFeet) this.root.getWorldQuaternion(tmpQ4)

    for (const [side, footName] of [
      ['L', this.profile.bones.footL],
      ['R', this.profile.bones.footR],
    ] as const) {
      const footBone = this.bones.get(footName)
      const relQ = this.footRestRelQuats.get(side)
      if (!orientFeet || !footBone || !relQ || !footBone.parent) continue
      tmpQ5.copy(tmpQ4).multiply(relQ)
      const parentInv = footBone.parent.getWorldQuaternion(tmpQ1).invert()
      footBone.quaternion.copy(parentInv.multiply(tmpQ5))
    }
    if (this.action === 'knee-left' || this.action === 'knee-right') {
      // 支撑脚蹬地提踵，攻击脚随屈膝绷直脚背。接地仍使用实际鞋底。
      const left = this.action === 'knee-left'
      const phase = this.actionInstant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
      const p = this.actionTime / this.actionDuration
      const drive = THREE.MathUtils.smoothstep(p, 0, phase.peak) * (1 - THREE.MathUtils.smoothstep(p, phase.end, 0.8))
      this.applyArenaEulerDelta(this.profile.bones.footL, 0, (left ? 0.95 : 0.38) * drive, 0)
      this.applyArenaEulerDelta(this.profile.bones.footR, 0, (left ? 0.38 : 0.95) * drive, 0)
    }

    if (extraJumpY > 0.05) {
      this.model.position.y = this.modelBaseY
      return
    }

    // 只刷新参与鞋底蒙皮的骨链，校正高度后再同步完整模型。
    if (this.bootContact) this.model.position.y += this.root.position.y - this.bootContact.bottomY()
  }

  private curlHandFingers(
    side: 'L' | 'R',
    fingers: {
      thumb: number
      index: number
      mid: number
      ring: number
      pinky: number
      splay: number
    },
  ) {
    if (!this.profile) return
    const scale = this.fingerCurlScales[side]
    const map = side === 'L' ? this.profile.bones.fingersL : this.profile.bones.fingersR
    const splay = THREE.MathUtils.clamp(fingers.splay, 0, 1)

    const chains: [FingerChain, number, readonly number[]][] = [
      [map.index, THREE.MathUtils.clamp(fingers.index, 0, 1), [0.88, 1.04, 0.72]],
      [map.mid, THREE.MathUtils.clamp(fingers.mid, 0, 1), [0.92, 1.06, 0.75]],
      [map.ring, THREE.MathUtils.clamp(fingers.ring, 0, 1), [0.94, 1.04, 0.75]],
      [map.pinky, THREE.MathUtils.clamp(fingers.pinky, 0, 1), [0.96, 1.02, 0.75]],
      [map.thumb, THREE.MathUtils.clamp(fingers.thumb, 0, 1), [0.36, 0.62, 0.54]],
    ]

    for (const [chain, curl, jointAngles] of chains) {
      const twoSegBoost = chain.length === 2 ? 1.18 : 1.0
      const fingerSplay = splay * (1 - curl * 0.85)
      for (let j = 0; j < chain.length; j++) {
        const bone = this.bones.get(chain[j]!)
        if (!bone) continue
        const bladeQ = this.fingerBladeQuats.get(bone)
        const restQ = this.restQuats.get(bone)
        if (!bladeQ && !restQ) continue

        if (bladeQ && restQ && fingerSplay > 0.01) {
          bone.quaternion.copy(bladeQ).slerp(restQ, fingerSplay)
        } else {
          bone.quaternion.copy(bladeQ ?? restQ!)
        }

        if (curl > 0.01) {
          const axisLocal = this.fingerCurlAxes.get(bone)
          if (axisLocal) {
            const angle = Math.min(1.64, curl * scale * twoSegBoost * (jointAngles[j] ?? 0.6))
            tmpQ1.setFromAxisAngle(axisLocal, angle)
            bone.quaternion.multiply(tmpQ1)
          }
        }
      }
    }
  }

  private curlHand(side: 'L' | 'R', amount: number) {
    const t = THREE.MathUtils.clamp(amount, 0, 1)
    this.curlHandFingers(side, {
      thumb: t,
      index: t,
      mid: t,
      ring: t,
      pinky: t,
      splay: 0,
    })
  }

  public getBoneWorldPosition(
    logicalName: string,
    fallbackOffset = new THREE.Vector3(0, 9, -2),
  ): THREE.Vector3 {
    const bone = this.logical.get(logicalName)
    if (bone) {
      return bone.getWorldPosition(new THREE.Vector3())
    }
    return this.root.position
      .clone()
      .add(
        new THREE.Vector3(
          fallbackOffset.x * this.sideSign,
          fallbackOffset.y,
          fallbackOffset.z * this.sideSign,
        ),
      )
  }

  public getBeamOriginSegment(): [THREE.Vector3, THREE.Vector3] {
    if (this.action === 'photon-edge') {
      // 盖亚头骨局部坐标，挂点位于眉心上方的额冠前缘。
      const forehead = this.logical.get('head')!.localToWorld(new THREE.Vector3(0, 0.315, 0.263))
      return [forehead, forehead]
    }
    const suffix = this.beamArmSide === 'left' ? 'L' : 'R'
    const sx = this.beamArmSide === 'left' ? -0.6 : 0.6
    const elbow = this.getBoneWorldPosition(`lowerArm${suffix}`, new THREE.Vector3(sx, 8.8, -1.8))
    const wrist = this.getBoneWorldPosition(`hand${suffix}`, new THREE.Vector3(sx, 10.6, -1.8))
    elbow.z -= 0.42 * this.sideSign
    wrist.z -= 0.42 * this.sideSign
    return [elbow, wrist]
  }

  public getDiscOrigin(side: 'left' | 'right'): THREE.Vector3 {
    const suffix = side === 'left' ? 'L' : 'R'
    const p = this.getBoneWorldPosition(
      `hand${suffix}`,
      new THREE.Vector3(side === 'left' ? -2 : 2, 13.5, -1),
    )
    p.y += 1.05
    return p
  }

  public getFistOrigin(side: 'left' | 'right'): THREE.Vector3 {
    const suffix = side === 'left' ? 'L' : 'R'
    return this.getBoneWorldPosition(
      `hand${suffix}`,
      new THREE.Vector3(side === 'left' ? -1.2 : 1.2, 10, -2.5),
    )
  }

  /** 近战接触取拳峰。手部标定时已保存腕骨到中指根部的局部坐标。 */
  public getKnucklePosition(side: 'left' | 'right'): THREE.Vector3 {
    const hand = this.logical.get(side === 'left' ? 'handL' : 'handR')!
    return hand.localToWorld(this.boneTips.get(hand)!.clone())
  }

  public getLegStrikeOrigin(side: 'left' | 'right'): THREE.Vector3 {
    if (this.action === 'knee-left' || this.action === 'knee-right') {
      return this.logical.get(side === 'left' ? 'shinL' : 'shinR')!.getWorldPosition(new THREE.Vector3())
    }
    return this.getFootOrigin(side)
  }

  public getFootOrigin(side: 'left' | 'right'): THREE.Vector3 {
    if (this.motionBinding) {
      const toe = this.bones.get(side === 'left' ? 'Toe_L' : 'Toe_R')!
      return toe.getWorldPosition(new THREE.Vector3())
    }
    const suffix = side === 'left' ? 'L' : 'R'
    const p = this.getBoneWorldPosition(
      `foot${suffix}`,
      new THREE.Vector3(side === 'left' ? -1.2 : 1.2, 5.5, -2.2),
    )
    p.z -= 0.6 * this.sideSign
    return p
  }

  private applyBoneSmoothing(dt: number, fastAction: boolean) {
    // 语义级姿态已做球面 CrossFade 融合，此处仅用高频四元数阻尼抹平极细微角速度尖峰
    const responsivePunch = this.combatFeelMode === 'responsive' && this.activePunchSide !== null
    const rate = responsivePunch ? 72 : fastAction ? (this.actionInstant ? 54 : 40) : 28
    const alpha = 1 - Math.exp(-Math.max(0.001, dt) * rate)
    for (const [bone, prevQ] of this.smoothBoneQuats) {
      prevQ.slerp(bone.quaternion, alpha)
      bone.quaternion.copy(prevQ)
    }
  }

  public update(
    dt: number,
    elapsedTime: number,
    dangerTimer: boolean,
    nowMs = performance.now(),
    inputDt = dt,
  ) {
    if (!this.model || !this.profile) return

    this.cameraStrikeRecovery = Math.max(0, this.cameraStrikeRecovery - dt)
    if (
      this.action !== 'idle' &&
      this.action !== 'victory' &&
      this.action !== 'defeat' &&
      this.action !== 'grapple' &&
      this.action !== 'beam-spread' &&
      this.action !== 'transform'
    ) {
      this.actionTime += dt
      if (this.actionTime >= this.actionDuration) {
        this.beginPoseBlend(0.14)
        this.action = 'idle'
        this.actionTime = 0
        this.strikeChainTime = 0
        this.actionInstant = false
        this.activePunchAim = null
        this.activePunchSide = null
        this.responsiveCrossCancelAt = 0
        this.responsiveSameCancelAt = 0
      }
    } else if (
      this.action === 'defeat' ||
      this.action === 'grapple' ||
      this.action === 'beam-spread' ||
      this.action === 'transform'
    ) {
      this.actionTime += dt
    }

    for (const [bone, quat] of this.restQuats) {
      bone.quaternion.copy(quat)
    }
    for (const [bone, pos] of this.restPositions) {
      bone.position.copy(pos)
    }

    this.baseZ += (this.targetBaseZ - this.baseZ) * (1 - Math.exp(-inputDt * 6.5))
    const prevX = this.currentX
    this.currentX += (this.targetX - this.currentX) * (1 - Math.exp(-inputDt * this.lateralResponse))
    const instVelX = (this.currentX - prevX) / Math.max(0.004, inputDt)
    this.lateralSpeed += (instVelX - this.lateralSpeed) * (1 - Math.exp(-inputDt * 14))
    if (Math.abs(this.lateralSpeed) > 0.35) {
      this.strideCycle += Math.abs(this.lateralSpeed) * inputDt * 1.45
    }

    // 更新皮套轮廓光与受击闪红（光之反击窗口全身泛起耀眼金蓝轮廓光）
    this.heroHitFlash = Math.max(0, this.heroHitFlash - inputDt * 4.2)
    this.uHeroHitFlash.value = this.heroHitFlash
    const baseRimHex = this.currentForm?.accentColor ?? this.profile.accentColor ?? 0x38e8ff
    if (this.counterAuraActive) {
      const pulseHex = Math.sin(elapsedTime * 18) > 0 ? 0xfacc15 : 0x38e8ff
      this.uHeroRimColor.value.setHex(pulseHex)
    } else {
      this.uHeroRimColor.value.setHex(baseRimHex)
    }
    const chargingBoost = Math.max(this.beamChargeVisual, this.discChargeVisual)
    const effectiveStance = this.getEffectiveStance()
    const firingLight = this.action === 'beam' || this.action === 'photon-edge'
    const actionRimBoost =
      this.action === 'beam-spread' ||
      this.action === 'transform' ||
      effectiveStance === 'beam-ready' ||
      effectiveStance === 'spread-ready'
        ? 0.95
        : this.counterAuraActive
          ? 0.85
          : this.action === 'guard-parry' || effectiveStance === 'guard'
            ? 0.65
            : chargingBoost * 0.65
    this.uHeroRimStrength.value = 0.22 + (firingLight ? 0.24 : actionRimBoost) + Math.sin(elapsedTime * 3.0) * 0.025

    const idleIntensity = this.profile.timerIdleIntensity ?? 1.4
    for (const m of this.timerMaterials) {
      if (dangerTimer || this.action === 'defeat') {
        const blink = this.action === 'defeat' ? false : Math.sin(elapsedTime * 11.5) > 0
        m.color.setHex(blink ? 0xff6b84 : 0x551122)
        m.emissive.setHex(blink ? 0xff1f3d : 0x550011)
        m.emissiveIntensity = this.action === 'defeat' ? 0.15 : blink ? 3.2 : 0.35
      } else if (idleIntensity > 0) {
        const hex = this.currentForm?.accentColor ?? this.profile.accentColor ?? 0x38e8ff
        m.color.setHex(0xb8ecff)
        m.emissive.setHex(hex)
        m.emissiveIntensity = idleIntensity + Math.sin(elapsedTime * 3.5) * 0.28
      } else {
        m.emissiveIntensity = 0
      }
    }
    for (const m of this.eyeMaterials) {
      m.emissiveIntensity =
        this.action === 'defeat' ? 0.22 : 0.92 + Math.sin(elapsedTime * 2.5) * 0.03
    }

    if (this.action === 'victory') {
      this.updateVictoryAscent(dt)
      this.applyEndingMotion('victory', this.victoryAscent)
      this.applyBoneSmoothing(inputDt, false)
      this.alignStandingFeetAndGround(0, false)
      this.root.updateMatrixWorld(true)
      return
    }
    if (this.action === 'defeat') {
      this.updateDefeatKneel()
      this.applyEndingMotion('defeat', this.actionTime)
      this.applyBoneSmoothing(inputDt, false)
      if (this.motionBinding) this.alignStandingFeetAndGround(0, false)
      this.root.updateMatrixWorld(true)
      return
    }

    const leanRatio = THREE.MathUtils.clamp(
      (this.currentX * this.sideSign) / Math.max(4, this.leanRange),
      -1,
      1,
    )
    const progress =
      this.actionDuration > 0 ? THREE.MathUtils.clamp(this.actionTime / this.actionDuration, 0, 1) : 0

    const targetPose = evaluateActionPose({
      heroId: this.profile.id,
      elapsedTime,
      leanRatio,
      crouchDepth: this.stanceCrouchDepth,
      beamArmSide: this.beamArmSide,
      discChargeSide: this.discChargeSide,
      action: this.action,
      progress,
      actionTime: this.actionTime,
      instant: this.actionInstant,
      baseStance: effectiveStance,
    })

    let finalPose = targetPose
    if (this.blendFromPose && this.blendDuration > 0.005) {
      this.blendElapsed += inputDt
      const rawT = THREE.MathUtils.clamp(this.blendElapsed / this.blendDuration, 0, 1)
      const smoothT = rawT * rawT * (3 - 2 * rawT)
      finalPose = blendHeroPose(this.blendFromPose, targetPose, smoothT)
      if (rawT >= 1) {
        this.blendFromPose = null
        this.blendDuration = 0
      }
    }
    if (
      this.combatFeelMode === 'responsive' &&
      this.action === 'idle' &&
      (effectiveStance === 'combat' || effectiveStance === 'relaxed' || effectiveStance === 'high-guard')
    ) {
      const liveOffset = this.deadzoneFollower.sample(nowMs)
      if (
        liveOffset &&
        (liveOffset.weightL > 0.005 ||
          liveOffset.weightR > 0.005 ||
          Math.abs(liveOffset.spineYaw) > 0.005 ||
          Math.abs(liveOffset.spineRoll) > 0.005)
      ) {
        finalPose = clonePoseFrame(finalPose)
        finalPose.spineYaw += liveOffset.spineYaw
        finalPose.spineRoll += liveOffset.spineRoll
        if (liveOffset.upperL && liveOffset.lowerL && liveOffset.weightL > 0.005) {
          finalPose.armL.upper = slerpTuple(finalPose.armL.upper, liveOffset.upperL, liveOffset.weightL)
          finalPose.armL.lower = slerpTuple(finalPose.armL.lower, liveOffset.lowerL, liveOffset.weightL)
        }
        if (liveOffset.upperR && liveOffset.lowerR && liveOffset.weightR > 0.005) {
          finalPose.armR.upper = slerpTuple(finalPose.armR.upper, liveOffset.upperR, liveOffset.weightR)
          finalPose.armR.lower = slerpTuple(finalPose.armR.lower, liveOffset.lowerR, liveOffset.weightR)
        }
      }
    }
    const straightPunch = this.punchHeight !== null && this.action.startsWith('punch-')
    const motion = this.motionBinding ? getHumanoidMotion(this.action, effectiveStance, straightPunch) : undefined
    const motionWeight = !motion ? 0 : this.action === 'idle'
      ? 0.42 * (1 - THREE.MathUtils.smoothstep(Math.abs(this.lateralSpeed), 0.35, 2.8))
      : THREE.MathUtils.smoothstep(progress, 0, this.actionInstant ? 0.07 : 0.15)
        * (1 - THREE.MathUtils.smoothstep(progress, 0.78, 1))
        * (motion.legsOnly ? 0.42 : 1)
    if (motion && straightPunch) {
      // 直拳由步法、转胯和送肩提供前伸距离，避免根节点再次突进穿过胸甲。
      finalPose = { ...finalPose, lungeZ: 0 }
    }
    this.currentPoseFrame = finalPose
    if (motion && !motion.legsOnly && (motion.name === 'kick-front' || motion.name === 'kick-roundhouse')) {
      // 腰胯位移来自动画。根节点不再叠加一次正弦突进或旋转。
      finalPose = { ...finalPose, rootYaw: finalPose.rootYaw * (1 - motionWeight), lungeZ: finalPose.lungeZ * (1 - motionWeight) }
    }
    // 地面拳脚的重心由骨盆和支撑腿表现，跳跃和演出才使用根节点腾空。
    const airborneAction = hasAerialArc(this.action)
    const vaultY = airborneAction ? finalPose.vaultY : 0
    this.combatLungeZ += (finalPose.lungeZ - this.combatLungeZ) * (1 - Math.exp(-inputDt * 26))
    this.combatVaultY += (vaultY - this.combatVaultY) * (1 - Math.exp(-inputDt * 26))
    if (!airborneAction || (vaultY <= 0.01 && this.combatVaultY <= 0.05)) {
      this.combatVaultY = 0
    }

    const activeMotion = motionWeight > 0 ? motion : undefined
    this.applyPresetPoseFrame(finalPose, progress, elapsedTime, activeMotion, motionWeight)
    this.applyBoneSmoothing(dt, this.action !== 'idle')
    // 用最终骨骼姿态校准支撑面，空翻绕腰旋转期间保留模型轴心。
    const rotatingAroundWaist = this.action === 'backflip-land' && progress < 0.62
    const preserveAirborneLegs = finalPose.legMode === 'custom' && this.combatVaultY > 0.05
    if (!rotatingAroundWaist && !preserveAirborneLegs) {
      this.alignStandingFeetAndGround(this.combatVaultY, motionWeight === 0)
    }
    this.root.updateMatrixWorld(true)
  }

  private applyEndingMotion(action: 'victory' | 'defeat', time: number) {
    if (!this.motionBinding) return
    const motion = getHumanoidMotion(action, 'combat')!
    const timeToSettle = action === 'defeat' ? 0.55 : 0.85
    const progress = THREE.MathUtils.clamp(time / timeToSettle, 0, 1)
    this.motionBinding.apply(motion, progress, false, 0.6 * Math.sqrt(progress), false)
  }

  private updateVictoryAscent(dt: number) {
    if (!this.profile || !this.model) return
    this.victoryAscent += dt
    const t = Math.min(1, this.victoryAscent / 0.85)
    const ease = 1 - Math.pow(1 - t, 3)
    const breath = Math.sin(this.victoryAscent * 2.4)
    const extraYaw = Math.PI * ease + 0.16 * ease
    this.model.position.y = this.modelBaseY
    this.root.position.set(
      THREE.MathUtils.lerp(this.currentX, this.homeX - 2.4 * this.sideSign, ease),
      0,
      this.sideSign * THREE.MathUtils.lerp(this.baseZ, 12.2, ease),
    )
    this.root.rotation.set(0, this.baseYaw + this.profile.facingYaw + extraYaw, 0)

    this.arenaYawOffset = extraYaw
    this.applyAthleticStanceLegs(0.06, 0, 0)

    this.driveSpineChain(0.1, -0.05 + breath * 0.015, 0)
    this.driveArenaArmChain(
      'R',
      new THREE.Vector3(0.42, 0.74 + breath * 0.03, -0.52),
      new THREE.Vector3(0.16, 0.95, -0.26),
      new THREE.Vector3(-0.75, 0.1, 0.65),
      0.0,
    )
    this.driveArenaArmChain(
      'L',
      new THREE.Vector3(-0.46, -0.58, -0.62),
      new THREE.Vector3(0.28, 0.24, -0.92),
      new THREE.Vector3(0.7, -0.55, 0.45),
      0.9,
    )
    this.arenaYawOffset = 0
  }

  private updateDefeatKneel() {
    if (!this.profile || !this.model) return
    const t = Math.min(1, this.actionTime / 0.55)
    const ease = 1 - Math.pow(1 - t, 3)
    const b = this.profile.bones
    this.model.position.y = this.modelBaseY
    this.root.position.set(this.currentX, this.motionBinding ? 0 : -2.5 * ease, this.sideSign * (this.baseZ + 1.4 * ease))
    this.root.rotation.set(0, this.baseYaw + this.profile.facingYaw, 0)

    this.driveSpineChain(0, 0.48 * ease, 0)
    this.aimBoneArena(
      b.thighL,
      new THREE.Vector3(-0.14, -0.15, -0.98),
      ease,
      new THREE.Vector3(-0.12, 0.95, -0.2),
    )
    this.aimBoneArena(
      b.shinL,
      new THREE.Vector3(-0.12, -0.98, 0.16),
      ease,
      new THREE.Vector3(-0.12, 0, -1),
    )
    this.aimBoneArena(
      b.thighR,
      new THREE.Vector3(0.14, -0.82, 0.55),
      ease,
      new THREE.Vector3(0.12, 0.4, -0.9),
    )
    this.aimBoneArena(
      b.shinR,
      new THREE.Vector3(0.12, 0.08, 0.99),
      ease,
      new THREE.Vector3(0.12, -1, 0),
    )
    this.driveArenaArmChain(
      'L',
      new THREE.Vector3(-0.32, -0.88, -0.32),
      new THREE.Vector3(-0.18, -0.92, -0.35),
      new THREE.Vector3(0.85, 0, 0.5),
      0.45,
    )
    this.driveArenaArmChain(
      'R',
      new THREE.Vector3(0.32, -0.88, -0.32),
      new THREE.Vector3(0.18, -0.92, -0.35),
      new THREE.Vector3(-0.85, 0, 0.5),
      0.45,
    )
  }

  /** 自然垂手站姿双腿（挺拔舒展，左右跟位移动时平滑跨步不滑冰） */
  private applyRelaxedStandingLegs(crouchFlex = 0.02, strideAmp = 0) {
    if (!this.profile) return
    const b = this.profile.bones
    const flex = THREE.MathUtils.clamp(crouchFlex, 0, 0.5)
    const step = Math.sin(this.strideCycle) * THREE.MathUtils.clamp(strideAmp, 0, 1) * 0.22
    const stepLiftL = Math.max(0, step) * 0.55
    const stepLiftR = Math.max(0, -step) * 0.55
    const spread = 0.095

    const normL = tmpPoseV3.set(-spread, 0, -1)
    const normR = tmpPoseV4.set(spread, 0, -1)

    this.aimBoneArena(
      b.thighL,
      tmpPoseV1.set(-spread - step * 0.3, -0.98 + flex * 0.28 + stepLiftL * 0.35, -0.06 - flex * 0.3 - step * 0.4),
      1,
      normL,
    )
    this.aimBoneArena(
      b.shinL,
      tmpPoseV1.set(-spread * 0.8 - step * 0.18, -0.99 + flex * 0.2, 0.06 + flex * 0.36 + stepLiftL * 0.45),
      1,
      normL,
    )
    this.aimBoneArena(
      b.thighR,
      tmpPoseV1.set(spread - step * 0.3, -0.98 + flex * 0.28 + stepLiftR * 0.35, -0.04 - flex * 0.28 + step * 0.4),
      1,
      normR,
    )
    this.aimBoneArena(
      b.shinR,
      tmpPoseV1.set(spread * 0.8 - step * 0.18, -0.99 + flex * 0.2, 0.06 + flex * 0.36 + stepLiftR * 0.45),
      1,
      normR,
    )
  }

  /**
   * 格斗下盘马步与横向真实迈步（步幅随横向移动速度动态驱动，告别平移滑冰感）
   */
  private applyAthleticStanceLegs(crouchFlex = 0, jumpTuck = 0, strideAmp = 0) {
    if (!this.profile) return
    const b = this.profile.bones
    const flex = THREE.MathUtils.clamp(crouchFlex, 0, 0.85)
    const tuck = THREE.MathUtils.clamp(jumpTuck, 0, 0.6)
    const step = Math.sin(this.strideCycle) * THREE.MathUtils.clamp(strideAmp, 0, 1) * 0.24
    const stepLiftL = Math.max(0, step) * 0.6
    const stepLiftR = Math.max(0, -step) * 0.6

    // 差异化格斗下盘宽窄（戴拿宽步刚猛，迪迦前后错步优雅）
    const stanceSpread =
      this.profile.id === 'dyna' || this.profile.id === 'gaia'
        ? 0.19
        : this.profile.id === 'zero' || this.profile.id === 'blazar'
          ? 0.17
          : 0.14

    const normL = tmpPoseV3.set(-stanceSpread, 0, -1)
    const normR = tmpPoseV4.set(stanceSpread, 0, -1)

    this.aimBoneArena(
      b.thighL,
      tmpPoseV1.set(
        -stanceSpread - step * 0.35,
        -0.95 + flex * 0.34 + tuck * 0.36 + stepLiftL * 0.4,
        -0.24 - flex * 0.36 - tuck * 0.38 - step * 0.45,
      ),
      1,
      normL,
    )
    this.aimBoneArena(
      b.shinL,
      tmpPoseV1.set(
        -stanceSpread * 0.8 - step * 0.2,
        -0.97 + flex * 0.25 + tuck * 0.32,
        0.18 + flex * 0.46 + tuck * 0.48 + stepLiftL * 0.5,
      ),
      1,
      normL,
    )
    this.aimBoneArena(
      b.thighR,
      tmpPoseV1.set(
        stanceSpread - step * 0.35,
        -0.96 + flex * 0.32 + tuck * 0.3 + stepLiftR * 0.4,
        -0.06 - flex * 0.3 - tuck * 0.32 + step * 0.45,
      ),
      1,
      normR,
    )
    this.aimBoneArena(
      b.shinR,
      tmpPoseV1.set(
        stanceSpread * 0.85 - step * 0.2,
        -0.96 + flex * 0.24 + tuck * 0.28,
        0.18 + flex * 0.42 + tuck * 0.44 + stepLiftR * 0.5,
      ),
      1,
      normR,
    )
  }

  private drivePoseArm(side: 'L' | 'R', arm: ArmPose) {
    this.driveArenaArmChain(
      side,
      setVec3FromTuple(tmpPoseV1, arm.upper),
      setVec3FromTuple(tmpPoseV2, arm.lower),
      setVec3FromTuple(tmpPoseV3, arm.palm),
      arm.curl,
      arm.splay,
    )
  }

  /** 只在伸展期调整击打方向，收肘和回架沿用原动作曲线。跟手模式下叠加连续三维挥击偏角。 */
  private aimPunch(progress: number, straight: boolean) {
    const phase = this.actionInstant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    const weight = THREE.MathUtils.smoothstep(progress, phase.start, phase.peak) *
      (1 - THREE.MathUtils.smoothstep(progress, phase.end, phase.end + 0.2))
    if (weight === 0) return
    const left = this.action.endsWith('-left')
    const arm = this.logical.get(left ? 'upperArmL' : 'upperArmR')!
    const lowerArm = this.logical.get(left ? 'lowerArmL' : 'lowerArmR')
    const bias = this.combatFeelMode === 'responsive' ? this.activePunchAim : null

    if (bias) {
      const crossYaw = this.crossPunch && straight ? (left ? -0.14 : 0.14) : 0
      const targetYaw = THREE.MathUtils.clamp(bias.yaw + crossYaw, -0.62, 0.62)
      const targetElev = bias.elevation
      if (straight && this.motionBinding) {
        const hand = this.logical.get(left ? 'handL' : 'handR')!
        const fist = hand.localToWorld(tmpV1.copy(this.boneTips.get(hand)!))
        const axis = fist.sub(arm.getWorldPosition(tmpV2))
        const forward = -axis.z * this.sideSign
        if (forward > 0) {
          this.applyArenaEulerDelta(
            arm.name,
            targetYaw * weight,
            (Math.atan2(axis.y, forward) - targetElev) * weight,
            bias.roll * 0.45 * weight,
          )
        }
      } else {
        this.applyArenaEulerDelta(
          arm.name,
          targetYaw * 0.78 * weight,
          -targetElev * 0.88 * weight,
          bias.roll * 0.55 * weight,
        )
        if (lowerArm) {
          this.applyArenaEulerDelta(
            lowerArm.name,
            targetYaw * 0.28 * weight,
            -targetElev * 0.24 * weight,
            bias.roll * 0.65 * weight,
          )
        }
      }
      return
    }

    // 经典模式：高位斜上、低位打腹，交替命中后的第二拳向中线交叉。
    const elevation = this.punchHeight === 'high' ? 0.23 : this.punchHeight === 'low' ? -0.32 : 0
    const yaw = this.crossPunch && straight ? (left ? -0.17 : 0.17) : 0
    if (!straight || !this.motionBinding) {
      this.applyArenaEulerDelta(arm.name, yaw * weight, -elevation * weight, 0)
      return
    }
    const hand = this.logical.get(left ? 'handL' : 'handR')!
    const fist = hand.localToWorld(tmpV1.copy(this.boneTips.get(hand)!))
    const axis = fist.sub(arm.getWorldPosition(tmpV2))
    const forward = -axis.z * this.sideSign
    if (forward > 0) this.applyArenaEulerDelta(arm.name, yaw * weight, (Math.atan2(axis.y, forward) - elevation) * weight, 0)
  }

  /** 应用已融合的预设全身语义姿态帧（含解剖极向量防拧 + 强制双脚贴地） */
  private applyPresetPoseFrame(
    pose: HeroPoseFrame,
    progress: number,
    elapsedTime: number,
    motion: MotionCue | undefined,
    motionWeight: number,
  ) {
    if (!this.profile || !this.model) return
    const b = this.profile.bones

    // 1. 根节点空间定位（后空翻空中绕腰部轴心翻腾，其它所有落地姿态保证 Y = 0）
    if (this.action === 'backflip-land' && progress < 0.62) {
      const pivotY = 6.75
      this.model.position.y = this.modelBaseY - pivotY
      this.root.position.set(
        this.currentX,
        this.combatVaultY + pivotY,
        this.sideSign * (this.baseZ - this.combatLungeZ),
      )
    } else {
      this.model.position.y = this.modelBaseY
      let worldZ = this.sideSign * (this.baseZ - this.combatLungeZ)
      if (this.sideSign === 1 && Number.isFinite(this.minSafeWorldZ)) {
        worldZ = Math.max(worldZ, this.minSafeWorldZ)
      }
      this.root.position.set(this.currentX, this.combatVaultY, worldZ)
    }

    this.root.rotation.set(
      pose.extraFlipPitch * this.sideSign,
      this.baseYaw + this.profile.facingYaw + pose.rootYaw,
      0,
    )

    // 同步整体转身偏移至局部驱动系，确保变身转身 180° / 360° 旋风踢全程锁骨、大臂、脊柱、双腿顺向旋转零反拧
    this.arenaYawOffset = pose.rootYaw
    try {
      // 2. 下肢驱动与强制贴地（非腾空状态始终用脚底贴地校正锁死地面，绝不半悬浮）
      const strideAmp = THREE.MathUtils.clamp(Math.abs(this.lateralSpeed) / 7.5, 0, 1) * pose.strideWeight
      if (pose.legMode === 'custom' && pose.customLegs) {
        const legs = pose.customLegs
        this.aimBoneArena(
          b.thighL,
          setVec3FromTuple(tmpPoseV1, legs.thighL),
          1,
          setVec3FromTuple(tmpPoseV2, legs.normL),
        )
        this.aimBoneArena(
          b.shinL,
          setVec3FromTuple(tmpPoseV1, legs.shinL),
          1,
          setVec3FromTuple(tmpPoseV2, legs.normL),
        )
        this.aimBoneArena(
          b.thighR,
          setVec3FromTuple(tmpPoseV1, legs.thighR),
          1,
          setVec3FromTuple(tmpPoseV2, legs.normR),
        )
        this.aimBoneArena(
          b.shinR,
          setVec3FromTuple(tmpPoseV1, legs.shinR),
          1,
          setVec3FromTuple(tmpPoseV2, legs.normR),
        )
      } else if (pose.legMode === 'relaxed') {
        this.applyRelaxedStandingLegs(pose.crouchFlex, strideAmp)
      } else {
        this.applyAthleticStanceLegs(pose.crouchFlex, pose.jumpTuck, strideAmp)
      }

      // 3. 骨盆 + 多节脊柱分级扭转 + 头部锁视目标
      if (b.hip && Math.abs(pose.hipYaw) > 1e-4) {
        this.applyArenaEulerDelta(b.hip, pose.hipYaw, 0, 0)
      }
      this.driveSpineChain(pose.spineYaw, pose.spinePitch, pose.spineRoll)
      if (pose.lockHead) {
        this.driveHeadLookLock(pose.hipYaw + pose.spineYaw, pose.spinePitch, pose.spineRoll, 0.85)
      }

      // 出招手参与动作融合，护架在最终躯干朝向下独立求解。
      const authoredL = usesAuthoredArm(motion, 'L')
      const authoredR = usesAuthoredArm(motion, 'R')
      if (!authoredL) this.drivePoseArm('L', pose.armL)
      if (!authoredR) this.drivePoseArm('R', pose.armR)
      if (motion && this.motionBinding) {
        const duration = this.motionBinding.duration(motion)
        const phase = this.action === 'idle'
          ? motion.name === 'defend' ? 0.3 : (elapsedTime % duration) / duration
          : progress
        this.motionBinding.apply(motion, phase, this.actionInstant, motionWeight, this.combatVaultY > 0.05)
      }
      if (authoredL) this.drivePoseArm('L', pose.armL)
      if (authoredR) this.drivePoseArm('R', pose.armR)
      const straight = this.action.startsWith('punch-')
      const hasResponsiveAim =
        this.combatFeelMode === 'responsive' &&
        this.activePunchAim !== null &&
        this.activePunchSide !== null
      const angledHook = this.action.startsWith('hook-') && (this.punchHeight === 'high' || this.punchHeight === 'low')
      if (hasResponsiveAim || straight || angledHook) {
        this.aimPunch(progress, straight || this.action.startsWith('palm-'))
      }
    } finally {
      this.arenaYawOffset = 0
    }
  }
}
