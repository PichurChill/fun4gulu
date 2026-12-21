<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import UltraSoundtrack, { randomUltraTrack, rotateUltraTrack } from '@/components/UltraSoundtrack.vue'
import UltraBattlePause from '@/components/UltraBattlePause.vue'
import UltraQualityPicker from '@/components/UltraQualityPicker.vue'
import UltraSettingsButton from '@/components/UltraSettingsButton.vue'
import { loadCombatFeelMode, saveCombatFeelMode, type CombatFeelMode } from '@/games/ultraman/combatFeel'
import { BATTLE_HERO_IDS as HERO_IDS, heroRoleKey, type HeroId } from '@/games/ultraman/heroes'
import { MONSTER_WAVES } from '@/games/ultraman/monsters'
import { drawTacticalSkeleton, UltraPoseTracker } from '@/games/ultraman/poseTracker'
import { loadQualityPreset, saveQualityPreset, type QualityPreset } from '@/games/ultraman/renderBudget'
import {
  COOP_MONSTER_HP_MUL,
  UltramanSplitPvpEngine,
  type PvpFighterHud,
  type PvpHudState,
  type PvpSlot,
} from '@/games/ultraman/pvpEngine'
import type {
  CombatStyle,
  ConcreteSceneTheme,
  ControlMode,
  FloatingDamageEvent,
  SplitMatchMode,
} from '@/games/ultraman/types'

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const msg = (key: string, params?: Record<string, unknown>) =>
  params ? t('message.ultramanView.' + key, params) : t('message.ultramanView.' + key)

const stageRef = ref<HTMLElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const radarCanvasRef = ref<HTMLCanvasElement | null>(null)
let radarCtx: CanvasRenderingContext2D | null = null

const mode = ref<ControlMode>('camera')
const splitMode = ref<SplitMatchMode>('pvp')
const combatStyle = ref<CombatStyle>('full')
const coopWave = ref(0)
const heroes = ref<[HeroId, HeroId]>(['tiga', 'zero'])
const selectedTheme = ref<ConcreteSceneTheme>('city')
const ARENA_THEMES: ConcreteSceneTheme[] = ['city', 'seaside', 'mountain', 'volcano']
const slots: readonly PvpSlot[] = [0, 1]

const foreground = ref(!document.hidden)
const paused = ref(false)
const muted = ref(false)
const soundtrack = ref(randomUltraTrack())
const qualityPreset = ref<QualityPreset>(loadQualityPreset())
const combatFeelMode = ref<CombatFeelMode>(loadCombatFeelMode())
const showSkeleton = ref(true)
const showKeyGuide = ref(false)
const startingCamera = ref(false)
const startingMatch = ref(false)
const cameraError = ref('')
const tracked = ref<[boolean, boolean]>([false, false])
const floatingHits = [ref<FloatingDamageEvent[]>([]), ref<FloatingDamageEvent[]>([])] as const
const floatTimers = new Map<number, number>()
const slotFlash = ref<[PvpFighterHud['impactFlashKind'], PvpFighterHud['impactFlashKind']]>([
  'none',
  'none',
])
const slotFlashTimers: [number | null, number | null] = [null, null]

const makeDefaultFighter = (heroId: HeroId): PvpFighterHud => ({
  heroId,
  heroForm: heroId === 'tiga' ? 'multi' : 'base',
  hasForms: heroId === 'tiga' || heroId === 'dyna',
  hp: 300,
  maxHp: 300,
  guardStamina: 100,
  energy: 100,
  combo: 0,
  maxCombo: 0,
  perfectGuards: 0,
  perfectDodges: 0,
  punchChain: 0,
  discCooldownRatio: 0,
  beamCooldownRatio: 0,
  chargeKind: null,
  chargeProgress: 0,
  incomingBeamAlert: false,
  activeBannerKey: null,
  impactFlashKind: 'none',
  impactFlashSeq: 0,
  tracking: false,
  bodyCoverage: 'none',
  distanceHint: 'ok',
  activeGestureCue: 'none',
  mirroredCenterX: 0.5,
  poseHintKey: 'hintStandCenter',
  timerDanger: false,
  isGuarding: false,
  reviveCountdown: 0,
})

const hud = reactive<PvpHudState>({
  phase: 'menu',
  splitMode: 'pvp',
  combatStyle: 'full',
  controlMode: 'camera',
  loadingProgress: 0,
  assetsReady: false,
  switchingTarget: 'init',
  preloadLoaded: 0,
  preloadTotal: 0,
  activeTheme: 'city',
  portraitSplit: false,
  round: 1,
  maxRounds: 3,
  roundTimeLeft: 90,
  wins: [0, 0],
  roundWinner: null,
  matchWinner: null,
  centerBannerKey: null,
  beamClashActive: false,
  beamClashBalance: 0.5,
  coopWaveIndex: 0,
  coopTotalWaves: MONSTER_WAVES.length,
  coopMonsterId: MONSTER_WAVES[0]!.id,
  coopMonsterHp: Math.round(MONSTER_WAVES[0]!.maxHp * COOP_MONSTER_HP_MUL),
  coopMonsterMaxHp: Math.round(MONSTER_WAVES[0]!.maxHp * COOP_MONSTER_HP_MUL),
  coopMonsterState: 'idle',
  coopMonsterSpecialHintKey: null,
  coopWarningSlots: [null, null],
  coopResult: 'none',
  coopTeamBeamActive: false,
  fighters: [makeDefaultFighter('tiga'), makeDefaultFighter('zero')],
})

for (const s of [0, 1] as const) {
  watch(
    () => hud.fighters[s].impactFlashSeq,
    () => {
      const kind = hud.fighters[s].impactFlashKind
      if (kind === 'none') return
      slotFlash.value[s] = kind
      if (slotFlashTimers[s] !== null) window.clearTimeout(slotFlashTimers[s]!)
      slotFlashTimers[s] = window.setTimeout(() => {
        slotFlash.value[s] = 'none'
        slotFlashTimers[s] = null
      }, 210)
    },
  )
}

const isBattleStage = computed(
  () =>
    hud.phase === 'round-intro' ||
    hud.phase === 'fighting' ||
    hud.phase === 'round-ko',
)
const preloadAllDone = computed(
  () => hud.preloadTotal > 0 && hud.preloadLoaded >= hud.preloadTotal,
)
const stageLoadingText = computed(() => {
  if (!hud.assetsReady || hud.switchingTarget === 'init') {
    return msg('stageInitializing')
  }
  const tag = hud.switchingTarget
  if (!tag) return ''
  if (tag.startsWith('hero:')) {
    const id = tag.split(':')[2] ?? ''
    return msg('switchingAsset', { name: msg('heroNames.' + id) })
  }
  if (tag.startsWith('monster:')) {
    const id = tag.slice(8)
    return msg('switchingAsset', { name: msg('monsters.' + id) })
  }
  if (tag.startsWith('theme:')) {
    const th = tag.slice(6)
    return msg('switchingAsset', { name: msg('arenas.' + th) })
  }
  return ''
})
const engineActive = computed(
  () =>
    foreground.value && !paused.value &&
    (hud.phase === 'menu' ||
      hud.phase === 'match-over' ||
      isBattleStage.value),
)

let engine: UltramanSplitPvpEngine | null = null
const tracker = new UltraPoseTracker()
const heldKeys = new Set<string>()

watch(
  engineActive,
  (active) => {
    clearHeldKeys()
    engine?.resetTracking()
    engine?.setPaused(!active)
  },
  { flush: 'sync' },
)

watch(qualityPreset, (preset) => {
  saveQualityPreset(preset)
  engine?.setQualityPreset(preset)
})

watch(combatFeelMode, (nextMode) => {
  saveCombatFeelMode(nextMode)
  engine?.setCombatFeelMode(nextMode)
})

watch(
  () => hud.phase,
  (p, prev) => {
    tracker.setHighIntensityCombat(p === 'fighting')
    const finishedCoopWave =
      hud.splitMode === 'coop' &&
      prev === 'round-ko' &&
      (p === 'loading' || p === 'round-intro' || p === 'fighting')
    if (finishedCoopWave || p === 'match-over') {
      soundtrack.value = rotateUltraTrack(soundtrack.value)
    }
    if (p === 'match-over' || p === 'menu') {
      tracker.stop(videoRef.value)
      tracked.value = [false, false]
    }
  },
)

tracker.onError = (err) => {
  handleExitToMenu()
  cameraError.value = err instanceof Error ? err.message : String(err)
}

tracker.onPoses = (poses, now, width, height) => {
  if (!foreground.value) return
  const lanes = slots.map((i) => poses.filter((p) => (p.mirroredCenterX < 0.5 ? 0 : 1) === i))
  // 同区出现两人时没有可靠归属，等双方重新分开再接收动作。
  tracked.value = [lanes[0]!.length === 1, lanes[1]!.length === 1]

  const canvas = radarCanvasRef.value
  if (canvas) {
    if (width > 0 && height > 0) {
      const targetW = width >= height ? 320 : 240
      const targetH = Math.max(120, Math.round((targetW * height) / width))
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }
    }
    if (!radarCtx) radarCtx = canvas.getContext('2d')
    if (radarCtx) {
      drawTacticalSkeleton(
        radarCtx,
        canvas.width,
        canvas.height,
        [lanes[0]?.[0]?.landmarks, lanes[1]?.[0]?.landmarks],
        showSkeleton.value,
        true,
        [lanes[0]?.[0]?.leftHandLandmarks, lanes[0]?.[0]?.rightHandLandmarks],
        {
          distanceHint: hud.fighters[0].distanceHint,
          activeCue: hud.fighters[0].activeGestureCue,
          chargeProgress: hud.fighters[0].chargeProgress,
        },
      )
    }
  }

  // 暂停期间持续刷新镜头画面与双人骨骼，但屏蔽战斗指令喂入
  if (!isBattleStage.value || paused.value) return
  slots.forEach((i) => {
    const pose = tracked.value[i] ? lanes[i]?.[0] : null
    engine?.feedPlayerPose(
      i,
      pose?.landmarks ?? null,
      pose?.worldLandmarks ?? null,
      now,
      width,
      height,
      i === 0 ? 0.75 : 0.25,
      pose
        ? {
            left: pose.leftHandLandmarks,
            leftWorld: pose.leftHandWorldLandmarks,
            right: pose.rightHandLandmarks,
            rightWorld: pose.rightHandWorldLandmarks,
          }
        : null,
    )
  })
}

function selectHero(slot: PvpSlot, id: HeroId) {
  if (heroes.value[slot] === id) return
  heroes.value[slot] = id
  engine?.audio.unlock()
  void engine?.setHero(slot, id)
}

function selectArena(theme: ConcreteSceneTheme) {
  selectedTheme.value = theme
  void engine?.setSceneTheme(theme)
}

function selectMode(nextMode: ControlMode) {
  mode.value = nextMode
  engine?.setControlMode(nextMode)
}

function selectSplitMode(next: SplitMatchMode) {
  splitMode.value = next
  engine?.audio.unlock()
  void engine?.setSplitMode(next)
}

function selectCombatStyle(next: CombatStyle) {
  combatStyle.value = next
  engine?.setCombatStyle(next)
}

function selectCoopWave(waveIdx: number) {
  coopWave.value = waveIdx
  engine?.audio.unlock()
  void engine?.selectCoopWave(waveIdx)
}

function previewForm(slot: PvpSlot) {
  engine?.audio.unlock()
  engine?.previewNextForm(slot)
}

async function handleStartDuel(overrideMode?: ControlMode) {
  if (!engine || startingCamera.value || startingMatch.value) return
  if (overrideMode) {
    mode.value = overrideMode
    engine.setControlMode(overrideMode)
  }
  cameraError.value = ''
  engine.audio.unlock()
  tracker.stop(videoRef.value)

  if (mode.value === 'camera') {
    startingCamera.value = true
    try {
      await tracker.start(videoRef.value!, 2)
    } catch (err) {
      tracker.stop(videoRef.value)
      startingCamera.value = false
      cameraError.value = err instanceof Error ? err.message : String(err)
      return
    }
    startingCamera.value = false
  }

  startingMatch.value = true
  try {
    await engine.startMatch(
      mode.value,
      selectedTheme.value,
      splitMode.value,
      combatStyle.value,
      coopWave.value,
    )
  } finally {
    startingMatch.value = false
  }
}

function handleExitToMenu() {
  paused.value = false
  tracker.stop(videoRef.value)
  clearHeldKeys()
  tracked.value = [false, false]
  engine?.stopToMenu()
}

function handleGoLobby() {
  handleExitToMenu()
  void router.push('/')
}

function toggleMute() {
  muted.value = !muted.value
  engine?.setMuted(muted.value)
}

function handleRecenter() {
  engine?.recenter()
}

function hpPercent(val: number, max: number) {
  return max > 0 ? Math.max(0, Math.min(100, (val / max) * 100)) : 0
}

// P1 键位：A/D 闪避 · S 护盾 · F/G 出拳 · R 飞踢 · T 光轮 · V 光线 · Q 切形态
// P2 键位：←/→ 闪避 · ↓ 护盾 · J/K 出拳 · I 飞踢 · U 光轮 · L 光线 · O 切形态
const KEY_BINDINGS = [
  ['KeyA', 'KeyD', 'KeyS', 'KeyF', 'KeyG', 'KeyR', 'KeyT', 'KeyV', 'KeyQ'],
  ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'KeyJ', 'KeyK', 'KeyI', 'KeyU', 'KeyL', 'KeyO'],
] as const

function clearHeldKeys() {
  heldKeys.clear()
  if (!engine) return
  for (const s of slots) {
    engine.setManualLean(s, 0)
    engine.setManualGuard(s, false)
  }
}

function handleKeyEvent(e: KeyboardEvent) {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.code === 'Escape' && isBattleStage.value && e.type === 'keydown') {
    e.preventDefault()
    if (!e.repeat) paused.value = !paused.value
    return
  }
  if (!engine || hud.phase !== 'fighting' || !engineActive.value) return
  slots.forEach((slot) => {
    const bind: readonly string[] = KEY_BINDINGS[slot]
    const actionIdx = bind.indexOf(e.code)
    if (actionIdx < 0) return
    e.preventDefault()

    if (e.type === 'keyup') heldKeys.delete(e.code)
    else heldKeys.add(e.code)

    const left = heldKeys.has(bind[0]!)
    const right = heldKeys.has(bind[1]!)
    engine!.setManualLean(slot, left === right ? 0 : left ? -1 : 1)
    engine!.setManualGuard(slot, heldKeys.has(bind[2]!))

    if (e.type === 'keyup' || e.repeat) return
    if (actionIdx === 3 || actionIdx === 4) {
      engine!.triggerManualPunch(slot, actionIdx === 3 ? 'left' : 'right')
    } else if (actionIdx === 5) {
      engine!.triggerManualKick(slot, 'right')
    } else if (actionIdx === 6) {
      engine!.triggerManualDisc(slot, 'right')
    } else if (actionIdx === 7) {
      engine!.triggerManualBeam(slot)
    } else if (actionIdx === 8) {
      engine!.triggerManualTypeSwitch(slot)
    }
  })
}

function pauseOnBlur() {
  if (isBattleStage.value) paused.value = true
  else clearHeldKeys()
}

function syncVisibility() {
  foreground.value = !document.hidden
  if (!foreground.value) {
    pauseOnBlur()
    tracked.value = [false, false]
  }
}

onMounted(() => {
  if (!stageRef.value) return
  engine = new UltramanSplitPvpEngine(stageRef.value, {
    onHudUpdate: (next) => {
      // 顶层与双人子对象逐键差异同步，消除每秒 16 次整棵双屏 DOM 响应式重排
      const target = hud as unknown as Record<string, unknown>
      const source = next as unknown as Record<string, unknown>
      for (const key of Object.keys(source)) {
        if (key === 'fighters') continue
        const val = source[key]
        if (key === 'wins' && Array.isArray(val)) {
          if (hud.wins[0] !== val[0]) hud.wins[0] = val[0] as number
          if (hud.wins[1] !== val[1]) hud.wins[1] = val[1] as number
        } else if (key === 'coopWarningSlots' && Array.isArray(val)) {
          if (hud.coopWarningSlots[0] !== val[0]) hud.coopWarningSlots[0] = val[0] as string | null
          if (hud.coopWarningSlots[1] !== val[1]) hud.coopWarningSlots[1] = val[1] as string | null
        } else if (target[key] !== val) {
          target[key] = val
        }
      }
      for (const s of [0, 1] as const) {
        const ft = hud.fighters[s] as unknown as Record<string, unknown>
        const fs = next.fighters[s] as unknown as Record<string, unknown>
        for (const k of Object.keys(fs)) {
          if (ft[k] !== fs[k]) ft[k] = fs[k]
        }
      }
    },
    onFloatingText: (slot, evt) => {
      floatingHits[slot].value.push(evt)
      const timer = window.setTimeout(() => {
        floatingHits[slot].value = floatingHits[slot].value.filter((item) => item.id !== evt.id)
        floatTimers.delete(evt.id)
      }, 900)
      floatTimers.set(evt.id, timer)
    },
  })
  engine.setQualityPreset(qualityPreset.value)
  engine.setCombatFeelMode(combatFeelMode.value)
  document.addEventListener('visibilitychange', syncVisibility)
  window.addEventListener('blur', pauseOnBlur)
  window.addEventListener('keydown', handleKeyEvent)
  window.addEventListener('keyup', handleKeyEvent)

  // 无缝承接主机主大厅传来的双人配置，共用 GLB 内存缓存零重复下载直入战斗
  const q = route.query
  const qP1 = typeof q.p1 === 'string' && (HERO_IDS as readonly string[]).includes(q.p1) ? (q.p1 as HeroId) : null
  const qP2 = typeof q.p2 === 'string' && (HERO_IDS as readonly string[]).includes(q.p2) ? (q.p2 as HeroId) : null
  const qSplit: SplitMatchMode | null = q.splitMode === 'coop' ? 'coop' : q.splitMode === 'pvp' ? 'pvp' : null
  const qStyle: CombatStyle | null = q.combatStyle === 'melee-only' ? 'melee-only' : q.combatStyle === 'full' ? 'full' : null
  const qTheme = typeof q.theme === 'string' && ARENA_THEMES.includes(q.theme as ConcreteSceneTheme) ? (q.theme as ConcreteSceneTheme) : null
  const qControl: ControlMode | null = q.control === 'keyboard' ? 'keyboard' : q.control === 'camera' ? 'camera' : null
  const qWave = typeof q.wave === 'string' && Number.isFinite(Number(q.wave)) ? Number(q.wave) : null
  const qF1 = typeof q.f1 === 'string' && Number.isFinite(Number(q.f1)) ? Number(q.f1) : 0
  const qF2 = typeof q.f2 === 'string' && Number.isFinite(Number(q.f2)) ? Number(q.f2) : 0

  if (qP1) heroes.value[0] = qP1
  if (qP2) heroes.value[1] = qP2
  if (qSplit) splitMode.value = qSplit
  if (qStyle) combatStyle.value = qStyle
  if (qTheme) selectedTheme.value = qTheme
  if (qControl) mode.value = qControl
  if (qWave !== null) coopWave.value = Math.max(0, Math.min(MONSTER_WAVES.length - 1, qWave))

  if (q.autostart === '1') {
    void (async () => {
      if (!engine) return
      if (qP1) await engine.setHero(0, qP1)
      if (qP2) await engine.setHero(1, qP2)
      if (qF1 > 0) engine.setHeroForm(0, qF1)
      if (qF2 > 0) engine.setHeroForm(1, qF2)
      await handleStartDuel(qControl ?? mode.value)
    })()
  } else {
    void engine.preloadBaseAssets()
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', syncVisibility)
  window.removeEventListener('blur', pauseOnBlur)
  window.removeEventListener('keydown', handleKeyEvent)
  window.removeEventListener('keyup', handleKeyEvent)
  for (const timer of floatTimers.values()) {
    window.clearTimeout(timer)
  }
  floatTimers.clear()
  tracker.stop(videoRef.value)
  engine?.dispose()
  engine = null
})
</script>

<template>
  <main class="pvp-split-cockpit" :class="{ portrait: hud.portraitSplit }">
    <!-- 顶部防卫队双人对决导航栏（菜单态正中嵌入清晰的玩法模式双切大 Tab） -->
    <header class="pvp-topbar">
      <div class="bar-left">
        <RouterLink to="/ultraman" class="tac-btn" @click="handleExitToMenu">
          ‹ {{ msg('back') }}
        </RouterLink>
        <span class="bar-title">
          GUTS // {{ msg(splitMode === 'coop' ? 'splitModeCoop' : 'split') }}
        </span>
      </div>

      <div v-if="hud.phase === 'menu'" class="bar-center-tabs">
        <button
          type="button"
          class="top-mode-tab"
          :class="{ active: splitMode === 'pvp' }"
          @click="selectSplitMode('pvp')"
        >
          {{ msg('splitModePvp') }}
        </button>
        <button
          type="button"
          class="top-mode-tab coop"
          :class="{ active: splitMode === 'coop' }"
          @click="selectSplitMode('coop')"
        >
          {{ msg('splitModeCoop') }}
        </button>
      </div>

      <div class="bar-right">
        <div
          v-if="hud.phase === 'menu' && hud.preloadTotal > 0"
          class="preload-pill"
          :class="{ done: preloadAllDone }"
        >
          <span v-if="!preloadAllDone" class="split-spinner" />
          <span v-else class="split-ready-dot" />
          <span>
            {{
              preloadAllDone
                ? msg('assetAllReady')
                : msg('assetPreloading', { loaded: hud.preloadLoaded, total: hud.preloadTotal })
            }}
          </span>
        </div>
        <UltraQualityPicker v-model:quality="qualityPreset" />
        <UltraSettingsButton v-model:mode="combatFeelMode" />
        <UltraSoundtrack v-model:track="soundtrack" inline :playing="isBattleStage && engineActive" :muted="muted" />
        <button type="button" class="tac-btn" @click="toggleMute">
          {{ msg(muted ? 'mute' : 'unmute') }}
        </button>
        <button
          v-if="isBattleStage && mode === 'camera'"
          type="button"
          class="tac-btn"
          @click="handleRecenter"
        >
          {{ msg('recenter') }}
        </button>
        <button
          v-if="isBattleStage && mode === 'camera'"
          type="button"
          class="tac-btn"
          :class="{ active: showSkeleton }"
          @click="showSkeleton = !showSkeleton"
        >
          {{ msg('skeleton') }}
        </button>
        <button v-if="isBattleStage" type="button" class="tac-btn" @click="paused = true">
          {{ msg('pause') }}
        </button>
        <button
          v-else-if="hud.phase === 'match-over'"
          type="button"
          class="tac-btn danger"
          @click="handleExitToMenu"
        >
          {{ msg('stop') }}
        </button>
      </div>
    </header>
    <UltraBattlePause :open="paused" :has-camera="mode === 'camera'" @resume="paused = false" @exit="handleExitToMenu">
      <UltraQualityPicker v-model:quality="qualityPreset" variant="inline" />
      <UltraSettingsButton v-model:mode="combatFeelMode" variant="inline" />
      <button type="button" class="pause-slot-btn" role="switch" :aria-checked="!muted" @click="toggleMute">
        {{ msg(muted ? 'mute' : 'unmute') }}
      </button>
      <button v-if="mode === 'camera'" type="button" class="pause-slot-btn" @click="handleRecenter">
        {{ msg('recenter') }}
      </button>
      <button
        v-if="mode === 'camera'"
        type="button"
        class="pause-slot-btn"
        :class="{ active: showSkeleton }"
        @click="showSkeleton = !showSkeleton"
      >
        <span>{{ msg('skeleton') }}</span>
        <strong>{{ showSkeleton ? 'ON' : 'OFF' }}</strong>
      </button>
    </UltraBattlePause>

    <!-- 共享单场景双视口 3D WebGL 舞台 -->
    <div ref="stageRef" class="pvp-stage-canvas" />

    <!-- 常驻隐藏/展示摄像头动捕源与雷达画布 -->
    <div
      class="shared-cam-dock"
      :class="{
        'battle-mini': isBattleStage && mode === 'camera',
        'coop-cam-dock': hud.splitMode === 'coop',
        'pause-preview': isBattleStage && paused && mode === 'camera',
      }"
    >
      <video ref="videoRef" muted autoplay playsinline class="cam-video" />
      <canvas ref="radarCanvasRef" width="320" height="240" class="cam-canvas" />
      <div class="cam-lane-tags">
        <span class="cam-tag p1" :class="{ ok: tracked[0] }">P1 {{ tracked[0] ? '✓' : '…' }}</span>
        <span class="cam-tag p2" :class="{ ok: tracked[1] }">P2 {{ tracked[1] ? '✓' : '…' }}</span>
      </div>
    </div>

    <!-- ================= 双人机库整备主菜单（背后实时渲染 P1 VS P2 双雄面对面对峙） ================= -->
    <div v-if="hud.phase === 'menu'" class="pvp-hangar">
      <div class="hangar-columns">
        <!-- 左翼：P1 选人面板 -->
        <aside class="fighter-wing p1-wing">
          <div class="wing-kicker">PLAYER 01 // LEFT VIEWPORT</div>
          <div class="roster-grid">
            <button
              v-for="id in HERO_IDS"
              :key="'p1-' + id"
              type="button"
              class="fighter-card"
              :class="[id, { active: heroes[0] === id, loading: hud.switchingTarget === 'hero:0:' + id }]"
              @click="selectHero(0, id)"
            >
              <div class="card-edge" />
              <div class="card-info">
                <div class="card-top">
                  <strong>{{ msg('heroNames.' + id) }}</strong>
                  <span v-if="hud.switchingTarget === 'hero:0:' + id" class="split-spinner" />
                  <span v-else>{{ id.toUpperCase() }}</span>
                </div>
                <small>{{ msg(heroRoleKey(id)) }}</small>
              </div>
            </button>
          </div>
          <div v-if="hud.fighters[0].hasForms" class="wing-form-bar">
            <span class="form-badge" :class="hud.fighters[0].heroForm">
              {{ msg('forms.' + hud.fighters[0].heroForm) }}
            </span>
            <button type="button" class="form-switch-btn" @click="previewForm(0)">
              ↻ {{ msg('switchFormPreview') }}
            </button>
          </div>
        </aside>

        <!-- 中央下沉紧凑战术启动条（大幅压低高度，留出中央 70%+ 空间完整展示 3D 双雄/巨兽） -->
        <section class="center-console">
          <div v-if="stageLoadingText" class="split-loading-pill" role="status" aria-live="polite">
            <span class="split-spinner bright" />
            <span>{{ stageLoadingText }}</span>
          </div>

          <div class="console-head">
            <div class="vs-crest">
              <template v-if="splitMode === 'coop'">P1 + P2 <span>VS</span> KAIJU</template>
              <template v-else>P1 <span>VS</span> P2</template>
            </div>
            <p class="pvp-sub">
              {{ splitMode === 'coop' ? msg('splitCoopHelp') : msg('splitHelp') }}
            </p>
          </div>

          <!-- 双人打怪兽模式：讨伐目标选择 -->
          <div v-if="splitMode === 'coop'" class="arena-bar coop-wave-bar">
            <button
              v-for="(m, idx) in MONSTER_WAVES"
              :key="m.id"
              type="button"
              class="arena-chip"
              :class="{ active: coopWave === idx, loading: hud.switchingTarget === 'monster:' + m.id }"
              @click="selectCoopWave(idx)"
            >
              <span v-if="hud.switchingTarget === 'monster:' + m.id" class="split-spinner" />
              <span>{{ String(idx + 1).padStart(2, '0') }} {{ msg('monsters.' + m.id) }}</span>
            </button>
          </div>

          <!-- 清晰分组配置行：战斗规则 | 战场 | 操控方式 -->
          <div class="console-config-strip">
            <div class="config-group">
              <span class="config-label">{{ msg('combatStyleLabel') }}</span>
              <div class="config-pills">
                <button
                  type="button"
                  class="mode-pill compact"
                  :class="{ active: combatStyle === 'full' }"
                  @click="selectCombatStyle('full')"
                >
                  {{ msg('combatFull') }}
                </button>
                <button
                  type="button"
                  class="mode-pill compact melee-pill"
                  :class="{ active: combatStyle === 'melee-only' }"
                  @click="selectCombatStyle('melee-only')"
                >
                  {{ msg('combatMeleeOnly') }}
                </button>
              </div>
            </div>

            <div class="config-group">
              <span class="config-label">{{ msg('selectArena') }}</span>
              <div class="config-pills">
                <button
                  v-for="th in ARENA_THEMES"
                  :key="th"
                  type="button"
                  class="arena-chip compact"
                  :class="{ active: selectedTheme === th }"
                  @click="selectArena(th)"
                >
                  {{ msg('arenas.' + th) }}
                </button>
              </div>
            </div>

            <div class="config-group">
              <span class="config-label">{{ msg('controlMethodLabel') }}</span>
              <div class="config-pills">
                <button
                  type="button"
                  class="mode-pill compact"
                  :class="{ active: mode === 'camera' }"
                  @click="selectMode('camera')"
                >
                  {{ msg('cameraMode') }}
                </button>
                <button
                  type="button"
                  class="mode-pill compact"
                  :class="{ active: mode === 'keyboard' }"
                  @click="selectMode('keyboard')"
                >
                  {{ msg('splitKeyboard') }}
                </button>
                <button
                  v-if="mode === 'keyboard'"
                  type="button"
                  class="keys-toggle-btn"
                  :class="{ open: showKeyGuide }"
                  @click="showKeyGuide = !showKeyGuide"
                >
                  {{ msg('keysToggle') }} {{ showKeyGuide ? '▲' : '▼' }}
                </button>
              </div>
            </div>
          </div>

          <pre v-if="mode === 'keyboard' && showKeyGuide" class="keys-card">{{
            combatStyle === 'melee-only' ? msg('splitKeysMelee') : msg('splitKeys')
          }}</pre>

          <div v-if="cameraError" class="cam-error-box" role="alert">
            <span>{{ msg('cameraError') }} {{ cameraError }}</span>
            <button type="button" class="tac-btn warn" @click="handleStartDuel('keyboard')">
              {{ msg('splitKeyboard') }}
            </button>
          </div>

          <button
            type="button"
            class="duel-start-cta"
            :class="{ coop: splitMode === 'coop' }"
            :disabled="startingCamera || startingMatch"
            @click="handleStartDuel()"
          >
            <span v-if="startingCamera || startingMatch" class="split-spinner dark" />
            <span>
              {{
                startingCamera || startingMatch
                  ? msg('loadingModel')
                  : splitMode === 'coop'
                    ? msg('coopStartMatch')
                    : msg('pvpStartMatch')
              }}
            </span>
          </button>
        </section>

        <!-- 右翼：P2 选人面板 -->
        <aside class="fighter-wing p2-wing">
          <div class="wing-kicker">PLAYER 02 // RIGHT VIEWPORT</div>
          <div class="roster-grid">
            <button
              v-for="id in HERO_IDS"
              :key="'p2-' + id"
              type="button"
              class="fighter-card p2"
              :class="[id, { active: heroes[1] === id, loading: hud.switchingTarget === 'hero:1:' + id }]"
              @click="selectHero(1, id)"
            >
              <div class="card-edge" />
              <div class="card-info">
                <div class="card-top">
                  <strong>{{ msg('heroNames.' + id) }}</strong>
                  <span v-if="hud.switchingTarget === 'hero:1:' + id" class="split-spinner" />
                  <span v-else>{{ id.toUpperCase() }}</span>
                </div>
                <small>{{ msg(heroRoleKey(id)) }}</small>
              </div>
            </button>
          </div>
          <div v-if="hud.fighters[1].hasForms" class="wing-form-bar">
            <span class="form-badge" :class="hud.fighters[1].heroForm">
              {{ msg('forms.' + hud.fighters[1].heroForm) }}
            </span>
            <button type="button" class="form-switch-btn" @click="previewForm(1)">
              ↻ {{ msg('switchFormPreview') }}
            </button>
          </div>
        </aside>
      </div>
    </div>

    <!-- ================= 加载遮罩 ================= -->
    <div v-if="hud.phase === 'loading'" class="overlay-mask">
      <div class="loading-box">
        <div class="loading-label">{{ msg('loadingModel') }}</div>
        <div class="loading-track">
          <div class="loading-fill" :style="{ width: hud.loadingProgress + '%' }" />
        </div>
      </div>
    </div>

    <!-- ================= 双人实战对战 HUD（PvP 双分屏 / Co-op 单屏全宽合战） ================= -->
    <div
      v-if="isBattleStage || hud.phase === 'match-over'"
      class="pvp-battle-hud"
      :class="{ 'coop-single-screen': hud.splitMode === 'coop' }"
    >
      <!-- 分屏激光分割线（仅双人分屏对打显示，双人合战为单屏大视野） -->
      <div v-if="hud.splitMode === 'pvp'" class="split-divider-line" />

      <!-- Co-op 单屏全宽视觉冲击边光（合并 P1/P2 触发，彻底消除半屏竖向接缝） -->
      <div
        v-if="hud.splitMode === 'coop' && (slotFlash[0] !== 'none' || slotFlash[1] !== 'none')"
        :key="'coop-fx-' + hud.fighters[0].impactFlashSeq + '-' + hud.fighters[1].impactFlashSeq"
        class="vp-impact-fx"
        :class="slotFlash[0] !== 'none' ? slotFlash[0] : slotFlash[1]"
        aria-hidden="true"
      />

      <!-- Co-op 单屏全宽共享伤害/特技飘字层（坐标按单屏全宽投影） -->
      <div v-if="hud.splitMode === 'coop'" class="vp-floating-layer coop-shared" aria-hidden="true">
        <span
          v-for="evt in [...floatingHits[0].value, ...floatingHits[1].value]"
          :key="evt.id"
          class="vp-float"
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
        </span>
      </div>

      <!-- 双人合战共享怪兽血条与分屏对打记分牌 -->
      <div v-if="hud.splitMode === 'coop'" class="coop-boss-scoreboard">
        <div class="coop-boss-meta">
          <span class="coop-wave-pill">
            {{ msg('wave', { current: hud.coopWaveIndex + 1, total: hud.coopTotalWaves }) }}
          </span>
          <strong class="coop-boss-name">{{ msg('monsters.' + hud.coopMonsterId) }}</strong>
          <span v-if="hud.combatStyle === 'melee-only'" class="melee-mini-pill">
            {{ msg('meleeOnlyBadge') }}
          </span>
          <span class="coop-boss-hp">
            {{ hud.coopMonsterHp }} / {{ hud.coopMonsterMaxHp }}
          </span>
        </div>
        <div class="armor-track enemy coop-track">
          <div
            class="armor-trail"
            :style="{ width: hpPercent(hud.coopMonsterHp, hud.coopMonsterMaxHp) + '%' }"
          />
          <div
            class="armor-fill enemy"
            :style="{ width: hpPercent(hud.coopMonsterHp, hud.coopMonsterMaxHp) + '%' }"
          />
        </div>
        <div v-if="hud.coopMonsterSpecialHintKey" class="coop-tactic-tip">
          {{ msg('specialHints.' + hud.coopMonsterSpecialHintKey) }}
        </div>
      </div>

      <div v-else class="round-scoreboard">
        <div class="win-stars p1">
          <span
            v-for="n in 2"
            :key="'w1-' + n"
            class="star-pip"
            :class="{ earned: n <= hud.wins[0] }"
          />
        </div>
        <div class="clock-core">
          <span class="round-tag">
            {{ msg('pvpRoundLabel', { round: hud.round }) }}
            <template v-if="hud.combatStyle === 'melee-only'"> · {{ msg('meleeOnlyBadge') }}</template>
          </span>
          <strong class="clock-digits" :class="{ urgent: hud.roundTimeLeft <= 15 }">
            {{ hud.roundTimeLeft }}
          </strong>
        </div>
        <div class="win-stars p2">
          <span
            v-for="n in 2"
            :key="'w2-' + n"
            class="star-pip"
            :class="{ earned: n <= hud.wins[1] }"
          />
        </div>
      </div>

      <!-- 横跨双屏顶部：回合开场/胜负播报（对波期间自动隐藏，绝不与对波条叠加挡画面） -->
      <div
        v-if="hud.centerBannerKey && !hud.beamClashActive"
        :key="hud.centerBannerKey"
        class="global-cutin"
      >
        {{ msg('banners.' + hud.centerBannerKey) }}
      </div>

      <!-- 横跨双屏贴顶紧凑对波拔河仪：紧贴顶栏收薄半透明，让画面中央双色对波光束 100% 畅通 -->
      <div v-if="hud.beamClashActive" class="pvp-clash-meter">
        <div class="clash-title">
          {{ mode === 'keyboard' ? msg('pvpClashKey') : msg('pvpClashCam') }}
        </div>
        <div class="clash-bar-wrap">
          <div
            class="clash-p1-fill"
            :style="{ width: Math.round(hud.beamClashBalance * 100) + '%' }"
          />
          <div
            class="clash-knot"
            :style="{ left: Math.round(hud.beamClashBalance * 100) + '%' }"
          />
        </div>
      </div>

      <!-- P1 与 P2 各自独立半屏视口 HUD -->
      <div class="viewport-grid">
        <section
          v-for="slot in slots"
          :key="'vp-' + slot"
          class="vp-cell"
          :class="'vp-p' + (slot + 1)"
        >
          <!-- 分屏独立视觉冲击边光（仅 PvP 分屏；Co-op 已统一升至全屏边光层） -->
          <div
            v-if="hud.splitMode === 'pvp' && slotFlash[slot] !== 'none'"
            :key="'fx-' + hud.fighters[slot].impactFlashSeq"
            class="vp-impact-fx"
            :class="slotFlash[slot]"
            aria-hidden="true"
          />

          <!-- 本视口独立伤害/特技飘字（仅 PvP 分屏；Co-op 使用全屏共享飘字层） -->
          <div v-if="hud.splitMode === 'pvp'" class="vp-floating-layer" aria-hidden="true">
            <span
              v-for="evt in floatingHits[slot].value"
              :key="evt.id"
              class="vp-float"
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
            </span>
          </div>

          <!-- 分屏对打显示对手血条，双人合战共用怪兽血条 -->
          <div v-if="hud.splitMode === 'pvp'" class="enemy-target-bar">
            <div class="enemy-meta">
              <span class="target-tag">
                ⊕ {{ msg('pvpTargetEnemy') }} · P{{ slot === 0 ? 2 : 1 }}
                {{ msg('heroNames.' + hud.fighters[1 - slot]!.heroId) }}
              </span>
              <span class="enemy-hp-num">
                {{ hud.fighters[1 - slot]!.hp }} / {{ hud.fighters[1 - slot]!.maxHp }}
              </span>
            </div>
            <div class="armor-track enemy">
              <div
                class="armor-trail"
                :style="{
                  width:
                    hpPercent(hud.fighters[1 - slot]!.hp, hud.fighters[1 - slot]!.maxHp) + '%',
                }"
              />
              <div
                class="armor-fill enemy"
                :style="{
                  width:
                    hpPercent(hud.fighters[1 - slot]!.hp, hud.fighters[1 - slot]!.maxHp) + '%',
                }"
              />
            </div>
          </div>
          <div v-else class="coop-top-spacer" />

          <!-- 绝对定位贴顶窄条：对手光线预警 / 怪兽预警 / 招式播报（彻底脱离屏幕中央，绝不糊脸） -->
          <div v-if="hud.fighters[slot].incomingBeamAlert" class="incoming-ray-alert">
            {{ mode === 'keyboard' ? msg('pvpIncomingBeamKey') : msg('pvpIncomingBeamCam') }}
          </div>
          <div
            v-else-if="hud.splitMode === 'coop' && hud.coopWarningSlots[slot]"
            class="incoming-ray-alert coop-warn"
          >
            {{ msg('coopWarnings.' + hud.coopWarningSlots[slot]) }}
          </div>
          <div
            v-else-if="hud.fighters[slot].activeBannerKey && !hud.beamClashActive && !hud.centerBannerKey"
            :key="hud.fighters[slot].activeBannerKey!"
            class="vp-skill-banner"
          >
            {{ msg('banners.' + hud.fighters[slot].activeBannerKey) }}
          </div>

          <!-- 视口左下/右下：本侧玩家自身彩色计时器 + 装甲血条 + 能量与护盾 -->
          <div class="self-status-panel" :class="{ downed: hud.fighters[slot].reviveCountdown > 0 }">
            <div
              class="self-color-timer"
              :class="[
                hud.fighters[slot].heroId,
                { danger: hud.fighters[slot].timerDanger },
              ]"
            >
              <div class="timer-gem" />
            </div>

            <div class="self-bars">
              <div class="self-head">
                <span class="self-name">
                  <b>P{{ slot + 1 }}</b>
                  {{ msg('heroNames.' + hud.fighters[slot].heroId) }}
                  <em
                    v-if="hud.fighters[slot].hasForms"
                    class="form-badge mini"
                    :class="hud.fighters[slot].heroForm"
                  >
                    {{ msg('forms.' + hud.fighters[slot].heroForm) }}
                  </em>
                </span>
                <span v-if="hud.fighters[slot].reviveCountdown > 0" class="revive-pill">
                  {{ msg('coopReviveIn', { sec: hud.fighters[slot].reviveCountdown }) }}
                </span>
                <span v-else class="self-hp-val">
                  {{ hud.fighters[slot].hp }} / {{ hud.fighters[slot].maxHp }}
                </span>
              </div>

              <div class="armor-track self">
                <div
                  class="armor-trail"
                  :style="{
                    width: hpPercent(hud.fighters[slot].hp, hud.fighters[slot].maxHp) + '%',
                  }"
                />
                <div
                  class="armor-fill self"
                  :class="{ danger: hud.fighters[slot].timerDanger }"
                  :style="{
                    width: hpPercent(hud.fighters[slot].hp, hud.fighters[slot].maxHp) + '%',
                  }"
                />
              </div>

              <div v-if="hud.fighters[slot].punchChain > 0" class="self-chain">
                <span>{{ msg('chainCue') }}</span>
                <i
                  v-for="n in 3"
                  :key="n"
                  :class="{ lit: n <= hud.fighters[slot].punchChain }"
                />
              </div>

              <div v-if="hud.combatStyle === 'full'" class="energy-track-pvp">
                <div class="energy-mark" style="left: 35%" />
                <div
                  class="energy-fill-pvp"
                  :class="{
                    ready: hud.fighters[slot].energy >= 35,
                    full: hud.fighters[slot].energy >= 100,
                  }"
                  :style="{ width: hud.fighters[slot].energy + '%' }"
                />
              </div>

              <div class="pvp-shield-row" :class="{ active: hud.fighters[slot].isGuarding }">
                <span class="pvp-shield-lbl">{{ msg('guardStamina') }}</span>
                <div class="pvp-shield-track">
                  <div
                    class="pvp-shield-fill"
                    :class="{
                      low: hud.fighters[slot].guardStamina < 28,
                      guarding: hud.fighters[slot].isGuarding,
                    }"
                    :style="{ width: hud.fighters[slot].guardStamina + '%' }"
                  />
                </div>
              </div>
            </div>

            <div v-if="hud.fighters[slot].combo >= 2" class="self-combo-chip">
              {{ hud.fighters[slot].combo }}×
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- ================= 终局结算面板（支持 PvP 决斗 & Co-op 双人合战） ================= -->
    <div v-if="hud.phase === 'match-over'" class="overlay-mask match-result-mask">
      <div class="match-result-card">
        <div class="result-kicker">
          {{ hud.splitMode === 'coop' ? 'GUTS CO-OP OPERATION REPORT' : 'GUTS VERSUS CHAMPIONSHIP' }}
        </div>
        <h2 class="result-winner-title">
          <template v-if="hud.splitMode === 'coop'">
            {{
              hud.coopResult === 'victory'
                ? msg('coopVictoryTitle')
                : msg('coopDefeatTitle')
            }}
          </template>
          <template v-else>
            {{
              msg(
                hud.matchWinner === 0
                  ? 'banners.bannerPvpMatchWinP1'
                  : 'banners.bannerPvpMatchWinP2',
              )
            }}
          </template>
        </h2>

        <div class="versus-score-summary">
          <div
            class="summary-col p1"
            :class="{
              champ:
                hud.splitMode === 'coop' ? hud.coopResult === 'victory' : hud.matchWinner === 0,
            }"
          >
            <div class="col-tag">P1 · {{ msg('heroNames.' + hud.fighters[0].heroId) }}</div>
            <div class="col-wins">
              {{ hud.splitMode === 'coop' ? hud.fighters[0].maxCombo + '×' : hud.wins[0] }}
            </div>
            <div class="col-meta">
              {{ msg('result.maxCombo') }} {{ hud.fighters[0].maxCombo }} ·
              {{ msg('result.perfectGuards') }} {{ hud.fighters[0].perfectGuards }} ·
              {{ msg('result.perfectDodges') }} {{ hud.fighters[0].perfectDodges }}
            </div>
          </div>
          <div class="summary-sep">{{ hud.splitMode === 'coop' ? '+' : ':' }}</div>
          <div
            class="summary-col p2"
            :class="{
              champ:
                hud.splitMode === 'coop' ? hud.coopResult === 'victory' : hud.matchWinner === 1,
            }"
          >
            <div class="col-tag">P2 · {{ msg('heroNames.' + hud.fighters[1].heroId) }}</div>
            <div class="col-wins">
              {{ hud.splitMode === 'coop' ? hud.fighters[1].maxCombo + '×' : hud.wins[1] }}
            </div>
            <div class="col-meta">
              {{ msg('result.maxCombo') }} {{ hud.fighters[1].maxCombo }} ·
              {{ msg('result.perfectGuards') }} {{ hud.fighters[1].perfectGuards }} ·
              {{ msg('result.perfectDodges') }} {{ hud.fighters[1].perfectDodges }}
            </div>
          </div>
        </div>

        <div class="result-actions">
          <button type="button" class="duel-start-cta compact" @click="handleStartDuel()">
            {{ msg('pvpRematch') }}
          </button>
          <button type="button" class="tac-btn large" @click="handleExitToMenu">
            {{ msg('result.backMenu') }}
          </button>
          <button type="button" class="tac-btn large" @click="handleGoLobby">
            {{ msg('result.backHome') }}
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped src="./ultraman-split.css"></style>
