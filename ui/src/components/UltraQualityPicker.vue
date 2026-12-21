<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { QUALITY_PRESETS, type QualityPreset } from '@/games/ultraman/renderBudget'

withDefaults(
  defineProps<{
    variant?: 'dropdown' | 'inline'
  }>(),
  { variant: 'dropdown' },
)

const quality = defineModel<QualityPreset>('quality', { required: true })
const { t } = useI18n()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function selectPreset(preset: QualityPreset) {
  quality.value = preset
  open.value = false
}

function handleOutsideClick(e: MouseEvent) {
  if (!open.value || !rootRef.value) return
  if (!rootRef.value.contains(e.target as Node)) {
    open.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleOutsideClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleOutsideClick)
})
</script>

<template>
  <div v-if="variant === 'inline'" class="quality-inline">
    <div class="quality-inline-head">
      <svg class="quality-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="4" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 18v3" stroke-linecap="round" />
      </svg>
      <span>{{ t('message.ultramanView.qualityLabel') }}</span>
      <strong>{{ t(`message.ultramanView.qualityLevels.${quality}`) }}</strong>
    </div>
    <div class="quality-segment" role="radiogroup" :aria-label="t('message.ultramanView.qualityLabel')">
      <button
        v-for="preset in QUALITY_PRESETS"
        :key="preset"
        type="button"
        role="radio"
        class="segment-btn"
        :aria-checked="quality === preset"
        :class="{ active: quality === preset }"
        @click="selectPreset(preset)"
      >
        {{ t(`message.ultramanView.qualityLevels.${preset}`) }}
      </button>
    </div>
  </div>

  <div v-else ref="rootRef" class="quality-picker" @keydown.esc.stop="open = false">
    <button
      type="button"
      class="quality-toggle"
      :class="{ active: open }"
      :aria-expanded="open"
      @click.stop="open = !open"
    >
      <svg class="quality-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="4" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 18v3" stroke-linecap="round" />
      </svg>
      <span>{{ t('message.ultramanView.qualityLabel') }} · {{ t(`message.ultramanView.qualityLevels.${quality}`) }}</span>
    </button>
    <div v-if="open" class="quality-panel" @click.stop>
      <button
        v-for="preset in QUALITY_PRESETS"
        :key="preset"
        type="button"
        :aria-pressed="quality === preset"
        @click="selectPreset(preset)"
      >
        <strong>{{ t(`message.ultramanView.qualityLevels.${preset}`) }}</strong>
        <small>{{ t(`message.ultramanView.qualityHints.${preset}`) }}</small>
      </button>
    </div>
  </div>
</template>

<style scoped>
.quality-picker {
  position: relative;
  display: inline-flex;
  align-items: center;
  z-index: 60;
}

.quality-toggle {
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
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.14s, background 0.14s, border-color 0.14s;
}

.quality-toggle:hover,
.quality-toggle.active {
  border-color: #a32718;
  background: #fff1cd;
  color: #a32718;
}

.quality-svg {
  width: 14px;
  height: 14px;
  color: #a32718;
  flex-shrink: 0;
}

.quality-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: min(230px, 64vw);
  display: grid;
  gap: 5px;
  padding: 8px;
  background: #f4e3ba;
  color: #27241e;
  border: 1.5px solid #27241e;
  box-shadow: 3px 4px 0 #282119;
  z-index: 80;
}

.quality-panel button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: 0;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.quality-panel button strong {
  font-size: 13px;
  font-weight: 800;
}

.quality-panel button small {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.78;
}

.quality-panel button:hover,
.quality-panel button:focus-visible {
  background: #fff2cf;
}

.quality-panel button[aria-pressed="true"] {
  background: #a32718;
  color: #fff2cf;
}

.quality-panel button[aria-pressed="true"] small {
  opacity: 0.9;
}

/* 暂停菜单内联四档分段选择 */
.quality-inline {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  background: #fff2cf;
  border: 1px solid #27241e;
  color: #27241e;
}

.quality-inline-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 800;
}

.quality-inline-head strong {
  margin-left: auto;
  color: #a32718;
  font-size: 11px;
  font-weight: 900;
}

.quality-segment {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.segment-btn {
  min-height: 34px;
  padding: 4px 2px;
  border: 1px solid #27241e;
  background: #f4e3ba;
  color: #27241e;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}

.segment-btn:hover,
.segment-btn:focus-visible {
  background: #27241e;
  color: #fff2cf;
}

.segment-btn.active {
  background: #a32718;
  border-color: #a32718;
  color: #fff2cf;
}
</style>
