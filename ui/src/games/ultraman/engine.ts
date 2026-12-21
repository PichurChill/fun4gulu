import humanoidMotions from './humanoidMotions.json'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import {
  enqueueIdlePreload,
  setIdlePreloadPaused,
  subscribeAssetPreload,
} from './assetCache'
import { UltraAudio } from './audio'
import { frameHeroBeam } from './beamCamera'
import {
  loadCombatFeelMode,
  saveCombatFeelMode,
  type CombatFeelMode,
  type PunchAimBias,
} from './combatFeel'
import { fitFightSilhouettes, frameGroundFight } from './fightCamera'
import { BattleEffects, type Projectile } from './effects'
import { heroFireballContact, shotContact } from './projectileContact'
import { MobileBloomOutput } from './mobileBloom'
import { ImpactClock } from './impactClock'
import type { EncounterEvent, Impact } from './encounter'
import { ArenaManager } from './environment'
import { UltraGestureRecognizer } from './gesture'
import type { HandLandmarksInput } from './gesture'
import { canTrackFeet } from './jump'
import { HERO_PROFILES } from './heroes'
import { HeroController } from './hero'
import type { HeroFormSpec, HeroId, HeroProfile } from './heroes'
import { KaijuController, MONSTER_WAVES } from './monsters'
import { PHOTON_EDGE_WINDUP } from './poseLibrary'
import { ConfirmedPunchChain } from './punchChain'
import {
  BattleRenderBudget,
  loadQualityPreset,
  resolveQualitySettings,
  saveQualityPreset,
  shouldRenderBattleFrame,
  type QualityPreset,
} from './renderBudget'
import { CAMERA_STRIKE_PHASE, KEYBOARD_STRIKE_PHASE, type TimedStrike } from './strikeTiming'
import type {
  ActionGuideKind,
  BattleHudState,
  BattleRank,
  BattleStage,
  CombatStyle,
  ConcreteSceneTheme,
  ControlMode,
  DistanceHint,
  FloatingDamageEvent,
  GameMode,
  GamePhase,
  GestureActiveCue,
  GestureSnapshot,
  HeroAction,
  HeroStance,
  KickStyle,
  MenuStagePreset,
  MonsterAttackKind,
  PoseLandmark,
  PunchStyle,
  SceneTheme,
  StrikeHeight,
} from './types'

export interface EngineCallbacks {
  onHudUpdate: (state: BattleHudState) => void
  onFloatingText: (evt: FloatingDamageEvent) => void
}

interface PendingMeleeStrike {
  punchLink?: number
  damage: number
  impact: Impact
  style: PunchStyle | KickStyle
  color: string
  isCritical: boolean
  isFinisher: boolean
  isKick: boolean
  strength: number
  action: HeroAction
  previousPoint: THREE.Vector3
  previousProgress: number
}

type BufferedCombatInput = {
  side: 'left' | 'right'
  expiresAt: number
} & (
  | {
      kind: 'punch'
      camera: true
      punchStyle: PunchStyle
      power: number
      height: StrikeHeight
      aimBias?: PunchAimBias | null
    }
  | { kind: 'punch'; camera?: false; punchStyle?: PunchStyle }
  | { kind: 'kick'; camera: true; style: KickStyle }
  | { kind: 'kick'; camera?: false }
  | { kind: 'disc' | 'beam'; camera?: false }
)

export const SOLO_HERO_MAX_HP = 125
const DISC_MAX_COOLDOWN = 1.65
const BEAM_MAX_COOLDOWN = 1.6
const HERO_BEAM_WINDUP = 0.12
const FINISHER_CONTACT_DURATION = 1.76
const WAVE_RESULT_DURATION = 2.6
const INPUT_BUFFER_WINDOW = 0.22
const CAMERA_STRIKE_WINDOW = 0.15
const SIDE_DODGE_DURATION = 0.52
const MANUAL_DODGE_STEP_TIME = 0.18
const MANUAL_KICKS = ['frontKick', 'roundhouse', 'knee'] as const
const MANUAL_PUNCHES = [
  ['jab', 'mid'], ['hook', 'low'], ['jab', 'high'],
  ['palm', 'mid'], ['chop', 'high'], ['uppercut', 'high'],
  ['jab', 'low'], ['hook', 'high'],
] as const

/**
 * 3D 奥特曼体感格斗主引擎（自由动作连招 + 接触帧硬核打击感 + 条件触发特摄名场面）：
 * - 1:1 动作风格映射（左右直拳/摆拳/上勾/手刀/推掌/飞踢）+ 短输入缓冲
 * - 近战真实接触帧判定（淘汰隔空甜甜圈，在拳/脚接触窗口于真实骨骼处炸裂火花/碎石/动态点光）
 * - 分层顿帧 + 顿帧期间怪兽 48Hz 高频震颤 + 部位差异受击动画
 * - 真实空间闪避（深蹲躲高位、起跳躲低位、跨步躲火球）触发 0.36s 子弹时间 + 反击增伤
 * - 护盾耐力系统防死防 + 精准弹反振开震晕怪兽
 * - 自由战斗为主：支持主动开启残血终结大招、迎击哥莫拉冲锋进角力、迎击暗黑光线进对波、体感试招靶场与开场站位校准
 */
export class UltramanGameEngine {
  private readonly container: HTMLElement
  private readonly callbacks: EngineCallbacks
  private readonly renderer: THREE.WebGLRenderer
  private readonly composer: EffectComposer
  private readonly bloomPass: UnrealBloomPass | MobileBloomOutput
  private readonly outputPass?: OutputPass
  private readonly renderBudget: BattleRenderBudget
  private qualityPreset: QualityPreset = loadQualityPreset()
  private combatFeelMode: CombatFeelMode = loadCombatFeelMode()
  private viewportSettings = { dpr: 1, bloom: 0.5, shadowMs: 0 }
  private lastShadowRender = -Infinity
  private lastSceneRender = -Infinity
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly loader = new GLTFLoader()

  public readonly audio = new UltraAudio()
  private feetTracked = false
  private readonly gesture = new UltraGestureRecognizer({ distinguishKicks: true })
  private readonly arena: ArenaManager
  private readonly hero: HeroController
  private readonly previewHero2: HeroController
  private readonly kaiju: KaijuController
  private readonly effects: BattleEffects

  private rafId = 0
  private lastTimestamp = 0
  private elapsedTime = 0
  private disposed = false
  private baseAssets: Promise<void> | null = null
  private assetsReady = false
  private switchingTarget: string | null = 'init'
  private preloadLoaded = 0
  private preloadTotal = 0
  private unsubPreload: (() => void) | null = null
  private menuPreviewMode: GameMode = 'story'
  private menuStagePreset: MenuStagePreset = 'home'
  private heroSwitchSeq = 0
  private hero2SwitchSeq = 0
  private waveSwitchSeq = 0
  private themeSwitchSeq = 0

  // 模式与核心战斗状态
  private phase: GamePhase = 'menu'
  private gameMode: GameMode = 'story'
  private combatStyle: CombatStyle = 'full'
  private mocapViewAngle: 'front' | 'back' = 'front'
  private battleStage: BattleStage = 'melee'
  private stageTimer = 0
  private calibrationProgress = 0
  private menuOrbitFocus: 'center' | 'hero' | 'monster' = 'center'
  private menuFocusTimer = 0

  private heroProfile: HeroProfile = HERO_PROFILES.tiga
  private heroFormIndex = 0
  private previewHero2Profile: HeroProfile = HERO_PROFILES.zero
  private previewHero2FormIndex = 0
  private previewHero2Loaded = false
  private controlMode: ControlMode = 'camera'
  private preferredTheme: SceneTheme = 'auto'
  private loadingProgress = 0
  private waveIndex = 0
  private monsterHp = MONSTER_WAVES[0]!.maxHp
  private monsterMaxHp = MONSTER_WAVES[0]!.maxHp
  private readonly heroMaxHp = SOLO_HERO_MAX_HP
  private heroHp = this.heroMaxHp
  private guardStamina = 100
  private guardBrokenCooldown = 0
  private energy = 100
  private score = 0
  private readonly punchChain = new ConfirmedPunchChain()
  private manualPunchCycle = 0
  private combo = 0
  private maxCombo = 0
  private comboResetTimer = 0
  private perfectGuards = 0
  private perfectDodges = 0
  private totalHeroDamageTaken = 0
  private finisherKillCount = 0
  private defeatedCount = 0

  private waveTransitionTimer = 0

  // 接触帧近战挂起槽与 160ms 输入缓冲
  private pendingMeleeStrike: PendingMeleeStrike | null = null
  private pendingSwing: { action: TimedStrike; progress: number; emit: () => void } | null = null
  private bufferedInput: BufferedCombatInput | null = null

  // 子弹时间、反击增伤窗口与起跳闪避宽容期
  private bulletTimeLeft = 0
  private counterBonusTimer = 0
  private jumpDodgeGrace = 0
  private lastMoveKey: string | null = null
  private lastMoveSeq = 0
  private practiceMasteredSet = new Set<string>()

  // 变身、角力、主动终结光线状态
  private transformProgress = 0
  private transformBurstPlayed = false
  private transformHoldAfterTrigger = 0
  private grappleProgress = 0.48
  private grappleTimeLeft = 0
  private grappleSfxCooldown = 0
  private grappleTriggeredThisWave = false
  private finisherSpreadProgress = 0
  private finisherBeamFired = false
  private finisherBeamWaitTimer = 0
  private finisherContactHp: number | null = null
  private finisherContactAge = 0
  private rainbowSfxCooldown = 0
  private lastDodgeTriggerAt = -Infinity

  // 招式冷却与对波
  private beamDamageTicksRemaining = 0
  private beamTickTimer = 0
  private beamDamagePerTick = 28
  private audibleHeroBeam: {
    supercharged: boolean; duration: number; elapsed: number; playing: boolean
  } | null = null
  private beamCooldown = 0
  private beamCameraSide: 1 | -1 = 1
  private discCooldown = 0
  private beamClashActive = false
  private beamClashTimer = 0
  private beamClashProgress = 0.5

  // 键盘/触屏输入状态
  private manualLean = 0
  private manualDodgeStep: { direction: -1 | 1; until: number } | null = null
  private manualGuard = false
  private manualCrouch = false
  private manualJumpTimer = 0
  private manualSpreadHeld = false
  private manualStanceOverride: HeroStance | null = null
  private manualKickCycle = 0
  private guardStartedAt = -Infinity
  private wasGuarding = false

  // 摄像头体感快照状态
  private gestureLean = 0
  private gestureGuard = false
  private gestureCrouching = false
  private gestureJumping = false
  private gestureTracking = false
  private gestureCoverage: 'none' | 'upper' | 'full' = 'none'
  private gestureDistanceHint: DistanceHint = 'ok'
  private gestureActiveCue: GestureActiveCue = 'none'
  private gestureMirroredX = 0.5
  private gestureHintKey = 'hintReady'
  private gestureBeamCharge = 0
  private gestureBeamHolding = false
  private gestureBeamArmSide: 'left' | 'right' = 'right'
  private gestureDiscCharge = 0
  private gestureDiscSide: 'left' | 'right' | null = null
  private gestureTypeCharge = 0
  private gestureSpreading = false
  private gestureStrugglePower = 0
  private gestureTransformProgress = 0

  // 命中顿帧与战斗提示
  private readonly impacts = new ImpactClock()
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private shadersWarmedUp = false
  private skillBannerKey: string | null = null
  private skillBannerTimer = 0
  private floatingIdCounter = 1
  private floatSpreadIndex = 0
  private hudSyncAccumulator = 0

  private readonly cameraAnchor = new THREE.Vector3(6.6, 9.8, 31.2)
  private readonly visibleActors: THREE.Vector3[] = []
  private readonly lookAnchor = new THREE.Vector3(-0.3, 7.2, 3.8)
  // 渲染热循环零 GC 复用临时向量
  private readonly tmpTargetCam = new THREE.Vector3()
  private readonly tmpTargetLook = new THREE.Vector3()
  private readonly tmpHeroCenter = new THREE.Vector3()
  private readonly tmpBeamMid = new THREE.Vector3()
  private readonly tmpBeamImpact = new THREE.Vector3()
  private readonly tmpTypePos = new THREE.Vector3()
  private readonly tmpBackAura = new THREE.Vector3()
  private readonly tmpZeroVec = new THREE.Vector3()

  private paused = false
  private viewportAspect = 16 / 9
  private viewportWidth: number
  private viewportHeight: number
  private viewportResizePending = false
  private readonly resizeObserver: ResizeObserver

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container
    this.callbacks = callbacks

    this.scene = new THREE.Scene()
    const w = Math.max(1, container.clientWidth || window.innerWidth)
    const h = Math.max(1, container.clientHeight || window.innerHeight)
    this.viewportWidth = w
    this.viewportHeight = h
    this.viewportAspect = w / h

    this.camera = new THREE.PerspectiveCamera(46, this.viewportAspect, 0.5, 450)
    this.camera.position.copy(this.cameraAnchor)
    this.camera.lookAt(this.lookAnchor)

    const mobileRendering = window.matchMedia('(pointer: coarse)').matches
    this.renderBudget = new BattleRenderBudget(mobileRendering)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = !mobileRendering
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.96

    container.appendChild(this.renderer.domElement)

    // 半分辨率选择性 Bloom 后处理管线（阈值 1.04 保障黄昏混凝土与海港明昼底图零泛雾，仅高能光线与计时器辉光）
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloomPass = mobileRendering
      ? new MobileBloomOutput()
      : new UnrealBloomPass(new THREE.Vector2(w * 0.5, h * 0.5), 0.19, 0.22, 1.04)
    this.composer.addPass(this.bloomPass)
    if (!mobileRendering) {
      this.outputPass = new OutputPass()
      this.outputPass.needsSwap = false
      this.composer.addPass(this.outputPass)
    }
    // Three's WebGLRenderer requires WebGL 2; its declaration also lists the old context type.
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    const hdrMsaaSamples: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
    this.composer.readBuffer.samples = mobileRendering && hdrMsaaSamples.some(samples => samples >= 2) ? 2 : 0
    this.composer.readBuffer.resolveDepthBuffer = false
    this.applyRenderSettings(w, h)

    this.arena = new ArenaManager(this.scene, this.renderer, mobileRendering)
    this.hero = new HeroController(this.scene, { baseZ: 7.4, motionLibrary: humanoidMotions })
    this.previewHero2 = new HeroController(this.scene, { sideSign: 1, baseZ: 11.2, motionLibrary: humanoidMotions })
    this.previewHero2.root.visible = false
    this.applyCombatFeelMode()
    this.kaiju = new KaijuController(this.scene, true)
    this.effects = new BattleEffects(this.scene)

    this.resizeObserver = new ResizeObserver(() => {
      this.viewportResizePending = true
    })
    this.resizeObserver.observe(container)
    document.addEventListener('visibilitychange', this.syncHeroBeamAudio)

    this.unsubPreload = subscribeAssetPreload((snap) => {
      if (this.disposed) return
      if (this.preloadLoaded !== snap.loaded || this.preloadTotal !== snap.total) {
        this.preloadLoaded = snap.loaded
        this.preloadTotal = snap.total
        this.emitHud()
      }
    })

    this.lastTimestamp = performance.now()
    this.loop(this.lastTimestamp)
  }

  public getSnapshotCanvas(): HTMLCanvasElement {
    this.applyViewportResize()
    this.renderScene(performance.now(), true)
    return this.renderer.domElement
  }

  public getQualityPreset(): QualityPreset {
    return this.qualityPreset
  }

  public getCombatFeelMode(): CombatFeelMode {
    return this.combatFeelMode
  }

  public setCombatFeelMode(mode: CombatFeelMode): void {
    if (this.combatFeelMode === mode) return
    this.combatFeelMode = mode
    saveCombatFeelMode(mode)
    this.bufferedInput = null
    this.applyCombatFeelMode()
  }

  private applyCombatFeelMode(): void {
    const responsive = this.combatFeelMode === 'responsive'
    this.gesture.setResponsiveMode(responsive)
    this.hero.setCombatFeelMode(this.combatFeelMode)
    this.previewHero2.setCombatFeelMode(this.combatFeelMode)
  }

  public setQualityPreset(preset: QualityPreset): void {
    if (this.qualityPreset === preset) return
    this.qualityPreset = preset
    saveQualityPreset(preset)
    this.renderBudget.resetSamples()
    this.applyRenderSettings(this.viewportWidth, this.viewportHeight)
    // 暂停或静止帧下切换画质时立即重绘，避免重建缓冲区后黑屏并实时反映清晰度变化
    if (!this.disposed && !document.hidden) {
      this.renderScene(performance.now(), true)
    }
  }

  private applyRenderSettings(w: number, h: number): void {
    const tier = this.renderBudget.tier
    const settings = resolveQualitySettings(this.qualityPreset, tier, w, h, window.devicePixelRatio)
    this.viewportSettings = settings
    this.renderer.shadowMap.autoUpdate = settings.shadowMs === 0
    this.renderer.setDrawingBufferSize(w, h, settings.dpr)
    // 低档直接绘制仍使用同一套材质、光照和色调映射，只省去全屏 Bloom/合成。
    if (settings.bloom > 0) {
      const bufW = Math.max(1, Math.floor(w * settings.dpr))
      const bufH = Math.max(1, Math.floor(h * settings.dpr))
      if (this.composer.readBuffer.width !== bufW || this.composer.readBuffer.height !== bufH) {
        this.composer.setPixelRatio(1)
        this.composer.setSize(bufW, bufH)
      }
      this.bloomPass.setSize(Math.max(1, Math.floor(w * settings.bloom)), Math.max(1, Math.floor(h * settings.bloom)))
    }
    this.renderer.domElement.dataset.renderTier = this.qualityPreset === 'auto' ? tier : this.qualityPreset
    this.renderer.domElement.dataset.renderScale = settings.dpr.toFixed(2)
    this.lastShadowRender = -Infinity
  }

  private applyViewportResize(): boolean {
    if (!this.viewportResizePending) return false
    this.viewportResizePending = false
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (w <= 0 || h <= 0 || (w === this.viewportWidth && h === this.viewportHeight)) return false
    this.viewportWidth = w
    this.viewportHeight = h
    this.viewportAspect = w / h
    this.camera.aspect = this.viewportAspect
    this.camera.updateProjectionMatrix()
    this.renderBudget.resetSamples()
    this.applyRenderSettings(w, h)
    return true
  }

  private renderScene(now: number, forceShadow = false): void {
    this.visibleActors.length = 0
    if (this.hero.root.visible) this.visibleActors.push(this.hero.root.position)
    if (this.previewHero2.root.visible) this.visibleActors.push(this.previewHero2.root.position)
    if (this.kaiju.root.visible) this.visibleActors.push(this.kaiju.root.position)
    this.arena.cullStaticInstances(this.camera, this.visibleActors)
    this.lastSceneRender = now
    const { shadowMs, bloom } = this.viewportSettings
    if (shadowMs > 0 && (forceShadow || now - this.lastShadowRender >= shadowMs - 1)) {
      this.renderer.shadowMap.needsUpdate = true
      this.lastShadowRender = now
    }
    if (bloom > 0) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  public setMenuPreviewMode(mode: GameMode) {
    this.menuPreviewMode = mode
    if (this.phase === 'menu' && this.assetsReady) {
      if (mode === 'mocap-test') {
        this.kaiju.root.visible = false
        this.menuOrbitFocus = 'hero'
        this.menuFocusTimer = 3.0
      } else {
        this.kaiju.root.visible = true
        this.menuOrbitFocus = 'center'
        this.menuFocusTimer = 0
      }
    }
    this.emitHud()
  }

  /** 主机分步大厅：随步骤切换 3D 舞台阵型与运镜（支持单人正面特写、双奥正面同台、怪兽/决斗战场全景） */
  public async setMenuStagePreset(preset: MenuStagePreset): Promise<void> {
    this.menuStagePreset = preset
    this.menuOrbitFocus = 'center'
    this.menuFocusTimer = 0
    const needsHero2 =
      preset === 'hero-2p-pvp' ||
      preset === 'hero-2p-coop' ||
      preset === 'stage-2p-pvp' ||
      preset === 'stage-2p-coop'

    if (needsHero2 && !this.previewHero2Loaded) {
      await this.ensurePreviewHero2Loaded()
    }
    if (this.disposed || this.phase !== 'menu') return
    this.applyMenuStageLayout()
    // 正反打换镜时直接切到新机位，避免镜头沿插值路径穿过角色。
    this.updateCamera(0, true)
    this.emitHud()
  }

  private async ensurePreviewHero2Loaded(): Promise<void> {
    const profile = this.previewHero2Profile
    const seq = ++this.hero2SwitchSeq
    const tag = `hero2:${profile.id}`
    this.switchingTarget = tag
    this.emitHud()
    if (!this.assetsReady) {
      await this.preloadBaseAssets()
      if (this.disposed || seq !== this.hero2SwitchSeq) return
    }
    await this.previewHero2.load(this.loader, profile)
    if (this.disposed || seq !== this.hero2SwitchSeq) return
    this.previewHero2Loaded = true
    this.applyPreviewHero2Form()
    this.previewHero2.resetPose()
    this.previewHero2.triggerAction('pose-intro', 0.85)
    if (this.switchingTarget === tag) {
      this.switchingTarget = null
    }
  }

  private applyPreviewHero2Form() {
    const form = this.previewHero2Profile.forms?.[this.previewHero2FormIndex] ?? null
    this.previewHero2.setForm(form)
  }

  public async setPreviewHero2(heroId: HeroId): Promise<void> {
    const profile = HERO_PROFILES[heroId]
    if (profile.id === this.previewHero2Profile.id && this.previewHero2Loaded) return
    this.previewHero2Profile = profile
    this.previewHero2FormIndex = 0
    const seq = ++this.hero2SwitchSeq
    const tag = `hero2:${profile.id}`
    this.switchingTarget = tag
    this.emitHud()
    if (!this.assetsReady) {
      await this.preloadBaseAssets()
      if (this.disposed || seq !== this.hero2SwitchSeq || this.phase !== 'menu') return
    }
    if (this.phase !== 'menu') return
    await this.previewHero2.load(this.loader, profile)
    if (this.disposed || seq !== this.hero2SwitchSeq || this.phase !== 'menu') return
    this.previewHero2Loaded = true
    this.applyMenuStageLayout()
    this.applyPreviewHero2Form()
    this.previewHero2.triggerAction('pose-intro', 0.85)
    const burstPos = this.previewHero2.root.position.clone().add(new THREE.Vector3(0, 9.2, 0))
    this.effects.spawnBurst(burstPos, profile.accentColor, 18, 18, 1.1)
    this.effects.spawnImpactRing(burstPos, profile.accentColor, 5.4)
    if (this.switchingTarget === tag) {
      this.switchingTarget = null
    }
    this.emitHud()
  }

  public previewNextForm2() {
    if (!this.previewHero2Profile.forms) return
    this.previewHero2FormIndex =
      (this.previewHero2FormIndex + 1) % this.previewHero2Profile.forms.length
    const form = this.previewHero2Profile.forms[this.previewHero2FormIndex]!
    this.applyPreviewHero2Form()
    this.previewHero2.triggerAction('pose-intro', 0.7)
    const pos = this.previewHero2.root.position.clone().add(new THREE.Vector3(0, 9.5, 0))
    this.effects.spawnBurst(pos, form.accentColor, 20, 20, 1.2)
    this.effects.spawnImpactRing(pos, form.accentColor, 6.0)
    this.audio.playTransform('type')
    this.emitHud()
  }

  /** 根据当前菜单步骤精准排布 P1、P2 预览模型与怪兽的 3D 站位与可见性 */
  private applyMenuStageLayout() {
    if (this.phase !== 'menu') return
    const p = this.menuStagePreset
    if (p === 'hero-1p' || p === 'mocap-1p') {
      this.hero.setSideConfig(1, 0, 11.6)
      this.previewHero2.root.visible = false
      this.kaiju.root.visible = false
    } else if (p === 'hero-2p-pvp' || p === 'hero-2p-coop') {
      // 正面视角（相机在 -Z 望向 +Z）下，+X 位于画面左侧、-X 位于画面右侧，保证 P1 在左、P2 在右
      this.hero.setSideConfig(1, 4.3, 11.2)
      this.previewHero2.setSideConfig(1, -4.3, 11.2)
      this.previewHero2.root.visible = this.previewHero2Loaded
      this.kaiju.root.visible = false
    } else if (p === 'stage-2p-pvp') {
      this.hero.setSideConfig(1, 0, 8.4)
      this.previewHero2.setSideConfig(-1, 0, 8.4)
      this.previewHero2.root.visible = this.previewHero2Loaded
      this.kaiju.root.visible = false
    } else if (p === 'stage-2p-coop') {
      this.hero.setSideConfig(1, -4.2, 11.2)
      this.previewHero2.setSideConfig(1, 4.2, 11.2)
      this.previewHero2.root.visible = this.previewHero2Loaded
      this.kaiju.root.visible = true
      const previewZ = this.kaiju.getRecommendedSafeZ(11.2, 4.2)
      this.kaiju.setStageAnchor(previewZ, 11.2)
    } else {
      // home 与 stage-1p：单奥面对怪兽
      this.hero.setSideConfig(1, 0, 11.6)
      this.previewHero2.root.visible = false
      this.kaiju.root.visible = this.menuPreviewMode !== 'mocap-test'
      const previewZ = this.kaiju.getRecommendedSafeZ(11.6, 4.4)
      this.kaiju.setStageAnchor(previewZ, 11.6)
    }
  }

  public async setSceneTheme(theme: SceneTheme, previewWaveIndex?: number) {
    this.preferredTheme = theme
    const seq = ++this.themeSwitchSeq
    const concrete = this.resolveThemeForWave(previewWaveIndex ?? this.waveIndex)
    this.switchingTarget = `theme:${concrete}`
    this.emitHud()
    if (!this.assetsReady) {
      await this.preloadBaseAssets()
      if (this.disposed || seq !== this.themeSwitchSeq) return
    }
    await this.arena.setTheme(this.resolveThemeForWave(previewWaveIndex ?? this.waveIndex))
    if (this.disposed) return
    if (seq === this.themeSwitchSeq && this.switchingTarget === `theme:${concrete}`) {
      this.switchingTarget = null
    }
    this.emitHud()
  }

  private resolveThemeForWave(waveIdx: number): ConcreteSceneTheme {
    if (this.preferredTheme !== 'auto') return this.preferredTheme
    return MONSTER_WAVES[waveIdx]?.defaultTheme ?? 'city'
  }

  private kickoffIdleAssetPreload() {
    // 角色与对手按选择加载，避免在菜单下载整套模型。
    enqueueIdlePreload(this.arena.preloadUrls())
    void this.audio.preload()
  }

  public preloadBaseAssets(): Promise<void> {
    this.baseAssets ??= this.loadBaseAssets().catch((error) => {
      this.baseAssets = null
      this.switchingTarget = null
      this.emitHud()
      throw error
    })
    return this.baseAssets
  }

  private async loadBaseAssets() {
    this.loadingProgress = 15
    this.switchingTarget = 'init'
    this.emitHud()
    const initialWave = this.waveIndex
    const initialTheme = this.resolveThemeForWave(initialWave)
    const spec = MONSTER_WAVES[initialWave] ?? MONSTER_WAVES[0]!
    this.audio.setHero(this.heroProfile.id)
    this.audio.setMonster(spec.id)
    await Promise.all([
      this.hero.load(this.loader, this.heroProfile),
      this.arena.setTheme(initialTheme),
      this.kaiju.spawn(this.loader, spec),
    ])
    if (this.disposed) return
    let preview: HeroProfile
    do {
      preview = this.heroProfile
      await this.hero.load(this.loader, preview)
      if (this.disposed) return
    } while (preview !== this.heroProfile)

    // 同步首屏加载期间用户点选的最新怪兽与场景，彻底告别“提前点击没反应”
    const latestWave = this.waveIndex
    const latestSpec = MONSTER_WAVES[latestWave] ?? MONSTER_WAVES[0]!
    const latestTheme = this.resolveThemeForWave(latestWave)
    if (latestWave !== initialWave) {
      this.audio.setMonster(latestSpec.id)
      await this.kaiju.spawn(this.loader, latestSpec)
      if (this.disposed) return
    }
    if (latestTheme !== initialTheme) {
      await this.arena.setTheme(latestTheme)
      if (this.disposed) return
    }

    this.kaiju.encounter.enter('idle')
    this.applyHeroForm()
    this.applyMenuStageLayout()
    this.hero.triggerAction('pose-intro', 0.85)
    this.warmupEffectsShaders()
    this.loadingProgress = 100
    this.assetsReady = true
    if (this.switchingTarget === 'init') {
      this.switchingTarget = null
    }
    this.kickoffIdleAssetPreload()
    this.emitHud()
  }

  private warmupEffectsShaders() {
    if (this.shadersWarmedUp || this.disposed) return
    this.shadersWarmedUp = true
    this.effects.warmupShaders(this.renderer, this.scene, this.camera)
  }

  public async setHero(heroId: HeroId): Promise<void> {
    const profile = HERO_PROFILES[heroId]
    if (profile.id === this.heroProfile.id && this.assetsReady) return
    this.heroProfile = profile
    this.heroFormIndex = 0
    this.audio.setHero(profile.id)
    this.applyHeroForm()
    const seq = ++this.heroSwitchSeq
    const tag = `hero:${profile.id}`
    this.switchingTarget = tag
    this.emitHud()
    if (!this.assetsReady) {
      await this.preloadBaseAssets()
      if (this.disposed || seq !== this.heroSwitchSeq || this.phase !== 'menu') return
    }
    if (this.phase !== 'menu') return
    if (this.menuStagePreset === 'home' || this.menuStagePreset === 'stage-1p') {
      this.menuOrbitFocus = 'hero'
      this.menuFocusTimer = 2.4
    }
    this.loadingProgress = 40
    this.emitHud()
    await this.hero.load(this.loader, profile)
    if (this.disposed || seq !== this.heroSwitchSeq || profile !== this.heroProfile || this.phase !== 'menu') return
    this.hero.resetPose()
    this.applyMenuStageLayout()
    this.applyHeroForm()
    this.hero.triggerAction('pose-intro', 0.85)
    const burstPos = this.hero.root.position.clone().add(new THREE.Vector3(0, 9.2, -0.8))
    this.effects.spawnBurst(burstPos, profile.accentColor, 18, 18, 1.1)
    this.effects.spawnImpactRing(burstPos, profile.accentColor, 5.5)
    this.loadingProgress = 100
    if (this.switchingTarget === tag) {
      this.switchingTarget = null
    }
    this.emitHud()
  }

  public async previewWave(waveIdx: number) {
    const clamped = THREE.MathUtils.clamp(waveIdx, 0, MONSTER_WAVES.length - 1)
    this.waveIndex = clamped
    const spec = MONSTER_WAVES[clamped]!
    const seq = ++this.waveSwitchSeq
    const tag = `monster:${spec.id}`
    this.switchingTarget = tag
    this.emitHud()
    if (!this.assetsReady) {
      await this.preloadBaseAssets()
      if (this.disposed || seq !== this.waveSwitchSeq || this.phase !== 'menu') return
    }
    if (this.phase !== 'menu') return
    this.menuOrbitFocus = 'monster'
    this.menuFocusTimer = 2.6
    this.audio.setMonster(spec.id)
    await Promise.all([
      this.arena.setTheme(this.resolveThemeForWave(clamped)),
      this.kaiju.spawn(this.loader, spec),
    ])
    if (this.disposed || seq !== this.waveSwitchSeq || this.phase !== 'menu') return
    // 依据怪兽真实外甲前沿计算安全预览站位，大体型邪神完整展示且零穿模
    const previewZ = this.kaiju.getRecommendedSafeZ(11.6, 4.4)
    this.kaiju.setStageAnchor(previewZ, 11.6)
    this.kaiju.encounter.enter('idle')
    this.kaiju.root.visible = this.menuPreviewMode !== 'mocap-test'
    this.audio.playRoar(spec.id)
    if (this.switchingTarget === tag) {
      this.switchingTarget = null
    }
    this.emitHud()
  }

  public previewNextForm() {
    if (!this.heroProfile.forms) return
    this.heroFormIndex = (this.heroFormIndex + 1) % this.heroProfile.forms.length
    const form = this.activeForm!
    this.applyHeroForm()
    this.menuOrbitFocus = 'hero'
    this.menuFocusTimer = 2.0
    this.hero.triggerAction('pose-intro', 0.7)
    const pos = this.hero.root.position.clone().add(new THREE.Vector3(0, 9.5, -0.6))
    this.effects.spawnBurst(pos, form.accentColor, 20, 20, 1.2)
    this.effects.spawnImpactRing(pos, form.accentColor, 6.2)
    this.audio.playTransform('type')
    this.emitHud()
  }

  private get activeForm(): HeroFormSpec | null {
    return this.heroProfile.forms?.[this.heroFormIndex] ?? null
  }

  private get totalDamageMul(): number {
    const counterMul = this.counterBonusTimer > 0 ? 1.4 : 1
    return this.heroProfile.baseDamageMul * (this.activeForm?.damageMul ?? 1) * counterMul
  }

  private get totalEnergyMul(): number {
    return this.heroProfile.baseEnergyGainMul * (this.activeForm?.energyGainMul ?? 1)
  }

  private gainEnergy(baseAmount: number) {
    this.energy = Math.min(100, this.energy + baseAmount * this.totalEnergyMul)
  }

  /** 记录玩家本帧施展的有效招式（驱动体感实时招式识别徽标与试招靶场动作点亮清单） */
  private recordPlayerMove(moveKey: string) {
    this.lastMoveKey = moveKey
    this.lastMoveSeq++
    if (this.gameMode === 'practice') {
      this.practiceMasteredSet.add(moveKey === 'parry' ? 'guard' : moveKey)
    }
  }

  private applyHeroForm() {
    const form = this.activeForm
    this.hero.setForm(form)
    this.effects.setHeroTheme(
      form
        ? {
            ...this.heroProfile,
            accentColor: form.accentColor,
            beamColor: form.beamColor,
            beamSuperColor: form.beamSuperColor,
            discColor: form.discColor,
            burstColor: form.burstColor,
          }
        : this.heroProfile,
      this.heroProfile.id === 'tiga' && form?.id === 'multi',
    )
  }

  private switchHeroForm() {
    if (!this.heroProfile.forms) return
    this.heroFormIndex = (this.heroFormIndex + 1) % this.heroProfile.forms.length
    const form = this.activeForm!
    this.applyHeroForm()

    const pos = this.hero.root.position.clone().add(new THREE.Vector3(0, 9.5, -0.8))
    this.effects.spawnBurst(pos, form.accentColor, 28, 26, 1.45)
    this.effects.spawnHitFlash(pos, form.accentColor, 1.6)
    this.effects.spawnImpactRing(pos, form.accentColor, 7.5)
    this.effects.flashDynamicLight(pos, form.accentColor, 28, 0.35)
    this.deflectNearbyFireballs(6.5)

    this.audio.playTransform('type')
    this.showBanner(`bannerForm${form.bannerKey}`, 1.35)
    this.emitHud()
  }

  public triggerManualTypeSwitch() {
    if (this.phase === 'menu') {
      this.previewNextForm()
      return
    }
    if (!this.canManeuver()) return
    this.switchHeroForm()
  }

  public setControlMode(mode: ControlMode) {
    this.controlMode = mode
    this.emitHud()
  }

  public skipCalibration() {
    if (this.phase !== 'calibrating') return
    if (this.gameMode === 'practice') {
      void this.loadWave(this.waveIndex, true)
    } else {
      this.beginTransformPhase()
    }
  }

  public triggerManualTransform() {
    if (this.phase === 'calibrating') {
      this.skipCalibration()
      return
    }
    if (this.phase !== 'transform' || this.transformBurstPlayed) return
    this.completeTransformBurst()
  }

  public setManualSpread(active: boolean) {
    this.manualSpreadHeld = active
  }

  public setManualCrouch(active: boolean) {
    if (active && !this.canManeuver()) return
    if (active && !this.manualCrouch) {
      this.cancelBufferedStrike()
      this.hero.triggerAction('crouch-dodge', 0.42)
      this.audio.playDodge()
      this.recordPlayerMove('crouch')
    }
    this.manualCrouch = active
    if (this.controlMode === 'keyboard' || this.gameMode === 'mocap-test') {
      this.hero.setStance(active ? 'crouch' : this.manualStanceOverride ?? 'combat', active ? 0.85 : 0)
    }
  }

  /** 在体感实验室或调试态切换持续预设姿态（垂手 / 战斗架 / 高抱架等） */
  public setPreviewStance(stance: HeroStance) {
    this.manualStanceOverride = stance
    this.hero.setStance(stance, stance === 'crouch' ? 0.85 : 0)
    this.emitHud()
  }

  public triggerManualJump() {
    if (!this.canManeuver() || this.manualJumpTimer > 0) return
    this.cancelBufferedStrike()
    this.manualJumpTimer = 0.56
    this.hero.triggerAction('jump', 0.56)
    this.audio.playDodge()
    this.recordPlayerMove('jump')
    this.emitHud()
  }

  public setCombatStyle(style: CombatStyle) {
    this.combatStyle = style
    this.emitHud()
  }

  public setMocapViewAngle(angle: 'front' | 'back') {
    this.mocapViewAngle = angle
    this.emitHud()
  }

  public async switchHeroInMocap(heroId: HeroId): Promise<void> {
    const profile = HERO_PROFILES[heroId]
    if (!profile) return
    this.heroProfile = profile
    this.heroFormIndex = 0
    await this.hero.load(this.loader, profile)
    if (this.disposed) return
    this.applyHeroForm()
    this.hero.resetPose()
    this.hero.setStageBaseZ(10.6, true)
    this.hero.setLeanRange(5.5)
    this.emitHud()
  }

  public async startGame(
    mode: ControlMode,
    startWaveIndex = 0,
    theme: SceneTheme = this.preferredTheme,
    gameMode: GameMode = 'story',
    combatStyle: CombatStyle = this.combatStyle,
  ): Promise<void> {
    this.controlMode = mode
    this.preferredTheme = theme
    this.gameMode = gameMode
    this.combatStyle = combatStyle
    setIdlePreloadPaused(true)
    this.previewHero2.root.visible = false
    this.hero.setSideConfig(1, 0, 11.6)
    this.audio.unlock()
    this.resetTracking()
    this.clearBattleEffects()

    this.phase = 'loading'
    this.loadingProgress = this.assetsReady ? 65 : 10
    this.emitHud()

    if (!this.assetsReady) {
      await this.preloadBaseAssets()
    }
    if (this.disposed) return
    await this.hero.load(this.loader, this.heroProfile)
    if (this.disposed) return
    this.warmupEffectsShaders()

    this.waveIndex = THREE.MathUtils.clamp(startWaveIndex, 0, MONSTER_WAVES.length - 1)
    this.heroHp = this.heroMaxHp
    this.guardStamina = 100
    this.guardBrokenCooldown = 0
    // 开局即满能，随时可释放光波；释放完再通过连招/防御与时间缓充重新积攒
    this.energy = 100
    this.score = 0
    this.impacts.reset()
    this.combo = 0
    this.maxCombo = 0
    this.perfectGuards = 0
    this.perfectDodges = 0
    this.totalHeroDamageTaken = 0
    this.finisherKillCount = 0
    this.defeatedCount = 0
    this.bulletTimeLeft = 0
    this.counterBonusTimer = 0
    this.jumpDodgeGrace = 0
    this.lastMoveKey = null
    this.practiceMasteredSet.clear()
    this.pendingMeleeStrike = null
    this.pendingSwing = null
    this.bufferedInput = null
    this.manualLean = 0
    this.manualDodgeStep = null
    this.lastDodgeTriggerAt = -Infinity
    this.manualGuard = false
    this.manualCrouch = false
    this.manualJumpTimer = 0
    this.manualSpreadHeld = false
    this.manualStanceOverride = null
    this.manualKickCycle = 0
    this.wasGuarding = false
    this.guardStartedAt = -Infinity
    this.beamCooldown = 0
    this.discCooldown = 0
    this.beamClashActive = false
    this.beamClashTimer = 0
    this.beamClashProgress = 0.5
    this.applyHeroForm()
    this.hero.resetPose()
    this.audio.setDangerAlarm(false)

    // 动作匹配实验室：直入主舞台，隐藏怪兽、跳过变身与校准，实时测试全部预设姿态与招式匹配
    if (gameMode === 'mocap-test') {
      await this.arena.setTheme(this.resolveThemeForWave(this.waveIndex))
      if (this.disposed) return
      this.arena.setCosmicMode(false)
      this.kaiju.root.visible = false
      this.hero.resetPose()
      this.hero.setStance('relaxed', 0)
      this.hero.setLookTarget(null)
      this.hero.setMinSafeWorldZ(-Infinity)
      this.hero.setStageBaseZ(10.6, true)
      this.hero.setLeanRange(5.5)
      this.loadingProgress = 100
      this.phase = 'fighting'
      this.battleStage = 'melee'
      this.emitHud()
      return
    }

    const spec = MONSTER_WAVES[this.waveIndex]!
    await Promise.all([
      this.arena.setTheme(this.resolveThemeForWave(this.waveIndex)),
      this.kaiju.spawn(this.loader, spec),
    ])
    if (this.disposed) return

    // 体感模式先校准站位，键盘模式直接进场。
    if (mode === 'camera') {
      this.phase = 'calibrating'
      this.calibrationProgress = 0
      this.loadingProgress = 100
      this.kaiju.root.visible = false
      this.arena.setCosmicMode(true)
      this.hero.resetPose()
      this.hero.setStageBaseZ(12.2, true)
      this.emitHud()
    } else if (gameMode === 'practice') {
      await this.loadWave(this.waveIndex, true)
    } else {
      this.beginTransformPhase()
    }
  }

  private beginTransformPhase() {
    this.phase = 'transform'
    this.transformProgress = 0
    this.transformBurstPlayed = false
    this.transformHoldAfterTrigger = 0
    this.loadingProgress = 100
    this.kaiju.root.visible = false
    this.arena.setCosmicMode(true)
    this.hero.resetPose()
    this.hero.setStageBaseZ(12.2, true)
    this.hero.triggerAction('transform', 6.0)
    this.audio.playTransform('open')
    this.emitHud()
  }

  private completeTransformBurst() {
    if (this.transformBurstPlayed) return
    this.transformBurstPlayed = true
    this.transformProgress = 1
    this.transformHoldAfterTrigger = 0.9
    this.hero.triggerAction('transform', 1.2)
    this.audio.playTransform('rise')
    const burstPos = new THREE.Vector3(0, 10.5, 12.0)
    this.effects.spawnBurst(burstPos, 0xfacc15, 42, 34, 1.55)
    this.effects.spawnEnergyShockSphere(burstPos, this.heroProfile.accentColor, 9.5)
    this.effects.spawnImpactRing(burstPos, 0xffffff, 14)
    this.effects.spawnHitFlash(burstPos, 0xffffff, 2.5)
    this.effects.flashDynamicLight(burstPos, 0xfacc15, 46, 0.45)
    this.showBanner('bannerTransform', 1.1)
    this.emitHud()
  }

  private async loadWave(index: number, skipReloadIfSame = false): Promise<void> {
    const spec = MONSTER_WAVES[index]!
    this.audio.setMonster(spec.id)
    this.feetTracked = false
    this.punchChain.reset()
    this.manualPunchCycle = 0
    this.pendingMeleeStrike = null
    this.pendingSwing = null
    this.bufferedInput = null
    this.waveIndex = index
    this.monsterMaxHp = spec.maxHp
    this.monsterHp = spec.maxHp
    this.beamDamageTicksRemaining = 0
    this.beamClashActive = false
    this.beamClashTimer = 0
    this.grappleTriggeredThisWave = false
    this.clearBattleEffects()

    this.battleStage = 'melee'
    this.stageTimer = 0
    this.grappleProgress = 0.48
    this.finisherSpreadProgress = 0
    this.finisherBeamFired = false
    this.finisherBeamWaitTimer = 0

    this.arena.setCosmicMode(false)

    if (!skipReloadIfSame) {
      this.phase = 'loading'
      this.loadingProgress = 75
      this.emitHud()
      await Promise.all([
        this.arena.setTheme(this.resolveThemeForWave(index)),
        this.kaiju.spawn(this.loader, spec),
      ])
      if (this.disposed) return
    }

    const safeKaijuZ = this.kaiju.getMeleeStageZ(7.6)
    this.hero.resetPose()
    this.hero.setStageBaseZ(7.6, true)
    this.hero.setLeanRange(5.8)
    this.kaiju.root.visible = true
    this.kaiju.setStageAnchor(safeKaijuZ, 7.6, null)
    this.kaiju.encounter.reset()

    this.loadingProgress = 100
    this.audio.setAmbience(this.arena.getTheme(), true)

    if (this.gameMode === 'practice') {
      this.kaiju.encounter.enter('idle')
      this.phase = 'fighting'
      this.showBanner('bannerPracticeStart', 1.4)
    } else {
      this.phase = 'intro'
      this.waveTransitionTimer = 1.05
      this.showBanner('bannerWaveStart', 1.35)
    }
    this.emitHud()
  }

  public stopToMenu() {
    this.paused = false
    setIdlePreloadPaused(false)
    this.phase = 'menu'
    this.battleStage = 'melee'
    this.beamClashActive = false
    this.beamClashTimer = 0
    this.pendingMeleeStrike = null
    this.pendingSwing = null
    this.bufferedInput = null
    this.bulletTimeLeft = 0
    this.impacts.reset()
    this.arena.setCosmicMode(false)
    this.audio.setDangerAlarm(false)
    this.audio.setChargeHum(0)
    this.audio.setAmbience(this.arena.getTheme(), false)
    this.clearBattleEffects()
    this.hero.resetPose()
    this.hero.setLookTarget(null)
    this.hero.setLeanRange(5.5)
    this.applyMenuStageLayout()
    this.hero.triggerAction('pose-intro', 0.8)
    this.kaiju.encounter.directorLocked = false
    this.kaiju.encounter.enter('idle')
    this.emitHud()
  }

  public setPaused(paused: boolean) {
    if (this.paused === paused) return
    this.paused = paused
    this.bufferedInput = null
    this.resetTracking()
    this.lastTimestamp = performance.now()
    this.audio.setAmbience(this.arena.getTheme(), !paused && this.phase === 'fighting')
    this.syncHeroBeamAudio()
    this.audio.setDangerAlarm(
      !paused && this.heroHp > 0 && this.heroHp <= this.heroMaxHp * 0.3 && this.phase === 'fighting',
    )
    if (paused) this.audio.setChargeHum(0)
  }

  public setMuted(muted: boolean) {
    this.audio.muted = muted
    this.syncHeroBeamAudio()
    if (muted) {
      this.audio.setDangerAlarm(false)
      this.audio.setChargeHum(0)
      this.audio.setAmbience(this.arena.getTheme(), false)
    } else if (this.phase === 'fighting' && !this.paused) {
      this.audio.setAmbience(this.arena.getTheme(), true)
    }
  }

  /** 是否已达到主动终结技释放条件（怪兽残血 < 26% 或破防眩晕，玩家能量 >= 45；纯格斗与体感测试禁用） */
  private isFinisherReady(): boolean {
    if (this.combatStyle === 'melee-only' || this.gameMode === 'mocap-test') return false
    if (this.phase !== 'fighting' || this.gameMode === 'practice') return false
    if (this.battleStage !== 'melee' && this.battleStage !== 'ranged') return false
    if (this.beamClashActive) return false
    const hpRatio = this.monsterHp / Math.max(1, this.monsterMaxHp)
    return (
      (hpRatio <= 0.26 || this.kaiju.encounter.state === 'stunned') &&
      this.energy >= 45
    )
  }

  public triggerManualFinisher() {
    if (!this.isFinisherReady()) return
    this.beginFinisherSpread()
  }

  public feedPoseLandmarks(
    landmarks: PoseLandmark[] | null,
    worldLandmarks: PoseLandmark[] | null,
    now: number,
    width: number,
    height: number,
    laneCenter?: number,
    hands?: HandLandmarksInput | null,
  ) {
    if (this.controlMode !== 'camera') return
    const allowSpecials = this.gameMode === 'mocap-test' || this.combatStyle === 'full'
    const canTriggerBeam =
      this.phase === 'fighting' &&
      !this.paused &&
      !this.hero.isRecoveringFromCameraStrike() &&
      (this.gameMode === 'mocap-test' ||
        ((this.battleStage === 'melee' || this.battleStage === 'ranged') &&
          !this.beamClashActive &&
          this.canStartBeam() &&
          (this.energy >= 35 || this.gameMode === 'practice')))
    const snap = this.gesture.update(
      landmarks,
      now,
      width,
      height,
      worldLandmarks,
      !!this.heroProfile.forms,
      laneCenter,
      hands,
      allowSpecials,
      canTriggerBeam,
    )
    this.gestureTracking = snap.tracking
    const fullBody = snap.coverage === 'full' && canTrackFeet(landmarks)
    if (this.paused) {
      // 暂停期间仅刷新入镜范围与站位反馈，方便调整摄像头角度，不驱动角色动作或触发招式
      this.feetTracked = fullBody
      this.gestureCoverage = fullBody ? 'full' : snap.tracking ? 'upper' : 'none'
      this.gestureDistanceHint = snap.distanceHint
      this.gestureActiveCue = 'none'
      this.gestureMirroredX = snap.mirroredCenterX
      this.gestureHintKey = snap.tracking ? 'hintReady' : 'hintStandCenter'
      this.emitHud()
      return
    }
    const physicalKick = fullBody && this.feetTracked ? snap.kick : null
    if (this.bufferedInput?.camera && (
      !snap.tracking || snap.guard || snap.typeTrigger || snap.beamTrigger || snap.discTrigger ||
      snap.jumpTrigger || (this.bufferedInput.kind === 'kick' && !fullBody)
    )) this.bufferedInput = null
    this.feetTracked = fullBody
    this.gestureCoverage = fullBody ? 'full' : snap.tracking ? 'upper' : 'none'
    this.gestureDistanceHint = snap.distanceHint
    this.gestureActiveCue = snap.activeCue
    this.gestureMirroredX = snap.mirroredCenterX
    this.gestureLean = snap.lean
    this.gestureGuard = snap.guard && this.guardBrokenCooldown <= 0
    if (snap.guardJustStarted && this.guardBrokenCooldown <= 0) {
      this.cancelBufferedStrike()
      this.guardStartedAt = this.elapsedTime
    }
    this.gestureCrouching = snap.crouching
    this.gestureJumping = snap.jumping
    if (snap.jumping || snap.jumpTrigger) this.jumpDodgeGrace = 0.42
    this.gestureBeamCharge = allowSpecials ? snap.beamCharge : 0
    this.gestureBeamHolding = allowSpecials && snap.beamHolding
    this.gestureBeamArmSide = snap.beamArmSide
    this.gestureDiscCharge = allowSpecials ? snap.discCharge : 0
    this.gestureDiscSide = allowSpecials ? snap.discSide : null
    this.gestureTypeCharge = snap.typeCharge
    this.gestureSpreading = allowSpecials && snap.isSpreading
    this.gestureStrugglePower = snap.strugglePower
    this.gestureTransformProgress = snap.transformProgress
    this.gestureHintKey =
      !physicalKick && snap.hintKey === 'hintKick' ? 'hintReady' : snap.hintKey
    if (snap.livePose && !fullBody) snap.livePose.coverage = 'upper'

    this.hero.setLiveBodyPose(snap.livePose, now)
    // 摄像头追踪有效时，持续姿态（垂手 / 战斗准备 / 高位抱架 / 防御 / 下蹲 / 蓄力）由分类器平滑驱动
    if (snap.tracking) {
      this.manualStanceOverride = null
      this.hero.setStance(snap.stance, snap.crouchDepth)
    }

    // 体感动作实验室：完整驱动所有预设姿态与招式匹配演示（不扣血/无怪兽）
    if (this.gameMode === 'mocap-test') {
      if (this.phase !== 'fighting' || this.paused) return
      if (
        Math.abs(snap.lateralVelocity) > 2.3 &&
        this.elapsedTime - this.lastDodgeTriggerAt >= SIDE_DODGE_DURATION
      ) {
        this.lastDodgeTriggerAt = this.elapsedTime
        this.cancelBufferedStrike()
        this.hero.triggerAction(snap.lateralVelocity < 0 ? 'dodge-left' : 'dodge-right', SIDE_DODGE_DURATION)
        this.recordPlayerMove('dodge')
        this.audio.playDodge()
      }
      if (snap.typeTrigger) {
        this.switchHeroForm()
        return
      }
      if (this.dispatchCameraStrike(snap, physicalKick)) return
      if (this.hero.isRecoveringFromCameraStrike()) return
      if (snap.beamTrigger) {
        this.hero.triggerAction('beam', 1.15)
        this.recordPlayerMove('beam')
        this.audio.playBeam(false)
        this.emitHud()
      } else if (snap.discTrigger) {
        this.hero.setDiscCharge(0, snap.discTrigger)
        this.hero.triggerAction('disc', 0.46)
        this.recordPlayerMove('disc')
        this.audio.playDisc()
        this.emitHud()
      } else if (snap.jumpTrigger && !snap.punch) {
        this.hero.triggerAction('jump', 0.56, true)
        this.recordPlayerMove('jump')
        this.audio.playDodge()
        this.emitHud()
      }
      return
    }

    if (this.phase === 'calibrating') return

    // 变身仪式
    if (this.phase === 'transform') {
      if (!this.transformBurstPlayed) {
        this.transformProgress = Math.max(this.transformProgress, snap.transformProgress)
        if (snap.transformTrigger || this.transformProgress >= 0.99) {
          this.completeTransformBurst()
        }
      }
      return
    }

    if (this.phase !== 'fighting' || this.paused) return

    // 主动触发残血终结技：残血就绪窗期间双臂稳展蓄力达标即可切入七彩棱镜必杀演出
    if (this.isFinisherReady() && snap.spreadProgress >= 0.72) {
      this.beginFinisherSpread()
      return
    }

    if (this.battleStage === 'grapple') {
      if (snap.punch || physicalKick) {
        this.boostGrapple(0.09)
      }
      return
    }

    if (this.battleStage === 'finisher-spread') {
      if (snap.spreadProgress >= 0.82) {
        this.finisherSpreadProgress = 1
      }
      return
    }
    if (this.battleStage === 'finisher-beam') {
      if (
        !this.finisherBeamFired &&
        (snap.beamTrigger || snap.beamHolding || snap.beamCharge > 0.16 || snap.punch)
      ) {
        this.fireFinisherSuperBeam()
      }
      return
    }

    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') {
      return
    }

    if (this.beamClashActive) {
      if (snap.punch || physicalKick) {
        this.boostBeamClash(0.14)
      }
      return
    }

    if (!this.canManeuver()) return
    if (
      Math.abs(snap.lateralVelocity) > 2.3 &&
      this.elapsedTime - this.lastDodgeTriggerAt >= SIDE_DODGE_DURATION
    ) {
      this.lastDodgeTriggerAt = this.elapsedTime
      this.cancelBufferedStrike()
      this.hero.triggerAction(snap.lateralVelocity < 0 ? 'dodge-left' : 'dodge-right', SIDE_DODGE_DURATION)
    }

    if (snap.typeTrigger) {
      this.switchHeroForm()
      return
    }
    if (this.dispatchCameraStrike(snap, physicalKick)) return
    if (this.hero.isRecoveringFromCameraStrike()) return
    if (snap.beamTrigger) {
      this.executeBeam()
    } else if (fullBody && snap.jumpTrigger && !snap.punch && !physicalKick) {
      this.hero.triggerAction('jump', 0.56, true)
      this.jumpDodgeGrace = 0.52
      this.recordPlayerMove('jump')
      this.audio.playDodge()
      this.emitHud()
    } else if (snap.discTrigger) {
      this.executeDisc(snap.discTrigger)
    }
  }

  public resetTracking() {
    if (this.bufferedInput?.camera) this.bufferedInput = null
    this.feetTracked = false
    this.gesture.reset()
    this.hero.setLiveBodyPose(null, 0)
    this.gestureTracking = false
    this.gestureCoverage = 'none'
    this.gestureDistanceHint = 'off-center'
    this.gestureActiveCue = 'none'
    this.gestureHintKey = 'hintStandCenter'
    this.gestureLean = 0
    this.gestureGuard = false
    this.gestureCrouching = false
    this.gestureJumping = false
    this.gestureBeamCharge = 0
    this.gestureBeamHolding = false
    this.gestureDiscCharge = 0
    this.gestureDiscSide = null
    this.gestureTypeCharge = 0
    this.gestureSpreading = false
    this.gestureStrugglePower = 0
    this.gestureTransformProgress = 0
    this.jumpDodgeGrace = 0
  }

  public recenter(mirroredCenterX?: number) {
    this.gesture.recenter(mirroredCenterX === undefined ? undefined : 1 - mirroredCenterX)
  }

  private canManeuver() {
    return this.phase === 'fighting' && !this.paused && !this.beamClashActive &&
      (this.battleStage === 'melee' || this.battleStage === 'ranged') &&
      !this.effects.isHeroBeamActive()
  }

  public setManualLean(dir: -1 | 0 | 1, cancelStep = false) {
    if (cancelStep) this.manualDodgeStep = null
    if (dir !== 0 && !this.canManeuver()) return
    if (dir !== 0 && dir !== this.manualLean) {
      this.lastDodgeTriggerAt = this.elapsedTime
      // 点按也完成撤出攻击线的第一步，松开后再回中。
      this.cancelBufferedStrike()
      this.manualDodgeStep = { direction: dir, until: this.elapsedTime + MANUAL_DODGE_STEP_TIME }
      this.hero.triggerAction(dir < 0 ? 'dodge-left' : 'dodge-right', SIDE_DODGE_DURATION)
    }
    this.manualLean = dir
  }

  public setManualGuard(active: boolean) {
    if (active && this.guardBrokenCooldown > 0) return
    if (active && !this.manualGuard) {
      this.cancelBufferedStrike()
      this.guardStartedAt = this.elapsedTime
    }
    this.manualGuard = active
  }

  public triggerManualPunch(side: 'left' | 'right', styleOverride?: PunchStyle) {
    if (this.paused) return
    if (this.phase === 'calibrating' || this.phase === 'transform') {
      this.triggerManualTransform()
      return
    }
    if (this.phase !== 'fighting') return
    if (this.battleStage === 'grapple') {
      this.boostGrapple(0.11)
      return
    }
    if (this.battleStage === 'finisher-spread') {
      this.finisherSpreadProgress = Math.min(1, this.finisherSpreadProgress + 0.55)
      return
    }
    if (this.battleStage === 'finisher-beam') {
      if (!this.finisherBeamFired) this.fireFinisherSuperBeam()
      return
    }
    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') return
    if (this.beamClashActive) {
      this.boostBeamClash(0.13)
      return
    }

    this.dispatchCombatAction({
      kind: 'punch',
      side,
      punchStyle: styleOverride,
      expiresAt: this.elapsedTime + INPUT_BUFFER_WINDOW,
    })
  }

  public triggerManualKick(side: 'left' | 'right' = 'right') {
    if (this.phase !== 'fighting' || this.paused) return
    if (this.battleStage === 'grapple') {
      this.boostGrapple(0.12)
      return
    }
    if (this.battleStage === 'finisher-spread') {
      this.finisherSpreadProgress = Math.min(1, this.finisherSpreadProgress + 0.55)
      return
    }
    if (this.battleStage === 'finisher-beam') {
      if (!this.finisherBeamFired) this.fireFinisherSuperBeam()
      return
    }
    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') return
    if (this.beamClashActive) {
      this.boostBeamClash(0.15)
      return
    }
    this.dispatchCombatAction({
      kind: 'kick',
      side,
      expiresAt: this.elapsedTime + INPUT_BUFFER_WINDOW,
    })
  }

  public triggerManualDisc(side: 'left' | 'right' = 'right') {
    if (this.paused) return
    if (this.phase !== 'fighting') return
    if (this.gameMode === 'mocap-test') {
      this.hero.setDiscCharge(0, side)
      this.hero.triggerAction('disc', 0.46)
      this.recordPlayerMove('disc')
      this.audio.playDisc()
      this.emitHud()
      return
    }
    if (this.combatStyle === 'melee-only') {
      return
    }
    if (this.battleStage === 'grapple') {
      this.boostGrapple(0.11)
      return
    }
    if (this.isFinishing()) return
    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') return
    if (this.beamClashActive) {
      this.boostBeamClash(0.15)
      return
    }
    this.dispatchCombatAction({
      kind: 'disc',
      side,
      expiresAt: this.elapsedTime + INPUT_BUFFER_WINDOW,
    })
  }

  public triggerManualBeam() {
    if (this.paused) return
    if (this.gameMode === 'mocap-test') {
      if (this.phase !== 'fighting') return
      this.hero.triggerAction('beam', 1.15)
      this.recordPlayerMove('beam')
      this.audio.playBeam(false)
      this.emitHud()
      return
    }
    if (this.phase === 'calibrating' || this.phase === 'transform') {
      this.triggerManualTransform()
      return
    }
    if (this.phase !== 'fighting' || this.combatStyle === 'melee-only') return
    if (this.battleStage === 'grapple') {
      this.boostGrapple(0.12)
      return
    }
    if (this.battleStage === 'finisher-spread') {
      this.finisherSpreadProgress = Math.min(1, this.finisherSpreadProgress + 0.58)
      return
    }
    if (this.battleStage === 'finisher-beam') {
      if (!this.finisherBeamFired) this.fireFinisherSuperBeam()
      return
    }
    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') return
    if (this.beamClashActive) {
      this.boostBeamClash(0.16)
      return
    }
    // 残血终结窗就绪时直接按光线键一键进入七彩终结技！
    if (this.isFinisherReady()) {
      this.beginFinisherSpread()
      return
    }
    this.dispatchCombatAction({
      kind: 'beam',
      side: 'right',
      expiresAt: this.elapsedTime + INPUT_BUFFER_WINDOW,
    })
  }

  private dispatchCameraStrike(snap: GestureSnapshot, kick: GestureSnapshot['kick']) {
    if (snap.beamTrigger || snap.discTrigger) return false
    const windowSec = this.combatFeelMode === 'responsive' ? 0.165 : CAMERA_STRIKE_WINDOW
    const expiresAt = this.elapsedTime + windowSec
    if (kick) {
      this.dispatchCombatAction({ kind: 'kick', side: kick, style: snap.kickStyle, camera: true, expiresAt })
    } else if (snap.punch) {
      this.dispatchCombatAction({
        kind: 'punch',
        side: snap.punch,
        camera: true,
        expiresAt,
        punchStyle: snap.punchStyle,
        power: snap.punchPower,
        height: snap.punchHeight,
        aimBias: snap.punchAimBias ?? null,
      })
    } else return false
    return true
  }

  private cancelBufferedStrike() {
    if (this.bufferedInput?.kind === 'punch' || this.bufferedInput?.kind === 'kick') this.bufferedInput = null
  }

  /** 只保留最近一次意图，避免停手后积压的动作继续播放。 */
  private dispatchCombatAction(input: BufferedCombatInput) {
    if (this.tryExecuteInput(input)) {
      this.bufferedInput = null
    } else {
      this.bufferedInput = input
    }
  }

  private flushCombatInput(freeCombat: boolean) {
    const input = this.bufferedInput
    if (!input) return
    if (!freeCombat || this.elapsedTime > input.expiresAt || this.tryExecuteInput(input)) {
      this.bufferedInput = null
    }
  }

  private tryExecuteInput(input: BufferedCombatInput): boolean {
    if (this.effects.isHeroBeamActive()) return false
    const responsiveCameraPunch =
      input.kind === 'punch' && input.camera === true && this.combatFeelMode === 'responsive'
    if (responsiveCameraPunch) {
      if (!this.hero.canInterruptPunch(input.side)) return false
    } else if (input.camera ? this.hero.isRecoveringFromCameraStrike() : this.hero.isStrikeRecovering()) {
      return false
    }
    if (input.kind === 'punch') {
      const camera = input.camera
      const [preset, presetHeight] = MANUAL_PUNCHES[this.manualPunchCycle % MANUAL_PUNCHES.length]!
      const style = input.punchStyle ?? preset
      const height = camera ? input.height : (input.punchStyle
        ? style === 'uppercut' || style === 'chop' ? 'high' : 'mid'
        : presetHeight)
      const power = camera ? input.power : (style === 'uppercut' || style === 'hook' ? 0.92 : 0.72)
      const aimBias = camera ? (input.aimBias ?? null) : null
      if (!camera) this.manualPunchCycle++
      if (this.gameMode === 'mocap-test') {
        const { action } = this.mapPunchToHeroAction(input.side, style, false)
        if (responsiveCameraPunch) {
          this.hero.triggerResponsivePunch(action, height, aimBias)
        } else {
          this.hero.triggerBattlePunch(action, !!camera, height)
        }
        this.recordPlayerMove(style)
        this.queueSwing(action, !!camera, () => this.audio.playSwing(input.side, false))
        this.emitHud()
      } else if (aimBias) {
        this.executePunch(input.side, style, power, height, !!camera, aimBias)
      } else {
        this.executePunch(input.side, style, power, height, !!camera)
      }
      return true
    }
    if (input.kind === 'kick') {
      const style = input.camera ? input.style : MANUAL_KICKS[this.manualKickCycle++ % MANUAL_KICKS.length]!
      this.executeKick(input.side, style, input.camera)
      return true
    }
    if (input.kind === 'disc') {
      if (this.discCooldown > 0) return false
      this.executeDisc(input.side)
      return true
    }
    if (input.kind === 'beam') {
      if (this.beamCooldown > 0) return false
      this.executeBeam()
      return true
    }
    return false
  }

  /** 挥拳/飞踢/光轮正面弹反击碎逼近的怪兽火球或加恩Q反吐紫弹 */
  private deflectNearbyFireballs(reachZ = 6.5): boolean {
    let deflected = false
    const kaijuCenter = this.kaiju.getTargetCenter()
    for (let i = this.effects.projectiles.length - 1; i >= 0; i--) {
      const proj = this.effects.projectiles[i]!
      if (proj.fromHero || proj.hitTriggered || proj.kind !== 'kaiju-fireball') continue
      const dz = this.hero.baseZ - proj.pos.z
      const dx = Math.abs(this.hero.currentX - proj.pos.x)
      const dy = Math.abs(this.hero.root.position.y + 8.3 - proj.pos.y)
      if (dz >= -1.2 && dz <= reachZ && dx <= 4.8 && dy <= 4.3) {
        const hitPos = proj.pos.clone()
        this.effects.removeProjectileAt(i)
        this.effects.spawnBurst(hitPos, 0xfacc15, 24, 28, 1.3)
        this.effects.spawnImpactRing(hitPos, 0xfef08a, 6.8)
        this.effects.spawnHitFlash(hitPos, 0xffffff, 1.4)
        this.effects.spawnPalmBolt(
          hitPos,
          kaijuCenter,
          Math.round(52 * this.totalDamageMul),
          'right',
        )
        this.audio.playDeflect()
        this.gainEnergy(20)
        this.score += 360
        this.addHitStop(0.06)
        this.spawnFloatingAtWorld(
          hitPos.clone().add(new THREE.Vector3(0, 2.2, 0)),
          'DEFLECT!',
          '#fde047',
          1.28,
          'guard',
        )
        deflected = true
      }
    }
    return deflected
  }

  private mapPunchToHeroAction(
    side: 'left' | 'right',
    style: PunchStyle,
    isFinisher: boolean,
  ): { action: TimedStrike; slashColor: number; slashEuler: [number, number, number]; impact: Impact } {
    if (style === 'uppercut') {
      return {
        action: side === 'left' ? 'uppercut-left' : 'uppercut-right',
        slashColor: 0xfacc15,
        slashEuler: [0.65, side === 'left' ? 0.35 : -0.35, side === 'left' ? 0.95 : -0.95],
        impact: 'heavy',
      }
    }
    if (style === 'hook') {
      return {
        action: side === 'left' ? 'hook-left' : 'hook-right',
        slashColor: 0xff5a2c,
        slashEuler: [0.18, side === 'left' ? 0.25 : -0.25, side === 'left' ? -0.4 : 2.6],
        impact: isFinisher ? 'heavy' : 'light',
      }
    }
    if (style === 'chop') {
      return {
        action: side === 'left' ? 'chop-left' : 'chop-right',
        slashColor: 0x38e8ff,
        slashEuler: [-0.35, 0.15, side === 'left' ? -1.1 : 1.1],
        impact: isFinisher ? 'heavy' : 'light',
      }
    }
    if (style === 'palm') {
      return {
        action: side === 'left' ? 'palm-left' : 'palm-right',
        slashColor: this.heroProfile.beamColor,
        slashEuler: [0.12, 0, 0],
        impact: 'light',
      }
    }
    return {
      action: side === 'left'
        ? isFinisher ? 'punch-heavy-left' : 'punch-left'
        : isFinisher ? 'punch-heavy' : 'punch-right',
      slashColor: isFinisher ? 0xfacc15 : this.heroProfile.burstColor,
      slashEuler: [0.22, 0.15, side === 'left' ? -0.5 : 2.5],
      impact: isFinisher ? 'heavy' : 'light',
    }
  }

  private executePunch(
    side: 'left' | 'right',
    style: PunchStyle = 'jab',
    power = 0.78,
    height: StrikeHeight = 'mid',
    instant = false,
    aimBias: PunchAimBias | null = null,
  ) {
    const responsiveCamera = instant && this.combatFeelMode === 'responsive'
    const strikeBusy = responsiveCamera
      ? !this.hero.canInterruptPunch(side)
      : this.hero.isStrikeRecovering()
    if (this.effects.isHeroBeamActive() || strikeBusy) return

    // 远程或明确推掌距离过远时：发射高速掌心奥特光弹
    const distZ = this.hero.root.position.z - this.kaiju.getFrontSurfaceZ()
    if (this.battleStage === 'ranged' || (style === 'palm' && distZ > 9.0)) {
      const action = side === 'left' ? 'palm-left' : 'palm-right'
      if (responsiveCamera) {
        this.hero.triggerResponsivePunch(action, height, aimBias)
      } else {
        this.hero.triggerBattlePunch(action, instant, height)
      }
      this.pendingSwing = null
      if (this.deflectNearbyFireballs(6.8)) {
        this.emitHud()
        return
      }
      const damage = Math.round((28 + power * 10) * this.totalDamageMul)
      this.queueSwing(action, instant, () => {
        const origin = this.hero.getFistOrigin(side)
        this.effects.spawnPalmBolt(origin, this.kaiju.getTargetCenter(height), damage, side)
        this.effects.spawnBurst(origin, this.heroProfile.beamColor, 8, 15, 0.7)
        this.audio.playPalmShot()
      }, true)
      this.emitHud()
      return
    }

    const punchLink = this.punchChain.begin(side, this.elapsedTime)
    const isFinisher = punchLink === 3 || style === 'uppercut'

    const mapped = this.mapPunchToHeroAction(side, style, isFinisher)
    this.pendingMeleeStrike = null
    if (responsiveCamera) {
      this.hero.triggerResponsivePunch(mapped.action, height, aimBias, punchLink === 2)
    } else {
      this.hero.triggerBattlePunch(mapped.action, instant, height, punchLink === 2)
    }
    this.recordPlayerMove(style)
    this.queueSwing(mapped.action, instant, () => {
      this.effects.spawnMeleeSlash(
        this.hero.getKnucklePosition(side),
        mapped.slashColor,
        mapped.slashEuler,
        isFinisher ? 1.15 : style === 'jab' ? 0.54 : 0.82,
        side === 'left' ? -1 : 1,
        isFinisher ? 0.22 : 0.13,
      )
      this.audio.playSwing(side, false)
    })

    if (this.deflectNearbyFireballs(style === 'palm' ? 7.8 : 6.5) && !isFinisher) {
      this.emitHud()
      return
    }

    const baseDmg =
      style === 'uppercut'
        ? 46
        : style === 'hook' || style === 'chop'
          ? 36
          : isFinisher
            ? 44
            : 26
    const finalDmg = Math.round(baseDmg * (0.8 + power * 0.35) * this.totalDamageMul)
    this.pendingMeleeStrike = {
      punchLink,
      damage: finalDmg,
      impact: mapped.impact,
      style,
      color: isFinisher ? '#fef08a' : style === 'chop' ? '#67e8f9' : '#fde047',
      isCritical: isFinisher || this.counterBonusTimer > 0,
      isFinisher,
      isKick: false,
      strength: isFinisher ? 1 : 0.42 + power * 0.36,
      action: mapped.action,
      previousPoint: this.kaiju.root.worldToLocal(this.hero.getKnucklePosition(side)),
      previousProgress: 0,
    }
    this.emitHud()
  }

  private executeKick(side: 'left' | 'right', style: KickStyle, instant = false) {
    if (this.effects.isHeroBeamActive() || this.hero.isStrikeRecovering()) return
    this.punchChain.reset()
    const action: TimedStrike = `${style === 'frontKick' ? 'kick' : style}-${side}`
    this.hero.triggerBattleKick(action, instant)
    this.recordPlayerMove(style)
    if (this.gameMode === 'mocap-test') {
      this.queueSwing(action, instant, () => this.audio.playSwing(side, true))
      this.emitHud()
      return
    }
    this.deflectNearbyFireballs(6.6)

    const ranged = this.battleStage === 'ranged'
    const waveDamage = Math.round(48 * this.totalDamageMul)
    this.queueSwing(action, instant, () => {
      const origin = this.hero.getLegStrikeOrigin(side)
      const sweep = style === 'roundhouse'
      this.effects.spawnMeleeSlash(origin, 0xf97316, sweep ? [1.45, 0, 0] : [0, 1.57, 0],
        style === 'knee' ? 0.72 : 1.35, sweep && side === 'left' ? 1.6 : -1.6)
      this.audio.playSwing(side, true)
      if (ranged) this.effects.spawnKickWave(origin, this.kaiju.getTargetCenter('mid'), waveDamage)
    }, ranged)
    if (!ranged) {
      this.pendingMeleeStrike = {
        damage: Math.round(52 * this.totalDamageMul),
        impact: 'heavy',
        style,
        color: '#fb923c',
        isCritical: true,
        isFinisher: true,
        isKick: true,
        strength: 1,
        action,
        previousPoint: this.kaiju.root.worldToLocal(this.hero.getLegStrikeOrigin(side)),
        previousProgress: 0,
      }
    }
  }

  private executeDisc(side: 'left' | 'right') {
    if (this.combatStyle === 'melee-only' || this.gameMode === 'mocap-test') return
    if (this.effects.isHeroBeamActive() || this.discCooldown > 0) return
    const cdMul = this.activeForm?.discCooldownMul ?? 1
    this.discCooldown = DISC_MAX_COOLDOWN * cdMul
    this.hero.setDiscCharge(0, side)
    this.hero.triggerAction('disc', 0.46)
    this.recordPlayerMove('disc')
    this.deflectNearbyFireballs(6.8)

    const origin = this.hero.getDiscOrigin(side)
    const target = this.kaiju.getTargetCenter('mid')
    this.effects.spawnUltraDisc(origin, target, Math.round(74 * this.totalDamageMul))
    this.audio.playDisc()
    this.showBanner(`bannerDisc${this.heroProfile.bannerKey}`, 1.0)
    this.emitHud()
  }

  private canStartBeam(): boolean {
    return !this.effects.isHeroBeamActive() && this.beamCooldown <= 0
  }

  private executeBeam() {
    if (this.combatStyle === 'melee-only' || this.gameMode === 'mocap-test') return
    if (!this.canStartBeam()) return
    if (this.energy < 35 && this.gameMode !== 'practice') {
      this.spawnFloatingAtWorld(
        this.hero.root.position.clone().add(new THREE.Vector3(0, 14, 0)),
        'ENERGY LOW!',
        '#facc15',
        0.95,
      )
      return
    }
    const isSuper = this.energy >= 100
    if (this.gameMode !== 'practice') {
      this.energy = Math.max(0, this.energy - (isSuper ? 100 : 35))
    }
    this.beamCooldown = BEAM_MAX_COOLDOWN

    const fight = this.kaiju.encounter
    const spec = MONSTER_WAVES[this.waveIndex]!
    if (
      fight.attack === 'dark-beam' &&
      ((fight.state === 'windup' && fight.time >= 0.2) || fight.state === 'attack')
    ) {
      this.startBeamClash(isSuper, spec.accentColor)
      return
    }

    const dur = isSuper ? 1.8 : 1.25
    this.beamCameraSide = this.hero.currentX > 0 ? -1 : 1
    this.hero.triggerAction('beam', dur)
    this.recordPlayerMove('beam')
    this.audio.playHeroBeamPrime(isSuper)
    this.effects.startHeroBeam(isSuper, dur, {
      windup: HERO_BEAM_WINDUP,
      onLaunch: () => this.startHeroBeamAudio(isSuper, dur - HERO_BEAM_WINDUP),
      onContact: () => {
        this.beamDamageTicksRemaining = isSuper ? 5 : 4
        this.beamDamagePerTick = Math.round((isSuper ? 38 : 26) * this.totalDamageMul)
        this.audio.playHeroBeamContact(isSuper)
        this.tickHeroBeamDamage()
      },
    })
    this.showBanner(
      isSuper
        ? `bannerSuperBeam${this.heroProfile.bannerKey}`
        : `bannerBeam${this.heroProfile.bannerKey}`,
      dur,
    )
    this.emitHud()
  }

  private startHeroBeamAudio(supercharged: boolean, duration: number) {
    this.audibleHeroBeam = { supercharged, duration, elapsed: 0, playing: false }
    this.syncHeroBeamAudio()
  }

  private readonly syncHeroBeamAudio = () => {
    const beam = this.audibleHeroBeam
    if (!beam) return
    if (!this.effects.isHeroBeamActive()) {
      this.audio.stopHeroBeam()
      this.audibleHeroBeam = null
      return
    }
    if (this.paused || this.audio.muted || document.hidden) {
      if (beam.playing) this.audio.stopHeroBeam()
      beam.playing = false
    } else if (!beam.playing && beam.duration - beam.elapsed > 0.025) {
      beam.playing = true
      this.audio.startHeroBeam(beam.supercharged, beam.duration - beam.elapsed, beam.elapsed)
    }
  }

  private stopHeroBeamCast() {
    this.effects.stopHeroBeam()
    this.audio.stopHeroBeam()
    this.audibleHeroBeam = null
    this.beamDamageTicksRemaining = 0
  }

  private clearBattleEffects() {
    this.stopHeroBeamCast()
    this.effects.clearAllDynamic()
  }

  private tickHeroBeamDamage() {
    this.beamTickTimer = 0.24
    this.beamDamageTicksRemaining -= 1
    this.applyDamageToMonster(this.beamDamagePerTick, '#38e8ff', true, 'beam')
  }

  // ---- 条件自然触发特摄名场面（角力过肩摔 / 主动必杀终结 / 双光线对波） ----

  private beginGrappleStage() {
    this.bufferedInput = null
    this.grappleTriggeredThisWave = true
    this.battleStage = 'grapple'
    this.stageTimer = 0
    this.grappleProgress = 0.46
    this.grappleTimeLeft = 6.2
    this.pendingMeleeStrike = null
    this.clearBattleEffects()

    const heroGrappleZ = 7.0
    const kaijuGrappleZ = heroGrappleZ - (this.kaiju.frontExtentZ + 4.4)
    const midZ = (heroGrappleZ + kaijuGrappleZ) * 0.5 + 1.2
    this.hero.currentX = 0
    this.hero.setLeanRange(0)
    this.hero.setLean(0)
    this.hero.setStageBaseZ(heroGrappleZ, true)
    this.hero.triggerAction('grapple', 9.0)
    this.kaiju.encounter.directorLocked = true
    this.kaiju.encounter.enter('grapple')
    this.kaiju.snapToPosition(0, kaijuGrappleZ)

    const portrait = THREE.MathUtils.clamp((0.92 - this.viewportAspect) / 0.46, 0, 1)
    this.cameraAnchor.set(
      THREE.MathUtils.lerp(23.0, 21.4, portrait),
      9.6 + portrait * 2.4,
      midZ + portrait * 9.5,
    )
    this.lookAnchor.set(0, 8.5 - portrait * 0.7, midZ)
    this.audio.playRoar()
    this.showBanner('bannerStageGrapple', 1.5)
    this.emitHud()
  }

  private boostGrapple(delta: number) {
    if (this.battleStage !== 'grapple') return
    this.grappleProgress = Math.min(1, this.grappleProgress + delta)
    const clashZ = this.hero.root.position.z - 2.6
    const clashPos = new THREE.Vector3(0, 9.4, clashZ)
    this.effects.spawnBurst(clashPos, 0x38e8ff, 8, 20, 0.9)
    if (this.grappleSfxCooldown <= 0) {
      this.audio.playGrapplePush()
      this.grappleSfxCooldown = 0.18
    }
    this.emitHud()
  }

  private finishGrapple(won: boolean) {
    this.battleStage = 'grapple-finish'
    this.stageTimer = 0
    const clashPos = new THREE.Vector3(0, 9.2, this.hero.root.position.z - 2.6)
    if (won) {
      this.hero.triggerAction('grapple-throw', 0.85)
      this.kaiju.encounter.enter('thrown')
      this.kaiju.setStageAnchor(-13.0, 8.2, 0)
      this.effects.spawnBurst(clashPos, 0xfacc15, 36, 32, 1.45)
      this.effects.spawnDebris(clashPos, 14, 20)
      this.effects.spawnEnergyShockSphere(clashPos, 0x38e8ff, 8.2)
      this.effects.spawnImpactRing(clashPos, 0xfef08a, 11)
      this.effects.flashDynamicLight(clashPos, 0xfacc15, 42, 0.4)
      this.audio.playHeavyImpact()
      this.audio.playExplosion()
      this.addHitStop(0.095)
      this.gainEnergy(38)
      this.score += 1100
      this.combo += 5
      this.maxCombo = Math.max(this.maxCombo, this.combo)
      this.comboResetTimer = 4.2

      const throwDmg = Math.round(185 * this.totalDamageMul)
      this.monsterHp = Math.max(1, this.monsterHp - throwDmg)
      this.spawnFloatingAtWorld(
        this.kaiju.getTargetCenter(),
        `-${throwDmg}!`,
        '#fef08a',
        1.48,
        'crit',
      )
      this.showBanner('bannerGrappleWin', 1.4)
    } else {
      this.hero.triggerAction('hit-heavy', 0.5)
      this.hero.triggerHurtFlash(0.85)
      this.kaiju.encounter.enter('recovering')
      this.kaiju.setStageAnchor(this.kaiju.getMeleeStageZ(7.6), 7.6)
      this.hero.setStageBaseZ(7.6, false)
      this.hero.setLeanRange(5.8)
      this.heroHp = Math.max(12, this.heroHp - 12)
      this.totalHeroDamageTaken += 12
      this.audio.playHeroHurt()
    }
    this.emitHud()
  }

  private isFinishing(): boolean {
    return this.battleStage === 'finisher-spread' || this.battleStage === 'finisher-beam'
  }

  private beginFinisherSpread() {
    this.battleStage = 'finisher-spread'
    this.stageTimer = 0
    this.finisherSpreadProgress = 0
    this.finisherBeamFired = false
    this.pendingMeleeStrike = null
    this.pendingSwing = null
    this.bufferedInput = null
    this.clearBattleEffects()
    this.hero.currentX = 0
    this.hero.setLeanRange(0)
    this.hero.setLean(0)
    this.hero.setStageBaseZ(12.0, true)
    this.hero.triggerAction('beam-spread', 12)
    this.kaiju.encounter.directorLocked = true
    this.kaiju.encounter.enter('stunned')

    const portrait = THREE.MathUtils.clamp((0.92 - this.viewportAspect) / 0.46, 0, 1)
    // Keep the reaction large enough to read in portrait instead of sending
    // the monster to the distant end of the street before the finisher.
    this.kaiju.snapToPosition(0, -16.5)
    this.cameraAnchor.set(0, THREE.MathUtils.lerp(10.15, 9.6, portrait), 0.6 - portrait * 12.2)
    this.lookAnchor.set(0, THREE.MathUtils.lerp(9.85, 8.8, portrait), 12.0)
    this.audio.playRainbowCharge()
    this.showBanner('bannerFinisherCharge', 1.6)
    this.emitHud()
  }

  private enterFinisherBeamStage() {
    const photonEdge = this.heroProfile.id === 'gaia'
    this.battleStage = 'finisher-beam'
    this.stageTimer = 0
    this.finisherBeamFired = false
    this.finisherBeamWaitTimer = 0
    this.finisherContactHp = null
    this.finisherContactAge = 0
    this.beamCameraSide = 1
    this.effects.updateRainbowGather(false, new THREE.Vector3(), 0, this.elapsedTime)
    const burstPos = this.hero.root.position.clone().add(new THREE.Vector3(0, 9.6, 0))
    this.effects.spawnBurst(burstPos, 0xfacc15, 32, 28, 1.35)
    this.effects.spawnImpactRing(burstPos, 0x38e8ff, 10)
    this.effects.flashDynamicLight(burstPos, 0x38e8ff, 38, 0.4)
    this.audio.playTransform('type')
    if (photonEdge) this.hero.triggerAction('photon-edge', PHOTON_EDGE_WINDUP + 2.4)
    this.showBanner(photonEdge ? 'bannerBeamGaia' : 'bannerFinisherFire', 1.8)
    this.emitHud()
  }

  private fireFinisherSuperBeam() {
    if (this.finisherBeamFired) return
    const photonEdge = this.hero.getAction() === 'photon-edge'
    if (photonEdge && this.hero.getActionTime() < PHOTON_EDGE_WINDUP) return
    this.finisherBeamFired = true
    this.stageTimer = 0
    this.energy = 0
    if (!photonEdge) this.hero.triggerAction('beam', 2.4)
    const duration = 2.3
    const windup = photonEdge ? 0 : HERO_BEAM_WINDUP
    if (!photonEdge) this.audio.playHeroBeamPrime(true)
    this.effects.startHeroBeam(!photonEdge, duration, {
      windup,
      onLaunch: () => this.startHeroBeamAudio(true, duration - windup),
      onContact: () => {
        this.kaiju.encounter.enter('finisher-hit')
        this.finisherContactHp = this.monsterHp
        this.finisherContactAge = 0
        this.audio.playHeroBeamContact(true)
      },
    })
    this.showBanner(photonEdge ? 'bannerBeamGaia' : `bannerSuperBeam${this.heroProfile.bannerKey}`, 2.2)
    this.emitHud()
  }

  private startBeamClash(isSuper: boolean, kaijuColor: number) {
    this.beamClashActive = true
    this.beamClashTimer = 1.65
    this.beamClashProgress = isSuper ? 0.64 : 0.52
    this.beamDamageTicksRemaining = 0

    this.kaiju.encounter.enter('attack')
    this.hero.triggerAction('beam', 1.8)
    this.audio.playHeroBeamPrime(isSuper)
    this.effects.startHeroBeam(isSuper, 1.8, {
      windup: HERO_BEAM_WINDUP,
      onLaunch: () => {
        this.startHeroBeamAudio(isSuper, 1.8 - HERO_BEAM_WINDUP)
        this.audio.playBeamClash()
      },
    })
    this.effects.startKaijuBeam(kaijuColor, 1.8)
    this.effects.setBeamClash(true, this.beamClashProgress)
    this.showBanner('bannerBeamClash', 1.65)
    this.emitHud()
  }

  private boostBeamClash(delta: number) {
    if (!this.beamClashActive) return
    this.beamClashProgress = Math.min(1, this.beamClashProgress + delta)
    this.audio.playPunch(false)
    this.emitHud()
  }

  private finishBeamClash(won: boolean) {
    this.beamClashActive = false
    this.beamClashTimer = 0
    this.effects.setBeamClash(false, 0.5)
    this.stopHeroBeamCast()
    this.effects.stopKaijuBeam()

    if (won) {
      const center = this.kaiju.getTargetCenter()
      this.effects.spawnBurst(center, 0xfef08a, 38, 34, 1.6)
      this.effects.spawnDebris(center, 16, 22)
      this.effects.spawnEnergyShockSphere(center, 0x38e8ff, 7.6)
      this.effects.spawnImpactRing(center, 0xfacc15, 12.5)
      this.effects.spawnHitFlash(center, 0xffffff, 2.2)
      this.effects.flashDynamicLight(center, 0xfef08a, 46, 0.45)
      this.arena.groundImpact(this.kaiju.currentX, this.kaiju.currentZ, this.elapsedTime, 9.5)
      this.audio.playHeavyImpact()
      this.audio.playExplosion()
      this.kaiju.encounter.enter('stunned')
      this.gainEnergy(28)
      this.score += 750
      this.showBanner('bannerClashWin', 1.25)
      this.applyDamageToMonster(
        Math.round(165 * this.totalDamageMul),
        '#fef08a',
        true,
        'heavy',
      )
    } else {
      const spec = MONSTER_WAVES[this.waveIndex]!
      this.kaiju.encounter.enter('recovering')
      this.applyAttackOnHero(Math.round(spec.attackDamage * 0.65), 'dark-beam', this.hero.currentX)
    }
    this.emitHud()
  }

  private showBanner(key: string, duration: number) {
    this.skillBannerKey = key
    this.skillBannerTimer = duration
  }

  private addHitStop(seconds: number, side?: 'left' | 'right') {
    this.impacts.hit(seconds, side)
  }

  private triggerPerfectDodge(label = 'PERFECT DODGE!') {
    this.perfectDodges++
    this.recordPlayerMove('dodge')
    this.bulletTimeLeft = 0.26
    this.counterBonusTimer = 2.6
    this.gainEnergy(22)
    this.score += 380
    this.audio.playBulletTime()
    this.effects.spawnImpactRing(
      new THREE.Vector3(this.hero.currentX, 7.5, this.hero.root.position.z),
      0x4ade80,
      7.4,
    )
    this.spawnFloatingAtWorld(
      new THREE.Vector3(this.hero.currentX, 14.2, this.hero.root.position.z),
      label,
      '#4ade80',
      1.3,
      'dodge',
    )
    this.showBanner('bannerPerfectDodge', 1.0)
    this.emitHud()
  }

  private applyDamageToMonster(
    amount: number,
    color: string,
    isCritical = false,
    impact: Impact = 'light',
    contact?: {
      energy: number
      side?: 'left' | 'right'
      height?: StrikeHeight
      point?: THREE.Vector3
      strike?: PendingMeleeStrike
    },
  ) {
    if (this.phase !== 'fighting' || this.monsterHp <= 0) return

    const spec = MONSTER_WAVES[this.waveIndex]!
    const melee = contact?.strike
    const punchSide = contact?.side
    const hitHeight = contact?.height ?? 'mid'
    const hardImpact = impact === 'heavy' || impact === 'disc'
    const punish = !!melee && this.kaiju.encounter.state === 'recovering'
    const res = this.kaiju.encounter.receiveHit(amount, impact, spec, melee?.style)

    // 杰顿波状护盾吸收光线/光弹后立即反吐火球！
    if (res.reflectedByShield) {
      // A sustained beam is one attack, not four separate fireballs for the shield.
      if (impact === 'beam') {
        this.beamDamageTicksRemaining = 0
        this.stopHeroBeamCast()
      }
      const emitPos = this.kaiju.getAttackEmitOrigin()
      this.effects.spawnBurst(emitPos, 0x38bdf8, 22, 24, 1.2)
      this.effects.spawnImpactRing(emitPos, 0x38bdf8, 7.5)
      this.audio.playDeflect()
      this.spawnFloatingAtWorld(emitPos, 'ABSORBED!', '#38bdf8', 1.22, 'guard')
      this.effects.spawnKaijuFireball(
        emitPos,
        new THREE.Vector3(this.hero.currentX, 8.8, this.hero.baseZ),
        0xff9f1c,
        spec.attackDamage,
        24,
      )
      this.emitHud()
      return
    }

    // 加恩Q 吸能紫瞳吸收光弹
    if (res.absorbed) {
      const emitPos = this.kaiju.getAttackEmitOrigin()
      this.effects.spawnImpactRing(emitPos, 0xc084fc, 6.2)
      this.audio.playDeflect()
      this.spawnFloatingAtWorld(emitPos, 'ABSORB +1', '#c084fc', 1.15, 'guard')
      this.emitHud()
      return
    }

    if (res.damage <= 0) return

    // 试招靶场不杀死怪兽，血量低于 120 自动回满便于持续练招
    if (this.gameMode === 'practice') {
      this.monsterHp = Math.max(120, this.monsterHp - res.damage)
      if (this.monsterHp <= 130) this.monsterHp = this.monsterMaxHp
    } else {
      this.monsterHp = Math.max(0, this.monsterHp - res.damage)
    }

    const hitPos = contact?.point ?? (impact === 'beam'
      ? this.kaiju.getBeamImpactPoint(this.tmpBeamImpact)
      : this.kaiju.getTargetCenter(hitHeight))
    if (!contact?.point && punchSide) hitPos.x += punchSide === 'left' ? -1.4 : 1.4

    if (res.defendedBy) {
      // Chip damage is real, but neither a shield nor an illusion is a body hit.
      const guard = res.defendedBy === 'guard'
      const tint = guard ? 0x93c5fd : 0xc084fc
      if (guard) {
        this.audio.playGuardBlock()
        this.kaiju.receiveGuardContact(punchSide)
      } else this.audio.playDeflect()
      this.effects.spawnBurst(hitPos, tint, 6, 12, 0.6)
      this.spawnFloatingAtWorld(hitPos, `${guard ? 'GUARD' : 'DECOY'} -${res.damage}`,
        guard ? '#93c5fd' : '#c084fc', 1, 'guard')
      if (this.monsterHp <= 0) this.onMonsterDefeated(false)
      this.emitHud()
      return
    }

    this.combo += 1
    this.maxCombo = Math.max(this.maxCombo, this.combo)
    this.comboResetTimer = 3.8
    this.score += res.damage * (10 + Math.min(25, this.combo))

    if (contact) {
      this.gainEnergy(contact.energy)
      this.audio.playImpact(spec.armorMaterial, hardImpact || res.guardBroken, this.combo,
        punchSide === 'left' ? -0.35 : punchSide === 'right' ? 0.35 : 0)
    }
    if (melee) {
      this.hero.confirmStrikeContact(melee.isFinisher || melee.impact === 'heavy')
      if (melee.punchLink && punchSide) {
        this.punchChain.confirm(melee.punchLink, punchSide, this.elapsedTime, melee.isFinisher)
        if (melee.punchLink === 3) this.showBanner('bannerTriple', 0.9)
      }
    }

    const strength = res.guardBroken || isCritical ? 1
      : melee ? melee.strength : hardImpact ? 0.88 : impact === 'bolt' ? 0.42 : 0.62
    if (impact === 'beam' && !res.guardBroken) this.kaiju.receiveBeamPulse()
    else this.kaiju.triggerHitReaction(strength, punchSide, hitHeight, melee?.style)

    const sparkHex =
      spec.armorMaterial === 'metal'
        ? 0xfef08a
        : spec.armorMaterial === 'eldritch'
          ? 0xd946ef
          : isCritical
            ? 0xfacc15
            : this.heroProfile.beamColor

    if (impact !== 'beam') {
      this.effects.spawnBurst(
        hitPos,
        sparkHex,
        isCritical || res.guardBroken ? 22 : hardImpact ? 15 : 8,
        hardImpact ? 28 : 18,
        hardImpact ? 1.04 : 0.72,
      )
    }

    if (res.counterInterrupted) {
      this.gainEnergy(22)
      this.counterBonusTimer = Math.max(this.counterBonusTimer, 2.2)
      this.audio.playParry()
      this.showBanner('bannerInterrupt', 1.25)
      this.effects.spawnImpactRing(hitPos, 0xfacc15, melee ? 3.6 : 10.5)
    } else if (res.illusionBroken) {
      this.showBanner('bannerIllusionBreak', 1.2)
      this.effects.spawnImpactRing(hitPos, 0x38bdf8, 11)
    } else if (res.guardBroken) {
      this.showBanner('bannerGuardBreak', 1.15)
    }

    if (hardImpact || res.guardBroken) {
      this.addHitStop(res.guardBroken || melee?.isFinisher ? 0.068 : 0.046, punchSide)
      // Stone and dust come off the stage, not out of the monster's chest.
      // An interrupt already has its own colored read, so don't stack more rings on it.
      if (melee?.isKick || res.guardBroken || melee?.isFinisher) {
        this.arena.groundImpact(this.kaiju.currentX, this.kaiju.currentZ, this.elapsedTime, 4.2)
      }
      if (!res.counterInterrupted && !res.illusionBroken) {
        this.effects.spawnImpactRing(hitPos, sparkHex, melee ? 2.4 : 5.2)
      }
    } else if (impact === 'light') {
      this.addHitStop(melee ? strength * 0.036 : 0.014, punchSide)
    }

    this.spawnFloatingAtWorld(
      hitPos.clone().add(new THREE.Vector3(0, 1.8, 0)),
      `${res.counterInterrupted ? 'COUNTER ' : res.guardBroken ? 'BREAK ' : punish ? 'PUNISH ' : ''}-${res.damage}${isCritical || res.counterInterrupted ? '!' : ''}`,
      res.counterInterrupted ? '#fde047' : res.guardBroken ? '#fb923c' : color,
      isCritical || res.guardBroken || res.counterInterrupted ? 1.4 : 1.06,
      isCritical || res.guardBroken || res.counterInterrupted ? 'crit' : 'normal',
    )

    if (this.monsterHp <= 0) {
      this.onMonsterDefeated(false)
    }
    this.emitHud()
  }

  private onMonsterDefeated(byFinisher: boolean) {
    if (byFinisher) this.finisherKillCount++
    this.defeatedCount += 1
    this.score += (byFinisher ? 2600 : 1800) + this.waveIndex * 700
    this.beamDamageTicksRemaining = 0
    this.beamClashActive = false
    this.pendingMeleeStrike = null
    this.effects.setBeamClash(false, 0.5)
    this.stopHeroBeamCast()
    this.kaiju.encounter.directorLocked = false
    this.kaiju.encounter.enter('dying')
    this.audio.playExplosion()
    this.addHitStop(0.14)

    const center = this.kaiju.getTargetCenter()
    this.arena.groundImpact(this.kaiju.currentX, this.kaiju.currentZ, this.elapsedTime, 12.5)
    this.effects.spawnDebris(center, 22, 26)
    this.effects.spawnEnergyShockSphere(center, 0xff5a2c, 11.5)
    this.effects.spawnImpactRing(center, 0xffd28a, 15)
    this.effects.spawnBurst(center, 0xff6b2b, 48, 38, 1.8)
    this.effects.spawnBurst(center.clone().add(new THREE.Vector3(0, 3, 1)), 0xfacc15, 34, 30, 1.5)
    this.effects.spawnHitFlash(center, 0xffffff, 2.8)
    this.effects.flashDynamicLight(center, 0xff7b29, 64, 0.55)

    this.phase = 'wave-clear'
    this.battleStage = 'melee'
    this.waveTransitionTimer = 0
    this.audio.setDangerAlarm(false)
    this.audio.setChargeHum(0)
    this.emitHud()
  }

  private stepWaveClear(dt: number) {
    // 倒地事件开始计时，保证击破展示完整播放后才切换场景。
    if (this.waveTransitionTimer <= 0) return
    this.waveTransitionTimer -= dt
    if (this.waveTransitionTimer > 0) return


    if (this.waveIndex + 1 < MONSTER_WAVES.length) {
      this.heroHp = Math.min(this.heroMaxHp, this.heroHp + 45)
      void this.loadWave(this.waveIndex + 1)
      return
    }

    this.phase = 'victory'
    this.audio.setAmbience(this.arena.getTheme(), false)
    this.kaiju.root.visible = false
    this.arena.setCosmicMode(true)
    this.hero.triggerAction('victory', 10)
    this.audio.playVictory()
    this.showBanner('bannerVictory', 3.5)
    this.emitHud()
  }

  private applyAttackOnHero(damage: number, attack: MonsterAttackKind, attackX: number) {
    if (this.phase !== 'fighting') return
    if (
      this.battleStage === 'transition-ranged' ||
      this.battleStage === 'grapple-finish' ||
      this.battleStage === 'finisher-spread' ||
      this.battleStage === 'finisher-beam'
    ) {
      return
    }

    if (this.effects.isHeroBeamActive()) {
      if (attack === 'dark-beam' && !this.beamClashActive) {
        const spec = MONSTER_WAVES[this.waveIndex]!
        this.startBeamClash(false, spec.accentColor)
        return
      }
      this.effects.spawnBurst(
        new THREE.Vector3(this.hero.currentX, 9.5, this.hero.baseZ - 2.2),
        0x7dd3fc,
        14,
        18,
      )
      return
    }

    const isCrouching = this.manualCrouch || this.gestureCrouching
    const isJumping =
      this.manualJumpTimer > 0 ||
      this.gestureJumping ||
      this.jumpDodgeGrace > 0

    // 1. 真实空间立体闪避判定：高位横扫靠深蹲潜闪、低位横扫靠起跳跃过、火球靠跨步侧移！
    if (attack === 'melee-high' && isCrouching) {
      this.hero.triggerAction('crouch-dodge', 0.45)
      this.triggerPerfectDodge('DUCK DODGE!')
      return
    }
    if (attack === 'melee-low' && isJumping) {
      this.triggerPerfectDodge('JUMP DODGE!')
      return
    }
    // 2. 机械哥莫拉/巨兽重装冲锋（charge）：正面迎击或抬盾自然切入高燃角力过肩摔！
    const isGuarding = this.isHeroGuarding()
    if (
      attack === 'charge' &&
      !this.grappleTriggeredThisWave &&
      this.gameMode === 'story' &&
      (isGuarding || this.pendingMeleeStrike !== null)
    ) {
      this.beginGrappleStage()
      return
    }

    // 3. 能量护盾防御 & 精准弹反（Parry）
    if (isGuarding && this.guardBrokenCooldown <= 0) {
      const isJustGuard = this.elapsedTime - this.guardStartedAt <= 0.52
      this.recordPlayerMove(isJustGuard ? 'parry' : 'guard')
      this.effects.triggerShieldBlockFlash()
      const shieldPos = new THREE.Vector3(this.hero.currentX, 9.2, this.hero.baseZ - 2.6)

      if (isJustGuard) {
        if (this.effects.isHeroBeamActive()) this.stopHeroBeamCast()
        this.audio.playParry()
        this.hero.triggerAction('guard-parry', 0.44)
        this.guardStamina = 100
        if (this.kaiju.encounter.isMeleeLike(attack)) {
          this.kaiju.encounter.enter('staggered')
        }
        this.perfectGuards += 1
        this.counterBonusTimer = 2.6
        this.gainEnergy(30)
        this.score += 480
        this.addHitStop(0.085)
        this.effects.spawnBurst(shieldPos, 0xfef08a, 28, 28, 1.3)
        this.effects.spawnImpactRing(shieldPos, 0xfef08a, 8.2)
        this.spawnFloatingAtWorld(
          new THREE.Vector3(this.hero.currentX, 14.6, this.hero.baseZ),
          'PARRY!',
          '#38bdf8',
          1.34,
          'guard',
        )
        this.showBanner('bannerPerfectGuard', 1.0)
      } else {
        this.audio.playGuardBlock()
        this.guardStamina = Math.max(0, this.guardStamina - (attack === 'dark-beam' ? 38 : 26))
        const chipDamage = this.gameMode === 'practice' ? 0 : Math.max(2, Math.round(damage * 0.16))
        this.heroHp = Math.max(1, this.heroHp - chipDamage)
        this.totalHeroDamageTaken += chipDamage
        this.gainEnergy(10)
        this.score += 120
        this.addHitStop(0.035)
        this.effects.spawnBurst(shieldPos, 0x7dd3fc, 14, 22, 1.05)
        this.effects.spawnImpactRing(shieldPos, 0x38bdf8, 5.2)
        if (this.guardStamina <= 0) {
          if (this.effects.isHeroBeamActive()) this.stopHeroBeamCast()
          this.guardBrokenCooldown = 1.6
          this.manualGuard = false
          this.hero.triggerAction('hit-heavy', 0.55)
          this.spawnFloatingAtWorld(
            new THREE.Vector3(this.hero.currentX, 14.5, this.hero.baseZ),
            'GUARD BROKEN!',
            '#fb923c',
            1.28,
            'crit',
          )
        } else {
          this.spawnFloatingAtWorld(
            new THREE.Vector3(this.hero.currentX, 14.4, this.hero.baseZ),
            `GUARD -${chipDamage}`,
            '#93c5fd',
            1.0,
            'guard',
          )
        }
      }
      this.emitHud()
      return
    }

    // 4. A real hit breaks the firing pose and its attached ray/sound.
    this.bufferedInput = null
    this.pendingSwing = null
    this.pendingMeleeStrike = null
    if (this.effects.isHeroBeamActive()) this.stopHeroBeamCast()
    this.punchChain.reset()
    this.combo = 0
    const actualDmg = this.gameMode === 'practice' ? 0 : damage
    this.heroHp = Math.max(0, this.heroHp - actualDmg)
    this.totalHeroDamageTaken += actualDmg

    const hurtAction: HeroAction =
      attack === 'dark-beam' || attack === 'charge'
        ? 'hit-heavy'
        : attackX < this.hero.currentX - 0.6
          ? 'hit-left'
          : attackX > this.hero.currentX + 0.6
            ? 'hit-right'
            : 'hit'
    this.hero.triggerAction(hurtAction, hurtAction === 'hit-heavy' ? 0.54 : 0.4)
    this.hero.triggerHurtFlash(1)
    this.audio.playHeroHurt(attack)
    this.addHitStop(hurtAction === 'hit-heavy' ? 0.075 : 0.035)

    const hurtPos = this.hero.getTargetCenter()
    hurtPos.y += attack === 'melee-high' ? 2.4 : attack === 'melee-low' ? -4.5 : 0
    this.effects.spawnBurst(hurtPos, 0xff4444, 18, 22, 1.12)
    this.effects.spawnImpactRing(hurtPos, 0xff8888, 5.8)
    this.spawnFloatingAtWorld(
      new THREE.Vector3(this.hero.currentX, 14.5, this.hero.baseZ),
      this.gameMode === 'practice' ? 'HIT!' : `-${actualDmg}`,
      '#ff4d4f',
      1.25,
    )

    if (this.heroHp <= 0 && this.gameMode !== 'practice') {
      this.phase = 'defeat'
      this.audio.setDangerAlarm(false)
      this.audio.setChargeHum(0)
      this.audio.setAmbience(this.arena.getTheme(), false)
      this.hero.triggerAction('defeat', 99)
      this.showBanner('bannerDefeat', 3.0)
    } else if (this.heroHp <= this.heroMaxHp * 0.3 && this.gameMode !== 'practice') {
      this.audio.setDangerAlarm(true)
    }
    this.emitHud()
  }

  private isHeroGuarding(): boolean {
    if (this.guardBrokenCooldown > 0) return false
    return this.manualGuard || this.gestureGuard
  }

  private spawnFloatingAtWorld(
    worldPos: THREE.Vector3,
    text: string,
    color: string,
    scale = 1,
    kind: FloatingDamageEvent['kind'] = 'normal',
  ) {
    const projected = worldPos.clone().project(this.camera)
    const slot = this.floatSpreadIndex++ % 5
    const offsetX = [-4.5, 4.2, -2.2, 2.8, 0][slot]!
    const offsetY = [-2.5, -1.2, -4.4, -3.4, 0][slot]!
    const x = THREE.MathUtils.clamp((projected.x * 0.5 + 0.5) * 100 + offsetX, 12, 88)
    const y = THREE.MathUtils.clamp((-projected.y * 0.5 + 0.5) * 100 + offsetY, 16, 80)
    this.callbacks.onFloatingText({
      id: this.floatingIdCounter++,
      text,
      color,
      x,
      y,
      scale,
      driftX: offsetX * 4,
      kind,
    })
  }

  private computeBattleRankAndBadges(): { rank: BattleRank; badges: string[] } {
    const badges: string[] = []
    if (this.totalHeroDamageTaken === 0 && this.defeatedCount > 0) badges.push('badgeNoDamage')
    if (this.perfectGuards >= 2) badges.push('badgeParryMaster')
    if (this.perfectDodges >= 2) badges.push('badgePhantomDodge')
    if (this.maxCombo >= 12) badges.push('badgeComboKing')
    if (this.finisherKillCount >= 1) badges.push('badgeLightFinisher')

    let pts = 0
    if (this.heroHp >= 85) pts += 35
    else if (this.heroHp >= 55) pts += 22
    else pts += 10
    pts += Math.min(25, this.maxCombo * 1.8)
    pts += Math.min(25, (this.perfectGuards + this.perfectDodges) * 6)
    pts += Math.min(15, this.finisherKillCount * 8)

    const rank: BattleRank = pts >= 78 ? 'S' : pts >= 56 ? 'A' : pts >= 36 ? 'B' : 'C'
    return { rank, badges }
  }

  private loop = (now: number) => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)

    const deltaMs = now - this.lastTimestamp
    const rawDt = Math.min(0.05, Math.max(0.001, deltaMs / 1000))
    this.lastTimestamp = now
    // 画布重建与下一次绘制必须在同一帧完成，避免显示刚被清空的缓冲区。
    const resized = this.applyViewportResize()
    if (document.hidden || this.paused) {
      if (resized && !document.hidden) this.renderScene(now, true)
      return
    }
    const qualityChanged = !resized && this.qualityPreset === 'auto'
      && this.assetsReady && this.switchingTarget === null
      && this.renderBudget.observe(deltaMs)
    if (qualityChanged) {
      this.applyRenderSettings(this.viewportWidth, this.viewportHeight)
    }
    this.elapsedTime += rawDt

    // 分层顿帧与完美闪避子弹时间流速调度
    const activeTime = this.impacts.advance(rawDt)
    const slowTime = Math.min(this.bulletTimeLeft, activeTime)
    this.bulletTimeLeft -= slowTime
    const dt = activeTime - slowTime * 0.58

    this.stepSimulation(dt, rawDt, now)
    // On 120 Hz phones don't pay twice for bloom/scene draw; input and collision still
    // get every rAF. 60/90 Hz, slow frames and an invalidated canvas always draw.
    if (resized || qualityChanged || shouldRenderBattleFrame(this.renderBudget.tier, deltaMs, now - this.lastSceneRender)) {
      this.renderScene(now)
    }
  }

  private stepSimulation(dt: number, rawDt: number, nowMs: number) {
    if (this.beamCooldown > 0) this.beamCooldown = Math.max(0, this.beamCooldown - dt)
    if (this.discCooldown > 0) this.discCooldown = Math.max(0, this.discCooldown - dt)
    if (this.manualJumpTimer > 0) this.manualJumpTimer = Math.max(0, this.manualJumpTimer - rawDt)
    if (this.counterBonusTimer > 0) {
      this.counterBonusTimer = Math.max(0, this.counterBonusTimer - rawDt)
    }
    if (this.jumpDodgeGrace > 0) {
      this.jumpDodgeGrace = Math.max(0, this.jumpDodgeGrace - rawDt)
    }
    this.hero.setCounterAura(this.counterBonusTimer > 0)
    if (this.guardBrokenCooldown > 0) {
      this.guardBrokenCooldown = Math.max(0, this.guardBrokenCooldown - rawDt)
    }
    if (this.menuFocusTimer > 0) {
      this.menuFocusTimer = Math.max(0, this.menuFocusTimer - rawDt)
      if (this.menuFocusTimer <= 0) this.menuOrbitFocus = 'center'
    }
    if (this.grappleSfxCooldown > 0) {
      this.grappleSfxCooldown = Math.max(0, this.grappleSfxCooldown - rawDt)
    }
    if (this.rainbowSfxCooldown > 0) {
      this.rainbowSfxCooldown = Math.max(0, this.rainbowSfxCooldown - rawDt)
    }
    if (this.skillBannerTimer > 0) {
      this.skillBannerTimer = Math.max(0, this.skillBannerTimer - dt)
      if (this.skillBannerTimer <= 0) this.skillBannerKey = null
    }
    if (this.combo > 0) {
      this.comboResetTimer -= dt
      if (this.comboResetTimer <= 0) this.combo = 0
    }

    const canMoveLateral =
      this.phase === 'fighting' && !this.beamClashActive &&
      (this.battleStage === 'melee' || this.battleStage === 'ranged')
    this.flushCombatInput(canMoveLateral)

    if (this.manualDodgeStep && (!canMoveLateral || this.elapsedTime >= this.manualDodgeStep.until)) {
      this.manualDodgeStep = null
    }
    const manualLean = this.manualDodgeStep?.direction ?? this.manualLean
    const combinedLean = canMoveLateral
      ? manualLean !== 0
        ? manualLean
        : this.controlMode === 'camera'
          ? this.gestureLean
          : 0
      : 0
    const guarding = canMoveLateral && this.isHeroGuarding()
    if (guarding && !this.wasGuarding) {
      this.guardStartedAt = this.elapsedTime
      this.recordPlayerMove('guard')
    }
    this.wasGuarding = guarding

    // 护盾耐力动态消耗与快速恢复（各模式下随时可流畅摆姿势防御）
    if (guarding) {
      this.guardStamina = Math.max(0, this.guardStamina - rawDt * 18)
      if (this.guardStamina <= 0) {
        this.guardBrokenCooldown = 1.0
        this.manualGuard = false
      }
    } else {
      this.guardStamina = Math.min(100, this.guardStamina + rawDt * 38)
    }

    // 常规战斗下能量持续缓慢自然充能，发完光波后边打拳边蓄能可快速再发
    if (
      this.phase === 'fighting' &&
      this.gameMode !== 'mocap-test' &&
      this.combatStyle === 'full' &&
      !this.effects.isHeroBeamActive() &&
      this.energy < 100
    ) {
      this.energy = Math.min(100, this.energy + dt * 3.8)
    }

    this.hero.setLean(combinedLean, this.controlMode === 'keyboard' || manualLean !== 0)
    this.hero.setGuard(guarding)
    if (this.controlMode === 'keyboard') {
      const kbStance: HeroStance = this.manualCrouch
        ? 'crouch'
        : this.manualSpreadHeld
          ? 'spread-ready'
          : this.manualStanceOverride ?? 'combat'
      this.hero.setStance(kbStance, this.manualCrouch ? 0.85 : 0)
    }
    this.hero.setBeamCharge(
      this.controlMode === 'camera' && canMoveLateral ? this.gestureBeamCharge : 0,
      this.gestureBeamArmSide,
    )
    this.hero.setDiscCharge(
      this.controlMode === 'camera' && canMoveLateral ? this.gestureDiscCharge : 0,
      this.gestureDiscSide,
    )

    // 连续蓄力嗡鸣随蓄力进度平滑升降调
    const activeChargeLevel =
      this.phase === 'transform'
        ? this.transformProgress
        : this.battleStage === 'finisher-spread'
          ? this.finisherSpreadProgress
          : Math.max(this.gestureBeamCharge, this.gestureDiscCharge, this.gestureTypeCharge)
    this.audio.setChargeHum(activeChargeLevel)

    const dangerTimer =
      this.phase === 'fighting' &&
      this.gameMode !== 'practice' &&
      this.heroHp <= this.heroMaxHp * 0.3

    if (this.phase !== 'fighting') this.advanceEncounter(dt, false)
    this.kaiju.update(dt, this.elapsedTime, this.hero.currentX)

    const enforceCollision =
      this.phase === 'fighting' &&
      this.gameMode !== 'mocap-test' &&
      this.kaiju.root.visible &&
      this.kaiju.encounter.state !== 'dying' &&
      this.kaiju.encounter.state !== 'thrown'
    this.hero.setMinSafeWorldZ(
      enforceCollision ? this.kaiju.getFrontSurfaceZ() + 2.55 : -Infinity,
    )

    // 奥特曼头部实时死锁怪兽头部视线，彻底告别僵直目视空气！
    if (this.phase === 'fighting' && this.gameMode !== 'mocap-test' && this.kaiju.root.visible) {
      this.hero.setLookTarget(this.kaiju.getTargetCenter('high'))
    } else {
      this.hero.setLookTarget(null)
    }

    this.hero.update(dt, this.elapsedTime, dangerTimer, nowMs, rawDt)
    this.resolveSwing()
    if (this.phase === 'menu' && this.previewHero2.root.visible) {
      this.previewHero2.update(dt, this.elapsedTime, false, nowMs, rawDt)
    }
    this.arena.update(
      this.elapsedTime,
      this.hero.root.position,
      this.kaiju.root.position,
      this.kaiju.root.visible,
      this.camera.position,
      rawDt,
    )

    // 连续站稳后才锚定中心，丢失追踪时重新计时。
    if (this.phase === 'calibrating') {
      const good = this.gestureTracking && this.gestureDistanceHint === 'ok'
      this.calibrationProgress = good ? Math.min(1, this.calibrationProgress + rawDt / 0.7) : 0
      if (this.calibrationProgress >= 1) {
        this.gesture.recenter()
        if (this.gameMode === 'practice') {
          void this.loadWave(this.waveIndex, true)
        } else {
          this.beginTransformPhase()
        }
      }
    } else if (this.phase === 'transform') {
      if (!this.transformBurstPlayed) {
        if (this.controlMode === 'keyboard') {
          this.transformProgress = Math.min(1, this.transformProgress + rawDt * 0.78)
          if (this.transformProgress >= 1) this.completeTransformBurst()
        }
        const handPos = this.hero.getFistOrigin('right')
        this.effects.updateRainbowGather(
          this.transformProgress > 0.08,
          handPos,
          this.transformProgress,
          this.elapsedTime,
        )
      } else {
        this.effects.updateRainbowGather(false, this.tmpZeroVec, 0, this.elapsedTime)
        this.transformHoldAfterTrigger -= rawDt
        if (this.transformHoldAfterTrigger <= 0) {
          void this.loadWave(this.waveIndex, true)
        }
      }
    } else if (this.phase === 'intro') {
      this.waveTransitionTimer -= dt
      if (this.waveTransitionTimer <= 0) {
        this.phase = 'fighting'
        this.emitHud()
      }
    } else if (this.phase === 'wave-clear') {
      this.stepWaveClear(dt)
    } else if (this.phase === 'fighting' && this.gameMode !== 'mocap-test') {
      this.stepCombat(dt, rawDt)
      // Includes shots emitted by advanceEncounter this frame, before effects moves them.
      if (this.phase === 'fighting' && (this.battleStage === 'melee' || this.battleStage === 'ranged')) {
        this.resolveProjectileContacts(dt)
      }
    }

    // 同步拳脚真实骨骼动态拖尾丝带（高速出招段在拳/脚尖拉出流光气劲）
    this.effects.updateLimbTrails(this.hero, this.heroProfile.accentColor, rawDt)

    const beamSeg = this.hero.getBeamOriginSegment()
    if (this.effects.isHeroBeamActive()) this.kaiju.getBeamImpactPoint(this.tmpBeamImpact)
    const kaijuEmit = this.kaiju.getAttackEmitOrigin()
    const heroCenter = this.tmpHeroCenter.set(this.hero.currentX, 9.2, this.hero.baseZ)
    const spec = MONSTER_WAVES[this.waveIndex] ?? MONSTER_WAVES[0]!
    const fight = this.kaiju.encounter

    if (this.audibleHeroBeam) this.audibleHeroBeam.elapsed += dt
    this.effects.update(
      dt,
      this.elapsedTime,
      beamSeg,
      this.tmpBeamImpact,
      kaijuEmit,
      heroCenter,
      this.camera.quaternion,
      this.camera.position,
    )
    this.syncHeroBeamAudio()
    this.effects.updateShield(
      guarding,
      this.hero.currentX,
      this.hero.root.position.z,
      dt,
      this.elapsedTime,
    )
    this.effects.updateChargePreview(
      this.controlMode === 'camera' && canMoveLateral ? this.gestureBeamCharge : 0,
      this.tmpBeamMid.copy(beamSeg[0]).lerp(beamSeg[1], 0.55),
      this.controlMode === 'camera' && canMoveLateral ? this.gestureDiscCharge : 0,
      this.hero.getDiscOrigin(this.gestureDiscSide ?? 'right'),
      this.elapsedTime,
    )
    this.effects.updateTypeCharge(
      this.controlMode === 'camera' && canMoveLateral && this.heroProfile.forms
        ? this.gestureTypeCharge
        : 0,
      this.tmpTypePos.set(this.hero.currentX, 15.2, this.hero.root.position.z + 0.4),
      this.activeForm?.accentColor ?? 0xb388ff,
      this.elapsedTime,
    )

    if (this.phase !== 'transform') {
      const showRainbow = this.phase === 'fighting' && this.battleStage === 'finisher-spread'
      this.tmpBackAura.copy(this.hero.root.position)
      this.tmpBackAura.y += 9.4
      this.tmpBackAura.z += 1.8
      this.effects.updateRainbowGather(
        showRainbow,
        this.tmpBackAura,
        this.finisherSpreadProgress,
        this.elapsedTime,
      )
    }

    const isWarning =
      this.phase === 'fighting' &&
      canMoveLateral &&
      fight.warningProgress !== null &&
      !this.beamClashActive
    const showKaijuOrb =
      isWarning && (fight.attack === 'fireball' || fight.attack === 'dark-beam')
    this.effects.updateKaijuChargeOrb(
      showKaijuOrb,
      kaijuEmit,
      fight.warningProgress ?? 0,
      spec.accentColor,
      this.elapsedTime,
    )
    const warnTint =
      fight.attack === 'melee-high'
        ? 0xf59e0b
        : fight.attack === 'melee-low'
          ? 0x38bdf8
          : 0xff422a
    this.effects.updateWarningRing(
      isWarning,
      fight.attack === 'fireball' ? fight.targetX : this.hero.currentX,
      this.hero.baseZ,
      fight.warningProgress ?? 0,
      this.elapsedTime,
      warnTint,
    )

    this.updateCamera(rawDt)

    this.hudSyncAccumulator += rawDt
    if (this.hudSyncAccumulator >= 0.08) {
      this.hudSyncAccumulator = 0
      this.emitHud()
    }
  }

  private queueSwing(action: TimedStrike, instant: boolean, emit: () => void, projectile = false) {
    const phase = instant ? CAMERA_STRIKE_PHASE : KEYBOARD_STRIKE_PHASE
    this.pendingSwing = { action, progress: projectile ? phase.peak : phase.start, emit }
  }

  private resolveSwing() {
    const swing = this.pendingSwing
    if (!swing) return
    if (this.phase !== 'fighting' || this.hero.getAction() !== swing.action) {
      this.pendingSwing = null
      return
    }
    if (this.hero.getStrikeContactInfo().progress < swing.progress) return
    this.pendingSwing = null
    swing.emit()
  }

  private resolveMeleeContact() {
    const st = this.pendingMeleeStrike
    if (!st) return
    const { limb, progress } = this.hero.getStrikeContactInfo()
    if (!limb || this.hero.getAction() !== st.action) {
      this.pendingMeleeStrike = null
      return
    }

    const side = limb.endsWith('L') ? 'left' : 'right'
    const current = this.kaiju.root.worldToLocal(st.isKick
      ? this.hero.getLegStrikeOrigin(side) : this.hero.getKnucklePosition(side))
    const [start, end] = this.hero.getStrikeWindow()
    const previous = st.previousProgress
    if (progress >= start && previous <= end && progress > previous) {
      const span = progress - previous
      const from = st.previousPoint.clone().lerp(current, Math.max(0, (start - previous) / span))
      const to = st.previousPoint.clone().lerp(current, Math.min(1, (end - previous) / span))
      const contact = this.kaiju.traceStrike(from, to, st.isKick ? 0.85 : 0.65)
      if (contact) {
        this.pendingMeleeStrike = null
        this.applyDamageToMonster(st.damage, st.color, st.isCritical, st.impact,
          { ...contact, side, strike: st, energy: st.isFinisher ? 16 : 11 })
        return
      }
    }
    st.previousPoint.copy(current)
    st.previousProgress = progress
    if (progress >= end) this.pendingMeleeStrike = null
  }

  private stepCombat(dt: number, rawDt: number) {
    this.stageTimer += rawDt

    this.resolveMeleeContact()
    if (this.phase !== 'fighting') return

    // 2. 近身侧面角力 QTE
    if (this.battleStage === 'grapple') {
      this.grappleTimeLeft -= rawDt
      const camPush = this.controlMode === 'camera' ? this.gestureStrugglePower * 0.72 : 0
      const kaijuResist = 0.19
      this.grappleProgress = THREE.MathUtils.clamp(
        this.grappleProgress + (camPush - kaijuResist) * rawDt,
        0.08,
        1.0,
      )
      if (camPush > 0.25 && this.grappleSfxCooldown <= 0) {
        this.audio.playGrapplePush()
        this.grappleSfxCooldown = 0.22
      }
      const burstRate = 43
      const lastBurst = Math.floor(this.stageTimer * burstRate)
      for (let i = Math.floor((this.stageTimer - rawDt) * burstRate) + 1; i <= lastBurst; i++) {
        this.effects.spawnBurst(
          this.tmpHeroCenter.set(0, 9.3, this.hero.root.position.z - 2.6),
          Math.random() > 0.5 ? 0x38e8ff : 0xff6b2b,
          2,
          18,
          0.95,
        )
      }

      if (this.grappleProgress >= 0.98) {
        this.finishGrapple(true)
      } else if (this.grappleTimeLeft <= 0) {
        this.finishGrapple(this.grappleProgress >= 0.42)
      }
      return
    }

    if (this.battleStage === 'grapple-finish') {
      if (this.stageTimer >= 0.85 && this.hero.getAction() !== 'backflip-land') {
        this.hero.triggerAction('backflip-land', 1.15)
        this.audio.playFootstep(true)
      }
      if (this.stageTimer >= 2.05) {
        this.battleStage = 'melee'
        this.stageTimer = 0
        this.hero.setStageBaseZ(7.6, false)
        this.hero.setLeanRange(5.8)
        const safeKaijuZ = this.kaiju.getMeleeStageZ(7.6)
        this.kaiju.setStageAnchor(safeKaijuZ, 7.6, null)
        this.kaiju.encounter.directorLocked = false
        this.kaiju.encounter.enter('stunned')
        this.emitHud()
      }
      return
    }

    // 3. 主动终结技：双臂展翼七彩聚能 → 侧前方低机位展示超级光线
    if (this.battleStage === 'finisher-spread') {
      const spreading =
        this.manualSpreadHeld || (this.controlMode === 'camera' && this.gestureSpreading)
      const chargeSpeed = spreading ? 1.9 : 0.65
      this.finisherSpreadProgress = Math.min(1, this.finisherSpreadProgress + rawDt * chargeSpeed)
      if (spreading && this.rainbowSfxCooldown <= 0) {
        this.audio.playRainbowCharge()
        this.rainbowSfxCooldown = 0.55
      }
      if (this.finisherSpreadProgress >= 1) {
        this.enterFinisherBeamStage()
      }
      return
    }

    if (this.battleStage === 'finisher-beam') {
      if (!this.finisherBeamFired) {
        this.finisherBeamWaitTimer += rawDt
        if (
          this.manualSpreadHeld ||
          this.hero.getAction() === 'photon-edge' ||
          this.finisherBeamWaitTimer >= 2.1
        ) {
          this.fireFinisherSuperBeam()
        }
      } else if (this.finisherContactHp !== null) {
        // The health strip tells the same story as the light: it doesn't
        // lose health until contact, then actually drains without fake damage text.
        this.finisherContactAge += dt
        const p = Math.min(1, this.finisherContactAge / FINISHER_CONTACT_DURATION)
        this.monsterHp = Math.ceil(this.finisherContactHp * (1 - p))
        if (p === 1) this.onMonsterDefeated(true)
      }
      return
    }

    // 4. 双光线对波结算
    if (this.beamClashActive) {
      this.beamClashTimer -= dt
      const pushUp =
        this.controlMode === 'camera' && this.gestureBeamHolding ? 0.52 : 0.28
      const kaijuPush = 0.22
      this.beamClashProgress = THREE.MathUtils.clamp(
        this.beamClashProgress + (pushUp - kaijuPush) * dt,
        0.05,
        1.0,
      )
      this.effects.setBeamClash(true, this.beamClashProgress)

      if (this.beamClashProgress >= 0.96) {
        this.finishBeamClash(true)
      } else if (this.beamClashTimer <= 0) {
        this.finishBeamClash(this.beamClashProgress >= 0.48)
      }
      return
    }

    if (this.beamDamageTicksRemaining > 0) {
      this.beamTickTimer -= dt
      if (this.beamTickTimer <= 0) this.tickHeroBeamDamage()
    }

    if (this.phase === 'fighting') this.advanceEncounter(dt, true)
  }

  private readonly dodgedProjectiles = new WeakSet<Projectile>()

  private resolveProjectileContacts(dt: number) {
    type Path = { shot: Projectile; end: THREE.Vector3; liveFraction: number }
    type Contact = {
      t: number
      path: Path
      dodge?: boolean
      intercepted?: Path
      kaijuHit?: NonNullable<ReturnType<KaijuController['traceStrike']>>
    }
    // Effects integrates pos += vel * dt just after combat. Query that same
    // interval rather than the previous point or a universal depth plane.
    const shots = this.effects.projectiles
    if (!shots.length || dt <= 0) return
    const paths: Path[] = []
    for (const shot of shots) {
      if (shot.hitTriggered || shot.age >= shot.maxAge) continue
      paths.push({
        shot, end: shot.pos.clone().addScaledVector(shot.vel, dt),
        liveFraction: Math.min(1, (shot.maxAge - shot.age) / dt),
      })
    }
    const contacts: Contact[] = []
    const opposing = paths.filter(({ shot }) => shot.kind === 'kaiju-fireball')
    const hero = this.hero.root.position
    const crouched = this.manualCrouch || this.gestureCrouching
    const inverse = new THREE.Matrix4().copy(this.kaiju.root.matrixWorld).invert()
    for (const path of paths) {
      const { shot, end, liveFraction } = path
      // The outer glow is not physical; use the visible bright inner volume.
      const radius = shot.radius * (shot.kind === 'kaiju-fireball' ? 0.36 : 0.42)
      if (!shot.fromHero) {
        if (this.dodgedProjectiles.has(shot)) continue
        const t = heroFireballContact(shot.pos, end, hero.x, hero.y, hero.z, crouched, radius)
        if (t !== null && t <= liveFraction) contacts.push({ t, path })
        else {
          // Reward only after the shot has cleared the full depth of the body.
          // A harmless shot drifting past idle stance is not a perfect dodge.
          const exitZ = hero.z + 1.3 + radius
          if (shot.pos.z < exitZ && end.z >= exitZ) {
            const cross = (exitZ - shot.pos.z) / (end.z - shot.pos.z)
            const dx = Math.abs(THREE.MathUtils.lerp(shot.pos.x, end.x, cross) - hero.x)
            const y = THREE.MathUtils.lerp(shot.pos.y, end.y, cross)
            const sideIntent = this.manualDodgeStep !== null
              || this.hero.getAction() === 'dodge-left' || this.hero.getAction() === 'dodge-right'
            const sideSlip = sideIntent && dx <= 5.5 && y >= hero.y + 0.45 && y <= hero.y + 13.8
            const duckSlip = crouched && dx <= 1.5 + radius && y > hero.y + 6.9 && y <= hero.y + 13.8
            const jumpSlip = hero.y > 1 && dx <= 1.5 + radius && y >= 0.45 && y < hero.y + 0.45
            if (cross <= liveFraction && (sideSlip || duckSlip || jumpSlip)) contacts.push({ t: cross, path, dodge: true })
          }
        }
        continue
      }
      for (const other of opposing) {
        const t = shotContact(shot.pos, end, other.shot.pos, other.end, radius + other.shot.radius * 0.36)
        if (t !== null && t <= Math.min(liveFraction, other.liveFraction)) {
          contacts.push({ t, path, intercepted: other })
        }
      }
      if (shot.kind === 'punch-wave') continue // visual-only trail; the fist owns melee damage.
      const from = shot.pos.clone().applyMatrix4(inverse)
      const to = end.clone().applyMatrix4(inverse)
      const hit = this.kaiju.traceStrike(from, to, radius)
      if (!hit) continue
      // traceStrike reports a clamped surface point, so recompute the actual sweep time
      // by retaining its segment fraction (derived from the expanded box intersection).
      if (hit.fraction <= liveFraction) contacts.push({ t: hit.fraction, path, kaijuHit: hit })
    }

    const stage = this.battleStage
    contacts.sort((a, b) => a.t - b.t)
    for (const { t, path, intercepted, kaijuHit, dodge } of contacts) {
      if (this.phase !== 'fighting' || this.battleStage !== stage) return
      const { shot, end } = path
      if (shot.hitTriggered) continue
      if (intercepted) {
        const enemy = intercepted.shot
        if (enemy.hitTriggered) continue
        const point = enemy.pos.clone().lerp(intercepted.end, t)
        enemy.hitTriggered = true
        // The disc cleaves through; ordinary bolts trade with the fireball.
        if (shot.kind !== 'ultra-disc') shot.hitTriggered = true
        this.effects.spawnBurst(point, 0xfacc15, 18, 24, 1.15)
        this.effects.spawnImpactRing(point, 0xfef08a, 5.6)
        this.audio.playDeflect()
        this.gainEnergy(12)
        this.score += 180
        this.spawnFloatingAtWorld(point, 'SHATTER!', '#fde047', 1.1, 'guard')
      } else if (dodge) {
        this.dodgedProjectiles.add(shot)
        this.triggerPerfectDodge('PERFECT DODGE!')
      } else if (kaijuHit) {
        shot.hitTriggered = true
        const { point, height } = kaijuHit
        if (shot.kind === 'palm-bolt') {
          this.applyDamageToMonster(shot.damage, '#67e8f9', false, 'bolt', { energy: 10, side: shot.punchSide, point, height })
        } else if (shot.kind === 'kick-wave') {
          this.applyDamageToMonster(shot.damage, '#fb923c', true, 'heavy', { energy: 16, point, height })
        } else if (shot.kind === 'ultra-disc') {
          this.applyDamageToMonster(shot.damage, '#67e8f9', true, 'disc', { energy: 18, point, height })
        }
      } else {
        shot.hitTriggered = true
        this.applyAttackOnHero(shot.damage, 'fireball', THREE.MathUtils.lerp(shot.pos.x, end.x, t))
      }
    }
  }

  private advanceEncounter(dt: number, fighting: boolean) {
    if (this.gameMode === 'mocap-test') return
    const fight = this.kaiju.encounter
    const spec = MONSTER_WAVES[this.waveIndex]!
    // 纯格斗模式下禁用怪兽暗黑光线，让玩家用拳脚、破招、护盾与闪避完整通关
    const allowedAttacks =
      this.combatStyle === 'melee-only'
        ? spec.attacks.filter((a) => a !== 'dark-beam')
        : undefined
    const event: EncounterEvent | undefined = fight.advance(
      dt,
      fighting,
      this.monsterHp / this.monsterMaxHp,
      this.hero.currentX,
      spec,
      allowedAttacks,
      1.0,
      this.gameMode === 'practice',
    )
    if (event === 'warn') {
      this.audio.playWarning()
      this.emitHud()
    } else if (event === 'illusion-start') {
      this.audio.playRoar('baltan')
      this.showBanner('bannerBaltanIllusion', 1.4)
      this.emitHud()
    } else if (event === 'absorb-start') {
      this.audio.playRoar('ganq')
      this.showBanner('bannerGanqAbsorb', 1.3)
      this.emitHud()
    } else if (event === 'absorb-release') {
      const dmg = spec.attackDamage + fight.absorbedCharge * 6
      this.effects.spawnKaijuFireball(
        this.kaiju.getAttackEmitOrigin(),
        new THREE.Vector3(this.hero.currentX, 8.8, this.hero.baseZ),
        0xc084fc,
        dmg,
        22,
      )
      this.audio.playBeam(false)
      fight.absorbedCharge = 0
    } else if (event === 'land' || event === 'roar' || event === 'collapse') {
      this.arena.groundImpact(this.kaiju.currentX, this.kaiju.currentZ, this.elapsedTime, 5.5)
      this.audio.playFootstep(true)
      if (event === 'roar') this.audio.playRoar()
      if (event === 'collapse') {
        this.waveTransitionTimer = WAVE_RESULT_DURATION
        this.showBanner('bannerWaveClear', WAVE_RESULT_DURATION)
        this.emitHud()
      }
    } else if (event === 'strike') {
      if (fight.attack === 'fireball') {
        this.effects.spawnKaijuFireball(
          this.kaiju.getAttackEmitOrigin(),
          new THREE.Vector3(fight.targetX, 8.8, this.hero.baseZ),
          spec.accentColor,
          spec.attackDamage,
          19,
        )
      } else {
        if (fight.attack === 'dark-beam') this.effects.startKaijuBeam(spec.accentColor)
        this.applyAttackOnHero(
          spec.attackDamage + (fight.attack === 'dark-beam' ? 4 : 0),
          fight.attack,
          fight.targetX,
        )
      }
    }
  }

  private updateCamera(dt: number, cut = false) {
    const wideFactor = THREE.MathUtils.clamp((this.viewportAspect - 0.68) / 0.72, 0, 1)
    const portraitFactor = THREE.MathUtils.clamp((0.92 - this.viewportAspect) / 0.46, 0, 1)
    const targetCam = this.tmpTargetCam.set(0, 0, 0)
    const targetLook = this.tmpTargetLook.set(0, 0, 0)
    let desiredBaseFov = 46
    let protectFightSilhouettes = false

    if (this.phase === 'menu') {
      const sway = Math.sin(this.elapsedTime * 0.52) * 0.65
      const p = this.menuStagePreset
      if (p === 'hero-1p' || p === 'mocap-1p') {
        // 单人角色选择：正面全身英雄特写（留足上下呼吸感与左右铭牌净空）
        targetCam.set(1.0 + sway * 0.7, 6.8, -18.6 + portraitFactor * 6)
        targetLook.set(0, 4.5, 11.6)
        desiredBaseFov = 42
      } else if (p === 'hero-2p-pvp' || p === 'hero-2p-coop') {
        // 双人角色选择：正面双奥同台全身展示（P1 在画面左、P2 在画面右，头脚与铭牌留足黄金留白）
        targetCam.set(sway * 0.6, 7.8, -21.6 - portraitFactor * 4.2)
        targetLook.set(0, 3.7, 11.2)
        desiredBaseFov = 44
      } else if (p === 'stage-2p-pvp') {
        // 双人对决选场地：侧面宽景展示双奥面对面对峙与实景战场
        targetCam.set(THREE.MathUtils.lerp(28.0, 22.8, wideFactor), 9.8, sway * 1.2)
        targetLook.set(0, 7.2, 0)
        desiredBaseFov = 45
      } else if (p === 'stage-2p-coop') {
        // 双人打怪兽选怪/选场地：肩后斜侧大景展示双奥并肩面向巨兽
        const depthPad = Math.max(0, this.kaiju.frontExtentZ - 5.5) * 0.35
        targetCam.set(13 + sway, 10 + depthPad * 0.2, 34 + depthPad + portraitFactor * 8)
        targetLook.set(0, 4.5, 2)
        desiredBaseFov = 45
      } else if (this.menuOrbitFocus === 'monster' || p === 'stage-1p') {
        // 切换怪兽或选关确认：按怪兽实际纵深自适应聚焦，完整展示加坦杰厄与战场
        const depthPad = Math.max(0, this.kaiju.frontExtentZ - 3.6) * 0.35
        targetCam.set(16 + sway, 10 + depthPad * 0.22, 34 + depthPad + portraitFactor * 4)
        targetLook.set(0, 5, 3)
        desiredBaseFov = 44
      } else if (this.menuOrbitFocus === 'hero') {
        targetCam.set(3.2 + sway, 9.2, 23.8 + portraitFactor * 6)
        targetLook.set(0, 7.6, 11.4)
        desiredBaseFov = 42
      } else {
        // 主机主菜单主页：镜头向右偏置，将英雄与怪兽优雅构图于画面右侧 65%，左侧留给主菜单大条目
        const menuOffsetX = THREE.MathUtils.lerp(0.8, 4.2, wideFactor)
        targetCam.set(
          menuOffsetX + sway,
          THREE.MathUtils.lerp(9.6, 10.6, portraitFactor),
          THREE.MathUtils.lerp(27.8, 35.6, portraitFactor),
        )
        targetLook.set(
          THREE.MathUtils.lerp(-4.6, 0, portraitFactor),
          THREE.MathUtils.lerp(7.2, 5.4, portraitFactor),
          3.2,
        )
      }
    } else if (this.phase === 'calibrating' || this.phase === 'transform') {
      targetCam.set(
        Math.sin(this.elapsedTime * 0.8) * 1.1,
        THREE.MathUtils.lerp(8.8, 9.5, portraitFactor),
        THREE.MathUtils.lerp(27.6, 33.0, portraitFactor),
      )
      targetLook.set(0, THREE.MathUtils.lerp(8.2, 7.2, portraitFactor), 12.2)
      desiredBaseFov = 44
    } else if (this.phase === 'victory') {
      targetCam.set(
        THREE.MathUtils.lerp(0.4, 0, portraitFactor),
        THREE.MathUtils.lerp(8.6, 9.2, portraitFactor),
        THREE.MathUtils.lerp(26.8, 32.5, portraitFactor),
      )
      targetLook.set(
        THREE.MathUtils.lerp(0.4, 0, portraitFactor),
        THREE.MathUtils.lerp(8.0, 6.6, portraitFactor),
        12.2,
      )
      desiredBaseFov = 43
    } else if (this.battleStage === 'grapple') {
      const sideDist = THREE.MathUtils.lerp(21.4, 23.2, wideFactor)
      const clashMidZ = (this.hero.root.position.z + this.kaiju.getFrontSurfaceZ()) * 0.5
      targetCam.set(sideDist, 9.6 + portraitFactor * 2.4, clashMidZ + portraitFactor * 9.5)
      targetLook.set(0, THREE.MathUtils.lerp(8.5, 7.8, portraitFactor), clashMidZ)
      desiredBaseFov = 50 + portraitFactor * 6
    } else if (this.battleStage === 'grapple-finish') {
      if (this.stageTimer < 0.85) {
        targetCam.set(
          Math.min(22.5, 19.5 + portraitFactor * 2.5),
          10.6 + portraitFactor * 2.2,
          3.8 + portraitFactor * 7.5,
        )
        targetLook.set(0, 9.0, -5.5)
        desiredBaseFov = 49 + portraitFactor * 5
      } else {
        targetCam.set(
          this.hero.currentX + 1.6,
          9.5,
          this.hero.root.position.z - THREE.MathUtils.lerp(8.6, 13.5, portraitFactor),
        )
        targetLook.set(this.hero.currentX, 8.8, this.hero.root.position.z)
        desiredBaseFov = 39 + portraitFactor * 4
      }
    } else if (this.battleStage === 'finisher-spread') {
      const camZ =
        THREE.MathUtils.lerp(0.6, 2.1, this.finisherSpreadProgress) - portraitFactor * 12.2
      targetCam.set(0, THREE.MathUtils.lerp(10.15, 9.6, portraitFactor), camZ)
      targetLook.set(0, THREE.MathUtils.lerp(9.85, 8.8, portraitFactor), 12.0)
      desiredBaseFov = THREE.MathUtils.lerp(44, 52, portraitFactor)
    } else if (this.beamClashActive) {
      const sideX = Math.min(22.2, THREE.MathUtils.lerp(9.5, 15.2, wideFactor) + portraitFactor * 6.5)
      targetCam.set(sideX, 10.2 + portraitFactor * 1.8, 9.2 + portraitFactor * 6.5)
      targetLook.set(0, 9.2, 1.5)
      desiredBaseFov = 48 + portraitFactor * 5
    } else if (
      this.phase === 'fighting' &&
      (this.battleStage === 'finisher-beam' || this.effects.isHeroBeamActive())
    ) {
      desiredBaseFov = frameHeroBeam(
        targetCam,
        targetLook,
        this.hero.root.position,
        this.kaiju.getTargetCenter(),
        this.viewportAspect,
        this.beamCameraSide,
        this.battleStage === 'finisher-beam' && this.heroProfile.id === 'gaia',
      )
    } else if (this.phase === 'fighting' && this.gameMode === 'mocap-test') {
      // 动作匹配实验室视角：拉足全身安全距离，横竖屏均完整呈现从头顶到双脚贴地状态
      const hx = this.hero.currentX * 0.42
      if (this.mocapViewAngle === 'front') {
        targetCam.set(hx, THREE.MathUtils.lerp(7.6, 8.4, portraitFactor), this.hero.baseZ - THREE.MathUtils.lerp(17.8, 21.0, portraitFactor))
        targetLook.set(hx, THREE.MathUtils.lerp(6.4, 6.2, portraitFactor), this.hero.baseZ)
      } else {
        targetCam.set(hx, THREE.MathUtils.lerp(8.6, 9.2, portraitFactor), this.hero.baseZ + THREE.MathUtils.lerp(18.0, 21.4, portraitFactor))
        targetLook.set(hx, THREE.MathUtils.lerp(6.8, 6.4, portraitFactor), this.hero.baseZ - 1.5)
      }
      desiredBaseFov = 46
    } else {
      protectFightSilhouettes = this.kaiju.root.visible
      desiredBaseFov = frameGroundFight(
        targetCam,
        targetLook,
        this.viewportAspect,
        this.hero.currentX,
        this.hero.baseZ,
        this.kaiju.currentX,
        this.kaiju.currentZ,
        this.kaiju.frontExtentZ,
        (MONSTER_WAVES[this.waveIndex] ?? MONSTER_WAVES[0]!).targetHeight,
      )
    }

    const narrowCompensation = Math.max(0, (1.18 - this.viewportAspect) * 14)
    const desiredFov = THREE.MathUtils.clamp(desiredBaseFov + narrowCompensation, 34, 70)
    if (protectFightSilhouettes) {
      fitFightSilhouettes(
        targetCam, targetLook, this.viewportAspect, desiredFov,
        this.hero.currentX, this.hero.baseZ,
        this.kaiju.currentX, this.kaiju.currentZ, this.kaiju.framingProfile,
      )
    }

    const camRate =
      this.phase === 'menu'
        ? 4.2
        : this.battleStage === 'grapple' || this.battleStage === 'finisher-spread'
          ? 8.5
          : 6.8
    const cameraBlend = cut ? 1 : 1 - Math.exp(-dt * camRate)
    this.cameraAnchor.lerp(targetCam, cameraBlend)
    this.lookAnchor.lerp(targetLook, cut ? 1 : 1 - Math.exp(-dt * (camRate + 1.6)))
    this.camera.position.copy(this.cameraAnchor)
    this.camera.lookAt(this.lookAnchor)
    if (!this.reducedMotion.matches && this.impacts.recoil > 0) {
      this.camera.translateZ(this.impacts.recoil * 0.86)
      this.camera.translateX(this.impacts.lateralRecoil)
    }

    if (Math.abs(this.camera.fov - desiredFov) > 0.02) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, desiredFov, cameraBlend)
      this.camera.updateProjectionMatrix()
    }
  }

  private resolveActionGuide(): ActionGuideKind | null {
    if (this.phase === 'transform') return 'transform'
    if (this.phase !== 'fighting') return null
    if (this.battleStage === 'finisher-spread') return 'beam-spread'
    if (this.battleStage === 'finisher-beam') return 'beam-fire'
    if (this.battleStage === 'grapple') return 'grapple'
    if (this.battleStage === 'transition-ranged' || this.battleStage === 'grapple-finish') return null
    const fight = this.kaiju.encounter
    if (fight.state === 'illusion') return 'disc-illusion'
    if (fight.state === 'guarding') return 'kick-break'
    if (fight.warningProgress !== null && !this.beamClashActive) {
      if (fight.attack === 'melee-high') return 'crouch-dodge'
      if (fight.attack === 'melee-low') return 'jump-dodge'
      if (fight.attack === 'fireball') return 'dodge-shoot'
      return 'guard'
    }
    if (this.isFinisherReady()) return 'beam-spread'
    return 'punch'
  }

  public getHudSnapshot(): BattleHudState {
    const spec = MONSTER_WAVES[this.waveIndex] ?? MONSTER_WAVES[0]!
    const fight = this.kaiju.encounter
    const canWarn =
      this.phase === 'fighting' &&
      (this.battleStage === 'melee' || this.battleStage === 'ranged') &&
      fight.warningProgress !== null &&
      !this.beamClashActive

    let warningTextKey: string | null = null
    if (canWarn) {
      warningTextKey =
        fight.attack === 'fireball'
          ? 'warningFireball'
          : fight.attack === 'dark-beam'
            ? 'warningDarkBeam'
            : fight.attack === 'melee-high'
              ? 'warningMeleeHigh'
              : fight.attack === 'melee-low'
                ? 'warningMeleeLow'
                : fight.attack === 'charge'
                  ? 'warningCharge'
                  : 'warningMelee'
    }

    let chargeKind: BattleHudState['chargeKind'] = null
    let chargeProgress = 0
    if (this.phase === 'transform') {
      chargeKind = 'transform'
      chargeProgress = this.transformProgress
    } else if (this.battleStage === 'finisher-spread') {
      chargeKind = 'spread'
      chargeProgress = this.finisherSpreadProgress
    } else if (this.isHeroGuarding()) {
      chargeKind = 'guard'
      chargeProgress = this.guardStamina / 100
    } else if (this.gestureBeamCharge > 0.05) {
      chargeKind = 'beam'
      chargeProgress = this.gestureBeamCharge
    } else if (this.gestureDiscCharge > 0.05) {
      chargeKind = 'disc'
      chargeProgress = this.gestureDiscCharge
    } else if (this.gestureTypeCharge > 0.05) {
      chargeKind = 'type'
      chargeProgress = this.gestureTypeCharge
    }

    const discCdMax = DISC_MAX_COOLDOWN * (this.activeForm?.discCooldownMul ?? 1)
    const finisherPhase: BattleHudState['finisherPhase'] =
      this.battleStage === 'finisher-spread'
        ? 'spread'
        : this.battleStage === 'finisher-beam'
          ? 'beam'
          : 'none'
    const { rank, badges } = this.computeBattleRankAndBadges()

    return {
      phase: this.phase,
      gameMode: this.gameMode,
      combatStyle: this.combatStyle,
      mocapViewAngle: this.mocapViewAngle,
      heroStance: this.hero.getEffectiveStance(),
      isGuarding: this.isHeroGuarding(),
      battleStage: this.battleStage,
      controlMode: this.controlMode,
      loadingProgress: this.loadingProgress,
      assetsReady: this.assetsReady,
      switchingTarget: this.switchingTarget,
      preloadLoaded: this.preloadLoaded,
      preloadTotal: this.preloadTotal,
      calibrationProgress: this.calibrationProgress,
      distanceHint: this.gestureDistanceHint,
      activeGestureCue: this.gestureActiveCue,
      heroId: this.heroProfile.id,
      heroForm: this.activeForm?.id ?? 'base',
      heroFormIndex: this.heroFormIndex,
      hasForms: !!this.heroProfile.forms,
      previewHero2Id: this.previewHero2Profile.id,
      previewHero2Form:
        this.previewHero2Profile.forms?.[this.previewHero2FormIndex]?.id ?? 'base',
      previewHero2FormIndex: this.previewHero2FormIndex,
      previewHero2HasForms: !!this.previewHero2Profile.forms,
      waveIndex: this.waveIndex,
      totalWaves: MONSTER_WAVES.length,
      activeTheme: this.arena.getTheme(),
      monsterId: spec.id,
      monsterHp: Math.round(this.monsterHp),
      monsterMaxHp: this.monsterMaxHp,
      monsterSpecialHintKey: fight.specialHintKey,
      heroHp: Math.round(this.heroHp),
      heroMaxHp: this.heroMaxHp,
      guardStamina: Math.round(this.guardStamina),
      energy: Math.round(this.energy),
      score: Math.round(this.score),
      punchChain: this.punchChain.count(this.elapsedTime),
      combo: this.combo,
      maxCombo: this.maxCombo,
      perfectGuards: this.perfectGuards,
      perfectDodges: this.perfectDodges,
      defeatedCount: this.defeatedCount,
      warningTextKey,
      warningUrgency: canWarn ? fight.warningProgress ?? 0 : 0,
      monsterState: fight.state,
      chargeKind,
      chargeProgress,
      discCooldownRatio: THREE.MathUtils.clamp(this.discCooldown / discCdMax, 0, 1),
      beamCooldownRatio: THREE.MathUtils.clamp(this.beamCooldown / BEAM_MAX_COOLDOWN, 0, 1),
      beamClashActive: this.beamClashActive,
      beamClashProgress: this.beamClashProgress,
      grappleActive: this.phase === 'fighting' && this.battleStage === 'grapple',
      grappleProgress: this.grappleProgress,
      transformProgress: this.transformProgress,
      finisherReady: this.isFinisherReady(),
      finisherPhase,
      finisherProgress:
        finisherPhase === 'spread' ? this.finisherSpreadProgress : this.finisherBeamFired ? 1 : 0,
      actionGuide: this.resolveActionGuide(),
      activeSkillBannerKey: this.skillBannerKey,
      counterBonusLeft: Number(this.counterBonusTimer.toFixed(1)),
      lastMoveKey: this.lastMoveKey,
      lastMoveSeq: this.lastMoveSeq,
      practiceMastered: Array.from(this.practiceMasteredSet),
      tracking: this.gestureTracking,
      bodyCoverage: this.gestureCoverage,
      mirroredCenterX: this.gestureMirroredX,
      poseHintKey: this.gestureHintKey,
      timerDanger:
        this.phase === 'fighting' &&
        this.gameMode !== 'practice' &&
        this.heroHp <= this.heroMaxHp * 0.3,
      battleRank: rank,
      badges,
    }
  }

  private emitHud() {
    this.callbacks.onHudUpdate(this.getHudSnapshot())
  }

  public dispose() {
    this.disposed = true
    setIdlePreloadPaused(false)
    this.unsubPreload?.()
    this.unsubPreload = null
    cancelAnimationFrame(this.rafId)
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.syncHeroBeamAudio)
    this.audio.dispose()
    this.effects.dispose()
    this.kaiju.clearCurrentModel()
    this.arena.dispose()
    this.hero.dispose()
    this.previewHero2.dispose()
    this.bloomPass.dispose()
    this.outputPass?.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}
