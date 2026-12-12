<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ resume: []; exit: [] }>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()

watchPostEffect(() => {
  if (props.open) dialog.value?.showModal()
  else dialog.value?.close()
})
</script>

<template>
  <dialog id="battle-settings" ref="dialog" aria-labelledby="battle-paused"
    @cancel.prevent="emit('resume')">
    <h2 id="battle-paused" tabindex="-1" autofocus>{{ t('message.ultramanView.paused') }}</h2>
    <div class="pause-actions">
      <button type="button" class="resume" @click="emit('resume')">{{ t('message.ultramanView.resume') }}</button>
      <slot />
      <button type="button" class="exit" @click="emit('exit')">{{ t('message.ultramanView.stop') }}</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  pointer-events: auto;
  margin: auto;
  width: min(340px, 88vw);
  max-height: 90dvh;
  padding: 16px;
  color: #27241e;
  background: #f4e3ba;
  border: 2px solid #27241e;
  box-shadow: 5px 6px #201b15;
}
dialog::backdrop { background: rgb(9 10 14 / 68%); }
h2 {
  margin: 0 0 12px;
  padding-bottom: 10px;
  border-bottom: 3px double currentColor;
  text-align: center;
  font: 900 22px/1.2 var(--display, serif);
  outline: none;
}
.pause-actions { display: grid; gap: 8px; }
button {
  min-height: 42px;
  border: 1px solid #27241e;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
}
.resume { background: #a32718; color: #fff2cf; }
.exit { color: #772014; background: transparent; }
button:hover, button:focus-visible { background: #27241e; color: #fff2cf; }
</style>
