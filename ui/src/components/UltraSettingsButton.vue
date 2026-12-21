<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { COMBAT_FEEL_MODES, type CombatFeelMode } from '@/games/ultraman/combatFeel'

withDefaults(
  defineProps<{
    variant?: 'dropdown' | 'inline'
  }>(),
  { variant: 'dropdown' },
)

const mode = defineModel<CombatFeelMode>('mode', { required: true })
const { t } = useI18n()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function selectMode(next: CombatFeelMode) {
  mode.value = next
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
  <div v-if="variant === 'inline'" class="settings-inline">
    <div class="settings-inline-head">
      <svg class="settings-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="3.2" />
        <path
          d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.08-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.08 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z"
        />
      </svg>
      <span>{{ t('message.ultramanView.combatFeelLabel') }}</span>
      <strong>{{ t(`message.ultramanView.combatFeelModes.${mode}`) }}</strong>
    </div>
    <div
      class="settings-segment"
      role="radiogroup"
      :aria-label="t('message.ultramanView.combatFeelLabel')"
    >
      <button
        v-for="item in COMBAT_FEEL_MODES"
        :key="item"
        type="button"
        role="radio"
        class="segment-btn"
        :aria-checked="mode === item"
        :class="{ active: mode === item }"
        @click="selectMode(item)"
      >
        {{ t(`message.ultramanView.combatFeelModes.${item}`) }}
      </button>
    </div>
  </div>

  <div v-else ref="rootRef" class="settings-picker" @keydown.esc.stop="open = false">
    <button
      type="button"
      class="settings-toggle"
      :class="{ active: open || mode === 'responsive' }"
      :aria-expanded="open"
      @click.stop="open = !open"
    >
      <svg class="settings-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="3.2" />
        <path
          d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.08-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.08 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z"
        />
      </svg>
      <span>{{ t('message.ultramanView.settingsLabel') }} · {{ t(`message.ultramanView.combatFeelModes.${mode}`) }}</span>
    </button>

    <div
      v-if="open"
      class="settings-panel"
      role="dialog"
      :aria-label="t('message.ultramanView.settingsLabel')"
      @click.stop
    >
      <div class="settings-section-title">{{ t('message.ultramanView.combatFeelLabel') }}</div>
      <button
        v-for="item in COMBAT_FEEL_MODES"
        :key="item"
        type="button"
        class="settings-option"
        :aria-pressed="mode === item"
        @click="selectMode(item)"
      >
        <strong>{{ t(`message.ultramanView.combatFeelModes.${item}`) }}</strong>
        <small>{{ t(`message.ultramanView.combatFeelHints.${item}`) }}</small>
      </button>
      <p class="settings-scope-note">{{ t('message.ultramanView.combatFeelScope') }}</p>
    </div>
  </div>
</template>

<style scoped>
.settings-picker {
  position: relative;
  display: inline-flex;
  align-items: center;
  z-index: 60;
}

.settings-toggle {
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

.settings-toggle:hover,
.settings-toggle.active {
  border-color: #a32718;
  background: #fff1cd;
  color: #a32718;
}

.settings-svg {
  width: 14px;
  height: 14px;
  color: #a32718;
  flex-shrink: 0;
}

.settings-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: min(268px, 74vw);
  display: grid;
  gap: 6px;
  padding: 10px;
  background: #f4e3ba;
  color: #27241e;
  border: 1.5px solid #27241e;
  box-shadow: 3px 4px 0 #282119;
  z-index: 80;
}

.settings-section-title {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 0.72;
  padding: 0 2px;
}

.settings-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid rgb(39 36 30 / 18%);
  color: inherit;
  background: #fff6dc;
  text-align: left;
  cursor: pointer;
}

.settings-option strong {
  font-size: 13px;
  font-weight: 800;
}

.settings-option small {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
  opacity: 0.8;
}

.settings-option:hover,
.settings-option:focus-visible {
  background: #fff2cf;
  border-color: #a32718;
}

.settings-option[aria-pressed='true'] {
  background: #a32718;
  border-color: #a32718;
  color: #fff2cf;
}

.settings-option[aria-pressed='true'] small {
  opacity: 0.92;
}

.settings-scope-note {
  margin: 2px 2px 0;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
  opacity: 0.72;
}

.settings-inline {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  background: #fff2cf;
  border: 1px solid #27241e;
  color: #27241e;
}

.settings-inline-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 800;
}

.settings-inline-head strong {
  margin-left: auto;
  color: #a32718;
}

.settings-segment {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.segment-btn {
  padding: 6px 4px;
  border: 1px solid #27241e;
  background: #f4e3ba;
  color: #27241e;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.segment-btn.active {
  background: #a32718;
  border-color: #a32718;
  color: #fff2cf;
}

@media (max-width: 640px) {
  .settings-toggle {
    padding: 5px 8px;
    font-size: 11px;
  }
}
</style>
