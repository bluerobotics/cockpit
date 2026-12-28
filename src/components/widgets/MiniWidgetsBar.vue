<template>
  <div class="flex flex-col items-center justify-center w-full h-full p-2 rounded-md bg-slate-600/50">
    <span
      v-if="widgetStore.editingMode"
      class="max-w-full shrink-0 truncate rounded bg-black/50 px-2 text-sm font-semibold text-white select-none"
    >
      {{ widget.options.miniWidgetsContainer.name }}
    </span>
    <MiniWidgetContainer
      :container="widget.options.miniWidgetsContainer"
      :wrap="true"
      :allow-editing="widgetStore.editingMode"
      @choose-mini-widget="widgetStore.widgetManagerVars(widget.hash).allowMoving = false"
      @unchoose-mini-widget="widgetStore.widgetManagerVars(widget.hash).allowMoving = true"
    />
  </div>
  <Dialog v-model:show="manager.configMenuOpen">
    <form class="flex w-72 flex-col gap-4" @submit.prevent="saveName">
      <div class="relative flex items-center justify-center min-h-9">
        <h2 class="px-10 text-center text-lg font-semibold">{{ t`Rename bar` }}</h2>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          class="absolute right-0"
          :aria-label="t`Close`"
          @click="manager.configMenuOpen = false"
        />
      </div>
      <v-text-field
        v-model="draftName"
        :label="t`Name`"
        :aria-invalid="nameTaken"
        :messages="nameTaken ? t`A bar with this name already exists` : ''"
        class="[&_.v-messages]:text-amber-100 [&_.v-messages]:opacity-100"
        hide-details="auto"
        autofocus
      />
      <v-divider />
      <div class="flex justify-end gap-2">
        <v-btn variant="text" @click="manager.configMenuOpen = false">{{ t`Cancel` }}</v-btn>
        <v-btn
          type="submit"
          class="bg-[#FFFFFF33] disabled:!bg-[#FFFFFF22] disabled:!text-white/55"
          :disabled="!canSave"
          >{{ t`Save` }}</v-btn
        >
      </div>
    </form>
  </Dialog>
</template>

<script setup lang="ts">
import { t } from 'ttag'
import { capitalize, computed, onBeforeMount, ref, toRefs, watch } from 'vue'

import { Words } from '@/libs/funny-name/funny-name'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Widget } from '@/types/widgets'

import Dialog from '../Dialog.vue'
import MiniWidgetContainer from '../MiniWidgetContainer.vue'

const props = defineProps<{
  /**
   * Widget reference
   */
  widget: Widget
}>()
const widget = toRefs(props).widget

const widgetStore = useWidgetManagerStore()

const manager = computed(() => widgetStore.widgetManagerVars(widget.value.hash))
const draftName = ref('')

const name = computed(() => draftName.value.trim())
const currentName = computed<string>(() => widget.value.options.miniWidgetsContainer.name)
const nameTaken = computed(
  () =>
    name.value !== currentName.value &&
    widgetStore.miniWidgetContainersInCurrentView.some((bar) => bar.name === name.value)
)
const canSave = computed(
  () =>
    widgetStore.currentView.widgets.includes(widget.value) &&
    name.value !== '' &&
    name.value !== currentName.value &&
    !nameTaken.value
)

watch(
  () => manager.value.configMenuOpen,
  (open) => {
    if (open) draftName.value = currentName.value
  }
)

const saveName = (): void => {
  if (!canSave.value) return
  logUserAction(`Renamed mini-widget bar '${currentName.value}' to '${name.value}'`)
  widget.value.options.miniWidgetsContainer.name = name.value
  manager.value.configMenuOpen = false
}

onBeforeMount(() => {
  // Set initial widget options if they don't exist
  if (widget.value.options.miniWidgetsContainer === undefined) {
    const animal = capitalize(Words.animalsOcean.random() || 'Plankton')
    widget.value.options.miniWidgetsContainer = {
      name: t`${animal} floating container`,
      widgets: [],
    }
  }
})
</script>
