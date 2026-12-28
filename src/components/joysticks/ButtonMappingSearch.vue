<template>
  <v-menu
    ref="menu"
    :model-value="isOpen"
    theme="dark"
    location="bottom"
    :offset="8"
    :close-on-content-click="false"
    @update:model-value="onSearchToggle"
    @after-enter="searchField?.focus()"
  >
    <template #activator="{ props: activatorProps }">
      <v-btn
        v-bind="activatorProps"
        :aria-label="searchLabel"
        icon
        variant="text"
        size="small"
        class="mr-2"
        @keydown.esc="closeSearch"
      >
        <v-icon icon="mdi-magnify" />
        <v-tooltip v-if="!isOpen" activator="parent" location="top" :text="searchLabel" />
      </v-btn>
    </template>
    <div
      role="search"
      :aria-label="searchLabel"
      class="flex flex-col w-[min(380px,90vw)] max-h-[60vh] rounded-lg p-3"
      :style="interfaceStore.globalGlassMenuStyles"
      @keydown.esc="closeSearch"
    >
      <v-text-field
        ref="searchField"
        v-model="query"
        :label="t`Search actions or labels`"
        prepend-inner-icon="mdi-magnify"
        density="compact"
        variant="outlined"
        hide-details
        clearable
        class="flex-none"
        @click:clear="onClear"
        @keydown.enter.stop
      />
      <ul v-if="matches.length" class="mt-2 overflow-y-auto text-sm" tabindex="0">
        <li
          v-for="{ button, modifier, name, label } in matches"
          :key="`${modifier}-${button}`"
          class="flex items-center gap-3 py-2 px-1 border-b border-white/10 last:border-0"
        >
          <span class="flex-1 min-w-0 break-words">
            {{ name }}
            <span v-if="label && label !== name" class="block text-xs opacity-80">{{ label }}</span>
          </span>
          <span class="font-medium">{{ t`Button ${button}` }}</span>
          <span class="rounded bg-[#FFFFFF22] py-1 text-center text-xs w-16">{{
            modifierKeyActions[modifier].name
          }}</span>
        </li>
      </ul>
      <p v-else role="status" class="pt-3 text-center text-sm">
        {{ query?.trim() ? t`No matching buttons` : t`No buttons assigned` }}
      </p>
    </div>
  </v-menu>
</template>

<script setup lang="ts">
import { t } from 'ttag'
import { computed, ref } from 'vue'

import { findButtonMappings } from '@/libs/joystick/button-mappings'
import { modifierKeyActions } from '@/libs/joystick/protocols/other'
import { useAppInterfaceStore } from '@/stores/appInterface'
import type { JoystickProtocolActionsMapping } from '@/types/joystick'

const props = defineProps<{
  /**
   * Button assignments for all layers of the selected profile
   */
  mappings: JoystickProtocolActionsMapping['buttonsCorrespondencies']
}>()

const interfaceStore = useAppInterfaceStore()
const searchLabel = t`Search button mappings`
const menu = ref<{
  /** Search button that receives focus when Escape closes the menu */
  activatorEl?: HTMLElement
}>()
const searchField = ref<{
  /** Focus the input once the menu finishes opening */
  focus: () => void
}>()
const isOpen = ref(false)
const query = ref<string | null>('')
const matches = computed(() => findButtonMappings(props.mappings, query.value ?? ''))

const onSearchToggle = (open: boolean): void => {
  isOpen.value = open
  logUserAction(open ? 'Opened joystick button search' : 'Closed joystick button search')
  if (!open) query.value = ''
}

const onClear = (): void => {
  logUserAction('Cleared joystick button search')
}

// Keep Escape local to the search so it does not also dismiss the settings page.
const closeSearch = (event: KeyboardEvent): void => {
  if (!isOpen.value) return
  event.stopPropagation()
  onSearchToggle(false)
  menu.value?.activatorEl?.focus()
}
</script>
