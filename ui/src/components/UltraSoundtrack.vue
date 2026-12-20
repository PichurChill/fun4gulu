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
let playbackRequest = 0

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
  const request = ++playbackRequest
  blocked.value = false
  if (!props.playing || props.muted || track.value === 'off') {
    audio.pause()
    return
  }

  audio.volume = BASE_VOLUME
  try {
    await audio.play()
  } catch (error) {
    if (request !== playbackRequest) return
    if (!(error instanceof DOMException && error.name === 'NotAllowedError')) throw error
    blocked.value = true
  }
}

function unlockPlayback() {
  if (blocked.value) void syncAudioPlayback()
}

function selectTrack(key: string) {
  track.value = key
  panel.value = false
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

// 等新音源写入后再播放，避免旧曲的播放请求与切歌竞争。
watch([() => props.playing, () => props.muted, track], syncAudioPlayback, { flush: 'post' })

onMounted(() => {
  void syncAudioPlayback()
  document.addEventListener('pointerdown', handleOutsideClick)
  document.addEventListener('click', unlockPlayback, true)
  document.addEventListener('keydown', unlockPlayback, true)
  window.addEventListener('ultra-bgm-duck', handleBgmDuck)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleOutsideClick)
  document.removeEventListener('click', unlockPlayback, true)
  document.removeEventListener('keydown', unlockPlayback, true)
  window.removeEventListener('ultra-bgm-duck', handleBgmDuck)
  if (duckRestoreTimer !== null) window.clearTimeout(duckRestoreTimer)
  playbackRequest++
  player.value?.pause()
})
</script>

<template>
  <div ref="rootRef" class="soundtrack" :class="{ inline }" @keydown.esc.stop="panel = false">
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
      v-if="panel"
      class="music-panel"
      @click.stop
    >
      <button
        v-for="key in [...ULTRA_TRACK_KEYS, 'off']"
        :key="key"
        type="button"
        :aria-pressed="track === key"
        @click="selectTrack(key)"
      >
        {{ key === 'off' ? t('message.ultramanView.mute') : trackLabel(key) }}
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

.music-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: min(260px, 68vw);
  max-height: min(52dvh, 380px);
  overflow-y: auto;
  overscroll-behavior: contain;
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

.music-panel button {
  padding: 9px 10px;
  border: 0;
  color: inherit;
  background: transparent;
  font-size: 13px;
  font-weight: 800;
  text-align: left;
  white-space: normal;
  cursor: pointer;
}

.music-panel button:hover,
.music-panel button:focus-visible {
  background: #fff2cf;
}

.music-panel button[aria-pressed="true"] {
  background: #a32718;
  color: #fff2cf;
}
</style>
