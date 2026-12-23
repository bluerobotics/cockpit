<template>
  <div class="w-full h-full">
    <!-- Some browsers only do autoplay if video is muted -->
    <video
      ref="videoPlayer"
      :key="widget.options.source"
      :autoplay="widget.options.autoplay"
      :controls="widget.options.controls"
      :loop="widget.options.loop"
      :muted="widget.options.muted"
    >
      <source :src="widget.options.source" />
    </video>
    <v-dialog
      v-model="widgetStore.widgetManagerVars(widget.hash).configMenuOpen"
      min-width="min(400px, calc(100% - 48px))"
      max-width="35%"
    >
      <v-card class="pa-2" :style="interfaceStore.globalGlassMenuStyles">
        <v-card-title class="text-center">{{ t`Video Source` }}</v-card-title>
        <v-card-text>
          <a>{{ t`Video Source` }}</a>
          <v-text-field
            variant="filled"
            :model-value="widget.options.source"
            outlined
            @change="widget.options.source = $event.srcElement.value"
            @keydown.enter="widget.options.source = $event.srcElement.value"
          ></v-text-field>
          <div>
            <span class="text-xs font-semibold leading-3 text-slate-600">{{ t`Fit style` }}</span>
            <Dropdown
              v-model="widget.options.fitStyle"
              :options="['cover', 'fill', 'contain']"
              variant="outlined"
              class="max-w-[144px]"
            />
            <v-checkbox v-model="widget.options.autoplay" :label="t`Autoplay`" hide-details />
            <v-checkbox v-model="widget.options.controls" :label="t`Controls`" hide-details />
            <v-checkbox v-model="widget.options.loop" :label="t`Loop`" hide-details />
            <v-checkbox v-model="widget.options.muted" :label="t`Muted`" hide-details />
          </div>
        </v-card-text>
        <v-card-actions class="flex justify-end">
          <v-btn color="white" @click="widgetStore.widgetManagerVars(widget.hash).configMenuOpen = false">
            {{ t`Close` }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, toRefs, watch } from 'vue'

import Dropdown from '@/components/Dropdown.vue'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Widget } from '@/types/widgets'

const interfaceStore = useAppInterfaceStore()

const widgetStore = useWidgetManagerStore()

const props = defineProps<{
  /**
   * Widget reference
   */
  widget: Widget
}>()
const widget = toRefs(props).widget

// Merged before the watcher starts, so filling in the defaults does not restart a player that is not mounted yet.
const defaultOptions = { source: '', fitStyle: 'cover', autoplay: true, controls: true, loop: true, muted: true }
Object.assign(widget.value.options, { ...defaultOptions, ...widget.value.options })

const videoPlayer = ref()
watch(widget.value.options, () => {
  videoPlayer.value.pause()
  videoPlayer.value.play()
})
</script>
<style scoped>
video {
  object-fit: v-bind('widget.options.fitStyle');
  width: 100%;
  height: 100%;
}
</style>
