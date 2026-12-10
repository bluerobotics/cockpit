<template>
  <div
    class="h-12 p-1 min-w-[8.5rem] text-white transition-all relative scroll-container"
    :class="{
      'border-[1px] border-dashed border-[#FFFFFF55]': widgetStore.miniWidgetManagerVars(miniWidget.hash)
        .configMenuOpen,
    }"
    :style="{ width: miniWidget.options.widgetWidth + 'px' }"
  >
    <VgiIcon
      class="h-full left-[0.5rem] bottom-[5%] absolute text-[2.25rem]"
      :icon-name="miniWidget.options.iconName"
    />
    <div ref="valueArea" class="absolute left-[3rem] right-0 h-full select-none font-semibold scroll-container">
      <div
        class="w-full"
        :class="{ 'scroll-text': valueIsOverflowing }"
        :style="{ '--value-scroll-distance': `-${valueOverflow}px` }"
      >
        <span ref="valueText" class="inline-block">
          <span class="font-mono text-xl leading-6">{{ parsedState }}</span>
          <span class="text-xl leading-6"> {{ String.fromCharCode(0x20) }} {{ shownUnit }} </span>
        </span>
      </div>
      <span class="w-full text-sm absolute bottom-[0.5rem] whitespace-nowrap text-ellipsis overflow-x-hidden">
        {{ miniWidget.options.displayName }}
      </span>
    </div>
  </div>
  <v-dialog
    v-model="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen"
    max-width="620px"
    @after-leave="closeVgiDialog"
  >
    <v-card class="rounded-lg" :style="interfaceStore.globalGlassMenuStyles">
      <v-card-title class="relative py-4 text-center text-h6 font-weight-bold">
        {{ t`Very Generic Indicator` }}
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          class="text-[16px] absolute top-3 right-3"
          @click="closeVgiDialog"
        />
      </v-card-title>
      <v-tabs v-model="currentTab" color="white" fixed-tabs class="px-6 -mt-[10px]">
        <v-tab value="presets" class="text-white">{{ t`Presets` }}</v-tab>
        <v-tab value="custom" class="text-white">{{ t`Custom` }}</v-tab>
      </v-tabs>
      <v-card-text class="px-8 py-5 max-h-[65vh] overflow-y-auto">
        <v-window v-model="currentTab">
          <v-window-item value="custom">
            <div class="flex flex-col gap-5 mt-[6px]">
              <div class="flex gap-4">
                <v-text-field
                  v-model="miniWidget.options.displayName"
                  :label="t`Display name`"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="w-3/4"
                />
                <v-text-field
                  v-model="miniWidget.options.widgetWidth"
                  :label="t`Display width`"
                  type="number"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="w-[100px]"
                />
              </div>

              <DataLakeExpressionInput
                v-if="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen"
                v-model="miniWidget.options.variableName"
                :label="t`Variable`"
                ignores-unit-suffix
              >
                <template #hint>
                  <p class="text-sm mb-2">
                    {{ t`Show a single variable's value, or a text template combining as many of them as you want.` }}
                  </p>
                  <p class="text-sm">
                    {{ t`Click the field to pick a data-lake variable, and wrap variables in` }} &#123;&#123;
                    &#125;&#125; {{ t`to write a template — e.g.` }} Lat &#123;&#123;
                    /mavlink/1/1/GLOBAL_POSITION_INT/lat &#125;&#125;.
                  </p>
                </template>
              </DataLakeExpressionInput>

              <v-checkbox
                v-model="miniWidget.options.useStringVariable"
                :disabled="valueIsTemplate"
                :label="t`Use string variable (don't parse as number)`"
                density="compact"
                hide-details
                class="-my-2"
              />

              <v-checkbox
                v-model="miniWidget.options.useVariableUnit"
                :disabled="miniWidget.options.useStringVariable || valueIsTemplate"
                :label="t`Use the variable's own unit`"
                density="compact"
                hide-details
                class="-my-2"
                @update:model-value="onUseVariableUnitChange"
              />

              <div class="flex gap-4">
                <v-text-field
                  v-model="miniWidget.options.variableUnit"
                  :disabled="usesVariableUnit"
                  :label="t`Unit`"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="flex-1"
                />
                <v-text-field
                  v-model="miniWidget.options.variableMultiplier"
                  :disabled="usesVariableUnit || miniWidget.options.useStringVariable || valueIsTemplate"
                  :label="t`Multiplier`"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="flex-1"
                />
                <v-text-field
                  v-model="miniWidget.options.decimalPlaces"
                  :disabled="miniWidget.options.useStringVariable || valueIsTemplate"
                  :label="t`Decimal places`"
                  type="number"
                  min="0"
                  max="5"
                  :placeholder="t`Auto-formatting`"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="flex-1"
                />
              </div>
              <v-divider class="mt-2 mb-1 opacity-10" />
              <div>
                <div class="flex items-center gap-3">
                  <div
                    class="flex items-center justify-center w-[50px] h-[50px] text-[34px] text-slate-300 transition-all rounded-md cursor-pointer shrink-0 bg-[#FFFFFF12] hover:bg-slate-400 elevation-1"
                    @click="showIconChooseModal = !showIconChooseModal"
                  >
                    <VgiIcon :icon-name="miniWidget.options.iconName" />
                  </div>
                  <v-text-field
                    :model-value="iconDisplayName"
                    :label="t`Icon`"
                    :placeholder="t`Click to choose...`"
                    variant="outlined"
                    density="compact"
                    hide-details
                    readonly
                    class="flex-1 cursor-pointer"
                    @click="showIconChooseModal = !showIconChooseModal"
                  />
                  <v-btn-toggle
                    v-model="iconCategory"
                    mandatory
                    divided
                    density="compact"
                    class="shrink-0 vgi-category-toggle elevation-1"
                    @update:model-value="onIconCategoryChange"
                  >
                    <v-btn value="stock" size="small" class="text-white">{{ t`Basic icons` }}</v-btn>
                    <v-btn value="custom" size="small" class="text-white">{{ t`Custom icons` }}</v-btn>
                  </v-btn-toggle>
                </div>
                <Transition>
                  <div v-if="showIconChooseModal" class="flex flex-col items-center w-full mt-4">
                    <template v-if="iconCategory === 'stock'">
                      <v-text-field
                        v-model="iconSearchString"
                        :loading="isSearchingIcons"
                        :placeholder="t`Search icons...`"
                        variant="outlined"
                        density="compact"
                        hide-details
                        class="w-full"
                      />
                      <RecycleScroller
                        v-if="iconSearchString.trim() === ''"
                        ref="iconGridRef"
                        v-slot="{ item }"
                        class="w-full h-40 mt-3"
                        :style="{ fontSize: iconGridFontSize }"
                        :items="iconsNames"
                        :item-size="iconGridRowHeight"
                        :item-secondary-size="iconGridSecondarySize"
                        :grid-items="iconGridColumns"
                      >
                        <span
                          :class="[
                            `block w-full h-full text-center text-white cursor-pointer mdi icon-symbol leading-[${iconGridRowHeight}px]`,
                            item,
                          ]"
                          @click="chooseIcon(item)"
                        />
                      </RecycleScroller>
                      <div
                        v-else
                        class="grid w-full h-40 mt-3 overflow-x-hidden overflow-y-scroll"
                        :class="{ 'opacity-50 pointer-events-none': isSearchingIcons }"
                        :style="{
                          gridTemplateColumns: `repeat(${iconGridColumns}, minmax(0, 1fr))`,
                          gridAutoRows: `${iconGridRowHeight}px`,
                          fontSize: iconGridFontSize,
                        }"
                      >
                        <span
                          v-for="icon in iconsToShow"
                          :key="icon"
                          :class="[
                            `block text-center text-white cursor-pointer mdi icon-symbol leading-[${iconGridRowHeight}px]`,
                            icon,
                          ]"
                          @click="chooseIcon(icon)"
                        />
                      </div>
                    </template>

                    <template v-else>
                      <div class="flex items-center justify-between w-full">
                        <span class="text-xs text-slate-100/50">{{ t`Your uploaded icons` }}</span>
                        <v-btn
                          variant="elevated"
                          size="small"
                          prepend-icon="mdi-upload"
                          class="self-center bg-[#FFFFFF12]"
                          @click="iconUploadInput?.click()"
                        >
                          {{ t`Upload SVG` }}
                        </v-btn>
                        <input
                          ref="iconUploadInput"
                          type="file"
                          accept=".svg,image/svg+xml"
                          class="hidden"
                          @change="onCustomIconFileSelected"
                        />
                      </div>
                      <span v-if="customIconError" class="w-full mt-1 text-xs text-red-400">{{ customIconError }}</span>
                      <div v-if="customIconsList.length > 0" class="grid w-full grid-cols-7 gap-1 mt-3">
                        <div
                          v-for="icon in customIconsList"
                          :key="icon.id"
                          class="relative flex items-center justify-center w-full h-10 text-2xl text-white rounded-md cursor-pointer group"
                          :title="icon.name"
                          @click="chooseIcon(customIconRefFromId(icon.id))"
                        >
                          <VgiIcon :icon-name="customIconRefFromId(icon.id)" />
                          <span
                            class="absolute top-[-10px] right-[10px] hidden text-[13px] text-white mdi mdi-close-circle group-hover:block"
                            @click.stop="confirmRemoveCustomIcon(icon)"
                          />
                        </div>
                      </div>
                      <div v-else class="w-full py-6 text-sm text-center text-slate-100/40">
                        {{ t`No custom icons uploaded yet. Use "Upload SVG" to add one.` }}
                      </div>
                    </template>
                  </div>
                </Transition>
              </div>
            </div>
          </v-window-item>

          <v-window-item value="presets">
            <div class="grid items-center grid-cols-3">
              <div
                v-for="(template, i) in veryGenericIndicatorPresets"
                :key="i"
                class="flex items-center px-2 m-2 text-white transition-all rounded-md cursor-pointer hover:bg-slate-100/20"
                @click="setIndicatorFromTemplate(template)"
              >
                <VgiIcon class="relative w-[2rem] icon-symbol text-[34px] mx-2" :icon-name="template.iconName" />
                <div class="flex flex-col items-start justify-center min-w-[4rem] max-w-[6rem] select-none">
                  <span class="text-xl font-semibold leading-6 w-fit">
                    {{ round(Math.random() * Number(template.variableMultiplier)).toFixed(0) }}
                    {{ template.variableUnit }}
                  </span>
                  <span class="w-full text-sm font-semibold leading-4">
                    {{ template.displayName }}
                  </span>
                </div>
              </div>
            </div>
          </v-window-item>
        </v-window>
      </v-card-text>
      <v-divider class="mx-10" />
      <v-card-actions>
        <div class="flex items-center justify-end w-full pa-2">
          <v-btn color="white" @click="closeVgiDialog">{{ t`Done` }}</v-btn>
        </div>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { useElementSize, watchThrottled } from '@vueuse/core'
import { t } from 'ttag'
import { computed, onBeforeMount, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'

import DataLakeExpressionInput from '@/components/DataLakeExpressionInput.vue'
import VgiIcon from '@/components/mini-widgets/VgiIcon.vue'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { useCustomIcons } from '@/composables/useCustomIcons'
import { useDataLakeVariable } from '@/composables/useDataLakeVariable'
import { useResolvedDataLakeTemplate } from '@/composables/useResolvedDataLakeTemplate'
import { type CustomIcon, customIconRefFromId, idFromCustomIconRef, isCustomIconRef } from '@/libs/custom-icons'
import { isIndicatorAsShipped } from '@/libs/generic-indicator'
import { findIcons } from '@/libs/icon-prediction'
import { CurrentlyLoggedVariables, datalogger } from '@/libs/sensors-logging'
import { round } from '@/libs/utils'
import { getSoleDataLakeVariableIdInString, replaceDataLakeInputsInString } from '@/libs/utils-data-lake'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import { type VeryGenericIndicatorPreset, veryGenericIndicatorPresets } from '@/types/genericIndicator'
import type { MiniWidget } from '@/types/widgets'

const { showDialog, closeDialog } = useInteractionDialog()
const interfaceStore = useAppInterfaceStore()

const props = defineProps<{
  /**
   * Configuration of the widget
   */
  miniWidget: MiniWidget
}>()
const miniWidget = toRefs(props).miniWidget

onBeforeMount(() => {
  if (Object.keys(miniWidget.value.options).length === 0) {
    Object.assign(miniWidget.value.options, {
      displayName: '',
      variableName: '',
      iconName: 'mdi-help-box',
      variableUnit: '%',
      variableMultiplier: 1,
      decimalPlaces: null,
      widgetWidth: 136,
      useStringVariable: false,
      useVariableUnit: true,
    })
  }

  // An indicator set up before the variable carried a unit keeps showing the unit and the multiplier
  // its user typed, which is what they are reading today. One left as Cockpit shipped it was never
  // the user's choice, so it follows the units they picked.
  miniWidget.value.options.useVariableUnit ??= isIndicatorAsShipped(miniWidget.value)

  iconsNames = []
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSStyleRule) {
          const match = rule.selectorText.match(/^\.(mdi-[a-z0-9-]+)::before$/)
          if (match) iconsNames.push(match[1])
        }
      }
    } catch {
      // Skip CORS-restricted stylesheets
    }
  }
})

const widgetStore = useWidgetManagerStore()

// The variable the indicator reads directly. Anything else mixes variables with text, and is shown
// as a template instead, with the multiplier and the decimal places no longer applicable to it.
const singleVariableId = computed(() => getSoleDataLakeVariableIdInString(miniWidget.value.options.variableName ?? ''))

const valueIsTemplate = computed(() => singleVariableId.value === null && !!miniWidget.value.options.variableName)

// Keyed on the variable name so that every writer of it — the config dialog, a preset, or a BlueOS
// profile sync, which patches the widget in place rather than remounting it — resubscribes. A
// template subscribes to nothing here, as `useResolvedDataLakeTemplate` follows its own references.
const {
  value: currentState,
  displayValue,
  displayUnit,
} = useDataLakeVariable(() => singleVariableId.value ?? undefined)

const resolvedTemplate = useResolvedDataLakeTemplate(() =>
  valueIsTemplate.value ? miniWidget.value.options.variableName : undefined
)

// The variable states its unit, and the conversion to the unit the user reads already carries the
// scaling a manual multiplier used to stand in for.
const usesVariableUnit = computed(
  () =>
    miniWidget.value.options.useVariableUnit === true &&
    !valueIsTemplate.value &&
    !miniWidget.value.options.useStringVariable
)

const shownUnit = computed(() => (usesVariableUnit.value ? displayUnit.value : miniWidget.value.options.variableUnit))

const finalValue = computed(() => {
  if (usesVariableUnit.value) return displayValue.value ?? NaN
  return Number(miniWidget.value.options.variableMultiplier) * Number(currentState.value)
})

const parsedState = computed(() => {
  if (valueIsTemplate.value) {
    // A reference the data lake has no value for is left as-is by the resolver, and an internal
    // variable id is not something the pilot should be reading on the indicator.
    return replaceDataLakeInputsInString(resolvedTemplate.value ?? '--', () => '--')
  }

  if (currentState.value === undefined) {
    return '--'
  }

  // If using string variable, return the raw value as string without parsing
  if (miniWidget.value.options.useStringVariable) {
    return String(currentState.value)
  }

  const value = finalValue.value

  const decimalPlaces = miniWidget.value.options.decimalPlaces
  if (decimalPlaces !== null && !isNaN(decimalPlaces)) {
    return value.toFixed(decimalPlaces)
  }

  if (value < 0 && value > -10) return value.toFixed(1)
  if (value <= -10 && value > -100) return value.toFixed(1)
  if (value <= -100 && value > -1000) return value.toFixed(0)
  if (value <= -1000 && value > -10000) return `${(value / 1000).toFixed(1)}k`
  if (value <= -10000) return `${(value / 1000).toFixed(0)}k`

  if (value < 1) return value.toFixed(3)
  if (value >= 1 && value < 100) return value.toFixed(2)
  if (value >= 100 && value < 1000) return value.toFixed(1)
  if (value >= 1000 && value < 10000) return value.toFixed(0)
  if (value >= 10000 && value < 100000) return `${(value / 1000).toFixed(1)}k`
  if (value >= 100000) return `${(value / 1000).toFixed(0)}k`

  return value.toFixed(0)
})

const valueArea = ref<HTMLElement | null>(null)
const { width: valueAreaWidth } = useElementSize(valueArea)
const valueText = ref<HTMLElement | null>(null)
const { width: valueTextWidth } = useElementSize(valueText)

// How much of the value does not fit the space the icon leaves it, so a template — whose
// `finalValue` is NaN, making every numeric comparison false — also gets the marquee when clipped.
const valueOverflow = computed(() => Math.max(0, Math.round(valueTextWidth.value - valueAreaWidth.value)))
const valueIsOverflowing = computed(() => valueOverflow.value > 0)

const loggedMiniWidgets = ref(Array.from(CurrentlyLoggedVariables.getAllVariables()))

// The display name is editable while the widget is mounted, so the log entry has to be released
// under the name it was retained with, not under whatever the name happens to be at unmount.
const retainedLogName = ref(props.miniWidget.options.displayName ?? '')

// addVariable is skipped when there is no display name; remember whether it ran so unmount releases the same name.
const registeredLogName = ref<string | null>(null)

const updateLoggedMiniWidgets = (): void => {
  loggedMiniWidgets.value = Array.from(CurrentlyLoggedVariables.getAllVariables())
}

const widgetIsConfigured = computed(() => {
  return miniWidget.value.options.displayName !== '' && miniWidget.value.options.variableName !== ''
})

// prevent closing the configuration menu if no variable and name are selected
const closeVgiDialog = async (): Promise<void> => {
  const managerVars = widgetStore.miniWidgetManagerVars(miniWidget.value.hash)

  if (widgetIsConfigured.value) {
    if (registeredLogName.value !== null) {
      CurrentlyLoggedVariables.removeVariable(registeredLogName.value)
    }
    CurrentlyLoggedVariables.addVariable(miniWidget.value.options.displayName)
    registeredLogName.value = miniWidget.value.options.displayName
    updateLoggedMiniWidgets()
  }

  managerVars.configMenuOpen = false
}

const updateWidgetName = (): void => {
  miniWidget.value.name = miniWidget.value.options.displayName || miniWidget.value.options.variableName
}

const logData = computed(() => ({
  displayName: props.miniWidget.options.displayName,
  variableValue: `${parsedState.value} ${props.miniWidget.options.variableUnit}`,
  lastChanged: 0,
  currentView: widgetStore.currentView.name,
}))

const logCurrentState = (): void => {
  if (miniWidget.value.options.variableName) {
    datalogger.registerVeryGenericData(logData.value)
  }
}

watch(
  () => miniWidget.value.options.decimalPlaces,
  (newVal) => {
    if (newVal === '' || newVal === null || newVal === undefined) {
      miniWidget.value.options.decimalPlaces = null
    } else {
      const num = Number(newVal)
      if (!isNaN(num) && num >= 0 && Number.isInteger(num)) {
        miniWidget.value.options.decimalPlaces = num
      } else {
        miniWidget.value.options.decimalPlaces = null
      }
    }
  }
)

watch(
  parsedState,
  () => {
    if (widgetStore.miniWidgetManagerVars(miniWidget.value.hash).configMenuOpen === false) {
      logCurrentState()
    }
  },
  { immediate: true }
)

watch(
  miniWidget,
  () => {
    updateWidgetName()
  },
  { deep: true }
)

watch(
  () => miniWidget.value.options.displayName ?? '',
  (newName) => {
    datalogger.releaseVeryGenericData(retainedLogName.value)
    datalogger.retainVeryGenericData(newName)
    retainedLogName.value = newName
  }
)

onMounted(() => {
  // Update old variables naming to new pattern
  // TODO: Remove this before 1.0.0 release
  // Only a lone id can carry the old dotted naming, so anything with a space or a brace in it is
  // free text the user wrote, whose punctuation this would eat and persist.
  const storedValue = miniWidget.value.options.variableName
  if (storedValue && !/[\s{}]/.test(storedValue)) {
    miniWidget.value.options.variableName = storedValue.replaceAll('.', '/')
  }

  updateWidgetName()

  if (miniWidget.value.options.displayName) {
    CurrentlyLoggedVariables.addVariable(miniWidget.value.options.displayName)
    registeredLogName.value = miniWidget.value.options.displayName
  }

  datalogger.retainVeryGenericData(retainedLogName.value)
})

onBeforeUnmount(() => {
  datalogger.releaseVeryGenericData(retainedLogName.value)
  if (registeredLogName.value !== null) {
    CurrentlyLoggedVariables.removeVariable(registeredLogName.value)
  }
})

let iconsNames: string[] = []

// Search for icon using fuzzy-finder
const iconGridColumns = 7
const iconGridRowHeight = 46
const iconGridFontSize = '34px'

const iconGridRef = ref<HTMLElement | null>(null)
const { width: iconGridWidth } = useElementSize(iconGridRef)
const iconGridSecondarySize = computed(() => {
  if (!iconGridWidth.value) return iconGridRowHeight
  return Math.floor(iconGridWidth.value / iconGridColumns)
})

const iconSearchString = ref('')
const iconsToShow = ref<string[]>([])
const isSearchingIcons = ref(false)
watchThrottled(
  iconSearchString,
  async () => {
    const query = iconSearchString.value
    if (query.trim() === '') {
      iconsToShow.value = []
      isSearchingIcons.value = false
      return
    }

    isSearchingIcons.value = true
    const ranked = await findIcons(query, iconsNames, (name) => name)
    if (query !== iconSearchString.value) return
    iconsToShow.value = ranked
    isSearchingIcons.value = false
  },
  { throttle: 1000 }
)

const showIconChooseModal = ref(false)
const iconCategory = ref<'stock' | 'custom'>('stock')

const {
  icons: customIconsList,
  addIconFromFile: addCustomIconFromFile,
  removeIcon: removeCustomIcon,
} = useCustomIcons()
const customIconError = ref('')
const iconUploadInput = ref<HTMLInputElement | null>(null)

// For custom icons the stored value is an opaque `custom:<id>` ref, so show the icon's name instead
const iconDisplayName = computed(() => {
  const iconName = miniWidget.value.options.iconName
  if (!isCustomIconRef(iconName)) return iconName
  const id = idFromCustomIconRef(iconName)
  return customIconsList.value.find((icon) => icon.id === id)?.name ?? iconName
})

const onUseVariableUnitChange = (useVariableUnit: boolean | null): void => {
  logUserAction(`Set the indicator to use the variable's own unit: ${useVariableUnit}`)
}

const onIconCategoryChange = (category: 'stock' | 'custom'): void => {
  logUserAction(`Switched to '${category}' indicator icon category`)
  showIconChooseModal.value = true
}

const onCustomIconFileSelected = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  const { id, error } = await addCustomIconFromFile(file)
  customIconError.value = error ?? ''
  if (id) chooseIcon(customIconRefFromId(id))
}

const confirmRemoveCustomIcon = (icon: CustomIcon): void => {
  logUserAction(`Opened delete confirmation for custom icon '${icon.name}'`)
  showDialog({
    title: t`Delete custom icon`,
    message: t`Delete the custom icon "${icon.name}"? Indicators using it will show a placeholder instead.`,
    variant: 'warning',
    actions: [
      { text: t`Cancel`, action: () => closeDialog() },
      {
        text: t`Delete`,
        action: () => {
          removeCustomIcon(icon.id)
          closeDialog()
        },
      },
    ],
  })
}

const chooseIcon = (iconName: string): void => {
  logUserAction(`Selected indicator icon '${iconName}'`)
  miniWidget.value.options.iconName = iconName
  iconSearchString.value = ''
  if (!isCustomIconRef(iconName)) showIconChooseModal.value = false
}

const currentTab = ref(widgetIsConfigured.value ? 'custom' : 'presets')

const setIndicatorFromTemplate = (template: VeryGenericIndicatorPreset): void => {
  logUserAction(`Applied indicator preset '${template.displayName}'`)
  miniWidget.value.options.displayName = template.displayName
  miniWidget.value.options.variableName = template.variableName
  miniWidget.value.options.iconName = template.iconName
  miniWidget.value.options.variableUnit = template.variableUnit
  miniWidget.value.options.variableMultiplier = template.variableMultiplier
  miniWidget.value.options.decimalPlaces = template.decimalPlaces ?? null
  miniWidget.value.options.useVariableUnit = template.useVariableUnit ?? false
  if (template.minWidgetWidth) {
    miniWidget.value.options.widgetWidth = Math.max(
      Number(miniWidget.value.options.widgetWidth) || 0,
      template.minWidgetWidth
    )
  }
  // Every preset is numeric, and this flag would bypass both the multiplier and the decimal places.
  miniWidget.value.options.useStringVariable = false
}
</script>

<style scoped>
.vgi-category-toggle {
  background-color: transparent;
  border: 1px solid #ffffff1a;
}
.vgi-category-toggle :deep(.v-btn) {
  background-color: transparent;
}
.vgi-category-toggle :deep(.v-btn.v-btn--active) {
  background-color: #ffffff11;
}
.vgi-category-toggle :deep(.v-btn__overlay) {
  opacity: 0;
}

.scroll-container {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scroll-text {
  animation: 3s linear 1s infinite alternate slidein;
}

@keyframes slidein {
  25%,
  50% {
    transform: translateX(0%);
  }
  90%,
  100% {
    transform: translateX(var(--value-scroll-distance, -50%));
  }
}
</style>
