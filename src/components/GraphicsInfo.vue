<template>
  <div class="flex flex-col gap-3 w-full text-white text-sm">
    <div class="flex justify-end">
      <v-btn
        size="small"
        variant="flat"
        class="bg-[#FFFFFF22] text-white"
        prepend-icon="mdi-content-copy"
        :disabled="isLoading"
        @click="copySummary"
      >
        {{ t`Copy summary` }}
      </v-btn>
    </div>

    <v-alert v-if="parsedRenderer?.isSoftware" type="warning" variant="tonal" density="compact">
      {{
        t`Graphics are being rendered on the CPU (${parsedRenderer.softwareReason}) instead of the GPU, so video, maps and widgets may be slow. Check that the graphics drivers are installed and that hardware acceleration is enabled.`
      }}
    </v-alert>

    <div class="bg-[#FFFFFF11] rounded-lg p-3">
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <span class="font-semibold">{{ t`Renderer` }}</span>
        <template v-if="parsedRenderer">
          <v-chip size="small" label variant="tonal">{{ backendLabel }}</v-chip>
          <v-chip v-if="parsedRenderer.isAngle" size="small" label variant="tonal">ANGLE</v-chip>
          <v-chip v-if="parsedRenderer.isSoftware" size="small" label variant="tonal" color="warning">
            {{ t`Software rendering` }}
          </v-chip>
        </template>
      </div>
      <div v-if="webgl" class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <template v-for="row in rendererRows" :key="row.label">
          <span class="text-gray-400">{{ row.label }}</span>
          <span class="break-all">{{ row.value }}</span>
        </template>
      </div>
      <p v-else class="text-gray-400">{{ t`WebGL is not available.` }}</p>
    </div>

    <div class="bg-[#FFFFFF11] rounded-lg p-3">
      <p class="font-semibold mb-2">WebGPU</p>
      <div v-if="webgpu" class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <template v-for="row in webgpuRows" :key="row.label">
          <span class="text-gray-400">{{ row.label }}</span>
          <span class="break-all">{{ row.value }}</span>
        </template>
      </div>
      <p v-else class="text-gray-400">{{ t`WebGPU is not available.` }}</p>
    </div>

    <template v-if="isRunningInElectron">
      <div class="bg-[#FFFFFF11] rounded-lg p-3">
        <p class="font-semibold mb-2">{{ t`GPU devices` }}</p>
        <div v-if="gpuDevices.length > 0" class="flex flex-col gap-2">
          <div v-for="(device, index) in gpuDevices" :key="index" class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="break-all">{{ device.name }}</span>
            <v-chip v-if="device.active" size="x-small" label variant="tonal" color="success">{{ t`Active` }}</v-chip>
            <span v-if="device.driver" class="text-gray-400 break-all">{{ t`Driver: ${device.driver}` }}</span>
          </div>
        </div>
        <p v-else class="text-gray-400">{{ t`No GPU devices were reported.` }}</p>
        <p v-if="!hasElectronDriverDetails" class="text-gray-400 mt-2">
          {{
            t`Chromium reports no driver or GL details on this platform, so the WebGL renderer above is the most accurate description of the GPU Cockpit draws with.`
          }}
        </p>
        <div v-if="glRows.length > 0" class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 mt-3">
          <template v-for="row in glRows" :key="row.label">
            <span class="text-gray-400">{{ row.label }}</span>
            <span class="break-all">{{ row.value }}</span>
          </template>
        </div>
      </div>

      <div class="bg-[#FFFFFF11] rounded-lg p-3">
        <p class="font-semibold mb-2">{{ t`Feature status` }}</p>
        <div v-if="featureStatuses.length > 0" class="grid grid-cols-[1fr_max-content_max-content] gap-x-4 gap-y-1">
          <template v-for="feature in featureStatuses" :key="feature.name">
            <span class="break-all">{{ feature.name }}</span>
            <span class="text-gray-400">{{ feature.value }}</span>
            <v-chip size="x-small" label variant="tonal" :color="featureStatusStyles[feature.status].color">
              {{ featureStatusStyles[feature.status].label }}
            </v-chip>
          </template>
        </div>
        <p v-else class="text-gray-400">{{ t`No feature status was reported.` }}</p>
      </div>
    </template>
    <p v-else class="text-gray-400">
      {{ t`GPU devices, drivers and feature status are only available in Cockpit Standalone.` }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { t } from 'ttag'
import { computed, onMounted, ref } from 'vue'

import { useSnackbar } from '@/composables/snackbar'
import { app_version } from '@/libs/cosmos'
import {
  type ElectronGpuReport,
  type GpuFeatureStatusClass,
  type WebGLRendererInfo,
  type WebGPUAdapterInfo,
  buildGraphicsInfoSummary,
  classifyFeatureStatus,
  formatPciId,
  getElectronGlDetails,
  getWebGLRendererInfo,
  getWebGPUAdapterInfo,
  gpuDeviceVendorName,
  parseWebGLRenderer,
  withTimeout,
} from '@/libs/graphics-info'
import { copyToClipboard, isElectron } from '@/libs/utils'

/**
 * A labelled value shown in one of the information cards
 */
interface InfoRow {
  /**
   * Translated name of the value
   */
  label: string
  /**
   * Value as reported by the browser or Electron
   */
  value: string
}

/**
 * How a GPU feature status class is presented
 */
interface FeatureStatusStyle {
  /**
   * Translated chip text
   */
  label: string
  /**
   * Vuetify color of the chip, if any
   */
  color?: string
}

const { openSnackbar } = useSnackbar()
const isRunningInElectron = isElectron()

const webgl = ref<WebGLRendererInfo | null>(null)
const webgpu = ref<WebGPUAdapterInfo | null>(null)
const electronReport = ref<ElectronGpuReport | null>(null)
const isLoading = ref(false)
const electronReportTimeoutMs = 5000

const featureStatusStyles: Record<GpuFeatureStatusClass, FeatureStatusStyle> = {
  hardware: { label: t`Hardware`, color: 'success' },
  software: { label: t`Software`, color: 'warning' },
  disabled: { label: t`Disabled`, color: 'grey' },
  unknown: { label: t`Unknown` },
}

const rowsWithValues = (rows: Array<Omit<InfoRow, 'value'> & Partial<Pick<InfoRow, 'value'>>>): InfoRow[] => {
  return rows.filter((row): row is InfoRow => !!row.value)
}

const parsedRenderer = computed(() => (webgl.value ? parseWebGLRenderer(webgl.value) : null))

const backendLabel = computed(() => {
  const backend = parsedRenderer.value?.backend
  return backend === 'Unknown' ? t`Unknown backend` : backend
})

const rendererRows = computed(() =>
  rowsWithValues([
    { label: t`GPU`, value: parsedRenderer.value?.gpuName },
    { label: t`Vendor`, value: parsedRenderer.value?.gpuVendor },
    { label: t`Renderer string`, value: webgl.value?.unmaskedRenderer || webgl.value?.renderer },
    { label: t`WebGL version`, value: webgl.value?.version },
    { label: t`Shading language`, value: webgl.value?.shadingLanguageVersion },
  ])
)

const webgpuRows = computed(() =>
  rowsWithValues([
    { label: t`Vendor`, value: webgpu.value?.vendor },
    { label: t`Architecture`, value: webgpu.value?.architecture },
    { label: t`Device`, value: webgpu.value?.device },
    { label: t`Description`, value: webgpu.value?.description },
    { label: t`Fallback adapter`, value: webgpu.value?.isFallbackAdapter ? t`Yes` : undefined },
  ])
)

const gpuDevices = computed(() =>
  (electronReport.value?.gpuInfo?.gpuDevice ?? []).map((device) => ({
    name: `${gpuDeviceVendorName(device)} ${device.deviceString || formatPciId(device.deviceId)}`,
    driver: [device.driverVendor, device.driverVersion].filter(Boolean).join(' '),
    active: device.active,
  }))
)

const glDetails = computed(() => getElectronGlDetails(electronReport.value?.gpuInfo ?? null))

// The display type alone says nothing about which GPU or driver renders
const hasElectronDriverDetails = computed(() => {
  const gl = glDetails.value
  const glFields = [gl.glRenderer, gl.glVendor, gl.glVersion, gl.glImplementation, gl.angleBackend]
  return glFields.some(Boolean) || gpuDevices.value.some((device) => device.driver)
})

const glRows = computed(() => {
  const gl = glDetails.value
  return rowsWithValues([
    { label: t`GL renderer`, value: gl.glRenderer },
    { label: t`GL vendor`, value: gl.glVendor },
    { label: t`GL version`, value: gl.glVersion },
    { label: t`GL implementation`, value: gl.glImplementation },
    { label: t`ANGLE backend`, value: gl.angleBackend },
    { label: t`Display type`, value: gl.displayType },
  ])
})

const featureStatuses = computed(() =>
  Object.entries(electronReport.value?.featureStatus ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => ({ name, value, status: classifyFeatureStatus(value) }))
)

const getElectronReport = async (): Promise<ElectronGpuReport | null> => {
  if (!isRunningInElectron || !window.electronAPI?.getGpuInfo) return null
  try {
    return await withTimeout(window.electronAPI.getGpuInfo(), electronReportTimeoutMs, null)
  } catch (error) {
    console.error('Failed to get the GPU info from Electron:', error)
    return null
  }
}

const loadGraphicsInfo = async (): Promise<void> => {
  if (isLoading.value) return
  isLoading.value = true
  try {
    webgl.value = getWebGLRendererInfo()
    await Promise.allSettled([
      getWebGPUAdapterInfo().then((info) => {
        webgpu.value = info
      }),
      getElectronReport().then((report) => {
        electronReport.value = report
      }),
    ])
  } finally {
    isLoading.value = false
  }
}

const copySummary = async (): Promise<void> => {
  logUserAction('Copied the graphics information summary')
  const summary = buildGraphicsInfoSummary({
    cockpitVersion: app_version.version,
    userAgent: navigator.userAgent,
    webgl: webgl.value,
    webgpu: webgpu.value,
    electron: electronReport.value,
  })
  try {
    await copyToClipboard(summary)
    openSnackbar({ message: t`Graphics information copied to the clipboard.`, variant: 'success' })
  } catch {
    openSnackbar({ message: t`Could not copy the graphics information.`, variant: 'error' })
  }
}

onMounted(loadGraphicsInfo)
</script>
