<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    open: boolean
    hasCamera?: boolean
  }>(),
  { hasCamera: false },
)
const emit = defineEmits<{ resume: []; exit: [] }>()
const { t } = useI18n()
const heading = ref<HTMLElement>()

watchPostEffect(() => {
  if (props.open) heading.value?.focus()
})
</script>

<template>
  <div v-if="open" class="pause-backdrop" :class="{ 'with-camera': hasCamera }">
    <div
      id="battle-settings"
      class="pause-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="battle-paused"
    >
      <h2 id="battle-paused" ref="heading" tabindex="-1">{{ t('message.ultramanView.paused') }}</h2>
      <div class="pause-actions">
        <button type="button" class="resume" @click="emit('resume')">{{ t('message.ultramanView.resume') }}</button>
        <slot />
        <button type="button" class="exit" @click="emit('exit')">{{ t('message.ultramanView.stop') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pause-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right))
    max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  background: rgb(9 10 14 / 52%);
  pointer-events: auto;
}

.pause-panel {
  width: min(340px, 88vw);
  max-height: calc(100dvh - 28px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px;
  color: #27241e;
  background: #f4e3ba;
  border: 2px solid #27241e;
  box-shadow: 5px 6px #201b15;
}

/* 体感模式暂停时与摄像头取景框分侧排布，避免互相遮挡，便于实时调整镜头角度 */
@media (orientation: landscape) {
  .pause-backdrop.with-camera {
    justify-content: flex-start;
    padding-left: max(4vw, 22px);
  }

  .pause-backdrop.with-camera .pause-panel {
    width: min(340px, 44vw);
  }
}

@media (orientation: portrait) {
  .pause-backdrop.with-camera {
    align-items: flex-end;
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }

  .pause-backdrop.with-camera .pause-panel {
    width: min(360px, 90vw);
    max-height: 52dvh;
    padding: 14px;
  }
}

@media (max-height: 460px) and (orientation: landscape) {
  .pause-panel {
    padding: 10px 12px;
  }

  h2 {
    margin-bottom: 8px;
    padding-bottom: 6px;
    font-size: 18px;
  }

  .pause-actions {
    gap: 6px;
  }

  button {
    min-height: 36px;
  }
}

h2 {
  margin: 0 0 12px;
  padding-bottom: 10px;
  border-bottom: 3px double currentColor;
  text-align: center;
  font: 900 22px/1.2 var(--display, serif);
  outline: none;
}

.pause-actions {
  display: grid;
  gap: 8px;
}

button {
  min-height: 42px;
  border: 1px solid #27241e;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
}

.resume {
  background: #a32718;
  color: #fff2cf;
}

.exit {
  color: #772014;
  background: transparent;
}

button:hover,
button:focus-visible {
  background: #27241e;
  color: #fff2cf;
}
</style>
