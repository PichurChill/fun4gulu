<script setup lang="ts">
import { HeldControls, holdKeys, type HeldControl } from '../games/ultraman/heldControls'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { SOLO_HERO_MAX_HP, UltramanGameEngine } from '@/games/ultraman/engine'
import UltraSoundtrack, { randomUltraTrack, rotateUltraTrack } from '@/components/UltraSoundtrack.vue'
import UltraBattlePause from '@/components/UltraBattlePause.vue'
import UltraQualityPicker from '@/components/UltraQualityPicker.vue'
import UltraSettingsButton from '@/components/UltraSettingsButton.vue'
import { loadCombatFeelMode, saveCombatFeelMode, type CombatFeelMode } from '@/games/ultraman/combatFeel'
import { BATTLE_HERO_IDS as HERO_IDS, heroRoleKey, HERO_PROFILES } from '@/games/ultraman/heroes'
import { MONSTER_WAVES } from '@/games/ultraman/monsters'
import { drawTacticalSkeleton, UltraPoseTracker } from '@/games/ultraman/poseTracker'
import type { TrackedPose } from '@/games/ultraman/poseTracker'
import { loadQualityPreset, saveQualityPreset, type QualityPreset } from '@/games/ultraman/renderBudget'
import type {
  BattleHudState,
  CombatStyle,
  ConcreteSceneTheme,
  ControlMode,
  FloatingDamageEvent,
  GameMode,
  HeroId,
  HeroStance,
  MenuStagePreset,
  SceneTheme,
  SplitMatchMode,
} from '@/games/ultraman/types'

const router = useRouter()
const { t } = useI18n()

// ---- DOM 引用 ----
const stageRef = ref<HTMLElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const poseCanvasRef = ref<HTMLCanvasElement | null>(null)

// ---- 主机分步菜单与配置状态 ----
type ConsoleMenuStep = 'mode' | 'hero' | 'stage'
const mainEntries = [
  { id: 'solo-kaiju', title: 'onePlayer', desc: 'onePlayerDesc', players: '1P' },
  { id: 'coop-kaiju', title: 'twoPlayerCoop', desc: 'twoPlayerCoopDesc', players: '2P' },
  { id: 'versus', title: 'versusTitle', desc: 'versusDesc', players: '2P' },
  { id: 'rope', title: 'ropeTitle', desc: 'ropeDesc', players: '1–2P' },
  { id: 'dojo', title: 'dojoTitle', desc: 'dojoDesc', players: '1P' },
  { id: 'mocap', title: 'mocapTitle', desc: 'mocapDesc', players: '1P' },
] as const
type MainEntryId = typeof mainEntries[number]['id']
const modeNav = ref<HTMLElement | null>(null)

const menuStep = ref<ConsoleMenuStep>('mode')
const focusedMainEntry = ref<MainEntryId>('solo-kaiju')
const currentEntry = computed(() => mainEntries.find(entry => entry.id === focusedMainEntry.value)!)
const playerCount = ref<1 | 2>(1)
const activeRosterSlot = ref<1 | 2>(1)
const selectedSplitMode = ref<SplitMatchMode>('pvp')
const selectedMode = ref<ControlMode>('camera')
const selectedGameMode = ref<GameMode>('story')
const selectedCombatStyle = ref<CombatStyle>('full')
const selectedHero = ref<HeroId>('tiga')
const selectedHero2 = ref<HeroId>('zero')
const selectedWave = ref(0)
const selectedTheme = ref<SceneTheme>('auto')
const pendingGameMode = ref<GameMode>('story')
const SCENE_THEMES: SceneTheme[] = ['auto', 'city', 'seaside', 'mountain', 'volcano']
const CONCRETE_THEMES: ConcreteSceneTheme[] = ['city', 'seaside', 'mountain', 'volcano']
const muted = ref(false)
const soundtrack = ref(randomUltraTrack())
const qualityPreset = ref<QualityPreset>(loadQualityPreset())
const combatFeelMode = ref<CombatFeelMode>(loadCombatFeelMode())
const showSkeleton = ref(true)
const radarExpanded = ref(false)
const radarMinimized = ref(false)
const showBattleMenu = ref(false)
const showGuide = ref(false)
const camAspect = ref(4 / 3)
const cameraError = ref<string | null>(null)
const startingCamera = ref(false)
const startingBattle = ref(false)
const floatingEvents = ref<FloatingDamageEvent[]>([])

// 胜利合影状态（复刻视频 1 00:00 & 00:10-00:11）
const photoCountdown = ref<number | null>(null)
const photoDataUrl = ref<string | null>(null)
const photoFlash = ref(false)
let photoCountdownTimer: number | null = null

const hud = reactive<BattleHudState>({
  phase: 'menu',
  gameMode: 'story',
  combatStyle: 'full',
  mocapViewAngle: 'front',
  heroStance: 'combat',
  isGuarding: false,
  battleStage: 'melee',
  controlMode: 'camera',
  loadingProgress: 0,
  assetsReady: false,
  switchingTarget: 'init',
  preloadLoaded: 0,
  preloadTotal: 0,
  calibrationProgress: 0,
  distanceHint: 'ok',
  activeGestureCue: 'none',
  heroId: 'tiga',
  heroForm: 'multi',
  heroFormIndex: 0,
  hasForms: true,
  previewHero2Id: 'zero',
  previewHero2Form: 'base',
  previewHero2FormIndex: 0,
  previewHero2HasForms: false,
  waveIndex: 0,
  totalWaves: MONSTER_WAVES.length,
  activeTheme: 'city',
  monsterState: 'idle',
  monsterId: MONSTER_WAVES[0]!.id,
  monsterHp: MONSTER_WAVES[0]!.maxHp,
  monsterMaxHp: MONSTER_WAVES[0]!.maxHp,
  monsterSpecialHintKey: null,
  heroHp: SOLO_HERO_MAX_HP,
  heroMaxHp: SOLO_HERO_MAX_HP,
  guardStamina: 100,
  energy: 100,
  score: 0,
  punchChain: 0,
  combo: 0,
  maxCombo: 0,
  perfectGuards: 0,
  perfectDodges: 0,
  defeatedCount: 0,
  warningTextKey: null,
  warningUrgency: 0,
  chargeKind: null,
  chargeProgress: 0,
  discCooldownRatio: 0,
  beamCooldownRatio: 0,
  beamClashActive: false,
  beamClashProgress: 0.5,
  grappleActive: false,
  grappleProgress: 0.48,
  transformProgress: 0,
  finisherReady: false,
  finisherPhase: 'none',
  finisherProgress: 0,
  actionGuide: null,
  activeSkillBannerKey: null,
  counterBonusLeft: 0,
  lastMoveKey: null,
  lastMoveSeq: 0,
  practiceMastered: [],
  tracking: false,
  bodyCoverage: 'none',
  mirroredCenterX: 0.5,
  poseHintKey: 'hintStandCenter',
  timerDanger: false,
  battleRank: 'A',
  badges: [],
})

const HERO_STATS = {
  tiga: { atk: 84, spd: 86, eng: 88 },
  zero: { atk: 95, spd: 92, eng: 80 },
  dyna: { atk: 90, spd: 82, eng: 84 },
  zeta: { atk: 86, spd: 90, eng: 96 },
  gaia: { atk: 94, spd: 78, eng: 88 },
  blazar: { atk: 96, spd: 94, eng: 82 },
  rosso: { atk: 92, spd: 84, eng: 86 },
  blu: { atk: 82, spd: 95, eng: 94 },
}

function heroStats(id: HeroId) {
  if (id in HERO_STATS) return HERO_STATS[id as keyof typeof HERO_STATS]
  const profile = HERO_PROFILES[id]
  return {
    atk: profile.baseDamageMul * 80,
    spd: profile.baseMoveMul * 80,
    eng: profile.baseEnergyGainMul * 80,
  }
}

const practiceMoves = computed(() => {
  const moves = ['jab', 'hook', 'uppercut', 'chop', 'palm', 'frontKick', 'roundhouse', 'knee', 'guard']
  if (hud.combatStyle === 'full') moves.push('disc', 'beam')
  return moves
})
const recentMoveKey = ref<string | null>(null)
let recentMoveTimer: number | null = null
watch(
  () => hud.lastMoveSeq,
  () => {
    if (!hud.lastMoveKey) return
    recentMoveKey.value = hud.lastMoveKey
    if (recentMoveTimer !== null) window.clearTimeout(recentMoveTimer)
    recentMoveTimer = window.setTimeout(() => {
      recentMoveKey.value = null
      recentMoveTimer = null
    }, 1150)
  },
)

watch(
  () => hud.phase,
  (p) => {
    poseTracker.setHighIntensityCombat(p === 'fighting')
    if (p === 'wave-clear') clearHeldControls()
  },
)

const monsterHpPercent = computed(() =>
  hud.monsterMaxHp > 0 ? Math.max(0, Math.min(100, (hud.monsterHp / hud.monsterMaxHp) * 100)) : 0,
)
const heroHpPercent = computed(() =>
  hud.heroMaxHp > 0 ? Math.max(0, Math.min(100, (hud.heroHp / hud.heroMaxHp) * 100)) : 0,
)
const currentMonsterName = computed(() => t(`message.ultramanView.monsters.${hud.monsterId}`))
const heroHpLabel = computed(
  () => `${t(`message.ultramanView.heroNames.${hud.heroId}`)} · ${t('message.ultramanView.heroHpSuffix')}`,
)
const isPlaying = computed(
  () => hud.phase === 'intro' || hud.phase === 'fighting' || hud.phase === 'wave-clear',
)
const isMocapTest = computed(() => isPlaying.value && hud.gameMode === 'mocap-test')
const activeHeroHex = computed(() => HERO_PROFILES[hud.heroId]?.uiHex ?? '#38e8ff')

const stageLoadingText = computed(() => {
  if (menuStep.value === 'mode') return ''
  if (!hud.assetsReady || hud.switchingTarget === 'init') {
    return t('message.ultramanView.stageInitializing')
  }
  const tag = hud.switchingTarget
  if (!tag) return ''
  if (tag.startsWith('hero:')) {
    const id = tag.slice(5)
    return t('message.ultramanView.switchingAsset', {
      name: t(`message.ultramanView.heroNames.${id}`),
    })
  }
  if (tag.startsWith('hero2:')) {
    const id = tag.slice(6)
    return t('message.ultramanView.switchingAsset', {
      name: t(`message.ultramanView.heroNames.${id}`),
    })
  }
  if (tag.startsWith('monster:')) {
    const id = tag.slice(8)
    return t('message.ultramanView.switchingAsset', {
      name: t(`message.ultramanView.monsters.${id}`),
    })
  }
  if (tag.startsWith('theme:')) {
    const th = tag.slice(6)
    return t('message.ultramanView.switchingAsset', {
      name: t(`message.ultramanView.arenas.${th}`),
    })
  }
  return ''
})

const preloadAllDone = computed(
  () => hud.preloadTotal > 0 && hud.preloadLoaded >= hud.preloadTotal,
)

const primaryStartLabel = computed(() => {
  if (startingCamera.value || startingBattle.value) {
    return t('message.ultramanView.loadingModel')
  }
  if (playerCount.value === 2) {
    return selectedSplitMode.value === 'coop'
      ? t('message.ultramanView.coopStartMatch')
      : t('message.ultramanView.pvpStartMatch')
  }
  if (selectedGameMode.value === 'mocap-test') {
    return t('message.ultramanView.startMocapBtn')
  }
  if (selectedGameMode.value === 'practice') {
    return t('message.ultramanView.startPracticeBtn')
  }
  return t('message.ultramanView.startButton')
})

const activeModeBadgeText = computed(() => {
  if (playerCount.value === 2) {
    return selectedSplitMode.value === 'coop'
      ? t('message.ultramanView.consoleMenu.twoPlayerCoop')
      : t('message.ultramanView.consoleMenu.versusTitle')
  }
  if (selectedGameMode.value === 'mocap-test') {
    return t('message.ultramanView.consoleMenu.mocapTitle')
  }
  if (selectedGameMode.value === 'practice') {
    return t('message.ultramanView.consoleMenu.dojoTitle')
  }
  return t('message.ultramanView.consoleMenu.onePlayer')
})

const stageArenaChoices = computed<SceneTheme[]>(() =>
  playerCount.value === 2 ? CONCRETE_THEMES : SCENE_THEMES,
)

const radarCollapsed = computed(() => radarMinimized.value && !showBattleMenu.value)

const camFrameMode = computed(() => {
  if (selectedMode.value !== 'camera') return 'hidden'
  if (hud.phase === 'calibrating' || hud.phase === 'transform') return 'transform-stage'
  if (hud.phase === 'victory' && !photoDataUrl.value) return 'victory-photo'
  if (isPlaying.value) {
    if (showBattleMenu.value) return 'pause-preview'
    if (radarMinimized.value) return 'battle-minimized'
    return radarExpanded.value ? 'battle-expanded' : 'battle-compact'
  }
  return 'hidden'
})

const hasCenterActionHud = computed(
  () => hud.beamClashActive || hud.grappleActive || hud.finisherPhase !== 'none',
)

const finisherCue = computed(() => {
  if (hud.finisherPhase === 'none') return null
  if (hud.finisherPhase === 'spread') return {
    state: 'charging',
    percent: Math.round(hud.finisherProgress * 100),
    prompt: selectedMode.value === 'keyboard' ? 'chargeKey' : 'chargeCam',
  }
  if (hud.finisherProgress >= 1) return { state: 'firing', percent: 100, prompt: null }
  return {
    state: 'ready',
    percent: 100,
    prompt: hud.heroId === 'gaia' ? null : selectedMode.value === 'keyboard' ? 'fireKey' : 'fireCam',
  }
})

const stageChipText = computed(() => {
  if (hud.gameMode === 'mocap-test') {
    return t('message.ultramanView.mocapTestBadge')
  }
  if (hud.gameMode === 'practice') {
    return t('message.ultramanView.practiceBadge')
  }
  if (hud.combatStyle === 'melee-only') {
    return t('message.ultramanView.meleeOnlyBadge')
  }
  if (hud.battleStage === 'ranged' || hud.battleStage === 'transition-ranged') {
    return t('message.ultramanView.stages.ranged')
  }
  if (hud.battleStage === 'grapple' || hud.battleStage === 'grapple-finish') {
    return t('message.ultramanView.stages.grapple')
  }
  if (hud.battleStage === 'finisher-spread' || hud.battleStage === 'finisher-beam') {
    return t('message.ultramanView.stages.finisher')
  }
  return t('message.ultramanView.stages.melee')
})

const actionCoachMeta = computed(() => {
  const g = hud.actionGuide
  if (!g) return null
  const isKey = selectedMode.value === 'keyboard'
  const keyMap = {
    transform: ['transformTitle', isKey ? 'transformKey' : 'transformCam', 'cyan'],
    punch: ['punchTitle', isKey ? 'punchKey' : 'punchCam', 'gold'],
    guard: ['guardTitle', isKey ? 'guardKey' : 'guardCam', 'alert'],
    'dodge-shoot': ['dodgeShootTitle', isKey ? 'dodgeShootKey' : 'dodgeShootCam', 'cyan'],
    'crouch-dodge': ['crouchDodgeTitle', isKey ? 'crouchDodgeKey' : 'crouchDodgeCam', 'alert'],
    'jump-dodge': ['jumpDodgeTitle', isKey ? 'jumpDodgeKey' : 'jumpDodgeCam', 'cyan'],
    grapple: ['grappleTitle', isKey ? 'grappleKey' : 'grappleCam', 'fire'],
    'beam-spread': ['beamSpreadTitle', isKey ? 'beamSpreadKey' : 'beamSpreadCam', 'rainbow'],
    'beam-fire': hud.heroId === 'gaia'
      ? ['photonEdgeTitle', 'photonEdgeDesc', 'rainbow']
      : ['beamFireTitle', isKey ? 'beamFireKey' : 'beamFireCam', 'rainbow'],
    'kick-break': ['kickBreakTitle', isKey ? 'kickBreakKey' : 'kickBreakCam', 'fire'],
    'disc-illusion': ['discIllusionTitle', isKey ? 'discIllusionKey' : 'discIllusionCam', 'cyan'],
  } as const
  const [titleK, descK, tone] = keyMap[g]
  return {
    kind: g,
    title: t(`message.ultramanView.coach.${titleK}`),
    desc: t(`message.ultramanView.coach.${descK}`),
    tone,
  }
})

const warningMessage = computed(() => {
  if (!hud.warningTextKey) return ''
  const group = selectedMode.value === 'keyboard' ? 'warningsKey' : 'warnings'
  return t(`message.ultramanView.${group}.${hud.warningTextKey}`)
})

const energyStatusText = computed(() => {
  const isKey = selectedMode.value === 'keyboard'
  if (hud.energy >= 100) {
    return t(`message.ultramanView.${isKey ? 'energyFullKey' : 'energyFull'}`)
  }
  if (hud.energy >= 35) {
    return t(`message.ultramanView.${isKey ? 'energyReadyKey' : 'energyReady'}`)
  }
  return `${hud.energy}%`
})

const moveGuideItems = computed(() => {
  const prefix = selectedMode.value === 'keyboard' ? 'keyMoves' : 'moves'
  const keys =
    selectedCombatStyle.value === 'melee-only'
      ? ['punch', 'jump', 'dodge', 'guard', ...(hud.hasForms ? ['form'] : [])]
      : ['punch', 'jump', 'dodge', 'guard', 'disc', ...(hud.hasForms ? ['form'] : []), 'beam']
  return keys.map((k) => ({
    key: k,
    name: t(`message.ultramanView.${prefix}.${k}`),
    desc: t(`message.ultramanView.${prefix}.${k}Desc`),
    isUltimate: k === 'beam',
  }))
})

// ---- 运行时句柄 ----
let engine: UltramanGameEngine | null = null
const poseTracker = new UltraPoseTracker()
let poseCtx: CanvasRenderingContext2D | null = null
let latestRadar: { pose: TrackedPose | null; width: number; height: number } | null = null
let radarFrame: number | null = null
let lastRadarPaint = -Infinity
const compactRadar = window.matchMedia('(pointer: coarse)').matches
const held = new HeldControls()
const heldView = reactive({ lean: 0, guard: false, crouch: false, spread: false })
const floatTimers = new Map<number, number>()

function paintRadar() {
  radarFrame = null
  const canvas = poseCanvasRef.value
  if (!canvas || !latestRadar || radarCollapsed.value || document.hidden) return
  const { pose, width, height } = latestRadar
  lastRadarPaint = performance.now()
  if (width > 0 && height > 0) {
    const targetW = width >= height ? 320 : 240
    const targetH = Math.max(120, Math.round((targetW * height) / width))
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
  }
  if (poseCtx?.canvas !== canvas) poseCtx = canvas.getContext('2d')
  if (!poseCtx) return
  drawTacticalSkeleton(
    poseCtx, canvas.width, canvas.height,
    [pose?.landmarks], showSkeleton.value && hud.phase !== 'victory', false,
    [pose?.leftHandLandmarks, pose?.rightHandLandmarks],
    { distanceHint: hud.distanceHint, activeCue: hud.activeGestureCue, chargeProgress: hud.chargeProgress },
  )
}

function scheduleRadar(force = false) {
  if (radarCollapsed.value || radarFrame !== null || !latestRadar) return
  if (!force && compactRadar && performance.now() - lastRadarPaint < 46) return
  radarFrame = requestAnimationFrame(paintRadar)
}

watch([radarCollapsed, showSkeleton], () => scheduleRadar(true))

watch(qualityPreset, (preset) => {
  saveQualityPreset(preset)
  engine?.setQualityPreset(preset)
})

watch(combatFeelMode, (mode) => {
  saveCombatFeelMode(mode)
  engine?.setCombatFeelMode(mode)
})

poseTracker.onPoses = (poses, now, width, height) => {
  const primary = poses[0] ?? null
  if (width > 0 && height > 0) {
    const nextAspect = width / height
    if (Math.abs(camAspect.value - nextAspect) > 0.01) camAspect.value = nextAspect
  }
  engine?.feedPoseLandmarks(
    primary?.landmarks ?? null,
    primary?.worldLandmarks ?? null,
    now,
    width,
    height,
    undefined,
    primary
      ? {
          left: primary.leftHandLandmarks,
          leftWorld: primary.leftHandWorldLandmarks,
          right: primary.rightHandLandmarks,
          rightWorld: primary.rightHandWorldLandmarks,
        }
      : null,
  )
  // 同步推理返回后先交输入，雷达只画最新数据，折叠时不占绘制预算。
  const resized = latestRadar?.width !== width || latestRadar.height !== height
  latestRadar = { pose: primary, width, height }
  scheduleRadar(resized || !primary)
}

poseTracker.onError = (err) => {
  handleExitToMenu()
  cameraError.value = err instanceof Error ? err.message : String(err)
}

function clearPhotoTimers() {
  if (photoCountdownTimer !== null) {
    window.clearInterval(photoCountdownTimer)
    photoCountdownTimer = null
  }
  photoCountdown.value = null
}

function stopCameraTracking() {
  cameraRequest++
  startingCamera.value = false
  clearPhotoTimers()
  poseTracker.stop(videoRef.value)
  latestRadar = null
  lastRadarPaint = -Infinity
  if (radarFrame !== null) cancelAnimationFrame(radarFrame)
  radarFrame = null
  if (poseCtx && poseCanvasRef.value) {
    poseCtx.clearRect(0, 0, poseCanvasRef.value.width, poseCanvasRef.value.height)
  }
}

// 进入胜利合影阶段时自动开启 3-2-1 拍照倒计时（摄像头模式），并在每次打完后自动换新战斗曲
watch(
  () => hud.phase,
  (next, prev) => {
    clearPhotoTimers()
    photoDataUrl.value = null
    if (!isPlaying.value) showBattleMenu.value = false
    const finishedWave =
      prev === 'wave-clear' &&
      (next === 'loading' || next === 'intro' || next === 'fighting' || next === 'menu')
    if (finishedWave || next === 'victory' || next === 'defeat') {
      soundtrack.value = rotateUltraTrack(soundtrack.value)
    }
    if (next === 'victory' && selectedMode.value === 'camera') {
      startPhotoCountdown()
    } else if (next === 'defeat') {
      stopCameraTracking()
    }
  },
)

function startPhotoCountdown() {
  clearPhotoTimers()
  photoDataUrl.value = null
  photoCountdown.value = 3
  photoCountdownTimer = window.setInterval(() => {
    if (photoCountdown.value === null) return
    if (photoCountdown.value <= 1) {
      clearPhotoTimers()
      captureVictoryPhoto()
    } else {
      photoCountdown.value -= 1
    }
  }, 1000)
}

/** 合成 3D 英雄星空舞台 + 右侧真人镜像画面 + 光之战士相框纪念照 */
function captureVictoryPhoto() {
  if (!engine) return
  const stageCanvas = engine.getSnapshotCanvas()
  const out = document.createElement('canvas')
  out.width = 1280
  out.height = 720
  const ctx = out.getContext('2d')
  if (!ctx) return

  // 绘制 3D 英雄与星空背景（按等比 cover 居中绘制，防止手机竖屏画布被横向拉扁）
  const sW = stageCanvas.width || out.width
  const sH = stageCanvas.height || out.height
  const sAspect = sW / sH
  const oAspect = out.width / out.height
  let ssx = 0
  let ssy = 0
  let ssw = sW
  let ssh = sH
  if (sAspect > oAspect) {
    ssw = sH * oAspect
    ssx = (sW - ssw) * 0.5
  } else {
    ssh = sW / oAspect
    ssy = (sH - ssh) * 0.5
  }
  ctx.drawImage(stageCanvas, ssx, ssy, ssw, ssh, 0, 0, out.width, out.height)

  // 若摄像头在线，把玩家镜像画面合成至右侧昭和剧照相框
  const video = videoRef.value
  if (selectedMode.value === 'camera' && video && video.readyState >= 2 && video.videoWidth > 0) {
    const boxW = 446
    const boxH = 506
    const boxX = out.width - boxW - 76
    const boxY = (out.height - boxH) * 0.5 - 8

    // 和纸相框衬底 + 版墨硬阴影
    ctx.fillStyle = '#282119'
    ctx.fillRect(boxX - 4, boxY - 4, boxW + 20, boxH + 20)
    ctx.fillStyle = '#f4e3ba'
    ctx.fillRect(boxX - 10, boxY - 10, boxW + 20, boxH + 20)

    ctx.save()
    ctx.beginPath()
    ctx.rect(boxX, boxY, boxW, boxH)
    ctx.clip()

    const vAspect = video.videoWidth / video.videoHeight
    const bAspect = boxW / boxH
    let sx = 0
    let sy = 0
    let sw = video.videoWidth
    let sh = video.videoHeight
    if (vAspect > bAspect) {
      sw = video.videoHeight * bAspect
      sx = (video.videoWidth - sw) * 0.5
    } else {
      sh = video.videoWidth / bAspect
      sy = (video.videoHeight - sh) * 0.5
    }
    ctx.translate(boxX + boxW, boxY)
    ctx.scale(-1, 1)
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, boxW, boxH)
    ctx.restore()

    ctx.strokeStyle = '#27241e'
    ctx.lineWidth = 3
    ctx.strokeRect(boxX, boxY, boxW, boxH)
    ctx.strokeRect(boxX - 10, boxY - 10, boxW + 20, boxH + 20)
  }

  // 昭和海报式和纸外框与双墨内线
  ctx.strokeStyle = '#f4e3ba'
  ctx.lineWidth = 22
  ctx.strokeRect(11, 11, out.width - 22, out.height - 22)
  ctx.strokeStyle = '#27241e'
  ctx.lineWidth = 3
  ctx.strokeRect(22, 22, out.width - 44, out.height - 44)
  ctx.lineWidth = 1.5
  ctx.strokeRect(28, 28, out.width - 56, out.height - 56)

  // 底部和纸战报印签 + 朱红战评印章
  const stripX = 44
  const stripY = out.height - 96
  const stripW = 620
  const stripH = 54
  ctx.fillStyle = '#282119'
  ctx.fillRect(stripX + 5, stripY + 5, stripW, stripH)
  ctx.fillStyle = '#f4e3ba'
  ctx.fillRect(stripX, stripY, stripW, stripH)
  ctx.strokeStyle = '#27241e'
  ctx.lineWidth = 2
  ctx.strokeRect(stripX, stripY, stripW, stripH)

  ctx.fillStyle = '#a32718'
  ctx.fillRect(stripX + 8, stripY + 8, 92, stripH - 16)
  ctx.fillStyle = '#fff0cb'
  ctx.font = '900 20px Georgia, serif'
  ctx.fillText(`RANK ${hud.battleRank}`, stripX + 18, stripY + 34)

  ctx.fillStyle = '#27241e'
  ctx.font = '900 23px "Songti SC", "Hiragino Mincho ProN", Georgia, serif'
  ctx.fillText(
    `${t(`message.ultramanView.heroNames.${hud.heroId}`)} · SCORE ${hud.score} · MAX ${hud.maxCombo} COMBO`,
    stripX + 114,
    stripY + 35,
  )

  photoDataUrl.value = out.toDataURL('image/png')
  engine.audio.playShutter()
  photoFlash.value = true
  window.setTimeout(() => {
    photoFlash.value = false
  }, 260)
}

function downloadVictoryPhoto() {
  if (!photoDataUrl.value) captureVictoryPhoto()
  if (!photoDataUrl.value) return
  const link = document.createElement('a')
  link.href = photoDataUrl.value
  link.download = `ultraman-${hud.heroId}-victory.png`
  link.click()
}

function selectHero(id: HeroId) {
  engine?.audio.playHeroSelection(id)
  if (selectedHero.value === id) return
  selectedHero.value = id
  void engine?.setHero(id)
}

function selectHero2(id: HeroId) {
  engine?.audio.playHeroSelection(id)
  if (selectedHero2.value === id) return
  selectedHero2.value = id
  void engine?.setPreviewHero2(id)
}

/** 街霸/马里奥赛车式共享花名册点选：单人直选 P1，双人按当前光标槽选人 */
function pickRosterHero(id: HeroId) {
  if (playerCount.value === 2 && activeRosterSlot.value === 2) {
    selectHero2(id)
  } else {
    selectHero(id)
  }
}

function stepHeroSelection(slot: 1 | 2, delta: -1 | 1) {
  const cur = slot === 1 ? selectedHero.value : selectedHero2.value
  const idx = HERO_IDS.indexOf(cur)
  const next = HERO_IDS[(idx + delta + HERO_IDS.length) % HERO_IDS.length]!
  if (slot === 1) selectHero(next)
  else selectHero2(next)
  document.querySelector(`.roster-tile.${next}`)?.scrollIntoView({ block: 'nearest' })
}

function handlePreviewForm2() {
  engine?.audio.unlock()
  engine?.previewNextForm2()
}

function resolveStagePreset(): MenuStagePreset {
  if (menuStep.value === 'mode') {
    if (focusedMainEntry.value === 'coop-kaiju') return 'stage-2p-coop'
    if (focusedMainEntry.value === 'versus') return 'stage-2p-pvp'
    if (focusedMainEntry.value === 'mocap') return 'mocap-1p'
    return 'home'
  }
  if (menuStep.value === 'hero') {
    if (playerCount.value === 2) {
      return selectedSplitMode.value === 'coop' ? 'hero-2p-coop' : 'hero-2p-pvp'
    }
    return selectedGameMode.value === 'mocap-test' ? 'mocap-1p' : 'hero-1p'
  }
  // stage 步骤
  if (playerCount.value === 2) {
    return selectedSplitMode.value === 'coop' ? 'stage-2p-coop' : 'stage-2p-pvp'
  }
  return selectedGameMode.value === 'mocap-test' ? 'mocap-1p' : 'stage-1p'
}

function syncMenuStagePreset() {
  void engine?.setMenuStagePreset(resolveStagePreset())
}

function focusMainEntry(entry: MainEntryId) {
  if (focusedMainEntry.value === entry) return
  focusedMainEntry.value = entry
}

function enterMainEntry(entry: MainEntryId) {
  if (entry === 'rope') { void router.push({ name: 'ultraman-rope' }); return }
  if (!engine) initializeBattleStage()
  engine?.audio.unlock()
  focusedMainEntry.value = entry
  if (entry === 'solo-kaiju') {
    playerCount.value = 1
    selectedGameMode.value = 'story'
    engine?.setMenuPreviewMode('story')
  } else if (entry === 'coop-kaiju') {
    playerCount.value = 2
    selectedSplitMode.value = 'coop'
    if (selectedTheme.value === 'auto') selectedTheme.value = 'city'
  } else if (entry === 'versus') {
    playerCount.value = 2
    selectedSplitMode.value = 'pvp'
    if (selectedTheme.value === 'auto') selectedTheme.value = 'city'
  } else if (entry === 'dojo') {
    playerCount.value = 1
    selectedGameMode.value = 'practice'
    engine?.setMenuPreviewMode('practice')
  } else {
    playerCount.value = 1
    selectedGameMode.value = 'mocap-test'
    selectedMode.value = 'camera'
    engine?.setControlMode('camera')
    engine?.setMenuPreviewMode('mocap-test')
  }
  activeRosterSlot.value = 1
  menuStep.value = 'hero'
  syncMenuStagePreset()
}

function goMenuStep(step: ConsoleMenuStep) {
  if (startingCamera.value) stopCameraTracking()
  if (step === 'stage' && playerCount.value === 1 && selectedGameMode.value === 'mocap-test') {
    void handleConsoleLaunch()
    return
  }
  cameraError.value = null
  showGuide.value = false
  menuStep.value = step
  syncMenuStagePreset()
}

function goPrevMenuStep() {
  if (startingCamera.value) stopCameraTracking()
  cameraError.value = null
  showGuide.value = false
  if (menuStep.value === 'stage') {
    menuStep.value = 'hero'
  } else if (menuStep.value === 'hero') {
    menuStep.value = 'mode'
  } else {
    handleGoHome()
    return
  }
  syncMenuStagePreset()
}

async function handleConsoleLaunch(overrideMode?: ControlMode) {
  if (overrideMode) {
    selectedMode.value = overrideMode
    engine?.setControlMode(overrideMode)
  }
  if (playerCount.value === 2) {
    const concreteTheme: ConcreteSceneTheme =
      selectedTheme.value === 'auto' ? 'city' : selectedTheme.value
    await router.push({
      path: '/ultraman/split',
      query: {
        autostart: '1',
        splitMode: selectedSplitMode.value,
        p1: selectedHero.value,
        p2: selectedHero2.value,
        f1: String(hud.heroFormIndex),
        f2: String(hud.previewHero2FormIndex),
        combatStyle: selectedCombatStyle.value,
        theme: concreteTheme,
        wave: String(selectedWave.value),
        control: selectedMode.value,
      },
    })
    return
  }
  await handleStartBattle(overrideMode, selectedGameMode.value)
}

function selectControlMode(mode: ControlMode) {
  if (mode !== selectedMode.value && startingCamera.value) stopCameraTracking()
  selectedMode.value = mode
  engine?.setControlMode(mode)
}

function selectCombatStyle(style: CombatStyle) {
  selectedCombatStyle.value = style
  engine?.setCombatStyle(style)
}

function setMocapAngle(angle: 'front' | 'back') {
  engine?.setMocapViewAngle(angle)
}

function setPreviewStance(stance: HeroStance) {
  engine?.setPreviewStance(stance)
}

function switchMocapHero(id: HeroId) {
  if (selectedHero.value === id) return
  selectedHero.value = id
  engine?.audio.unlock()
  void engine?.switchHeroInMocap(id)
}

function selectWave(idx: number) {
  selectedWave.value = idx
  void engine?.previewWave(idx)
}

function selectSceneTheme(theme: SceneTheme) {
  selectedTheme.value = theme
  void engine?.setSceneTheme(theme, selectedWave.value)
}

function cycleActiveArena() {
  const curIdx = CONCRETE_THEMES.indexOf(hud.activeTheme)
  const next = CONCRETE_THEMES[(curIdx + 1) % CONCRETE_THEMES.length]!
  selectedTheme.value = next
  void engine?.setSceneTheme(next, hud.waveIndex)
}

function handlePreviewForm() {
  engine?.audio.unlock()
  engine?.previewNextForm()
}

// ---- 游戏流程控制 ----
let cameraRequest = 0
async function handleStartBattle(overrideMode?: ControlMode, gameMode: GameMode = selectedGameMode.value) {
  if (!engine || startingCamera.value || startingBattle.value) return
  pendingGameMode.value = gameMode
  selectedGameMode.value = gameMode
  if (overrideMode) {
    selectedMode.value = overrideMode
    engine.setControlMode(overrideMode)
  }
  cameraError.value = null
  showGuide.value = false
  photoDataUrl.value = null
  engine.audio.unlock()

  stopCameraTracking()

  if (selectedMode.value === 'camera') {
    const request = cameraRequest
    startingCamera.value = true
    try {
      await poseTracker.start(videoRef.value!, 1)
      if (request !== cameraRequest) return
    } catch (err: unknown) {
      if (request !== cameraRequest) return
      stopCameraTracking()
      cameraError.value = err instanceof Error ? err.message : String(err)
      return
    }
    startingCamera.value = false
  }

  startingBattle.value = true
  try {
    await engine.startGame(
      selectedMode.value,
      selectedWave.value,
      selectedTheme.value,
      gameMode,
      selectedCombatStyle.value,
    )
  } finally {
    startingBattle.value = false
  }
}

function handleSkipCalibration() {
  engine?.skipCalibration()
}

function handleTriggerFinisher() {
  engine?.triggerManualFinisher()
}

function handleExitToMenu() {
  showBattleMenu.value = false
  stopCameraTracking()
  clearHeldControls()
  engine?.stopToMenu()
}

function handleGoHome() {
  stopCameraTracking()
  engine?.stopToMenu()
  void router.push('/')
}

function toggleMute() {
  muted.value = !muted.value
  engine?.setMuted(muted.value)
}

function handleRecenter() {
  if (showBattleMenu.value) setBattlePaused(false)
  engine?.recenter(latestRadar?.pose?.mirroredCenterX)
}

function handleSkipTransform() {
  engine?.triggerManualTransform()
}

// ---- 键盘控制 ----
function syncHeld(cancelStep = false) {
  const lean = held.lean, guard = held.has('guard'), crouch = held.has('crouch')
  const spread = held.has('beam') && (hud.finisherPhase === 'spread' ||
    (hud.finisherPhase === 'beam' && heldView.spread))
  if (lean !== heldView.lean || cancelStep) engine?.setManualLean(lean, cancelStep)
  if (guard !== heldView.guard) engine?.setManualGuard(guard)
  if (crouch !== heldView.crouch) engine?.setManualCrouch(crouch)
  if (spread !== heldView.spread) engine?.setManualSpread(spread)
  Object.assign(heldView, { lean, guard, crouch, spread })
}

function pressHeld(source: string | number, action: HeldControl) {
  const first = held.press(source, action)
  if (first && action === 'beam') engine?.triggerManualBeam()
  syncHeld()
}

function onHoldPointer(e: PointerEvent, action: HeldControl) {
  if (e.button !== 0) return
  ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  pressHeld(e.pointerId, action)
}
function releasePointer(e: PointerEvent) {
  if (held.release(e.pointerId)) syncHeld()
}

function onKeyDown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
  // 主机风格菜单键盘导航（上下方向键切模式 / Enter 确认 / Esc 返回上一步）
  if (hud.phase === 'menu') {
    if (e.code === 'Escape') {
      e.preventDefault()
      if (!e.repeat) {
        if (showGuide.value) showGuide.value = false
        else goPrevMenuStep()
      }
      return
    }
    if (showGuide.value) return
    if (e.code === 'Enter' && e.repeat) {
      e.preventDefault()
      return
    }
    const focusedButton = e.target instanceof Element && e.target.closest('button')
    if (e.code === 'Enter' && focusedButton) return
    if (menuStep.value === 'mode') {
      const order: MainEntryId[] = mainEntries.map(entry => entry.id)
      const idx = order.indexOf(focusedMainEntry.value)
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault()
        const delta = e.code === 'ArrowDown' ? 1 : -1
        const next = (idx + delta + order.length) % order.length
        modeNav.value?.querySelectorAll('button')[next]?.focus()
        focusMainEntry(order[next]!)
      } else if (e.code === 'Enter') {
        e.preventDefault()
        enterMainEntry(focusedMainEntry.value)
      }
    } else if (menuStep.value === 'hero') {
      // 街霸/拳皇式双人独立按键抢选：P1 用 A/D，P2 用 ←/→；单人模式下 A/D 与 ←/→ 均可切人
      if (e.code === 'KeyA') {
        e.preventDefault()
        activeRosterSlot.value = 1
        stepHeroSelection(1, -1)
      } else if (e.code === 'KeyD') {
        e.preventDefault()
        activeRosterSlot.value = 1
        stepHeroSelection(1, 1)
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault()
        if (playerCount.value === 2) activeRosterSlot.value = 2
        stepHeroSelection(playerCount.value === 2 ? 2 : 1, -1)
      } else if (e.code === 'ArrowRight') {
        e.preventDefault()
        if (playerCount.value === 2) activeRosterSlot.value = 2
        stepHeroSelection(playerCount.value === 2 ? 2 : 1, 1)
      } else if (e.code === 'Enter') {
        e.preventDefault()
        goMenuStep('stage')
      }
    } else if (e.code === 'Enter') {
      e.preventDefault()
      void handleConsoleLaunch()
    }
    return
  }
  if (!engine) return
  if (e.code === 'Escape' && isPlaying.value && !isMocapTest.value) {
    e.preventDefault()
    if (!e.repeat) setBattlePaused(!showBattleMenu.value)
    return
  }
  if (showBattleMenu.value) return
  if (hud.phase === 'calibrating') {
    if (['Space', 'Enter'].includes(e.code)) {
      e.preventDefault()
      if (!e.repeat) engine.skipCalibration()
    }
    return
  }
  if (hud.phase === 'transform') {
    if (['Space', 'Enter', 'KeyJ', 'KeyK'].includes(e.code)) {
      e.preventDefault()
      if (!e.repeat) engine.triggerManualTransform()
    }
    return
  }
  if (hud.phase !== 'fighting') return
  if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.code)) {
    e.preventDefault()
  }
  if (e.repeat) return
  const hold = holdKeys[e.code]
  if (hold) {
    pressHeld(e.code, hold)
    return
  }

  if (e.code === 'KeyW' || e.code === 'ArrowUp') {
    engine.triggerManualJump()
  } else if (e.code === 'KeyJ' || e.code === 'KeyZ') {
    engine.triggerManualPunch('left')
  } else if (e.code === 'KeyK' || e.code === 'KeyX') {
    engine.triggerManualPunch('right')
  } else if (e.code === 'KeyI') {
    engine.triggerManualKick('right')
  } else if (e.code === 'KeyU') {
    engine.triggerManualDisc('right')
  } else if (e.code === 'KeyT') {
    engine.triggerManualTypeSwitch()
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (held.release(e.code)) syncHeld()
}

function clearHeldControls() {
  held.clear()
  syncHeld(true)
}
function setBattlePaused(paused: boolean) {
  clearHeldControls()
  engine?.setPaused(paused)
  showBattleMenu.value = paused
}
function onWindowBlur() {
  if (isPlaying.value && !isMocapTest.value) setBattlePaused(true)
  else clearHeldControls()
}
function onVisibilityChange() {
  if (document.hidden) onWindowBlur()
  else engine?.resetTracking()
}

// ---- 触屏 / 指针零延迟按钮事件 ----
function onTouchJump() {
  engine?.triggerManualJump()
}
function onTouchPunch(side: 'left' | 'right') {
  engine?.triggerManualPunch(side)
}
function onTouchKick() {
  engine?.triggerManualKick('right')
}
function onTouchDisc() {
  engine?.triggerManualDisc('right')
}
function onFinisherAccessibleClick(e: MouseEvent) {
  if (e.detail === 0) engine?.triggerManualBeam()
}
function onTouchCenterHudDown(e: PointerEvent) {
  if (hud.grappleActive || hud.beamClashActive) {
    engine?.triggerManualPunch('right')
  } else if (hud.finisherPhase !== 'none') {
    onHoldPointer(e, 'beam')
  }
}
function onTouchTypeSwitch() {
  engine?.triggerManualTypeSwitch()
}

function initializeBattleStage() {
  if (!stageRef.value) return

  engine = new UltramanGameEngine(stageRef.value, {
    onHudUpdate: (next) => {
      // 逐键差异更新，避免未变化字段高频触发 Vue 响应式重排
      const target = hud as unknown as Record<string, unknown>
      const source = next as unknown as Record<string, unknown>
      for (const key of Object.keys(source)) {
        const val = source[key]
        if (Array.isArray(val)) {
          const prev = target[key]
          if (
            !Array.isArray(prev) ||
            prev.length !== val.length ||
            val.some((v, idx) => v !== prev[idx])
          ) {
            target[key] = val
          }
        } else if (target[key] !== val) {
          target[key] = val
        }
      }
    },
    onFloatingText: (evt) => {
      floatingEvents.value.push(evt)
      const timer = window.setTimeout(() => {
        floatingEvents.value = floatingEvents.value.filter((item) => item.id !== evt.id)
        floatTimers.delete(evt.id)
      }, 920)
      floatTimers.set(evt.id, timer)
    },
  })

  engine.setQualityPreset(qualityPreset.value)
  engine.setCombatFeelMode(combatFeelMode.value)
  engine.setMuted(muted.value)
  void engine.preloadBaseAssets()
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('pointerup', releasePointer, true)
  window.addEventListener('pointercancel', releasePointer, true)
  window.addEventListener('lostpointercapture', releasePointer, true)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('pointerup', releasePointer, true)
  window.removeEventListener('pointercancel', releasePointer, true)
  window.removeEventListener('lostpointercapture', releasePointer, true)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  for (const timer of floatTimers.values()) {
    window.clearTimeout(timer)
  }
  floatTimers.clear()
  if (recentMoveTimer !== null) {
    window.clearTimeout(recentMoveTimer)
    recentMoveTimer = null
  }
  stopCameraTracking()
  engine?.dispose()
  engine = null
})
</script>

<template>
  <div
    class="ultra-cockpit"
    :class="{ 'battle-layout': isPlaying && !isMocapTest }"
    :style="{ '--hero-accent': activeHeroHex }"
  >
    <!-- 3D 战斗画布与场景特效 -->
    <div ref="stageRef" class="stage-canvas-wrap" />
    <div class="cinema-vignette" aria-hidden="true" />

    <!-- 拍照闪光幕 -->
    <div v-if="photoFlash" class="shutter-flash" />

    <!-- 伤害与特技飘字层 -->
    <div class="floating-layer" aria-hidden="true">
      <div
        v-for="evt in floatingEvents"
        :key="evt.id"
        class="floating-text"
        :class="evt.kind"
        :style="{
          left: evt.x + '%',
          top: evt.y + '%',
          color: evt.color,
          '--fscale': evt.scale,
          '--drift-x': (evt.driftX ?? 0) + 'px',
        }"
      >
        {{ evt.text }}
      </div>
    </div>

    <!-- 摄像头窗在开场、战斗与合影阶段切换位置 -->
    <div v-show="camFrameMode !== 'hidden'" class="live-cam-frame" :class="camFrameMode">
      <div v-if="isPlaying && selectedMode === 'camera'" class="radar-header">
        <span class="radar-badge" :class="hud.bodyCoverage">
          {{
            hud.bodyCoverage === 'full'
              ? t('message.ultramanView.bodySyncFull')
              : hud.bodyCoverage === 'upper'
                ? t('message.ultramanView.bodySyncUpper')
                : t('message.ultramanView.bodySyncNone')
          }}
        </span>
        <div v-if="!showBattleMenu" class="radar-header-actions">
          <button
            v-if="!radarMinimized"
            type="button"
            class="radar-zoom-btn"
            @click="radarExpanded = !radarExpanded"
          >
            {{ radarExpanded ? '−' : '+' }}
          </button>
          <button
            type="button"
            class="radar-zoom-btn"
            @click="radarMinimized = !radarMinimized"
          >
            {{ radarMinimized ? '▲' : '▼' }}
          </button>
        </div>
      </div>
      <div
        class="radar-viewport"
        :class="{ collapsed: isPlaying && radarCollapsed }"
        :style="isPlaying && !radarCollapsed ? { '--radar-aspect': camAspect } : undefined"
      >
        <video ref="videoRef" autoplay playsinline muted class="radar-video" />
        <canvas ref="poseCanvasRef" width="320" height="240" class="radar-skeleton" />
        <div v-if="hud.phase === 'victory' && photoCountdown !== null" class="photo-countdown-num">
          {{ photoCountdown }}
        </div>
      </div>
      <div v-if="isPlaying && selectedMode === 'camera' && !radarCollapsed" class="radar-footer" :class="{ tracked: hud.tracking }">
        <span class="radar-dot" />
        <span class="radar-hint">
          {{
            showBattleMenu && hud.tracking
              ? t(`message.ultramanView.distanceHints.${hud.distanceHint}`)
              : t(`message.ultramanView.hints.${hud.poseHintKey}`)
          }}
        </span>
      </div>
      <div v-if="isPlaying && hud.chargeKind && hud.chargeProgress > 0.05" class="radar-charge-track">
        <div
          class="radar-charge-fill"
          :class="hud.chargeKind"
          :style="{ width: Math.round(hud.chargeProgress * 100) + '%' }"
        />
      </div>
    </div>

    <!-- ================= 开场站位校准浮层（可随时跳过） ================= -->
    <div v-if="hud.phase === 'calibrating'" class="transform-overlay">
      <div class="transform-guide-card calibrate-card">
        <div class="distance-pill" :class="hud.distanceHint">
          {{ hud.tracking ? t(`message.ultramanView.distanceHints.${hud.distanceHint}`) : t('message.ultramanView.hints.hintStandCenter') }}
        </div>
        <div class="transform-guide-title">{{ t('message.ultramanView.calibrateTitle') }}</div>
        <div class="transform-guide-desc">{{ t('message.ultramanView.calibrateDesc') }}</div>
        <div class="transform-bar-bg">
          <div
            class="transform-bar-fg"
            :style="{ width: Math.round(hud.calibrationProgress * 100) + '%' }"
          />
        </div>
        <button type="button" class="sortie-cta compact" @click="handleSkipCalibration">
          <span class="sortie-cta-label">{{ t('message.ultramanView.calibrateSkip') }}</span>
        </button>
      </div>
    </div>

    <!-- ================= 幕 0：宇宙星海体感变身仪式 ================= -->
    <div v-if="hud.phase === 'transform'" class="transform-overlay">
      <div class="transform-guide-card">
        <svg class="silhouette-svg transform-pose" viewBox="0 0 120 170" aria-hidden="true">
          <circle cx="60" cy="34" r="13" />
          <path d="M52 50 L68 50 L74 96 L46 96 Z" />
          <!-- 右手高举过头顶 -->
          <path class="glow-limb" d="M68 54 L80 28 L86 8" stroke-width="11" stroke-linecap="round" fill="none" />
          <circle class="spark-dot" cx="86" cy="8" r="8" />
          <!-- 左手收腰 -->
          <path d="M52 56 L36 78 L42 96" stroke-width="10" stroke-linecap="round" fill="none" />
          <!-- 双腿稳立 -->
          <path d="M53 96 L44 156 M67 96 L76 156" stroke-width="12" stroke-linecap="round" fill="none" />
        </svg>
        <div class="transform-guide-title">{{ t('message.ultramanView.coach.transformTitle') }}</div>
        <div class="transform-guide-desc">
          {{
            selectedMode === 'camera'
              ? t('message.ultramanView.coach.transformCam')
              : t('message.ultramanView.coach.transformKey')
          }}
        </div>
        <div class="transform-bar-bg">
          <div
            class="transform-bar-fg"
            :style="{ width: Math.round(hud.transformProgress * 100) + '%' }"
          />
        </div>
        <button type="button" class="sortie-cta compact" @click="handleSkipTransform">
          <span class="sortie-cta-label">{{ t('message.ultramanView.coach.transformSkip') }}</span>
        </button>
      </div>
    </div>

    <!-- ================= 主机游戏级分步大厅（Step 1 主菜单 -> Step 2 单/双人3D选角 -> Step 3 战场与出击） ================= -->
    <div v-if="hud.phase === 'menu'" class="console-shell" :class="'step-' + menuStep">
      <!-- 顶部航电条：左返回 + 中央主机步骤面包屑 + 右预热与音效 -->
      <header class="console-topbar">
        <div class="topbar-left">
          <button type="button" class="tac-btn" @click="goPrevMenuStep">
            ‹ {{ menuStep === 'mode' ? t('message.ultramanView.back') : t('message.ultramanView.consoleMenu.prevStep') }}
          </button>
          <div v-if="menuStep !== 'mode'" class="console-steps-bar">
            <button type="button" class="step-crumb done" @click="goMenuStep('mode')">
              <b>01</b> {{ t('message.ultramanView.consoleMenu.stepMode') }}
            </button>
            <span class="step-sep">›</span>
            <button
              type="button"
              class="step-crumb"
              :class="{ active: menuStep === 'hero', done: menuStep === 'stage' }"
              @click="goMenuStep('hero')"
            >
              <b>02</b> {{ t('message.ultramanView.consoleMenu.stepHero') }}
            </button>
            <template v-if="!(playerCount === 1 && selectedGameMode === 'mocap-test')">
              <span class="step-sep">›</span>
              <span class="step-crumb" :class="{ active: menuStep === 'stage' }">
                <b>03</b> {{ t('message.ultramanView.consoleMenu.stepStage') }}
              </span>
            </template>
            <span class="active-mode-chip">{{ activeModeBadgeText }}</span>
          </div>
        </div>

        <div class="topbar-right">
          <div
            v-if="hud.preloadTotal > 0 && !preloadAllDone"
            class="preload-status-pill"
          >
            <span class="mini-spinner" />
            {{ t('message.ultramanView.assetPreloading', { loaded: hud.preloadLoaded, total: hud.preloadTotal }) }}
          </div>
          <UltraQualityPicker v-model:quality="qualityPreset" />
          <UltraSettingsButton v-model:mode="combatFeelMode" />
          <UltraSoundtrack v-model:track="soundtrack" inline playing :muted="muted" />
          <button type="button" class="tac-btn" role="switch" :aria-checked="!muted" :aria-label="t('message.ultramanView.unmute')" @click="toggleMute">
            {{ muted ? t('message.ultramanView.mute') : t('message.ultramanView.unmute') }}
          </button>
        </div>
      </header>

      <!-- 舞台轻量加载提示（首屏加载或切换角色/怪兽/场景时贴近顶中出现，绝不遮挡人物） -->
      <div v-if="stageLoadingText" class="console-loading-toast" role="status" aria-live="polite">
        <span class="mini-spinner bright" />
        <span>{{ stageLoadingText }}</span>
      </div>

      <!-- ================= STEP 1：主机主菜单（左电影菜单栈 · 右 65% 全敞开 3D 实时舞台） ================= -->
      <div v-if="menuStep === 'mode'" class="console-main-screen">
        <div class="main-menu-rail">
          <div class="main-brand-block">
            <span class="poster-series" lang="ja">ウルトラマン</span>
            <h1 class="console-hero-title">
              <span>{{ t('message.ultramanView.consoleMenu.posterTitle') }}</span>
              <b>{{ t('message.ultramanView.consoleMenu.posterSubtitle') }}</b>
            </h1>
          </div>

          <nav ref="modeNav" class="main-mode-stack" :aria-label="t('message.ultramanView.consoleMenu.stepMode')">
            <button
              v-for="entry in mainEntries"
              :key="entry.id"
              type="button"
              class="main-mode-btn"
              :class="{ active: focusedMainEntry === entry.id }"
              @focus="focusMainEntry(entry.id)"
              @mouseenter="focusMainEntry(entry.id)"
              @click="enterMainEntry(entry.id)"
            >
              <strong>{{ t(`message.ultramanView.consoleMenu.${entry.title}`) }}</strong>
              <span class="mode-players">{{ entry.players }}</span>
            </button>
          </nav>
          <p class="mode-description">{{ t(`message.ultramanView.consoleMenu.${currentEntry.desc}`) }}</p>
          <div class="console-foot-hint">{{ t('message.ultramanView.consoleMenu.pressHint') }}</div>
        </div>
      </div>

      <!-- ================= STEP 2：街霸 / 拳皇 / 马里奥赛车式共享中央花名册选角（绝不溢出屏幕） ================= -->
      <div v-else-if="menuStep === 'hero'" class="console-hero-screen">
        <!-- 顶部左右对称战士档案名片 + 中央 VS/CO-OP 徽标（对应下方 3D 双雄实景站位） -->
        <div class="hero-showcase-plates" :class="{ dual: playerCount === 2 }">
          <div
            class="showcase-plate p1"
            :class="{ 'slot-focused': playerCount === 2 && activeRosterSlot === 1 }"
            @click="playerCount === 2 && (activeRosterSlot = 1)"
          >
            <div class="plate-head-row">
              <span class="plate-slot-tag">
                {{ playerCount === 2 ? t('message.ultramanView.consoleMenu.p1Slot') : selectedHero.toUpperCase() }}
              </span>
              <span v-if="playerCount === 2 && activeRosterSlot === 1" class="slot-live-pill p1">
                ● {{ t('message.ultramanView.consoleMenu.selectingNow') }}
              </span>
            </div>
            <div class="plate-name-line">
              <strong>{{ t(`message.ultramanView.heroNames.${selectedHero}`) }}</strong>
              <span v-if="hud.hasForms" class="form-pill" :class="hud.heroForm">
                {{ t(`message.ultramanView.forms.${hud.heroForm}`) }}
              </span>
            </div>
            <div class="plate-role">{{ t(`message.ultramanView.${heroRoleKey(selectedHero)}`) }}</div>
            <div class="plate-stats-row">
              <div class="stat-bar-mini"><span>ATK</span><i><b :style="{ width: heroStats(selectedHero).atk + '%' }" /></i></div>
              <div class="stat-bar-mini spd"><span>SPD</span><i><b :style="{ width: heroStats(selectedHero).spd + '%' }" /></i></div>
              <div class="stat-bar-mini eng"><span>ENG</span><i><b :style="{ width: heroStats(selectedHero).eng + '%' }" /></i></div>
            </div>
            <button
              v-if="hud.hasForms"
              type="button"
              class="form-preview-btn"
              @click.stop="handlePreviewForm"
            >
              ↻ {{ t('message.ultramanView.switchFormPreview') }}
            </button>
          </div>

          <div v-if="playerCount === 2" class="hero-versus-crest" :class="selectedSplitMode">
            <span>{{ selectedSplitMode === 'coop' ? 'CO-OP' : 'VS' }}</span>
          </div>

          <div
            v-if="playerCount === 2"
            class="showcase-plate p2"
            :class="{ 'slot-focused': activeRosterSlot === 2 }"
            @click="activeRosterSlot = 2"
          >
            <div class="plate-head-row p2">
              <span v-if="activeRosterSlot === 2" class="slot-live-pill p2">
                ● {{ t('message.ultramanView.consoleMenu.selectingNow') }}
              </span>
              <span class="plate-slot-tag p2">{{ t('message.ultramanView.consoleMenu.p2Slot') }}</span>
            </div>
            <div class="plate-name-line">
              <span v-if="hud.previewHero2HasForms" class="form-pill" :class="hud.previewHero2Form">
                {{ t(`message.ultramanView.forms.${hud.previewHero2Form}`) }}
              </span>
              <strong>{{ t(`message.ultramanView.heroNames.${selectedHero2}`) }}</strong>
            </div>
            <div class="plate-role">{{ t(`message.ultramanView.${heroRoleKey(selectedHero2)}`) }}</div>
            <div class="plate-stats-row">
              <div class="stat-bar-mini"><span>ATK</span><i><b :style="{ width: heroStats(selectedHero2).atk + '%' }" /></i></div>
              <div class="stat-bar-mini spd"><span>SPD</span><i><b :style="{ width: heroStats(selectedHero2).spd + '%' }" /></i></div>
              <div class="stat-bar-mini eng"><span>ENG</span><i><b :style="{ width: heroStats(selectedHero2).eng + '%' }" /></i></div>
            </div>
            <button
              v-if="hud.previewHero2HasForms"
              type="button"
              class="form-preview-btn"
              @click.stop="handlePreviewForm2"
            >
              ↻ {{ t('message.ultramanView.switchFormPreview') }}
            </button>
          </div>
        </div>

        <!-- 底部正中：共享单排 4 英雄花名册（街霸/马里奥赛车双色光标 + 一键指定 P1/P2） -->
        <div class="console-roster-dock" :class="{ dual: playerCount === 2 }">
          <div v-if="cameraError && selectedGameMode === 'mocap-test'" class="camera-alert inline-alert">
            <div class="camera-alert-text">
              {{ t('message.ultramanView.cameraError') }} {{ cameraError }}
            </div>
            <button
              type="button"
              class="tac-btn warn"
              @click="handleConsoleLaunch('keyboard')"
            >
              {{ t('message.ultramanView.switchToKeyboard') }}
            </button>
          </div>

          <!-- 2P 模式顶部紧凑光标切换条 -->
          <div v-if="playerCount === 2" class="roster-cursor-bar">
            <button
              type="button"
              class="cursor-slot-btn p1"
              :class="{ active: activeRosterSlot === 1 }"
              @click="activeRosterSlot = 1"
            >
              <span class="cursor-badge p1">P1</span>
              <strong>{{ t(`message.ultramanView.heroNames.${selectedHero}`) }}</strong>
              <em v-if="activeRosterSlot === 1">{{ t('message.ultramanView.consoleMenu.selectingNow') }}</em>
            </button>

            <span class="roster-key-hint">{{ t('message.ultramanView.consoleMenu.rosterKeyHint') }}</span>

            <button
              type="button"
              class="cursor-slot-btn p2"
              :class="{ active: activeRosterSlot === 2 }"
              @click="activeRosterSlot = 2"
            >
              <em v-if="activeRosterSlot === 2">{{ t('message.ultramanView.consoleMenu.selectingNow') }}</em>
              <strong>{{ t(`message.ultramanView.heroNames.${selectedHero2}`) }}</strong>
              <span class="cursor-badge p2">P2</span>
            </button>
          </div>

          <!-- 单双人共享选人列表 -->
          <div class="roster-main-row">
            <div class="roster-strip shared">
              <button
                v-for="id in HERO_IDS"
                :key="'shared-' + id"
                type="button"
                :aria-pressed="(activeRosterSlot === 1 ? selectedHero : selectedHero2) === id"
                class="roster-tile shared"
                :class="[
                  id,
                  {
                    'p1-selected': selectedHero === id,
                    'p2-selected': playerCount === 2 && selectedHero2 === id,
                    'both-selected': playerCount === 2 && selectedHero === id && selectedHero2 === id,
                    loading:
                      hud.switchingTarget === 'hero:' + id ||
                      (playerCount === 2 && hud.switchingTarget === 'hero2:' + id),
                  },
                ]"
                @click="pickRosterHero(id)"
              >
                <img class="roster-portrait" :src="`/images/ultraman/roster/${id}.webp`" alt="" />
                <!-- 街霸/马里奥赛车式双色角标（左 P1 冰蓝 · 右 P2 烈焰橙） -->
                <span class="tile-cursor-badges">
                  <span v-if="playerCount === 2 && selectedHero === id" class="cursor-pin p1">
                    P1
                  </span>
                  <span v-if="playerCount === 2 && selectedHero2 === id" class="cursor-pin p2">
                    P2
                  </span>
                </span>

                <span class="tile-top">
                  <strong>{{ t(`message.ultramanView.heroNames.${id}`) }}</strong>
                  <span
                    v-if="
                      hud.switchingTarget === 'hero:' + id ||
                      (playerCount === 2 && hud.switchingTarget === 'hero2:' + id)
                    "
                    class="mini-spinner"
                  />
                  <span v-else class="tile-code">{{ id.toUpperCase() }}</span>
                </span>
              </button>
            </div>

            <button
              type="button"
              class="console-next-cta"
              :class="{ mocap: playerCount === 1 && selectedGameMode === 'mocap-test' }"
              :disabled="startingCamera || startingBattle"
              @click="goMenuStep('stage')"
            >
              <span v-if="startingCamera || startingBattle" class="mini-spinner dark" />
              <span>
                {{
                  playerCount === 1 && selectedGameMode === 'mocap-test'
                    ? primaryStartLabel
                    : t('message.ultramanView.consoleMenu.nextStage')
                }}
              </span>
              <span class="cta-chevron">›</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ================= STEP 3：战场、怪兽与规则确认（上方 65% 全景 3D 战场预览 · 底部宽幅出击甲板） ================= -->
      <div v-else class="console-stage-screen">
        <div class="console-launch-deck">
          <!-- 讨伐目标画廊（1P 讨伐 / 1P 靶场 / 2P 双人打怪兽显示；2P 对决自动隐藏） -->
          <div
            v-if="playerCount === 1 || selectedSplitMode === 'coop'"
            class="deck-section"
          >
            <div class="deck-section-head">
              <span>{{ t('message.ultramanView.selectStage') }}</span>
            </div>
            <div class="kaiju-gallery">
              <button
                v-for="(m, idx) in MONSTER_WAVES"
                :key="'kg-' + m.id"
                type="button"
                class="kaiju-gallery-card"
                :class="{ active: selectedWave === idx, loading: hud.switchingTarget === 'monster:' + m.id }"
                @click="selectWave(idx)"
              >
                <div class="kg-top">
                  <span class="kaiju-idx">{{ String(idx + 1).padStart(2, '0') }}</span>
                  <span v-if="hud.switchingTarget === 'monster:' + m.id" class="mini-spinner" />
                  <span v-else class="kaiju-hp">{{ m.maxHp }} HP</span>
                </div>
                <strong class="kg-name">{{ t(`message.ultramanView.monsters.${m.id}`) }}</strong>
              </button>
            </div>
          </div>

          <!-- 紧凑一行三组参数：战斗规则 | 实景战场 | 操控方式 -->
          <div class="launch-options-bar">
            <div class="opt-cluster">
              <span class="opt-lbl">{{ t('message.ultramanView.combatStyleLabel') }}</span>
              <div class="opt-pills">
                <button
                  type="button"
                  class="opt-pill"
                  :class="{ active: selectedCombatStyle === 'full' }"
                  @click="selectCombatStyle('full')"
                >
                  {{ t('message.ultramanView.combatFull') }}
                </button>
                <button
                  type="button"
                  class="opt-pill melee"
                  :class="{ active: selectedCombatStyle === 'melee-only' }"
                  @click="selectCombatStyle('melee-only')"
                >
                  {{ t('message.ultramanView.combatMeleeOnly') }}
                </button>
              </div>
            </div>

            <div class="opt-cluster">
              <span class="opt-lbl">{{ t('message.ultramanView.selectArena') }}</span>
              <div class="opt-pills">
                <button
                  v-for="theme in stageArenaChoices"
                  :key="'st-' + theme"
                  type="button"
                  class="opt-pill arena"
                  :class="{ active: selectedTheme === theme }"
                  @click="selectSceneTheme(theme)"
                >
                  {{ t(`message.ultramanView.arenas.${theme}`) }}
                </button>
              </div>
            </div>

            <div class="opt-cluster">
              <span class="opt-lbl">{{ t('message.ultramanView.controlMethodLabel') }}</span>
              <div class="opt-pills">
                <button
                  type="button"
                  class="opt-pill"
                  :class="{ active: selectedMode === 'camera' }"
                  @click="selectControlMode('camera')"
                >
                  {{ t('message.ultramanView.cameraMode') }}
                </button>
                <button
                  type="button"
                  class="opt-pill"
                  :class="{ active: selectedMode === 'keyboard' }"
                  @click="selectControlMode('keyboard')"
                >
                  {{
                    playerCount === 2
                      ? t('message.ultramanView.splitKeyboard')
                      : t('message.ultramanView.keyboardMode')
                  }}
                </button>
                <button
                  type="button"
                  class="opt-pill ghost"
                  :class="{ active: showGuide }"
                  @click="showGuide = !showGuide"
                >
                  ◈ {{ t('message.ultramanView.guideToggle') }}
                </button>
              </div>
            </div>
          </div>

          <div v-if="cameraError" class="camera-alert inline-alert">
            <div class="camera-alert-text">
              {{ t('message.ultramanView.cameraError') }} {{ cameraError }}
            </div>
            <button
              type="button"
              class="tac-btn warn"
              @click="handleConsoleLaunch('keyboard')"
            >
              {{ t('message.ultramanView.switchToKeyboard') }}
            </button>
          </div>

          <!-- 底部操作栏：左返回重选角色 / 右耀眼主出击按钮 -->
          <div class="launch-footer-row">
            <button type="button" class="tac-btn large" @click="goMenuStep('hero')">
              ‹ {{ t('message.ultramanView.consoleMenu.stepHero') }}
            </button>
            <button
              type="button"
              class="sortie-cta console-launch-cta"
              :class="[
                playerCount === 2 ? (selectedSplitMode === 'coop' ? 'coop' : 'versus') : selectedGameMode,
              ]"
              :disabled="startingCamera || startingBattle"
              @click="handleConsoleLaunch()"
            >
              <span class="sortie-cta-label">
                <span v-if="startingCamera || startingBattle" class="mini-spinner dark" />
                <span>{{ primaryStartLabel }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>

      <!-- 招式图鉴 / 双人键位弹层 -->
      <div v-if="showGuide" class="moves-drawer">
        <pre v-if="playerCount === 2" class="split-keys-preview">{{
          selectedCombatStyle === 'melee-only'
            ? t('message.ultramanView.splitKeysMelee')
            : t('message.ultramanView.splitKeys')
        }}</pre>
        <div v-else class="moves-drawer-grid">
          <div
            v-for="item in moveGuideItems"
            :key="item.key"
            class="guide-card"
            :class="{ ultimate: item.isUltimate }"
          >
            <div class="guide-name">{{ item.name }}</div>
            <div class="guide-desc">{{ item.desc }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- ================= 加载过渡遮罩 ================= -->
    <div v-if="hud.phase === 'loading'" class="loading-overlay">
      <div class="loading-box">
        <div class="loading-title">{{ t('message.ultramanView.loadingModel') }}</div>
        <div class="loading-bar-bg">
          <div class="loading-bar-fg" :style="{ width: hud.loadingProgress + '%' }" />
        </div>
        <div class="loading-num">{{ hud.loadingProgress }}%</div>
      </div>
    </div>

    <!-- ================= 体感跟手度实验室（纯体感模式 · 零战斗招式 · 中央全留白） ================= -->
    <div v-if="isMocapTest" class="mocap-lab-hud">
      <div class="mocap-top-bar">
        <div class="mocap-status-cluster">
          <span class="stage-pill mocap">{{ t('message.ultramanView.mocapTestTitle') }}</span>
          <span v-if="selectedMode === 'camera'" class="mocap-pill" :class="hud.bodyCoverage">
            {{
              hud.bodyCoverage === 'full'
                ? t('message.ultramanView.bodySyncFull')
                : hud.bodyCoverage === 'upper'
                  ? t('message.ultramanView.bodySyncUpper')
                  : t('message.ultramanView.bodySyncNone')
            }}
          </span>
          <span v-if="hud.tracking" class="mocap-pill dist" :class="hud.distanceHint">
            {{ t(`message.ultramanView.distanceHints.${hud.distanceHint}`) }}
          </span>
          <span class="mocap-pill guard-state" :class="{ active: hud.heroStance !== 'relaxed' }">
            {{ t(`message.ultramanView.stanceTags.${hud.heroStance}`) }}
          </span>
          <span v-if="recentMoveKey" :key="hud.lastMoveSeq" class="mocap-pill guard-state active">
            {{ t(`message.ultramanView.moveTags.${recentMoveKey}`) }}
          </span>
        </div>

        <div class="mocap-action-cluster">
          <button
            type="button"
            class="tac-btn"
            :class="{ active: hud.mocapViewAngle === 'front' }"
            @click="setMocapAngle('front')"
          >
            {{ t('message.ultramanView.mocapViewFront') }}
          </button>
          <button
            type="button"
            class="tac-btn"
            :class="{ active: hud.mocapViewAngle === 'back' }"
            @click="setMocapAngle('back')"
          >
            {{ t('message.ultramanView.mocapViewBack') }}
          </button>
          <button
            v-if="selectedMode === 'camera'"
            type="button"
            class="tac-btn"
            @click="handleRecenter"
          >
            {{ t('message.ultramanView.recenter') }}
          </button>
          <button
            v-if="selectedMode === 'camera'"
            type="button"
            class="tac-btn"
            :class="{ active: showSkeleton }"
            @click="showSkeleton = !showSkeleton"
          >
            {{ t('message.ultramanView.skeleton') }}
          </button>
          <UltraQualityPicker v-model:quality="qualityPreset" />
          <UltraSettingsButton v-model:mode="combatFeelMode" />
          <button type="button" class="tac-btn danger" @click="handleExitToMenu">
            {{ t('message.ultramanView.stop') }}
          </button>
        </div>
      </div>

      <div class="mocap-bottom-dock">
        <div class="mocap-hint-strip">{{ t('message.ultramanView.mocapTestHint') }}</div>
        <div class="mocap-switcher-bar">
          <button
            v-for="id in HERO_IDS"
            :key="'mocap-' + id"
            type="button"
            class="mocap-hero-chip"
            :class="{ active: selectedHero === id }"
            @click="switchMocapHero(id)"
          >
            {{ t(`message.ultramanView.heroNames.${id}`) }}
          </button>
          <button
            v-if="hud.hasForms"
            type="button"
            class="mocap-hero-chip form"
            @click="onTouchTypeSwitch"
          >
            ↻ {{ t(`message.ultramanView.forms.${hud.heroForm}`) }}
          </button>
          <button
            type="button"
            class="mocap-hero-chip"
            :class="{ active: hud.heroStance === 'relaxed' }"
            @click="setPreviewStance('relaxed')"
          >
            {{ t('message.ultramanView.stanceTags.relaxed') }}
          </button>
          <button
            type="button"
            class="mocap-hero-chip"
            :class="{ active: hud.heroStance === 'combat' }"
            @click="setPreviewStance('combat')"
          >
            {{ t('message.ultramanView.stanceTags.combat') }}
          </button>
          <button
            type="button"
            class="mocap-hero-chip guard-btn"
            :class="{ active: hud.isGuarding }"
            @pointerdown.prevent="onHoldPointer($event, 'guard')"
          >
            {{ t('message.ultramanView.mocapHoldGuardTest') }}
          </button>
        </div>
      </div>
    </div>

    <!-- ================= 实战悦动元气机大屏极简影视 HUD ================= -->
    <div v-if="isPlaying && !isMocapTest" class="battle-hud">
      <!-- 分值、怪兽血量与战斗设置 -->
      <div class="hud-top">
        <div class="hud-top-left">
          <div class="hud-top-left-row">
            <div class="score-plate">
              <span class="plate-label">{{ t('message.ultramanView.score') }}</span>
              <span class="plate-value">{{ hud.score }}</span>
            </div>
            <span class="stage-pill">{{ stageChipText }}</span>
            <span v-if="hud.counterBonusLeft > 0" class="counter-aura-pill">
              {{ t('message.ultramanView.counterActive') }} {{ hud.counterBonusLeft.toFixed(1) }}s
            </span>
          </div>
          <!-- 实时招式识别遥测胶囊（挥拳/破招/闪避/弹反瞬间亮起，体感操控更笃定） -->
          <div v-if="recentMoveKey" :key="hud.lastMoveSeq" class="live-move-telemetry">
            <span class="telemetry-dot" />
            <span>{{ t(`message.ultramanView.moveTags.${recentMoveKey}`) }}</span>
          </div>
          <!-- 只展示本次规则下可用的招式 -->
          <div v-if="hud.gameMode === 'practice'" class="practice-checklist">
            <span
              v-for="mk in practiceMoves"
              :key="mk"
              class="practice-chip"
              :class="{ done: hud.practiceMastered.includes(mk) }"
            >
              <i class="check-dot" />
              {{ t(`message.ultramanView.moveTags.${mk}`) }}
            </span>
          </div>
        </div>

        <!-- 顶部防卫队分段 Boss 血条 + 机制破局实时提示 -->
        <div class="boss-slim-hud">
          <div class="boss-slim-meta">
            <span class="boss-wave-tag">
              {{ t('message.ultramanView.wave', { current: hud.waveIndex + 1, total: hud.totalWaves }) }}
            </span>
            <span
              v-if="
                hud.phase === 'fighting' &&
                ['guarding', 'staggered', 'roaring', 'recovering', 'illusion', 'absorbing', 'stunned'].includes(hud.monsterState)
              "
              class="boss-state-chip"
              :class="hud.monsterState"
            >
              {{ t(`message.ultramanView.reactions.${hud.monsterState}`) }}
            </span>
            <strong class="boss-title">{{ currentMonsterName }}</strong>
            <span class="boss-health-value">{{ Math.ceil(monsterHpPercent) }}%</span>
          </div>
          <div class="slim-bar-track segmented" role="meter" :aria-label="currentMonsterName"
            :aria-valuenow="hud.monsterHp" :aria-valuemax="hud.monsterMaxHp" aria-valuemin="0">
            <div class="slim-bar-trail" :style="{ transform: `scaleX(${monsterHpPercent / 100})` }" />
            <div class="slim-bar-fill" :style="{ transform: `scaleX(${monsterHpPercent / 100})` }" />
            <div class="hp-seg-ticks" aria-hidden="true">
              <span /><span /><span />
            </div>
          </div>
          <div v-if="hud.monsterSpecialHintKey" class="special-tactic-banner">
            {{ t(`message.ultramanView.specialHints.${hud.monsterSpecialHintKey}`) }}
          </div>
        </div>

        <div class="hud-top-right">
          <UltraSoundtrack v-model:track="soundtrack" inline :playing="!showBattleMenu" :muted="muted" />
          <div class="battle-menu-wrap">
            <button
              type="button"
              class="tac-btn icon-btn"
              :class="{ active: showBattleMenu }"
              :aria-expanded="showBattleMenu" aria-controls="battle-settings"
              @click="setBattlePaused(true)"
            >
              <svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z" />
              </svg>
              <span>{{ t('message.ultramanView.pause') }}</span>
            </button>
          </div>
        </div>
      </div>

      <div v-if="hud.phase === 'wave-clear'" class="wave-result" role="status">
        <div v-if="hud.activeSkillBannerKey === 'bannerWaveClear'" class="wave-stamp">
          <span>{{ currentMonsterName }}</span>
          <strong>K.O.</strong>
          <span>{{ t('message.ultramanView.banners.bannerWaveClear') }}</span>
        </div>
      </div>
      <div v-else class="hud-notices">
        <div v-if="!hasCenterActionHud && hud.warningTextKey" class="hazard-banner">
          <div class="hazard-text">{{ warningMessage }}</div>
          <div class="hazard-progress-bg">
            <div
              class="hazard-progress-fg"
              :style="{ width: Math.round(hud.warningUrgency * 100) + '%' }"
            />
          </div>
        </div>
        <div
          v-if="hud.activeSkillBannerKey && !hasCenterActionHud"
          :key="hud.activeSkillBannerKey"
          class="cutin-banner"
          :class="{ shifted: !!hud.warningTextKey }"
        >
          {{ t(`message.ultramanView.banners.${hud.activeSkillBannerKey}`) }}
        </div>
        <div v-if="hud.combo >= 2" :key="hud.combo" class="stage-combo-burst">
          <span class="stage-combo-num">{{ hud.combo }}</span>
          <span class="stage-combo-label">{{ t('message.ultramanView.combo') }}</span>
        </div>
      </div>

      <!-- 对波、角力与终结光线引导条 -->
      <div v-if="hud.phase !== 'wave-clear'" class="hud-mid-dock">
        <!-- 宿命双光线对波拔河仪 -->
        <div
          v-if="hud.beamClashActive"
          class="clash-hud interactive-hud"
          @pointerdown.prevent="onTouchCenterHudDown"
        >
          <div class="clash-prompt">
            {{
              selectedMode === 'keyboard'
                ? t('message.ultramanView.clashPromptKey')
                : t('message.ultramanView.clashPromptCam')
            }}
          </div>
          <div class="clash-tug-track">
            <div
              class="clash-hero-side"
              :style="{ width: Math.round(hud.beamClashProgress * 100) + '%' }"
            />
            <div
              class="clash-spark-knot"
              :style="{ left: Math.round(hud.beamClashProgress * 100) + '%' }"
            />
          </div>
        </div>

        <!-- 幕 3：近身角力红蓝推力对抗条（内嵌动作示范，手机端可直接连点进度条发力） -->
        <div
          v-else-if="hud.grappleActive"
          class="grapple-hud interactive-hud"
          @pointerdown.prevent="onTouchCenterHudDown"
        >
          <svg class="coach-icon inline-icon" viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="18" r="7" />
            <line x1="40" y1="26" x2="40" y2="50" stroke-width="6" stroke-linecap="round" />
            <line x1="40" y1="50" x2="29" y2="72" stroke-width="6" stroke-linecap="round" />
            <line x1="40" y1="50" x2="51" y2="72" stroke-width="6" stroke-linecap="round" />
            <line class="accent-limb" x1="40" y1="33" x2="68" y2="28" stroke-width="6" stroke-linecap="round" />
            <line class="accent-limb" x1="40" y1="39" x2="68" y2="42" stroke-width="6" stroke-linecap="round" />
          </svg>
          <div class="center-hud-body">
            <div class="grapple-title">
              {{ t('message.ultramanView.coach.grappleTitle') }}
            </div>
            <div class="grapple-track">
              <div
                class="grapple-hero-fill"
                :style="{ width: Math.round(hud.grappleProgress * 100) + '%' }"
              />
              <div
                class="grapple-spark"
                :style="{ left: Math.round(hud.grappleProgress * 100) + '%' }"
              />
            </div>
            <div class="grapple-sub">
              {{
                selectedMode === 'camera'
                  ? t('message.ultramanView.coach.grappleCam')
                  : t('message.ultramanView.coach.grappleKey')
              }}
            </div>
          </div>
        </div>

        <!-- 幕 4：二段终结必杀光线红金特写条（手机端可直接按住蓄力 / 点击发射） -->
        <button
          v-else-if="finisherCue"
          type="button"
          class="finisher-bar-hud interactive-hud"
          :data-state="finisherCue.state"
          :disabled="finisherCue.state === 'firing'"
          @pointerdown.prevent="onTouchCenterHudDown"
          @click="onFinisherAccessibleClick"
        >
          <svg class="coach-icon inline-icon" viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="18" r="7" />
            <line x1="40" y1="26" x2="40" y2="50" stroke-width="6" stroke-linecap="round" />
            <line x1="40" y1="50" x2="29" y2="72" stroke-width="6" stroke-linecap="round" />
            <line x1="40" y1="50" x2="51" y2="72" stroke-width="6" stroke-linecap="round" />
            <template v-if="hud.finisherPhase === 'spread' || hud.heroId === 'gaia'">
              <line class="accent-limb" x1="8" y1="34" x2="72" y2="34" stroke-width="6" stroke-linecap="round" />
              <line
                v-if="hud.finisherPhase === 'beam'"
                class="accent-limb"
                x1="47" y1="18" x2="72" y2="18" stroke-width="4" stroke-linecap="round"
              />
            </template>
            <template v-else>
              <line class="accent-limb" x1="20" y1="38" x2="52" y2="38" stroke-width="6" stroke-linecap="round" />
              <line class="accent-limb" x1="48" y1="16" x2="48" y2="46" stroke-width="6" stroke-linecap="round" />
            </template>
          </svg>
          <span class="center-hud-body">
            <span class="finisher-headline">
              {{ t(`message.ultramanView.finisherCue.${finisherCue.state}`) }}
              <span v-if="finisherCue.state === 'charging'" class="finisher-percent">{{ finisherCue.percent }}%</span>
            </span>
            <span class="finisher-progress-track" aria-hidden="true">
              <span class="finisher-progress-fill" :style="{ width: finisherCue.percent + '%' }" />
            </span>
            <span v-if="finisherCue.prompt" class="finisher-sub">
              {{ t(`message.ultramanView.finisherCue.${finisherCue.prompt}`) }}
            </span>
          </span>
        </button>
        <!-- 主动终结光线就绪光带（怪兽残血或眩晕时浮现，展臂或一键释放终结绝杀） -->
        <button
          v-else-if="hud.finisherReady"
          type="button"
          class="finisher-ready-cta"
          @click="handleTriggerFinisher"
        >
          <svg class="ui-svg bolt-svg" viewBox="0 0 24 24" fill="currentColor">
            <path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z" />
          </svg>
          <span>{{ t('message.ultramanView.finisherReadyBtn') }}</span>
        </button>
      </div>
      <!-- 底部区域：左下紧凑计时器装甲仪 + 右下动态动作教学引导卡（/键盘操控台） -->
      <div v-if="hud.phase !== 'wave-clear'" class="hud-bottom">
        <div class="hero-cockpit-panel">
          <div class="color-timer" :class="[hud.heroId, { danger: hud.timerDanger }]">
            <div class="color-timer-ring" />
            <div class="color-timer-core" />
          </div>
          <div class="hero-meters">
            <div class="meter-head">
              <span class="meter-title">
                {{ heroHpLabel }}
                <button
                  v-if="hud.hasForms"
                  type="button"
                  class="form-pill interactive"
                  :class="hud.heroForm"
                  @click="onTouchTypeSwitch"
                >
                  {{ t(`message.ultramanView.forms.${hud.heroForm}`) }}
                </button>
              </span>
              <span class="meter-val">{{ hud.heroHp }} / {{ hud.heroMaxHp }}</span>
            </div>
            <div class="armor-bar-shell hero">
              <div class="armor-bar-trail" :style="{ transform: `scaleX(${heroHpPercent / 100})` }" />
              <div
                class="armor-bar-fill hero"
                :class="{ danger: hud.timerDanger }"
                :style="{ transform: `scaleX(${heroHpPercent / 100})` }"
              />
            </div>

            <template v-if="hud.combatStyle === 'full'">
              <div class="meter-head energy-head">
                <span class="meter-title">{{ t('message.ultramanView.energy') }}</span>
                <span
                  class="energy-status"
                  :class="{ full: hud.energy >= 100, ready: hud.energy >= 35 }"
                  :title="energyStatusText"
                >
                  {{ hud.energy }}%
                </span>
              </div>
              <div class="energy-bar-shell">
                <div class="energy-threshold-tick" style="left: 35%" />
                <div
                  class="energy-bar-fill"
                  :class="{ full: hud.energy >= 100, ready: hud.energy >= 35 }"
                  :style="{ transform: `scaleX(${hud.energy / 100})` }"
                />
              </div>
            </template>

            <div class="shield-stamina-row" :class="{ active: hud.isGuarding }">
              <span class="shield-stamina-label">{{ t('message.ultramanView.guardStamina') }}</span>
              <div class="shield-stamina-track">
                <div
                  class="shield-stamina-fill"
                  :class="{ low: hud.guardStamina < 28, guarding: hud.isGuarding }"
                  :style="{ width: hud.guardStamina + '%' }"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="bottom-right-cluster">
          <!-- 右下角防卫队动态关节示范指令卡 -->
          <div v-if="actionCoachMeta && !hasCenterActionHud && !hud.warningTextKey" class="action-coach-card" :class="actionCoachMeta.tone">
            <svg class="coach-icon" :class="'anim-' + actionCoachMeta.kind" viewBox="0 0 80 80" aria-hidden="true">
              <g class="coach-body-rig">
                <circle cx="40" cy="18" r="7" />
                <line x1="40" y1="26" x2="40" y2="50" stroke-width="6" stroke-linecap="round" />
                <line x1="40" y1="50" x2="29" y2="72" stroke-width="6" stroke-linecap="round" />
                <line x1="40" y1="50" x2="51" y2="72" stroke-width="6" stroke-linecap="round" />
                <template v-if="actionCoachMeta.kind === 'guard'">
                  <line class="accent-limb" x1="25" y1="30" x2="54" y2="48" stroke-width="6" stroke-linecap="round" />
                  <line class="accent-limb" x1="55" y1="30" x2="26" y2="48" stroke-width="6" stroke-linecap="round" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'crouch-dodge'">
                  <line class="accent-limb" x1="24" y1="36" x2="56" y2="36" stroke-width="6" stroke-linecap="round" />
                  <path class="arrow-hint" d="M40 6 L34 15 L46 15 Z" transform="rotate(180 40 10)" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'jump-dodge'">
                  <line class="accent-limb" x1="22" y1="26" x2="58" y2="26" stroke-width="6" stroke-linecap="round" />
                  <path class="arrow-hint" d="M40 2 L33 12 L47 12 Z" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'disc-illusion'">
                  <line class="accent-limb" x1="40" y1="32" x2="62" y2="12" stroke-width="6" stroke-linecap="round" />
                  <circle class="accent-limb" cx="62" cy="12" r="6" fill="none" stroke-width="3" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'beam-spread'">
                  <line class="accent-limb" x1="8" y1="34" x2="72" y2="34" stroke-width="6" stroke-linecap="round" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'beam-fire'">
                  <line class="accent-limb" x1="20" y1="38" x2="52" y2="38" stroke-width="6" stroke-linecap="round" />
                  <line class="accent-limb" x1="48" y1="16" x2="48" y2="46" stroke-width="6" stroke-linecap="round" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'dodge-shoot'">
                  <line class="accent-limb" x1="16" y1="36" x2="64" y2="28" stroke-width="6" stroke-linecap="round" />
                  <path class="arrow-hint" d="M8 62 L20 56 L20 68 Z M72 62 L60 56 L60 68 Z" />
                </template>
                <template v-else-if="actionCoachMeta.kind === 'grapple'">
                  <line class="accent-limb" x1="40" y1="33" x2="68" y2="28" stroke-width="6" stroke-linecap="round" />
                  <line class="accent-limb" x1="40" y1="39" x2="68" y2="42" stroke-width="6" stroke-linecap="round" />
                </template>
                <template v-else>
                  <line class="accent-limb" x1="40" y1="34" x2="66" y2="24" stroke-width="6" stroke-linecap="round" />
                  <line x1="40" y1="34" x2="20" y2="42" stroke-width="6" stroke-linecap="round" />
                </template>
              </g>
            </svg>
            <div class="coach-copy">
              <div class="coach-title">{{ actionCoachMeta.title }}</div>
              <div class="coach-desc">{{ actionCoachMeta.desc }}</div>
            </div>
          </div>

          <!-- 键盘 / 触屏双组人体工学街机按键甲板（含深蹲闪/起跳闪） -->
          <div v-if="selectedMode === 'keyboard'" class="arcade-deck">
            <div class="deck-group movement-pad">
              <div class="move-row">
                <button
                  type="button"
                  class="deck-btn"
                  @pointerdown.prevent="onTouchJump"
                >
                  <kbd>W</kbd>
                  <span>{{ t('message.ultramanView.controls.jump') }}</span>
                </button>
                <button
                  type="button"
                  class="deck-btn"
                  :data-held="heldView.crouch || undefined"
                  @pointerdown.prevent="onHoldPointer($event, 'crouch')"
                >
                  <kbd>C</kbd>
                  <span>{{ t('message.ultramanView.controls.crouch') }}</span>
                </button>
              </div>
              <div class="move-row">
                <button
                  type="button"
                  class="deck-btn"
                  :data-held="heldView.lean === -1 || undefined"
                  @pointerdown.prevent="onHoldPointer($event, 'left')"
                >
                  <kbd>A</kbd>
                  <span>{{ t('message.ultramanView.controls.left') }}</span>
                </button>
                <button
                  type="button"
                  class="deck-btn guard"
                  :data-held="heldView.guard || undefined"
                  @pointerdown.prevent="onHoldPointer($event, 'guard')"
                >
                  <kbd>S</kbd>
                  <span>{{ t('message.ultramanView.controls.guard') }}</span>
                </button>
                <button
                  type="button"
                  class="deck-btn"
                  :data-held="heldView.lean === 1 || undefined"
                  @pointerdown.prevent="onHoldPointer($event, 'right')"
                >
                  <kbd>D</kbd>
                  <span>{{ t('message.ultramanView.controls.right') }}</span>
                </button>
              </div>
            </div>

            <div class="deck-group strike-pad">
              <div class="strike-row upper">
                <button type="button" class="deck-btn kick" @pointerdown.prevent="onTouchKick">
                  <kbd>I</kbd>
                  <span>{{ t('message.ultramanView.controls.kick') }}</span>
                </button>
                <button
                  v-if="hud.combatStyle === 'full'"
                  type="button"
                  class="deck-btn disc"
                  :disabled="hud.discCooldownRatio > 0.02"
                  @pointerdown.prevent="onTouchDisc"
                >
                  <div
                    v-if="hud.discCooldownRatio > 0.02"
                    class="cd-veil"
                    :style="{ height: Math.round(hud.discCooldownRatio * 100) + '%' }"
                  />
                  <kbd>U</kbd>
                  <span>{{ t('message.ultramanView.controls.disc') }}</span>
                </button>
                <button
                  v-if="hud.hasForms"
                  type="button"
                  class="deck-btn form"
                  :class="hud.heroForm"
                  @pointerdown.prevent="onTouchTypeSwitch"
                >
                  <kbd>T</kbd>
                  <span>{{ t('message.ultramanView.controls.form') }}</span>
                </button>
              </div>
              <div class="strike-row lower">
                <button
                  type="button"
                  class="deck-btn punch"
                  @pointerdown.prevent="onTouchPunch('left')"
                >
                  <kbd>J</kbd>
                  <span>{{ t('message.ultramanView.controls.punchL') }}</span>
                </button>
                <button
                  type="button"
                  class="deck-btn punch"
                  @pointerdown.prevent="onTouchPunch('right')"
                >
                  <kbd>K</kbd>
                  <span>{{ t('message.ultramanView.controls.punchR') }}</span>
                </button>
                <button
                  v-if="hud.combatStyle === 'full'"
                  type="button"
                  class="deck-btn beam"
                  :class="{ ready: hud.energy >= 35 || hud.finisherReady || hud.finisherPhase !== 'none', full: hud.energy >= 100 || hud.finisherReady || hud.finisherPhase !== 'none' }"
                  @pointerdown.prevent="onHoldPointer($event, 'beam')"
                >
                  <div
                    v-if="hud.beamCooldownRatio > 0.02"
                    class="cd-veil"
                    :style="{ height: Math.round(hud.beamCooldownRatio * 100) + '%' }"
                  />
                  <kbd>L / SPACE</kbd>
                  <span>{{ t('message.ultramanView.controls.beam') }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ================= 战斗暂停设置（位于顶层，与体感取景窗同级避免被遮罩压暗） ================= -->
    <UltraBattlePause
      :open="showBattleMenu"
      :has-camera="selectedMode === 'camera'"
      @resume="setBattlePaused(false)"
      @exit="handleExitToMenu"
    >
      <UltraQualityPicker v-model:quality="qualityPreset" variant="inline" />
      <UltraSettingsButton v-model:mode="combatFeelMode" variant="inline" />
      <button type="button" class="menu-item-btn" @click="cycleActiveArena">
        <span class="inline-svg-label">
          <svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
          </svg>
          {{ t('message.ultramanView.selectArena') }}
        </span>
        <strong>{{ t(`message.ultramanView.arenas.${hud.activeTheme}`) }}</strong>
      </button>
      <div class="menu-item-row">
        <button type="button" class="tac-btn compact-btn" role="switch" :aria-checked="!muted" :aria-label="t('message.ultramanView.unmute')" @click="toggleMute">
          {{ muted ? t('message.ultramanView.mute') : t('message.ultramanView.unmute') }}
        </button>
      </div>
      <button
        v-if="selectedMode === 'camera'"
        type="button"
        class="menu-item-btn"
        @click="handleRecenter"
      >
        <span class="inline-svg-label">
          <svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="8" />
            <circle cx="12" cy="12" r="2" />
          </svg>
          {{ t('message.ultramanView.recenter') }}
        </span>
      </button>
      <button
        v-if="selectedMode === 'camera'"
        type="button"
        class="menu-item-btn"
        :class="{ active: showSkeleton }"
        @click="showSkeleton = !showSkeleton"
      >
        <span class="inline-svg-label">
          <svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
          {{ t('message.ultramanView.skeleton') }}
        </span>
        <strong>{{ showSkeleton ? 'ON' : 'OFF' }}</strong>
      </button>
    </UltraBattlePause>

    <!-- ================= 幕 5：胜利星海合影 & S/A/B/C 战评勋章 ================= -->
    <div v-if="hud.phase === 'victory'" class="victory-photo-shell">
      <div class="victory-top-bar">
        <div class="victory-rank-cluster">
          <span class="rank-stamp" :class="'rank-' + hud.battleRank">{{ hud.battleRank }}</span>
          <div class="victory-badge">{{ t('message.ultramanView.photo.title') }}</div>
        </div>
        <div class="victory-stats-strip">
          <span>{{ t('message.ultramanView.result.totalScore') }} <strong>{{ hud.score }}</strong></span>
          <span>{{ t('message.ultramanView.result.maxCombo') }} <strong>{{ hud.maxCombo }}</strong></span>
          <span>{{ t('message.ultramanView.result.perfectGuards') }} <strong>{{ hud.perfectGuards }}</strong></span>
          <span>{{ t('message.ultramanView.result.perfectDodges') }} <strong>{{ hud.perfectDodges }}</strong></span>
        </div>
        <div v-if="hud.badges.length > 0" class="victory-badge-strip">
          <span v-for="b in hud.badges" :key="b" class="honor-chip">
            {{ t(`message.ultramanView.result.badges.${b}`) }}
          </span>
        </div>
      </div>

      <div v-if="photoDataUrl" class="photo-preview-card">
        <img :src="photoDataUrl" alt="Victory Photo" class="photo-preview-img" />
      </div>

      <div class="victory-bottom-actions">
        <button
          v-if="!photoDataUrl"
          type="button"
          class="sortie-cta compact"
          @click="captureVictoryPhoto"
        >
          <span class="sortie-cta-label">{{ t('message.ultramanView.photo.snapNow') }}</span>
        </button>
        <template v-else>
          <button
            type="button"
            class="tac-btn large"
            @click="selectedMode === 'camera' ? startPhotoCountdown() : (photoDataUrl = null)"
          >
            {{ t('message.ultramanView.photo.retake') }}
          </button>
          <button type="button" class="sortie-cta compact" @click="downloadVictoryPhoto">
            <span class="sortie-cta-label">{{ t('message.ultramanView.photo.save') }}</span>
          </button>
        </template>
        <button type="button" class="tac-btn large accent" @click="handleStartBattle()">
          {{ t('message.ultramanView.result.playAgain') }}
        </button>
        <button type="button" class="tac-btn large" @click="handleExitToMenu">
          {{ t('message.ultramanView.result.backMenu') }}
        </button>
      </div>
    </div>

    <!-- ================= 战败结算面板 ================= -->
    <div v-if="hud.phase === 'defeat'" class="result-overlay">
      <div class="result-panel defeat">
        <div class="result-kicker">GUTS BATTLE REPORT // {{ hud.heroId.toUpperCase() }}</div>
        <h2 class="result-heading">{{ t('message.ultramanView.result.defeatTitle') }}</h2>

        <div class="result-metrics">
          <div class="metric-tile">
            <span class="metric-label">{{ t('message.ultramanView.result.totalScore') }}</span>
            <strong class="metric-val gold">{{ hud.score }}</strong>
          </div>
          <div class="metric-tile">
            <span class="metric-label">{{ t('message.ultramanView.result.defeated') }}</span>
            <strong class="metric-val">{{ hud.defeatedCount }} / {{ hud.totalWaves }}</strong>
          </div>
          <div class="metric-tile">
            <span class="metric-label">{{ t('message.ultramanView.result.maxCombo') }}</span>
            <strong class="metric-val">{{ hud.maxCombo }}</strong>
          </div>
          <div class="metric-tile">
            <span class="metric-label">{{ t('message.ultramanView.result.perfectGuards') }}</span>
            <strong class="metric-val cyan">{{ hud.perfectGuards }}</strong>
          </div>
        </div>

        <div class="result-btns">
          <button type="button" class="sortie-cta compact" @click="handleStartBattle()">
            <span class="sortie-cta-label">{{ t('message.ultramanView.result.playAgain') }}</span>
          </button>
          <button type="button" class="tac-btn large" @click="handleExitToMenu">
            {{ t('message.ultramanView.result.backMenu') }}
          </button>
          <button type="button" class="tac-btn large" @click="handleGoHome">
            {{ t('message.ultramanView.result.backHome') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped src="./ultraman-stage.css"></style>

<style scoped src="./ultraman-programme.css"></style>
