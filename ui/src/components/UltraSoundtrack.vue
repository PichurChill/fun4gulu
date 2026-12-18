<script lang="ts">
/** 战斗曲曲目键序列（原创曲 + 初代→盖亚主题曲/战斗配乐），供选单渲染与随机默认曲目 */
export const ULTRA_TRACK_KEYS = [
  'sortie',
  'ultraman',
  'ultraseven',
  'jack',
  'ace',
  'taro',
  'leo',
  'eighty',
  'tiga',
  'tigaInstrumental',
  'dyna',
  'dynaInstrumental',
  'gaia',
  'bgm-ultraman',
  'bgm-ultraman-kaiju',
  'bgm-seven',
  'bgm-seven-appear',
  'bgm-jack',
  'bgm-tiga-dyna',
] as const

/** 随机取一首作为默认战斗曲，选单内仍可手动切换 */
export function randomUltraTrack(): string {
  return ULTRA_TRACK_KEYS[Math.floor(Math.random() * ULTRA_TRACK_KEYS.length)]!
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    playing: boolean
    muted: boolean
    inline?: boolean
  }>(),
  { inline: false },
)

const { t } = useI18n()
const track = defineModel<string>('track', { default: randomUltraTrack() })
const panel = ref(false)
const player = ref<HTMLAudioElement>()
const blocked = ref(false)
const rootRef = ref<HTMLElement | null>(null)
let playPromise: Promise<void> | null = null

const BASE_VOLUME = 0.26
let duckRestoreTimer: number | null = null

/** 初代→盖亚主题曲本地曲库（Apple 预览音轨，按奥特曼系列排序） */
const TRACK_SRCS: Record<string, string> = {
  sortie: '/audio/ultraman/sortie.m4a',
  ultraman: '/audio/ultraman/tracks/ultraman.m4a',
  ultraseven: '/audio/ultraman/tracks/ultraseven.m4a',
  jack: '/audio/ultraman/tracks/ultraman-jack.m4a',
  ace: '/audio/ultraman/tracks/ultraman-ace.m4a',
  taro: '/audio/ultraman/tracks/ultraman-taro.m4a',
  leo: '/audio/ultraman/tracks/ultraman-leo.m4a',
  eighty: '/audio/ultraman/tracks/ultraman-80.m4a',
  tiga: '/audio/ultraman/tracks/take-me-higher.m4a',
  tigaInstrumental: '/audio/ultraman/tracks/take-me-higher-instrumental.m4a',
  dyna: '/audio/ultraman/tracks/ultraman-dyna.m4a',
  dynaInstrumental: '/audio/ultraman/tracks/ultraman-dyna-instrumental.m4a',
  gaia: '/audio/ultraman/tracks/ultraman-gaia.m4a',
  'bgm-ultraman': '/audio/ultraman/tracks/bgm-ultraman.m4a',
  'bgm-ultraman-kaiju': '/audio/ultraman/tracks/bgm-ultraman-kaiju.m4a',
  'bgm-seven': '/audio/ultraman/tracks/bgm-seven.m4a',
  'bgm-seven-appear': '/audio/ultraman/tracks/bgm-seven-appear.m4a',
  'bgm-jack': '/audio/ultraman/tracks/bgm-jack.m4a',
  'bgm-tiga-dyna': '/audio/ultraman/tracks/bgm-tiga-dyna.m4a',
}

function trackLabel(key: string): string {
  return key === 'sortie'
    ? t('message.ultramanView.sortie')
    : t(`message.ultramanView.battleTracks.${key}`)
}

async function syncAudioPlayback() {
  const audio = player.value
  if (!audio) return
  const src = TRACK_SRCS[track.value]
  const shouldPlay = Boolean(props.playing && !props.muted && src)
  if (shouldPlay) {
    audio.volume = BASE_VOLUME
    try {
      playPromise = audio.play()
      await playPromise
      blocked.value = false
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      blocked.value = true
    } finally {
      playPromise = null
    }
  } else {
    if (playPromise) {
      try {
        await playPromise
      } catch {
        // 忽略挂起播放承诺的拦截异常
      }
    }
    if (!audio.paused) {
      audio.pause()
    }
    blocked.value = false
  }
}

function handleBgmDuck(e: Event) {
  const audio = player.value
  if (!audio || audio.paused || props.muted) return
  const detail = (e as CustomEvent<{ durationSec?: number; gain?: number }>).detail
  const duckGain = Math.max(0.05, Math.min(1, detail?.gain ?? 0.32))
  const durMs = Math.max(300, Math.round((detail?.durationSec ?? 1.4) * 1000))
  audio.volume = BASE_VOLUME * duckGain
  if (duckRestoreTimer !== null) window.clearTimeout(duckRestoreTimer)
  duckRestoreTimer = window.setTimeout(() => {
    duckRestoreTimer = null
    if (player.value && !player.value.paused && !props.muted) {
      player.value.volume = BASE_VOLUME
    }
  }, durMs)
}

function handleOutsideClick(e: MouseEvent) {
  if (!panel.value || !rootRef.value) return
  if (!rootRef.value.contains(e.target as Node)) {
    panel.value = false
  }
}

watch(
  () => [props.playing, props.muted, track.value],
  () => {
    void syncAudioPlayback()
  },
)

// 切歌后重置播放位置再按当前状态恢复播放（flush: post 保证 src 已写入 DOM）
watch(
  () => track.value,
  () => {
    player.value?.load()
    void syncAudioPlayback()
  },
  { flush: 'post' },
)

onMounted(() => {
  void syncAudioPlayback()
  document.addEventListener('pointerdown', handleOutsideClick)
  window.addEventListener('ultra-bgm-duck', handleBgmDuck)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleOutsideClick)
  window.removeEventListener('ultra-bgm-duck', handleBgmDuck)
  if (duckRestoreTimer !== null) window.clearTimeout(duckRestoreTimer)
  if (player.value && !player.value.paused) {
    player.value.pause()
  }
})
</script>

<template>
  <div ref="rootRef" class="soundtrack" :class="{ inline }">
    <button
      type="button"
      class="music-toggle"
      :class="{ active: panel || blocked }"
      :aria-expanded="panel"
      @click.stop="panel = !panel"
    >
      <svg class="note-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M9 18V5l12-2v13" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
      <span>{{ t('message.ultramanView.music') }}</span>
    </button>
    <div
      v-show="panel || blocked"
      class="music-panel"
      @click.stop
    >
      <select v-show="panel" v-model="track" :aria-label="t('message.ultramanView.music')">
        <option v-for="key in ULTRA_TRACK_KEYS" :key="key" :value="key">{{ trackLabel(key) }}</option>
        <option value="off">{{ t('message.ultramanView.mute') }}</option>
      </select>
      <button v-if="blocked" type="button" class="unlock-btn" @click="syncAudioPlayback">
        <svg class="play-svg" viewBox="0 0 16 16" fill="currentColor">
          <path d="M4 2.5l10 5.5-10 5.5V2.5z" />
        </svg>
        <span>{{ t('message.ultramanView.music') }}</span>
      </button>
    </div>
    <audio
      ref="player"
      :src="TRACK_SRCS[track]"
      preload="none"
      loop
    />
  </div>
</template>

<style scoped>
.soundtrack {
  position: relative;
  display: inline-flex;
  align-items: center;
  z-index: 60;
}

.soundtrack:not(.inline) {
  position: fixed;
  right: 16px;
  bottom: 14px;
}

.music-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  color: #27241e;
  background: #f4e3ba;
  border: 1.5px solid #27241e;
  box-shadow: 2px 2px 0 #282119;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: color 0.14s, background 0.14s, border-color 0.14s;
}

.music-toggle:hover,
.music-toggle.active {
  border-color: #a32718;
  background: #fff1cd;
  color: #a32718;
}

.note-svg {
  width: 14px;
  height: 14px;
  color: #a32718;
  flex-shrink: 0;
}

.play-svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}

.music-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 196px;
  display: grid;
  gap: 6px;
  padding: 8px;
  background: #f4e3ba;
  color: #27241e;
  border: 1.5px solid #27241e;
  box-shadow: 3px 4px 0 #282119;
  z-index: 80;
}

.soundtrack:not(.inline) .music-panel {
  top: auto;
  bottom: calc(100% + 6px);
}

.music-panel select,
.unlock-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #27241e;
  background: #fff2cf;
  padding: 6px 10px;
  border: 1px solid #27241e;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.unlock-btn {
  background: #a32718;
  border: 2px double #f4e3ba;
  color: #f4e3ba;
}

.unlock-btn:hover {
  background: #772014;
}
</style>
