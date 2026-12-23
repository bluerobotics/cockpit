<template>
  <div class="h-12 p-1 min-w-[8.5rem] text-white transition-all relative scroll-container">
    <span class="h-full left-[0.5rem] bottom-[12%] absolute mdi text-[2.35rem] mdi-wave-arrow-up" />
    <div class="absolute left-[3rem] h-full select-none font-semibold scroll-container w-full">
      <div class="w-full">
        <span class="font-mono text-xl leading-6">{{ parsedState }}</span>
        <span class="text-xl leading-6"> {{ String.fromCharCode(0x20) }} {{ depthUnit }} </span>
      </div>
      <span class="w-full text-sm absolute bottom-[0.5rem] whitespace-nowrap text-ellipsis overflow-x-hidden">
        {{ t`Depth` }}
      </span>
    </div>
  </div>
  <v-dialog v-model="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen" width="auto">
    <v-card
      class="pa-4 text-white w-[min(400px,calc(100dvw-3rem))]"
      style="border-radius: 15px"
      :style="interfaceStore.globalGlassMenuStyles"
    >
      <v-card-title class="text-center">{{ t`Depth Indicator Config` }}</v-card-title>
      <v-card-text class="flex flex-col gap-y-4">
        <div class="absolute top-2 right-2 z-10">
          <v-btn
            icon
            size="30"
            variant="text"
            class="text-white text-[22px]"
            :aria-label="t`Close`"
            @click="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen = false"
          >
            <i class="mdi mdi-close"></i>
          </v-btn>
        </div>
        <DataSourceSelect
          :config="altitudeSourceConfig"
          :presets="altitudeSourceOptions"
          :label="t`Altitude source`"
          :custom-hint="t`Any numeric data lake variable, read in meters when it has no unit`"
        />
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeMount, toRefs } from 'vue'

import DataSourceSelect from '@/components/DataSourceSelect.vue'
import { useDataLakeVariable } from '@/composables/useDataLakeVariable'
import { useDataSourceConfig } from '@/composables/useDataSourceConfig'
import { altitudeDataSource, altitudeSourceOptions, defaultDepthAltitudeVariableId } from '@/libs/data-sources/altitude'
import { mergeDataSourceOptions } from '@/libs/data-sources/source-options'
import { datalogger, DatalogVariable } from '@/libs/sensors-logging'
import { convertValue, convertValueTo, readingLengthsAs, unitAbbreviation } from '@/libs/units'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { MiniWidget } from '@/types/widgets'

const props = defineProps<{
  /**
   * Configuration of the widget
   */
  miniWidget: MiniWidget
}>()
const miniWidget = toRefs(props).miniWidget

const widgetStore = useWidgetManagerStore()
const interfaceStore = useAppInterfaceStore()
datalogger.registerUsage(DatalogVariable.depth)

const defaultOptions = {
  altitudeVariableId: defaultDepthAltitudeVariableId,
  useCustomAltitudeVariable: false,
}

onBeforeMount(() => {
  miniWidget.value.options = mergeDataSourceOptions(defaultOptions, miniWidget.value.options, [altitudeDataSource])
})

const altitudeSourceConfig = useDataSourceConfig({
  widget: miniWidget,
  isConfigMenuOpen: () => widgetStore.miniWidgetManagerVars(miniWidget.value.hash).configMenuOpen,
  source: altitudeDataSource,
  defaultVariableId: defaultDepthAltitudeVariableId,
  sourceName: 'altitude',
})
const resolvedAltitudeVariableId = altitudeSourceConfig.resolvedVariableId

const { value: rawAltitude, unit: rawAltitudeUnit } = useDataLakeVariable(resolvedAltitudeVariableId)

const currentDepth = computed<number | undefined>(() => {
  if (typeof rawAltitude.value !== 'number') return undefined
  const depthInMeters = -convertValueTo(rawAltitude.value, rawAltitudeUnit.value, 'm')
  if (depthInMeters < 0.01) return 0
  return convertValue(depthInMeters, 'm', readingLengthsAs(interfaceStore.displayUnitPreferences, 'depth')).value
})

const depthUnit = computed(() => unitAbbreviation[interfaceStore.displayUnitPreferences.depth])

const parsedState = computed(() => {
  const fDepth = currentDepth.value
  if (fDepth === undefined) return '--'
  const precision = fDepth < 10 ? 2 : fDepth >= 10 && fDepth < 1000 ? 1 : 0
  return fDepth.toFixed(precision)
})
</script>
