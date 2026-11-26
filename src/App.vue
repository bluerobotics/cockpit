<template>
  <v-app>
    <v-main>
      <GlassToneFilter />
      <div
        v-if="
          !widgetStore.editingMode &&
          !interfaceStore.isMainMenuVisible &&
          interfaceStore.mainMenuStyleTrigger === 'center-left'
        "
      >
        <div
          id="menu-trigger"
          class="menu-trigger border-4 flex items-center justify-center w-[30px] px-0 py-2 cursor-pointer overflow-hidden rounded-r-lg rounded-br-lg -ml-[1px]"
          :class="[interfaceStore.isOnSmallScreen ? 'top-[20%] scale-75 -ml-[3px]' : 'top-[50%]']"
          :style="
            interfaceStore.highlightedComponent === 'menu-trigger'
              ? interfaceStore.globalGlassMenuHighlightStyles
              : interfaceStore.globalGlassMenuStyles
          "
          @click="toggleMainMenu"
        >
          <v-icon class="text-white text-[46px] opacity-80">mdi-menu-right</v-icon>
        </div>
      </div>
      <MainMenu @close-main-menu="closeMainMenu" />

      <teleport to="body">
        <GlassModal
          :is-visible="activeMenuPage !== undefined && interfaceStore.isMainMenuVisible"
          position="menuitem"
          :class="interfaceStore.isVideoLibraryVisible ? 'opacity-0' : 'opacity-100'"
          @close-modal="closeMenuPage"
        >
          <component :is="activeMenuPagePanel"></component>
        </GlassModal>
      </teleport>

      <div ref="routerSection" class="router-view">
        <div class="main-view" :class="{ 'edit-mode': widgetStore.editingMode }">
          <WidgetBar
            v-show="showTopBarNow"
            id="mainTopBar"
            position="top"
            :containers="widgetStore.currentMiniWidgetsProfile.containers"
          >
            <template #prepend>
              <button
                v-if="interfaceStore.mainMenuStyleTrigger === 'burger' && !widgetStore.editingMode"
                class="flex items-center justify-center h-full mr-2 aspect-square top-bar-hamburger"
                @click="toggleMainMenu"
              >
                <span class="text-3xl transition-all mdi mdi-menu text-slate-300 hover:text-slate-50" />
              </button>
            </template>
          </WidgetBar>
          <AltitudeSlider />
          <div class="bottom-container">
            <SlideToConfirm />
          </div>
          <div v-for="view in widgetStore.viewsToShow" :key="view.name">
            <Transition name="fade">
              <WidgetBar
                v-show="view.name === currentSelectedViewName && showBottomBarNow"
                position="bottom"
                :containers="view.miniWidgetContainers"
              />
            </Transition>
          </div>
          <div
            v-if="isFlightVisible || !widgetStore.unmountHiddenViews"
            class="absolute inset-0"
            :class="isFlightVisible ? '' : 'invisible pointer-events-none'"
          >
            <WidgetsView />
          </div>
          <MissionPlanningView v-if="baseRouteName === 'Mission planning'" />
        </div>
        <EditMenu
          :edit-mode="widgetStore.editingMode"
          @update:edit-mode="setEditMode"
          @palette-resize="editPaletteHeight = $event"
        />
      </div>
    </v-main>
  </v-app>
  <div
    class="vehicle-connection-overlay"
    :class="{
      'is-disconnected': vehicleStore.isVehicleConnectionLost,
      'is-reconnected': showReconnectedFeedback,
    }"
    aria-hidden="true"
  />
  <About v-if="isAboutOpen" @update:show-about-dialog="() => goToBaseView()" />
  <DataPrivacyModal />
  <Tutorial v-if="interfaceStore.isTutorialVisible" />
  <VideoLibraryModal v-if="interfaceStore.isVideoLibraryVisible" />
  <VehicleDiscoveryDialog v-model="showDiscoveryDialog" show-auto-search-option />
  <CameraReplacementDialog />
  <OtherControlStationWarningDialog />
  <ExternalFeaturesDiscoveryModal auto-check-on-mount />
  <VehicleDefaultsAutoImportModal />
  <VehicleDefaultsViewsImportModal />
  <VehicleDefaultsJoystickImportModal />
  <StickModeSelector />
  <UpdateNotification v-if="isElectron()" />
  <ArchitectureWarning v-if="isElectron()" />
  <BaseStationConfigPanel :is-mission-planning-context="baseRouteName === 'Mission planning'" />
  <BaseStationContextPopup />
  <SnackbarContainer />
  <FloatingWrapper v-model="devStore.showConsole" :title="t`Console`">
    <ConsoleViewer
      :disabled="!devStore.enableSystemLogging"
      :disabled-message="t`System logging is disabled — enable it above to capture console output.`"
    />
  </FloatingWrapper>
  <SkullAnimation
    :is-visible="interfaceStore.showSkullAnimation"
    @animation-complete="interfaceStore.hideSkullAnimation"
  />
  <Transition
    leave-active-class="transition-opacity duration-500 ease-in-out"
    leave-from-class="opacity-100"
    leave-to-class="opacity-0"
  >
    <SplashScreen v-if="interfaceStore.showSplashScreen" />
  </Transition>
</template>

<script setup lang="ts">
import { useElementSize, useStorage, useThrottleFn } from '@vueuse/core'
import { t } from 'ttag'
import { type Component, computed, onBeforeMount, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import ArchitectureWarning from '@/components/ArchitectureWarning.vue'
import BaseStationConfigPanel from '@/components/BaseStationConfigPanel.vue'
import BaseStationContextPopup from '@/components/BaseStationContextPopup.vue'
import CameraReplacementDialog from '@/components/CameraReplacementDialog.vue'
import ConsoleViewer from '@/components/ConsoleViewer.vue'
import DataPrivacyModal from '@/components/DataPrivacyModal.vue'
import ExternalFeaturesDiscoveryModal from '@/components/ExternalFeaturesDiscoveryModal.vue'
import FloatingWrapper from '@/components/FloatingWrapper.vue'
import GlassModal from '@/components/GlassModal.vue'
import GlassToneFilter from '@/components/GlassToneFilter.vue'
import StickModeSelector from '@/components/joysticks/StickModeSelector.vue'
import OtherControlStationWarningDialog from '@/components/OtherControlStationWarningDialog.vue'
import SkullAnimation from '@/components/SkullAnimation.vue'
import SnackbarContainer from '@/components/SnackbarContainer.vue'
import Tutorial from '@/components/Tutorial.vue'
import UpdateNotification from '@/components/UpdateNotification.vue'
import VehicleDefaultsAutoImportModal from '@/components/vehicle-defaults/VehicleDefaultsAutoImportModal.vue'
import VehicleDefaultsJoystickImportModal from '@/components/vehicle-defaults/VehicleDefaultsJoystickImportModal.vue'
import VehicleDefaultsViewsImportModal from '@/components/vehicle-defaults/VehicleDefaultsViewsImportModal.vue'
import VehicleDiscoveryDialog from '@/components/VehicleDiscoveryDialog.vue'
import VideoLibraryModal from '@/components/VideoLibraryModal.vue'
import {
  availableCockpitActions,
  registerActionCallback,
  unregisterActionCallback,
} from '@/libs/joystick/protocols/cockpit-actions'
import { startKeyboardControl } from '@/libs/keyboard'
import { settingsManager } from '@/libs/settings-management'
import { isElectron, sleep } from '@/libs/utils'
import { useGeoFenceStore } from '@/stores/geoFence'
import { useMissionStore } from '@/stores/mission'
import { useTerrainStore } from '@/stores/terrain'
import { SubMenuComponentName } from '@/types/general'
import ConfigurationActionsView from '@/views/ConfigurationActionsView.vue'
import ConfigurationAlertsView from '@/views/ConfigurationAlertsView.vue'
import ConfigurationCloudView from '@/views/ConfigurationCloudView.vue'
import ConfigurationDevelopmentView from '@/views/ConfigurationDevelopmentView.vue'
import ConfigurationDiyWidgetsView from '@/views/ConfigurationDiyWidgetsView.vue'
import ConfigurationGeneralView from '@/views/ConfigurationGeneralView.vue'
import ConfigurationJoystickView from '@/views/ConfigurationJoystickView.vue'
import ConfigurationTelemetryView from '@/views/ConfigurationLogsView.vue'
import ConfigurationMAVLinkView from '@/views/ConfigurationMAVLinkView.vue'
import ConfigurationMissionView from '@/views/ConfigurationMissionView.vue'
import ConfigurationSourcesView from '@/views/ConfigurationSourcesView.vue'
import ConfigurationUIView from '@/views/ConfigurationUIView.vue'
import ConfigurationVideoView from '@/views/ConfigurationVideoView.vue'
import MissionPlanningView from '@/views/MissionPlanningView.vue'
import ToolsDataLakeView from '@/views/ToolsDataLakeView.vue'
import ToolsLogsView from '@/views/ToolsLogsView.vue'
import ToolsMapView from '@/views/ToolsMapView.vue'
import ToolsMAVLinkView from '@/views/ToolsMAVLinkView.vue'
import ToolsRecipesView from '@/views/ToolsRecipesView.vue'
import WidgetsView from '@/views/WidgetsView.vue'

import About from './components/About.vue'
import AltitudeSlider from './components/AltitudeSlider.vue'
import EditMenu from './components/EditMenu.vue'
import MainMenu from './components/MainMenu.vue'
import SlideToConfirm from './components/SlideToConfirm.vue'
import SplashScreen from './components/SplashScreen.vue'
import WidgetBar from './components/WidgetBar.vue'
import { openMainMenuIfSafeOrDesired } from './composables/armSafetyDialog'
import { useCustomTileProviderVehicleSync } from './composables/map/useCustomTileProviderVehicleSync'
import { useExternalMapOverlays } from './composables/map/useExternalMapOverlays'
import {
  closeMenuPage,
  goToBaseView,
  goToEditMode,
  useActiveMenuRoute,
  useMenuRouteSync,
} from './composables/menuRouting'
import { openActionErrorSnackbar, useSnackbar } from './composables/snackbar'
import { useFirewallWarning } from './composables/useFirewallWarning'
import { useMcpBridge } from './composables/useMcpBridge'
import { useOffCenterAxisWarning } from './composables/useOffCenterAxisWarning'
import { usePointsOfInterest } from './composables/usePointsOfInterest'
import { useVoiceRecorder } from './composables/useVoiceRecorder'
import { useVehicleDefaultsAutoImport } from './composables/vehicleDefaults/vehicleDefaultsAutoImport'
import { checkBlueOsUserDataSimilarity } from './libs/blueos'
import { useAppInterfaceStore } from './stores/appInterface'
import { useDevelopmentStore } from './stores/development'
import { useMainVehicleStore } from './stores/mainVehicle'
import { useWidgetManagerStore } from './stores/widgetManager'
const { openSnackbar, closeSnackbar, snackbars } = useSnackbar()
import { useSnapshotStore } from './stores/snapshot'

const { baseRouteName, isFlightVisible, activeMenuPage, isAboutOpen } = useActiveMenuRoute()

const menuPageComponents: Record<SubMenuComponentName, Component> = {
  [SubMenuComponentName.SettingsGeneral]: ConfigurationGeneralView,
  [SubMenuComponentName.SettingsInterface]: ConfigurationUIView,
  [SubMenuComponentName.SettingsJoystick]: ConfigurationJoystickView,
  [SubMenuComponentName.SettingsVideo]: ConfigurationVideoView,
  [SubMenuComponentName.SettingsTelemetry]: ConfigurationTelemetryView,
  [SubMenuComponentName.SettingsAlerts]: ConfigurationAlertsView,
  [SubMenuComponentName.SettingsDev]: ConfigurationDevelopmentView,
  [SubMenuComponentName.SettingsMission]: ConfigurationMissionView,
  [SubMenuComponentName.SettingsActions]: ConfigurationActionsView,
  [SubMenuComponentName.SettingsDiyWidgets]: ConfigurationDiyWidgetsView,
  [SubMenuComponentName.SettingsSources]: ConfigurationSourcesView,
  [SubMenuComponentName.SettingsMAVLink]: ConfigurationMAVLinkView,
  [SubMenuComponentName.SettingsCloud]: ConfigurationCloudView,
  [SubMenuComponentName.ToolsMAVLink]: ToolsMAVLinkView,
  [SubMenuComponentName.ToolsDataLake]: ToolsDataLakeView,
  [SubMenuComponentName.ToolsLogs]: ToolsLogsView,
  [SubMenuComponentName.ToolsMap]: ToolsMapView,
  [SubMenuComponentName.ToolsRecipes]: ToolsRecipesView,
}

const activeMenuPagePanel = computed(() =>
  activeMenuPage.value === undefined ? undefined : menuPageComponents[activeMenuPage.value]
)

const setEditMode = (editMode: boolean): void => {
  if (editMode) {
    goToEditMode()
    return
  }
  goToBaseView()
}

const widgetStore = useWidgetManagerStore()
const vehicleStore = useMainVehicleStore()
const interfaceStore = useAppInterfaceStore()
const devStore = useDevelopmentStore()
const missionStore = useMissionStore()

// v-dialog teleports to body, so hiding Flight would otherwise leave widget options sitting on Plan.
watch(isFlightVisible, (visible) => {
  if (visible) return
  widgetStore.closeOpenWidgetConfigMenus()
})

// Initialize the snapshot store to register action callbacks
useSnapshotStore()

// Listen for `vehicle-sync-complete` events to auto-import vehicle-type defaults or offer the
// VehicleDefaultsAutoImportModal when the user still needs to make a decision.
useVehicleDefaultsAutoImport()

// Registered after the defaults flow, so it checks the joystick mapping that flow may have just imported.
useOffCenterAxisWarning()

// Upload custom map tile archives imported while offline to the vehicle once it comes online.
useCustomTileProviderVehicleSync()

useMcpBridge()

useFirewallWarning()

// Created at boot so external software can manage points of interest before any map is mounted.
usePointsOfInterest()

// Created at boot so external software can send map overlays before any map is mounted.
useExternalMapOverlays()

// Created at boot so the vehicle's fence is re-read on every connection, before any map is mounted.
useGeoFenceStore()

// Created at boot so the vehicle's terrain requests are answered before any map is mounted.
useTerrainStore()

let keysHeldWarningId: number | undefined

const warnKeysHeldByFocus = (held: boolean): void => {
  if (!held) {
    if (keysHeldWarningId !== undefined) closeSnackbar(keysHeldWarningId)
    return
  }
  // Shown again on the next held key once the user has closed it
  if (snackbars.some((snackbar) => snackbar.id === keysHeldWarningId)) return
  keysHeldWarningId = openSnackbar({
    message: t`Keyboard controls are paused while a control on the screen is selected.`,
    variant: 'warning',
    persistent: true,
    action: {
      label: t`Resume keyboard controls`,
      handler: () => {
        logUserAction('Resumed keyboard controls from the paused warning')
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      },
    },
  })
}

// Started at boot so mapped keys work before the controllers configuration is ever opened.
const stopKeyboardControl = startKeyboardControl(openActionErrorSnackbar, warnKeysHeldByFocus)

// Keep the main menu and the address showing the same destination.
useMenuRouteSync()

// Main menu
const isSlidingOut = ref(false)

// Check if the user data in browser storage is the same as on blueOS; if not, keep the splash screen open for a maximum of 20 seconds.
onBeforeMount(async () => {
  if (!devStore.showSplashScreenOnStartup) {
    interfaceStore.showSplashScreen = false
    return
  }
  const minSplashDuration = 5000
  const maxSplashDuration = 15000
  const startTime = Date.now()
  let isBlueOSUserDataSimilar = false

  // Close splash screen no matter what, after 15 seconds
  setTimeout(() => {
    interfaceStore.showSplashScreen = false
  }, maxSplashDuration)

  while (!isBlueOSUserDataSimilar) {
    isBlueOSUserDataSimilar = await checkBlueOsUserDataSimilarity(vehicleStore.globalAddress, missionStore.username)
    if (!isBlueOSUserDataSimilar) await sleep(1000)
  }

  const elapsed = Date.now() - startTime
  if (elapsed < minSplashDuration) await sleep(minSplashDuration - elapsed)

  interfaceStore.showSplashScreen = false
})

const toggleMainMenu = (): void => {
  if (interfaceStore.isMainMenuVisible) {
    closeMainMenu()
  } else {
    logUserAction('Opened main menu')
    openMainMenuIfSafeOrDesired()
  }
}

// Close Main Menu Logic
const closeMainMenu = (): void => {
  logUserAction('Closed main menu')
  isSlidingOut.value = true
  setTimeout(() => {
    interfaceStore.isMainMenuVisible = false
    isSlidingOut.value = false
  }, 20)
}

const handleEscKey = (event: KeyboardEvent): void => {
  if (
    event.key === 'Escape' &&
    interfaceStore.isMainMenuVisible &&
    !document.querySelector('.v-dialog.v-overlay--active')
  ) {
    logUserAction('Closed main menu (Escape key)')
    closeMainMenu()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleEscKey)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleEscKey)
  stopKeyboardControl()
})

onMounted(() => {
  if (!settingsManager.sharedDivergedSettingsOnStart) return
  openSnackbar({
    message: t`Map overlays, saved missions, points of interest, DIY widgets and some preferences (units, alerts, interface look) now follow you across all your vehicles. Lists that differed between your vehicles were combined, and for preferences the most recently changed value is now used everywhere.`,
    variant: 'info',
    persistent: true,
  })
})

/* eslint-disable jsdoc/require-jsdoc  */
// Drives the brief green flash on reconnect. The red border pulse (when connection was lost) is CSS-only
// on the overlay; the overlay uses isVehicleConnectionLost so idle sessions without a link stay neutral.
const showReconnectedFeedback = ref(false)
let reconnectedFeedbackTimeout: ReturnType<typeof setTimeout> | undefined

// Connection monitoring and visual feedback
watch(
  () => vehicleStore.isVehicleOnline,
  (isOnline) => {
    if (reconnectedFeedbackTimeout) clearTimeout(reconnectedFeedbackTimeout)

    if (!isOnline) {
      showReconnectedFeedback.value = false
      if (!vehicleStore.isVehicleConnectionLost) return
      openSnackbar({
        message: t`Vehicle connection lost: reestablishing`,
        variant: 'error',
        duration: 3000,
        closeButton: false,
      })
      return
    }

    openSnackbar({ message: t`Vehicle connected`, variant: 'success', duration: 3000, closeButton: false })
    showReconnectedFeedback.value = true
    reconnectedFeedbackTimeout = setTimeout(() => (showReconnectedFeedback.value = false), 4000)
  }
)

const routerSection = ref<HTMLElement>()
const { height: routerHeight } = useElementSize(routerSection)
const editPaletteHeight = ref(0)
const editViewScale = computed(() => {
  if (!routerHeight.value) return 0.78
  // Scale the entire canvas to leave room for the palette without changing widget layout dimensions.
  return Math.max(0, Math.min(0.78, 1 - editPaletteHeight.value / routerHeight.value))
})
const currentSelectedViewName = computed(() => widgetStore.currentView.name)

// Control showing mouse
let hideMouseTimeoutId: ReturnType<typeof setInterval>

const hideMouse = (): void => {
  document.body.classList.add('hide-cursor')
}

const resetHideMouseTimeout = (): void => {
  clearTimeout(hideMouseTimeoutId)
  document.body.classList.remove('hide-cursor')
  hideMouseTimeoutId = setTimeout(hideMouse, 5000)
}

document.addEventListener('mousemove', resetHideMouseTimeout)

// Control top/bottom bar momentary hiding
const showBottomBarNow = ref(widgetStore.currentView.showBottomBarOnBoot)
const showTopBarNow = ref(true)
watch([() => widgetStore.currentView, () => widgetStore.currentView.showBottomBarOnBoot], () => {
  showBottomBarNow.value = widgetStore.currentView.showBottomBarOnBoot
})
const bottomBarToggleCallbackId = registerActionCallback(availableCockpitActions.toggle_bottom_bar, () => {
  showBottomBarNow.value = !showBottomBarNow.value
  logUserAction(`Toggled bottom bar visibility to ${showBottomBarNow.value}`)
})
const topBarToggleCallbackId = registerActionCallback(availableCockpitActions.toggle_top_bar, () => {
  showTopBarNow.value = !showTopBarNow.value
  logUserAction(`Toggled top bar visibility to ${showTopBarNow.value}`)
})
// Registered here rather than by the widget, so the binding works on views without one.
const voiceRecordingToggleCallbackId = registerActionCallback(
  availableCockpitActions.toggle_voice_recording,
  useThrottleFn(useVoiceRecorder().toggleRecording, 1000)
)
onBeforeUnmount(() => {
  unregisterActionCallback(bottomBarToggleCallbackId)
  unregisterActionCallback(topBarToggleCallbackId)
  unregisterActionCallback(voiceRecordingToggleCallbackId)
})

// Dynamic styles
const currentBottomBarHeightPixels = computed(() => `${widgetStore.currentBottomBarHeightPixels}px`)

const showDiscoveryDialog = ref(false)
const preventAutoSearch = useStorage('cockpit-prevent-auto-vehicle-discovery-dialog', false)
let discoveryOfferId: number | undefined

onMounted(() => {
  if (isElectron() && !preventAutoSearch.value) {
    // Wait 5 seconds to check if we're connected to a vehicle
    setTimeout(() => {
      if (vehicleStore.isVehicleOnline) return
      discoveryOfferId = openSnackbar({
        message: t`No vehicle connected yet.`,
        variant: 'info',
        persistent: true,
        action: { label: t`Search for vehicles`, handler: () => (showDiscoveryDialog.value = true) },
        suppress: {
          tooltip: t`Do not offer a vehicle search on startup`,
          handler: () => (preventAutoSearch.value = true),
        },
      })
    }, 5000)
  }

  if (!interfaceStore.userHasSeenTutorial) {
    setTimeout(() => {
      openSnackbar({
        message: t`New to Cockpit? A short tour shows where everything is.`,
        variant: 'info',
        persistent: true,
        action: { label: t`Start tour`, handler: () => (interfaceStore.isTutorialVisible = true) },
        suppress: {
          tooltip: t`Do not offer the tour again`,
          handler: () => (interfaceStore.userHasSeenTutorial = true),
        },
      })
    }, 6000)
  }
})

// The first heartbeat can arrive late (e.g. slow mDNS resolution of `blueos-avahi.local`), so the offer may already
// be up when the configured address connects on its own.
watch(
  () => vehicleStore.isVehicleOnline,
  (isOnline) => {
    if (isOnline && discoveryOfferId !== undefined) closeSnackbar(discoveryOfferId)
  }
)
</script>

<style>
html,
body {
  /* Removes the scrollbar */
  overflow: hidden !important;
}

body.hide-cursor {
  cursor: none;
}

.router-view {
  width: 100%;
  height: 100%;
  position: relative;
}

@screen short-landscape {
  .router-view:has(> .main-view.edit-mode) {
    background-color: #031c2b;
  }
}

.main-view {
  transform-origin: top right;
  transition: all 0.2s;
  width: 100%;
  height: 100%;
  position: absolute;
  right: 0%;
  top: 0%;
}

.main-view.edit-mode {
  transform: scale(v-bind('editViewScale'));
}

@screen phone-portrait {
  .router-view {
    --portrait-edit-scale: 0.5;
    --portrait-palette-height: 22%;
    --edit-sidebar-width: calc((1 - var(--portrait-edit-scale)) * 100%);
  }

  .router-view:has(> .main-view.edit-mode) {
    background-color: #031c2b;
  }

  .main-view.edit-mode {
    transform: scale(var(--portrait-edit-scale));
    top: calc((100% - var(--portrait-palette-height) - var(--portrait-edit-scale) * 100%) / 2);
  }
}

/* A scale of 0.78 leaves a seam a 1px overlap does not cover, so tiles overlap by 2px. This replaces the mini map's overlap while edit mode is on. */
.main-view.edit-mode .leaflet-container .leaflet-tile {
  width: 258px !important;
  height: 258px !important;
}

.vehicle-connection-overlay {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 9999;
  /* Matches the rounded corners of the OS window so the border is not clipped at the vertices. */
  border-radius: 0 0 12px 12px;
  box-shadow: inset 0 0 0 0 transparent;
  transition: box-shadow 1s ease-out;
}

.vehicle-connection-overlay.is-disconnected {
  animation: vehicle-disconnected-pulse 1.6s ease-in-out infinite;
}

.vehicle-connection-overlay.is-reconnected {
  box-shadow: inset 0 0 0 3px rgb(34, 197, 94), inset 0 0 24px 4px rgba(34, 197, 94, 0.45);
}

@keyframes vehicle-disconnected-pulse {
  0%,
  100% {
    box-shadow: inset 0 0 0 3px rgba(239, 68, 68, 0), inset 0 0 0 0 rgba(239, 68, 68, 0);
  }
  50% {
    box-shadow: inset 0 0 0 3px rgb(239, 68, 68), inset 0 0 32px 6px rgba(239, 68, 68, 0.65);
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: all 0.3s cubic-bezier(0.55, 0, 0.1, 1);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translate(0, 100px);
}

.bottom-container {
  position: absolute;
  bottom: v-bind('currentBottomBarHeightPixels');
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  z-index: 60;
}

.menu-trigger {
  position: fixed;
  left: 0;
  transform: translateY(-50%);
  z-index: 1050;
}
</style>
