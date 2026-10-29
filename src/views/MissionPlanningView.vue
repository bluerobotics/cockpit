<template>
  <div
    class="mission-planning"
    :class="{ 'mission-planning--fence-mode': planningMode === 'geofence' }"
    :style="interfaceStore.glassMenuCssVars"
  >
    <div id="planningMap" class="relative" />
    <MeasureExtentInput
      v-for="box in extentBoxes"
      :key="box.id"
      :label="box.label"
      :left="box.left"
      :top="box.top"
      :value="box.value"
      :live-value="box.liveValue"
      :cleared="box.cleared"
      :autofocus="box.autofocus"
      :focus-ticket="box.focusTicket"
      @update:value="(value) => setExtentValue(box.id, value)"
      @apply="applyExtent(box.id)"
      @close="closeExtentInputs"
    />
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Generate waypoints`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute text-[22px] -ml-[10px] -mt-[10px] bg-transparent rounded-full cursor-pointer elevation-4"
          variant="text"
          @click="generateWaypointsFromSurvey"
        >
          <v-icon color="green" class="border-2 rounded-full bg-white">mdi-check-circle</v-icon>
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Scan spacing (${distanceUnit})`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[46px] ml-[10px] rounded-lg elevation-4"
          variant="text"
        >
          <input
            v-model.number="displayedDistanceBetweenSurveyLines"
            class="rounded-lg bg-[#333333EE] text-white w-12 pl-2 pa-0"
            type="number"
            :min="metersToDisplayBound(1)"
          />
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Turnaround distance (${distanceUnit})`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[76px] ml-[10px] rounded-lg elevation-4"
          variant="text"
        >
          <input
            v-model.number="displayedTurnaroundDistance"
            class="rounded-lg bg-[#333333EE] text-white w-12 pl-2 pa-0"
            type="number"
          />
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Cruise speed (${speedUnit}). ${cruiseSpeedEmptyHint}`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[106px] ml-[10px] rounded-lg elevation-4"
          variant="text"
        >
          <input
            :value="displayedCruiseSpeed"
            class="rounded-lg bg-[#333333EE] text-white w-16 pl-2 pa-0 placeholder:text-xs"
            type="number"
            :min="metersPerSecondToDisplayBound(1)"
            step="0.5"
            :placeholder="t`Vehicle`"
            @input="onCruiseSpeedInput"
            @change="onCruiseSpeedChange"
          />
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Rotate the survey entry point to the next corner`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[24px] -ml-[165px] bg-transparent cursor-pointer elevation-4"
          variant="text"
          @click="rotateDraftSurveyEntryPoint"
        >
          <div class="flex items-center justify-center w-8 h-8 border-2 rounded-full bg-[#333333EE]">
            <v-icon color="white" size="16">mdi-rotate-right</v-icon>
          </div>
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="surveyCrosshatch ? t`Disable 90° crosshatch re-fly` : t`Enable 90° crosshatch re-fly`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[72px] -ml-[165px] bg-transparent cursor-pointer elevation-4"
          variant="text"
          @click="setSurveyCrosshatch(!surveyCrosshatch)"
        >
          <div
            class="flex items-center justify-center w-8 h-8 border-2 rounded-full"
            :class="surveyCrosshatch ? 'bg-[#A855F7]' : 'bg-[#333333EE]'"
          >
            <v-icon color="white" size="16">mdi-grid</v-icon>
          </div>
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyCrosshatch && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Crosshatch scan spacing (${distanceUnit})`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute mt-[120px] -ml-[160px] rounded-lg elevation-4"
          variant="text"
        >
          <input
            v-model.number="displayedCrosshatchDistanceBetweenLines"
            class="rounded-lg bg-[#333333EE] text-white w-12 pl-2 pa-0"
            type="number"
            :min="metersToDisplayBound(1)"
          />
        </div>
      </template>
    </v-tooltip>
    <v-tooltip
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      location="top"
      :text="t`Clear survey`"
    >
      <template #activator="{ props }">
        <div
          v-bind="props"
          :style="confirmButtonStyle"
          class="absolute text-[14px] mt-[150px] -ml-[7px] bg-transparent rounded-full cursor-pointer elevation-4"
          variant="text"
          @click="clearSurveyCreation"
        >
          <div color="white" class="border-2 rounded-full bg-red text-[18px] pa-1">
            <svg width="16" height="16" viewBox="0 0 16 17" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M2 4h12M4 4v10a2 2 0 002 2h4a2 2 0 002-2V4M6 4V2h4v2"
                stroke="white"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
        </div>
      </template>
    </v-tooltip>
    <div
      v-if="isCreatingSurvey && surveyPolygonVertexesPositions.length >= 3"
      :style="confirmButtonStyle"
      class="absolute central-element flex justify-start items-start mt-12 -ml-[100px]"
    >
      <ScanDirectionDial
        v-model:angle="surveyLinesAngle"
        polygon-state
        @survey-lines-angle="onSurveyLinesAngleChange"
        @regenerate-survey-waypoints="regenerateSurveyWaypoints"
      />
    </div>
    <MissionPlacementToolbar
      v-if="isPlacingMission"
      v-model:scale-x-percent="placementScaleXPercent"
      v-model:scale-y-percent="placementScaleYPercent"
      v-model:rotation-deg="placementRotationDeg"
      :position-style="placementToolbarStyle"
      :limits="PLACEMENT_LIMITS"
      @clamp-scale-x="clampPlacementScaleX"
      @clamp-scale-y="clampPlacementScaleY"
      @clamp-rotation="clampPlacementRotation"
      @confirm="onConfirmPlacement"
      @reset="onResetPlacement"
      @cancel="cancelFreePlacement()"
    />
    <GeoFenceDrawingActionButtons
      :polygon-vertexes="fencePolygonVertexesPositions"
      @finish="onFinishFencePolygonDrawing"
    />
    <MissionPlanningSidebar
      ref="missionToolboxSidebarRef"
      v-model:planning-mode="planningMode"
      v-model:collapsed="missionToolboxCollapsed"
      :map-center="mapCenter"
      :calculated-height="calculatedHeight"
      :top-offset="missionToolboxTop"
    >
      <template #mission>
        <div
          v-if="!isCreatingSurvey && !isCreatingSimplePath && !vehicleStore.isVehicleOnline"
          class="flex flex-col mx-4 my-2 gap-y-1"
        >
          <div class="flex flex-row justify-between items-center">
            <p class="text-sm">{{ t`Planning for` }}</p>
            <v-tooltip
              location="top"
              :text="t`No vehicle connected. Pick the vehicle type so vehicle-specific planning features show up.`"
            >
              <template #activator="{ props: tooltipProps }">
                <v-icon v-bind="tooltipProps" size="14" class="opacity-70">mdi-information-outline</v-icon>
              </template>
            </v-tooltip>
          </div>
          <v-select
            v-model="missionStore.plannedVehicleType"
            :items="plannedVehicleTypeItems"
            item-title="label"
            item-value="value"
            hide-details
            density="compact"
            theme="dark"
            variant="outlined"
            class="text-sm"
            @update:model-value="onPlannedVehicleTypeChange"
          />
        </div>
        <div
          v-if="!isCreatingSurvey && !isCreatingSimplePath"
          class="flex flex-row items-center justify-between m-2 gap-x-2"
        >
          <div class="flex flex-row items-center gap-x-1 w-[130px] -ml-1">
            <p class="text-xs">{{ t`Cruise speed` }}</p>
            <v-tooltip location="top" :text="cruiseSpeedEmptyHint">
              <template #activator="{ props: cruiseSpeedTooltipProps }">
                <input
                  v-bind="cruiseSpeedTooltipProps"
                  :value="displayedCruiseSpeed"
                  class="w-16 px-1 py-0 rounded-sm bg-[#FFFFFF22] text-sm placeholder:text-xs"
                  type="number"
                  min="0"
                  step="0.5"
                  :placeholder="t`Vehicle`"
                  @input="onCruiseSpeedInput"
                  @change="onCruiseSpeedChange"
                />
              </template>
            </v-tooltip>
            <p class="text-xs">{{ speedUnit }}</p>
          </div>
          <v-divider vertical class="opacity-30 mx-1 h-5 self-center" />
          <div class="flex flex-row items-center gap-x-2">
            <span class="text-sm font-medium mr-1">
              {{ missionStore.currentPlanningWaypoints.length > 0 ? t`Add:` : t`New:` }}
            </span>
            <v-tooltip
              location="top"
              :text="missionStore.currentPlanningWaypoints.length > 0 ? t`Add survey area` : t`Create survey area`"
            >
              <template #activator="{ props: tooltipProps }">
                <v-btn
                  v-bind="tooltipProps"
                  icon="mdi-grid"
                  variant="elevated"
                  color="#3B78A8"
                  size="x-small"
                  class="rounded-md"
                  @click="toggleSurvey"
                />
              </template>
            </v-tooltip>
            <v-tooltip
              location="top"
              :text="missionStore.currentPlanningWaypoints.length > 0 ? t`Add simple path` : t`Create simple path`"
            >
              <template #activator="{ props: tooltipProps }">
                <v-btn
                  v-bind="tooltipProps"
                  icon="mdi-vector-polyline"
                  variant="elevated"
                  color="#3B78A8"
                  size="x-small"
                  class="rounded-md"
                  @click="toggleSimplePath"
                />
              </template>
            </v-tooltip>
          </div>
        </div>
        <div
          v-if="showMissionCreationTips && !isCreatingSurvey && !isCreatingSimplePath"
          class="flex flex-col px-4 py-3 gap-y-2 ma-2 rounded-md select-none border-[1px] border-[#FFFFFF22] bg-[#00000022]"
        >
          <div class="flex justify-between my-[1px]">
            <p class="self-center text-sm font-bold -mt-1 text-start">{{ t`New mission checklist` }}</p>
            <v-icon class="text-sm -mr-[5px] cursor-pointer -mt-[1px]" @click="showMissionCreationTips = false"
              >mdi-close</v-icon
            >
          </div>
          <v-divider />
          <div class="text-sm flex justify-start items-center mt-1">
            <v-icon v-if="home === undefined" class="text-sm mr-4 text-red-500">mdi-close-circle</v-icon>
            <v-icon v-else class="text-sm mr-4 text-green-500">mdi-check-circle</v-icon>
            <p :class="{ 'cursor-pointer hover:underline': home === undefined }" @click="handleAddHomeWaypointByClick">
              {{ t`Set mission home` }}
            </p>
          </div>
          <div class="text-sm flex justify-start items-center">
            <v-icon v-if="missionStore.currentPlanningWaypoints.length === 0" class="text-sm mr-4 text-red-500"
              >mdi-close-circle</v-icon
            >
            <v-icon v-else class="text-sm mr-4 text-green-500">mdi-check-circle</v-icon>
            <p
              :class="{ 'cursor-pointer hover:underline': missionStore.currentPlanningWaypoints.length === 0 }"
              @click="missionStore.currentPlanningWaypoints.length === 0 ? toggleSimplePath() : undefined"
            >
              {{ t`Create mission path` }}
            </p>
          </div>
          <div class="text-sm flex justify-start items-center">
            <v-icon v-if="cruiseSpeedStatus === 'invalid'" class="text-sm mr-4 text-red-500">mdi-close-circle</v-icon>
            <v-icon v-else-if="cruiseSpeedStatus === 'unchanged'" class="text-sm mr-4 text-[#d38d32]"
              >mdi-alert-circle</v-icon
            >
            <v-icon v-else class="text-sm mr-4 text-green-500">mdi-check-circle</v-icon>
            <p class="mr-2">{{ t`Set cruise speed` }}</p>

            <v-tooltip v-if="isSurfaceBoat" location="right">
              <template #activator="{ props }">
                <v-icon v-bind="props" class="ml-4 text-slate-400 text-sm cursor-help">mdi-information-outline</v-icon>
              </template>
              <div class="text-sm pa-1">
                <p class="mb-1 text-center">
                  <strong>{{ t`Tested BlueBoat speeds:` }}</strong>
                </p>
                <p class="mb-[3px]">{{ t`Safe: ${testedSpeeds.safeMin} to ${testedSpeeds.safeMax} ${speedUnit}` }}</p>
                <p class="mb-[3px]">{{ t`Average: ${testedSpeeds.average} ${speedUnit}` }}</p>
                <p>{{ t`Max: ${testedSpeeds.max} ${speedUnit} (heavily depends on wind, waves and stream)` }}</p>
              </div>
            </v-tooltip>
          </div>
          <div v-if="hasFenceToRespect" class="text-sm flex justify-start items-center">
            <v-icon v-if="fenceBreachedCount > 0" class="text-sm mr-4 text-red-500">mdi-close-circle</v-icon>
            <v-icon v-else class="text-sm mr-4 text-green-500">mdi-check-circle</v-icon>
            <p
              :class="{ 'cursor-pointer hover:underline': fenceBreachedCount > 0 }"
              @click="fenceBreachedCount > 0 ? focusBreaches() : undefined"
            >
              {{ fenceChecklistLabel }}
            </p>
          </div>
          <div class="text-sm flex justify-start items-center">
            <v-icon v-if="!hasUploadedMission" class="text-sm mr-4 text-red-500">mdi-close-circle</v-icon>
            <v-icon v-else class="text-sm mr-4 text-green-500">mdi-check-circle</v-icon>
            <p
              :class="{ 'cursor-pointer hover:underline': !hasUploadedMission }"
              @click="!hasUploadedMission ? uploadMissionToVehicle() : undefined"
            >
              {{ t`Upload to the vehicle` }}
            </p>
          </div>
        </div>
        <div
          v-if="countdownToHideTips !== undefined"
          class="flex flex-row justify-between px-3 py-1 my-2 mx-6 rounded-md select-none border-[1px] border-[#FFFFFF22] bg-[#ffad4322] cursor-pointer opacity-60 elevation-4"
          @click="handleDoNotShowTipsAgain"
        >
          <p class="text-sm">{{ t`Don't show again` }}</p>
          <p class="text-sm">{{ countdownToHideTips }}</p>
        </div>
        <div
          v-if="home === undefined && !isSettingHomeWaypoint && !isCreatingSurvey && !isCreatingSimplePath"
          class="flex justify-end ma-2"
          @click="handleAddHomeWaypointByClick"
          @dragstart="handleAddHomeWaypointByClick"
        >
          <p
            class="text-sm flex justify-start items-center bg-[#1e498f] rounded-full pl-3 pr-1 py-1 border-[1px] border-[#FFFFFF44] elevation-2 cursor-pointer"
          >
            <span>{{ t`Set mission home` }}</span>
            <v-icon class="text-md ml-2">mdi-home-circle</v-icon>
          </p>
        </div>
        <v-divider v-if="!isCreatingSimplePath && !isCreatingSurvey" class="my-2" />
        <div v-if="isCreatingSurvey" class="flex flex-col">
          <SurveyShapeControls
            :shape="surveyDrawShape"
            :locked="surveyPolygonVertexesPositions.length > 0"
            :dimensions="surveyRectangleDimensions"
            @update:shape="setSurveyDrawShape"
            @update:dimensions="applySurveyRectangleDimensions"
          />
          <v-divider class="my-1" />
          <p class="m-1 overflow-visible text-sm text-slate-200">{{ t`Distance between lines (${distanceUnit})` }}</p>
          <input
            v-model.number="displayedDistanceBetweenSurveyLines"
            class="px-2 py-1 m-1 mx-5 rounded-sm bg-[#FFFFFF22]"
            type="number"
            :min="metersToDisplayBound(1)"
          />
          <p class="m-1 overflow-visible text-sm text-slate-200">{{ t`Lines angle (degrees)` }}</p>
          <input
            v-model.number="surveyLinesAngleDisplay"
            class="px-2 py-1 m-1 mx-5 rounded-sm bg-[#FFFFFF22]"
            type="number"
            min="0"
            max="359"
          />
          <p class="m-1 overflow-visible text-sm text-slate-200">{{ t`Turnaround distance (${distanceUnit})` }}</p>
          <input
            v-model.number="displayedTurnaroundDistance"
            class="px-2 py-1 mt-1 mb-2 mx-5 rounded-sm bg-[#FFFFFF22]"
            type="number"
          />
          <div class="flex items-center mx-4">
            <v-checkbox
              :model-value="surveyCrosshatch"
              :label="t`Re-fly at 90° (crosshatch)`"
              theme="dark"
              density="compact"
              hide-details
              @update:model-value="setSurveyCrosshatch"
            />
            <v-tooltip
              location="top"
              max-width="260"
              :text="t`Flies the area again at 90° for better photogrammetry coverage (≈doubles flight time).`"
            >
              <template #activator="{ props: crosshatchInfoProps }">
                <v-icon v-bind="crosshatchInfoProps" size="18" class="ml-1 text-slate-300 cursor-help">
                  mdi-information-outline
                </v-icon>
              </template>
            </v-tooltip>
          </div>
          <template v-if="surveyCrosshatch">
            <p class="m-1 overflow-visible text-sm text-slate-200">
              {{ t`Crosshatch distance between lines (${distanceUnit})` }}
            </p>
            <input
              v-model.number="displayedCrosshatchDistanceBetweenLines"
              class="px-2 py-1 m-1 mx-5 rounded-sm bg-[#FFFFFF22]"
              type="number"
              :min="metersToDisplayBound(1)"
            />
          </template>
          <div class="flex items-center justify-between mx-5 my-2">
            <p class="overflow-visible text-sm text-slate-200">{{ t`Entry point` }}</p>
            <v-btn
              size="small"
              variant="tonal"
              theme="dark"
              prepend-icon="mdi-rotate-right"
              @click="rotateDraftSurveyEntryPoint"
            >
              {{ t`Rotate` }}
            </v-btn>
          </div>
          <v-divider class="mb-1 mt-2" />
          <p class="m-1 overflow-visible text-sm text-slate-200">{{ t`Altitude (${altitudeUnit})` }}</p>
          <input
            v-model.number="displayedWaypointAltitude"
            class="px-2 py-1 m-1 mx-5 rounded-sm bg-[#FFFFFF22]"
            type="number"
          />
          <p class="m-1 overflow-visible text-sm text-slate-200">{{ t`Altitude type:` }}</p>
          <v-select
            v-model="currentWaypointAltitudeRefType"
            :items="availableFrames"
            item-title="name"
            item-value="value"
            hide-details
            attach
            density="compact"
            theme="dark"
            variant="outlined"
            class="mx-5 my-1 text-sm"
          />
          <v-divider class="mb-1 mt-2" />
          <button
            :class="{
              'bg-[#FFFFFF11] hover:bg-[#FFFFFF11] text-[#FFFFFF22] elevation-0':
                surveyPolygonVertexesMarkers.length < 3,
            }"
            class="h-auto py-2 px-2 m-2 text-sm rounded-md elevation-1 bg-[#3B78A8] hover:bg-[#3B78A8] transition-colors duration-200"
            @click="generateWaypointsFromSurvey"
          >
            {{ t`GENERATE WAYPOINTS` }}
          </button>
          <div class="flex w-full justify-end">
            <v-btn
              :disabled="surveyPolygonVertexesMarkers.length < 1"
              variant="text"
              class="h-auto my-1 font-medium text-xs rounded-md transition-colors duration-200"
              @click="clearSurveyPathByUser"
            >
              {{ t`Clear Path` }}
            </v-btn>
          </div>
          <button
            v-if="isCreatingSurvey"
            :class="{ ' elevation-4': isCreatingSurvey }"
            class="h-auto py-2 px-2 m-2 font-medium text-md rounded-md elevation-1 bg-[#FFFFFF33] hover:bg-[#FFFFFF44] transition-colors duration-200"
            @click="toggleSurvey"
          >
            {{ t`Cancel Survey` }}
          </button>
        </div>
        <v-divider v-if="isCreatingSurvey" class="my-2" />
        <div v-if="isCreatingSimplePath" class="flex flex-col w-full h-full p-2 -mt-[5px]">
          <p class="overflow-visible my-1 text-sm text-slate-200">{{ t`Altitude (${altitudeUnit})` }}</p>
          <input v-model.number="displayedWaypointAltitude" class="px-2 py-1 m-1 mx-5 rounded-sm bg-[#FFFFFF22]" />
          <p class="overflow-visible mt-2 text-sm text-slate-200">{{ t`Altitude type:` }}</p>
          <v-select
            v-model="currentWaypointAltitudeRefType"
            :items="availableFrames"
            item-title="name"
            item-value="value"
            hide-details
            attach
            density="compact"
            theme="dark"
            variant="outlined"
            class="mx-5 my-1 text-sm"
          />
          <v-divider class="my-2" />
          <button
            :disabled="missionStore.currentPlanningWaypoints.length < 2"
            class="h-auto py-2 px-2 m-2 mt-2 text-sm rounded-md elevation-1 bg-[#3B78A8] hover:bg-[#3B78A8] transition-colors duration-200"
            :class="{ 'bg-[#FFFFFF11] text-[#FFFFFF22]': missionStore.currentPlanningWaypoints.length < 2 }"
            @click="toggleSimplePath"
          >
            {{ t`END SIMPLE PATH` }}
          </button>
        </div>

        <div>
          <div class="flex w-full justify-between my-2 px-3">
            <v-tooltip location="top" :text="t`Undo (Ctrl+Z / Cmd+Z)`">
              <template #activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-undo"
                  variant="text"
                  size="24"
                  :disabled="!missionStore.canUndo"
                  class="text-[12px]"
                  @click="performUndo"
                />
              </template>
            </v-tooltip>
            <v-divider vertical />
            <v-tooltip location="top" :text="t`Redo (Ctrl+Y / Cmd+Y)`">
              <template #activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-redo"
                  variant="text"
                  size="24"
                  :disabled="!missionStore.canRedo"
                  class="text-[12px]"
                  @click="performRedo"
                />
              </template>
            </v-tooltip>
            <v-divider vertical />
            <v-tooltip location="top" :text="t`Mission library`">
              <template #activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-bookshelf"
                  variant="text"
                  size="24"
                  class="text-[12px]"
                  @click="openMissionLibrary()"
                />
              </template>
            </v-tooltip>
            <v-divider vertical />
            <v-tooltip location="top" :text="t`Clear mission on vehicle`">
              <template #activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-delete"
                  :disabled="loading || !vehicleStore.isVehicleOnline"
                  variant="text"
                  size="24"
                  class="text-[12px]"
                  @click="clearMissionOnVehicle"
                />
              </template>
            </v-tooltip>
            <v-divider vertical />
            <v-tooltip location="top" :text="t`Mission Settings`">
              <template #activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-cog"
                  variant="text"
                  size="24"
                  class="text-[12px]"
                  @click="handleOpenMissionSettings"
                />
              </template>
            </v-tooltip>
          </div>
        </div>
        <UploadActionsButton
          v-if="!isCreatingSimplePath && !isCreatingSurvey && missionStore.currentPlanningWaypoints.length > 0"
          v-model:expanded="missionActionsMenuExpanded"
          :label="t`UPLOAD MISSION TO VEHICLE`"
          actions-name="mission actions"
          :show-text="t`Show mission actions`"
          :hide-text="t`Hide mission actions`"
          :disabled="missionStore.currentPlanningWaypoints.length < 2 || !vehicleStore.isVehicleOnline"
          :indicator="hasLastUploadedMission"
          @upload="uploadMissionToVehicle"
        >
          <button
            :disabled="loading"
            class="h-auto py-1 px-1 m-2 mt-2 text-sm rounded-md elevation-1 bg-[#FFFFFF11] hover:bg-[#FFFFFF22] transition-colors duration-200"
            @click="openCLearMissionDialog"
          >
            <v-progress-circular v-if="loading" size="20" class="py-4" />
            <p v-else>{{ t`CLEAR CURRENT MISSION` }}</p>
          </button>
          <button
            :disabled="loading || !vehicleStore.isVehicleOnline"
            class="h-auto py-2 px-2 m-2 mt-2 text-sm rounded-md elevation-1 bg-[#FFFFFF11] hover:bg-[#FFFFFF22] transition-colors duration-200"
            :class="{ 'cursor-not-allowed opacity-50 text-[#FFFFFF44]': !vehicleStore.isVehicleOnline }"
            @click="downloadMissionFromVehicle"
          >
            <v-progress-circular v-if="loading" size="20" class="py-4" />
            <p v-else>{{ t`DOWNLOAD MISSION FROM VEHICLE` }}</p>
          </button>
          <button
            v-if="hasLastUploadedMission"
            :disabled="loading"
            class="h-auto py-2 px-2 m-2 mt-2 text-sm rounded-md elevation-1 bg-[#FFFFFF11] hover:bg-[#FFFFFF22] transition-colors duration-200"
            @click="restoreLastUploadedMission"
          >
            {{ t`RESTORE LAST UPLOADED MISSION` }}
          </button>
        </UploadActionsButton>
        <div v-else-if="!isCreatingSimplePath && !isCreatingSurvey" class="flex flex-col gap-2 m-2 mt-2">
          <button
            :disabled="loading || !vehicleStore.isVehicleOnline"
            class="h-auto py-2 px-2 text-sm rounded-md elevation-1 bg-[#FFFFFF11] hover:bg-[#FFFFFF22] transition-colors duration-200"
            :class="{ 'cursor-not-allowed opacity-50 text-[#FFFFFF44]': !vehicleStore.isVehicleOnline }"
            @click="downloadMissionFromVehicle"
          >
            <v-progress-circular v-if="loading" size="20" class="py-4" />
            <p v-else>{{ t`DOWNLOAD MISSION FROM VEHICLE` }}</p>
          </button>
          <button
            v-if="hasLastUploadedMission"
            :disabled="loading"
            class="h-auto py-2 px-2 text-sm rounded-md elevation-1 bg-[#FFFFFF11] hover:bg-[#FFFFFF22] transition-colors duration-200"
            @click="restoreLastUploadedMission"
          >
            {{ t`RESTORE LAST UPLOADED MISSION` }}
          </button>
        </div>
      </template>
    </MissionPlanningSidebar>
    <v-tooltip location="top" :text="t`Switch to Flight mode`">
      <template #activator="{ props: tooltipProps }">
        <v-btn
          v-bind="tooltipProps"
          class="absolute right-[176px] w-[140px] m-3 mb-[13px] bottom-12 bg-slate-50 text-[12px] font-bold"
          elevation="8"
          :text="t`Flight mode`"
          append-icon="mdi-send"
          :style="interfaceStore.globalGlassMenuStyles"
          hide-details
          size="small"
          @click.stop="goToFlightView"
        />
      </template>
    </v-tooltip>
    <v-tooltip location="top center" :text="t`Download map tiles`">
      <template #activator="{ props: tooltipProps }">
        <v-menu v-model="downloadMenuOpen" :close-on-content-click="false" location="top end">
          <template #activator="{ props: menuProps }">
            <v-btn
              v-bind="{ ...menuProps, ...tooltipProps }"
              class="absolute m-3 rounded-sm shadow-sm bottom-12 bg-slate-50 right-[88px] text-[14px]"
              :style="interfaceStore.globalGlassMenuStyles"
              size="x-small"
              icon="mdi-download-multiple"
            />
          </template>

          <v-list :style="interfaceStore.globalGlassMenuStyles" class="py-0 min-w-[220px] rounded-lg border-[1px]">
            <v-list-item class="py-0" :title="t`Save visible Esri tiles`" @click="saveEsri" />
            <v-divider />
            <v-list-item class="py-0" :title="t`Save visible OSM tiles`" @click="saveOSM" />
          </v-list>
        </v-menu>
      </template>
    </v-tooltip>
    <v-tooltip
      location="top center"
      :text="
        missionStore.alwaysShowWaypointNumbers
          ? t`Hide waypoint numbers when zoomed out`
          : t`Always show waypoint numbers`
      "
    >
      <template #activator="{ props: tooltipProps }">
        <v-btn
          v-bind="tooltipProps"
          class="absolute m-3 rounded-sm shadow-sm bottom-12 bg-slate-50 right-[132px] text-[14px]"
          :style="interfaceStore.globalGlassMenuStyles"
          :color="missionStore.alwaysShowWaypointNumbers ? 'primary' : ''"
          size="x-small"
          icon="mdi-numeric-1-circle-outline"
          @click="missionStore.toggleAlwaysShowWaypointNumbers()"
        />
      </template>
    </v-tooltip>
    <MapCenterControl
      :target-follower="targetFollower"
      :follower-target="followerTarget"
      :home="home"
      :vehicle-position="vehiclePosition"
      :is-vehicle-online="vehicleStore.isVehicleOnline"
      :has-mission-waypoints="hasMissionWaypoints"
      :activator-style="{ bottom: '3rem' }"
      @center-on-mission="centerOnMission"
    />
    <MapLayerSelector
      v-if="layerSelectorControl"
      :control="layerSelectorControl"
      :activator-style="{ right: '376px', bottom: '3rem' }"
    />
    <MapMeasureControl
      :waypoints="missionStore.currentPlanningWaypoints"
      :home="home"
      :vehicle-position="vehiclePosition"
      :blocked="
        isCreatingSimplePath ||
        isCreatingSurvey ||
        isPlacingMission ||
        isSettingHomeWaypoint ||
        fenceDraft.isDrawingPolygon ||
        fenceDraft.isDrawingCircle
      "
      :cruise-speed="missionStore.plannedCruiseSpeed"
      :activator-style="{ bottom: '3rem', right: '328px' }"
    />
    <MapNorthIndicator class="north-indicator" />
    <v-progress-linear
      v-if="uploadingMission"
      :model-value="missionUploadProgress"
      absolute
      bottom
      height="10"
      color="white"
      :style="`top: ${widgetStore.currentTopBarHeightPixelsScaled}px`"
    />
    <p
      v-if="uploadingMission"
      class="fixed left-[7px] flex text-md font-bold text-white z-30 drop-shadow-md"
      :style="`top: ${widgetStore.currentTopBarHeightPixelsScaled + 10}px`"
    >
      {{ t`Uploading mission to vehicle...` }}
    </p>
  </div>

  <ContextMenu
    :visible="contextMenuVisible"
    :position="contextMenuPosition"
    :is-creating-survey="isCreatingSurvey"
    :is-creating-simple-path="isCreatingSimplePath"
    :surveys="surveys"
    :selected-survey-id="selectedSurveyId"
    :undo-is-in-progress="undoIsInProgress"
    :enable-undo="enableUndoForCurrentSurvey"
    :selected-waypoint="selectedWaypoint"
    :menu-type="contextMenuType"
    :can-save-current="canSaveCurrentMissionToLibrary"
    :nearest-segment-index="contextMenuNearestSegmentIndex"
    :can-create-fence-exclusion="contextMenuHazardArea !== undefined"
    :hazard-record-label="contextMenuHazardArea?.sourceRecord?.label"
    :sensor-compensation-label="compensationLabel(selectedSurvey)"
    :sensor-compensation-busy="!!selectedSurvey && compensatingIds.has(selectedSurvey.id)"
    @set-home-position="setHomePositionFromContextMenu"
    @close="hideContextMenu"
    @delete-selected-survey="deleteSelectedSurvey"
    @rotate-survey-entry-point="rotateSurveyEntryPoint"
    @toggle-survey="addSurveyFromContextMenu"
    @set-survey-shape="startSurveyWithShape"
    @toggle-simple-path="addSimplePathFromContextMenu"
    @undo-generated-waypoints="undoGenerateWaypoints"
    @regenerate-survey-waypoints="regenerateSurveyWaypoints"
    @toggle-crosshatch="toggleSurveyCrosshatch"
    @toggle-sensor-compensation="toggleSurveySensorCompensation"
    @survey-lines-angle="onSurveyLinesAngleChange"
    @remove-waypoint="removeSelectedWaypoint"
    @place-point-of-interest="openPoiDialog"
    @add-waypoint-at-cursor="addWaypointFromContextMenu"
    @open-segment-radial-menu="openSegmentRadialMenuFromContextMenu"
    @clear-vehicle-path-history="clearVehiclePathHistory"
    @open-map-overlays="overlaysDialogOpen = true"
    @place-base-station="placeBaseStationFromContextMenu"
    @configure-base-station="baseStationStore.configPanelOpen = true"
    @remove-base-station="confirmRemoveBaseStation(showDialog, closeDialog)"
    @toggle-base-station-signal-visibility="baseStationStore.toggleSignalVisibility()"
    @add-mission-from-library="addMissionFromLibraryContextMenu"
    @save-mission-to-library="openMissionLibraryWithSaveDialog"
    @create-fence-exclusion="createFenceExclusionFromContextMenu"
    @open-hazard-record="openHazardRecordFromContextMenu"
  />
  <HazardExclusionDialog v-model:area="exclusionDialogArea" />
  <MapOverlaysDialog v-model="overlaysDialogOpen" :loading-ids="overlayLoadingIds" />
  <Teleport to="#planningMap">
    <RadialMenu
      :visible="segmentRadialMenuVisible"
      :x="segmentRadialMenuPosition.x"
      :y="segmentRadialMenuPosition.y"
      :items="segmentRadialMenuItems"
      @select="onSegmentRadialMenuSelect"
      @dismiss="dismissSegmentRadialMenu"
    />
  </Teleport>
  <SideConfigPanel
    v-if="isCreatingSurvey || selectedWaypoint"
    position="right"
    :reopen-label="isCreatingSurvey ? t`Vertexes` : undefined"
    style="z-index: 600; pointer-events: auto"
    class="w-[320px]"
  >
    <SurveyVertexList
      v-if="isCreatingSurvey"
      :vertexes="surveyPolygonVertexesPositions"
      @update-vertex="onUpdateSurveyVertex"
      @remove-vertex="onRemoveSurveyVertex"
    />
    <WaypointConfigPanel
      v-else-if="selectedWaypoint"
      :selected-waypoint="selectedWaypoint"
      @remove-waypoint="removeSelectedWaypoint"
      @should-update-waypoints="handleShouldUpdateWaypoints"
      @altitude-set="adoptWaypointAltitude"
    />
  </SideConfigPanel>
  <HomePositionSettingHelp v-model="showHomePositionNotSetDialog" />
  <PoiManager ref="poiManagerRef" />
  <Teleport to="#planningMap">
    <PoiMapArrows
      :map-ready="mapReady"
      :force-full-screen="true"
      :show-poi-arrows="true"
      :show-home-arrow="true"
      :show-vehicle-arrow="true"
      :show-base-station-arrow="baseStationStore.config.enabled"
      :vehicle-position="vehiclePosition"
      :home="home"
      :base-station="baseStationStore.activePosition"
      :base-station-color="baseStationStore.config.coverageColor"
      :map-center="mapCenter"
      :zoom="zoom"
      :target-follower="targetFollower"
    />
  </Teleport>
  <GeoFenceMapLayer :readonly="planningMode !== 'geofence'" />
  <GeoFenceMapLayer
    v-if="fenceStore.lastUploadedPlan && !fenceStore.draftMatchesVehicle"
    readonly
    dashed
    :plan="fenceStore.lastUploadedPlan"
    :opacity-factor="planningMode === 'geofence' ? 0.8 : 0.7"
  />

  <v-progress-linear
    v-if="fetchingMission"
    :model-value="missionFetchProgress"
    height="10"
    absolute
    bottom
    color="white"
    :style="`top: ${widgetStore.currentTopBarHeightPixelsScaled}px`"
  />
  <p
    v-if="fetchingMission"
    :style="`top: ${widgetStore.currentTopBarHeightPixelsScaled}px`"
    class="absolute left-[7px] mt-4 flex text-md font-bold text-white z-30 drop-shadow-md"
  >
    {{ t`Loading mission...` }}
  </p>
  <div
    v-if="isSavingOfflineTiles"
    class="absolute top-14 left-2 flex justify-start items-center text-white text-md py-2 px-4 rounded-lg"
    :style="interfaceStore.globalGlassMenuStyles"
  >
    <p>
      {{ t`Saving offline map content` }}
      <span v-if="savingLayerName">({{ savingLayerName }})</span>:&nbsp; {{ savePercentage }}%
      <span v-if="estimatedDownloadedMB && estimatedTotalMB">
        (~{{ estimatedDownloadedMB }} / {{ estimatedTotalMB }} MB)
      </span>
    </p>
  </div>
  <div class="absolute right-[10px] bottom-[192px] flex flex-col items-end gap-y-[19px] pointer-events-none">
    <TerrainPlanningDock
      @select-waypoint="selectWaypointByIndex"
      @replace-mission="replaceMissionFromTerrain"
      @update:open="onTerrainDockOpen"
    />
    <MissionEstimatesPanel :model-value="missionStore.showMissionEstimates" />
  </div>
  <MissionLibraryModal
    v-if="interfaceStore.isMissionLibraryVisible"
    :current-mission-snapshot="currentMissionSnapshot"
    :current-mission-estimates="currentMissionEstimatesSnapshot"
    :effective-vehicle-type="missionStore.effectiveVehicleType"
    :open-save-on-mount="missionLibraryOpenSaveOnMount"
    @load-mission="handleLoadMissionFromLibrary"
  />
</template>
<script setup lang="ts">
import 'leaflet/dist/leaflet.css'
import 'leaflet-edgebuffer'

import { useDebounceFn, useElementSize, useWindowSize, watchDebounced } from '@vueuse/core'
import { formatDistanceToNow } from 'date-fns'
import L, { type LatLngTuple, LeafletMouseEvent, Map, Marker, Polygon } from 'leaflet'
import { msgid, ngettext, t } from 'ttag'
import { v4 as uuid } from 'uuid'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, toRaw, watch } from 'vue'

import GeoFenceDrawingActionButtons from '@/components/geofence/GeoFenceDrawingActionButtons.vue'
import GeoFenceMapLayer from '@/components/geofence/GeoFenceMapLayer.vue'
import HazardExclusionDialog from '@/components/hazards/HazardExclusionDialog.vue'
import MapLayerSelector from '@/components/map/MapLayerSelector.vue'
import MapNorthIndicator from '@/components/map/MapNorthIndicator.vue'
import MapOverlaysDialog from '@/components/map/MapOverlaysDialog.vue'
import MapCenterControl from '@/components/MapCenterControl.vue'
import MapMeasureControl from '@/components/MapMeasureControl.vue'
import ContextMenu from '@/components/mission-planning/ContextMenu.vue'
import HomePositionSettingHelp from '@/components/mission-planning/HomePositionSettingHelp.vue'
import MeasureExtentInput from '@/components/mission-planning/MeasureExtentInput.vue'
import MissionEstimatesPanel from '@/components/mission-planning/MissionEstimates.vue'
import MissionPlacementToolbar, {
  PLACEMENT_TOOLBAR_FOOTPRINT,
} from '@/components/mission-planning/MissionPlacementToolbar.vue'
import MissionPlanningSidebar from '@/components/mission-planning/MissionPlanningSidebar.vue'
import ScanDirectionDial from '@/components/mission-planning/ScanDirectionDial.vue'
import SurveyShapeControls from '@/components/mission-planning/SurveyShapeControls.vue'
import SurveyVertexList from '@/components/mission-planning/SurveyVertexList.vue'
import UploadActionsButton from '@/components/mission-planning/UploadActionsButton.vue'
import WaypointConfigPanel from '@/components/mission-planning/WaypointConfigPanel.vue'
import MissionLibraryModal from '@/components/MissionLibraryModal.vue'
import PoiManager from '@/components/poi/PoiManager.vue'
import PoiMapArrows from '@/components/poi/PoiMapArrows.vue'
import RadialMenu, { type RadialMenuItem } from '@/components/RadialMenu.vue'
import SideConfigPanel from '@/components/SideConfigPanel.vue'
import TerrainPlanningDock from '@/components/terrain/TerrainPlanningDock.vue'
import { confirmRemoveBaseStation, useBaseStation } from '@/composables/baseStation/useBaseStation'
import { useBaseStationOverlay } from '@/composables/baseStation/useBaseStationOverlay'
import { useMissionPathSignalOverlay } from '@/composables/baseStation/useMissionPathSignalOverlay'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { useCustomTileProviders } from '@/composables/map/useCustomTileProviders'
import { useDragMeasureOverlay } from '@/composables/map/useDragMeasureOverlay'
import { useExternalMapMeshLayers } from '@/composables/map/useExternalMapMeshLayers'
import { useExternalMapOverlayLayers } from '@/composables/map/useExternalMapOverlayLayers'
import { useFenceDrawing } from '@/composables/map/useFenceDrawing'
import { useHazardOverlay } from '@/composables/map/useHazardOverlay'
import { useLiveMeasureOverlay } from '@/composables/map/useLiveMeasureOverlay'
import { useMapAutoResize } from '@/composables/map/useMapAutoResize'
import { useMapBoxZoom } from '@/composables/map/useMapBoxZoom'
import { useMapCenterFromUserLocation } from '@/composables/map/useMapCenterFromUserLocation'
import { provideMapContext } from '@/composables/map/useMapContext'
import { useMapMissionLayer } from '@/composables/map/useMapMissionLayer'
import { useMapOverlays } from '@/composables/map/useMapOverlays'
import { useMapPoiMarkers } from '@/composables/map/useMapPoiMarkers'
import { useMapTileLayers } from '@/composables/map/useMapTileLayers'
import { useMapTileLayerSelection } from '@/composables/map/useMapTileLayerSelection'
import { useMapVehicleMarker } from '@/composables/map/useMapVehicleMarker'
import { useMapVehiclePathLayer } from '@/composables/map/useMapVehiclePathLayer'
import { useMeasureExtentInput } from '@/composables/map/useMeasureExtentInput'
import { useMissionFenceBreaches } from '@/composables/map/useMissionFenceBreaches'
import { useMissionInsertion } from '@/composables/map/useMissionInsertion'
import { useMissionPlacement } from '@/composables/map/useMissionPlacement'
import { useRectangleHandles } from '@/composables/map/useRectangleHandles'
import { type SurveyPreview, useSurveyArrowOverlay } from '@/composables/map/useSurveyArrowOverlay'
import { useSurveyEdgeDragging } from '@/composables/map/useSurveyEdgeDragging'
import { type SurveyDrawShape, useSurveyRectangleDrawing } from '@/composables/map/useSurveyRectangleDrawing'
import { useTouchDrawing } from '@/composables/map/useTouchDrawing'
import { useTrafficOverlay } from '@/composables/map/useTrafficOverlay'
import { useVertexAngleOverlay } from '@/composables/map/useVertexAngleOverlay'
import { useWaypointMarkerSize } from '@/composables/map/useWaypointMarkerSize'
import { goToMenuPage } from '@/composables/menuRouting'
import { useFenceMapInteraction } from '@/composables/mission-planning/useFenceMapInteraction'
import { useMissionPreflightChecks } from '@/composables/mission-planning/useMissionPreflightChecks'
import { useNextWaypointAltitude } from '@/composables/mission-planning/useNextWaypointAltitude'
import { useSnackbar } from '@/composables/snackbar'
import { useSurveyCompensation } from '@/composables/terrain/useSurveyCompensation'
import type { TerrainMissionEdit } from '@/composables/terrain/useTerrainDock'
import { useGeoFenceEditorDraft } from '@/composables/useGeoFenceEditorDraft'
import {
  clearAllSurveyAreas,
  removeSurveyAreaSquareMeters,
  setSurveyAreaSquareMeters,
  useMissionEstimates,
} from '@/composables/useMissionEstimates'
import { useMissionOperations } from '@/composables/useMissionOperations'
import { useOfflineTiles } from '@/composables/useOfflineTiles'
import { useUnitConversion, useUnitInput } from '@/composables/useUnitInput'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { MavCmd } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import type { MapLayerControl } from '@/libs/map/map-layer-control'
import type { NoiseTileOptions } from '@/libs/map/map-tile-fallback'
import { attachTileNoiseFallback, refreshNoiseFallbackTiles } from '@/libs/map/map-tile-fallback'
import type { OfflineTileLayer } from '@/libs/map/offline-tile-layer'
import { positionPanelNearBounds, screenBounds } from '@/libs/map/screen-placement'
import { applyLiveWaypointCoordinates } from '@/libs/map/survey-arrows'
import { isOverSurveyHandle } from '@/libs/map/survey-polygon-edges'
import {
  applyFollowZoomMode,
  applyMapCenterRequest,
  createGridOverlay,
  fitMapToWaypoints,
  mapPointerPositionFromClient,
  persistLiveMapView,
  recenterMapOnFollowTarget,
  singleStepZoomMapOptions,
  TargetFollower,
  WhoToFollow,
} from '@/libs/map/utils-map'
import { orderedSurveyPath, surveyEndpointEdgeBearing, surveyEntryCornerCount } from '@/libs/map/utils-map'
import type { VehicleTooltipState } from '@/libs/map/vehicle-tooltip'
import { vehicleTooltipContent } from '@/libs/map/vehicle-tooltip'
import {
  commandedCruiseSpeed,
  cruiseSpeedSettings,
  missionCruiseSpeed,
  validCruiseSpeed,
} from '@/libs/mission/cruise-speed'
import {
  bearingBetween,
  calculateHaversineDistance,
  centroidLatLng,
  polygonAreaSquareMeters,
} from '@/libs/mission/general-estimates'
import { PLANNABLE_VEHICLE_TYPES, vehicleTypeLabel } from '@/libs/mission/library'
import { endpointSplicePosition } from '@/libs/mission/planning-endpoints'
import { hasLivePlanningMission } from '@/libs/mission/planning-state'
import { degrees, escapeHtml, isTouchDevice, messageFromError, round, toPlain } from '@/libs/utils'
import { isAerialVehicle, vehicleMarkerImageUrl, vehicleModelUrl } from '@/libs/vehicle/vehicle-marker'
import router from '@/router'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useGeoFenceStore } from '@/stores/geoFence'
import { useHazardStore } from '@/stores/hazards'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useMissionStore } from '@/stores/mission'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import { SubMenuComponentName } from '@/types/general'
import type { HazardArea } from '@/types/hazards'
import {
  type CockpitMission,
  type MissionEstimatesSnapshot,
  type SavedMission,
  type Waypoint,
  type WaypointCoordinates,
  AltitudeReferenceType,
  ClosestSegmentInfo,
  ContextMenuTypes,
  IconDimensions,
  instanceOfCockpitMission,
  MarkerSizes,
  MissionCommand,
  MissionCommandType,
  Survey,
  SurveyPath,
} from '@/types/mission'

const missionStore = useMissionStore()
const vehicleStore = useMainVehicleStore()
const interfaceStore = useAppInterfaceStore()
const widgetStore = useWidgetManagerStore()
const baseStationStore = useBaseStation()
const fenceStore = useGeoFenceStore()
const fenceDraft = useGeoFenceEditorDraft()
const missionEstimates = useMissionEstimates()
const angleOverlay = useVertexAngleOverlay()
const dragMeasureOverlay = useDragMeasureOverlay(angleOverlay)
const surveyArrowOverlay = useSurveyArrowOverlay({
  surveys: () => surveysWithLiveWaypoints.value,
  previewPath: () => surveyPreviewPath.value,
  missionWaypoints: () => missionStore.currentPlanningWaypoints,
})

const { height: windowHeight } = useWindowSize()

const { showDialog, closeDialog } = useInteractionDialog()
const { openSnackbar } = useSnackbar()
const {
  isSavingOfflineTiles,
  savingLayerName,
  estimatedTotalMB,
  estimatedDownloadedMB,
  savePercentage,
  saveOfflineTiles,
} = useOfflineTiles({ showDialog, closeDialog, openSnackbar })

const clearMissionOnVehicle = (): void => {
  logUserAction('Cleared mission on vehicle')
  vehicleStore.clearMissions()
}

const MISSION_TOOLBOX_BAR_GAP_PX = 20
const calculatedHeight = computed(() => {
  const barsHeight = widgetStore.currentBottomBarHeightPixels + widgetStore.currentTopBarHeightPixels
  return `${windowHeight.value - barsHeight - 2 * MISSION_TOOLBOX_BAR_GAP_PX}px`
})

const uploadingMission = ref(false)
const missionUploadProgress = ref(0)
const hasUploadedMission = ref(false)

const defaultNavCommandsTemplate: MissionCommand[] = [
  {
    type: MissionCommandType.MAVLINK_NAV_COMMAND,
    command: MavCmd.MAV_CMD_NAV_WAYPOINT,
    param1: 0,
    param2: 5,
    param3: 0,
    param4: 999,
  },
]

const makeDefaultNavCommands = (): MissionCommand[] => defaultNavCommandsTemplate.map((c) => ({ ...c }))

const cloneCommands = (commands?: MissionCommand[]): MissionCommand[] => {
  if (commands && commands.length) {
    return commands.map((command) => ({ ...command }))
  }

  return makeDefaultNavCommands()
}

// Moving home on an armed vehicle changes where it returns to on return-to-home and failsafes mid-operation, so it is
// only done after the operator agrees.
const confirmHomeMoveIfArmed = async (): Promise<boolean> => {
  if (!vehicleStore.isArmed) return true
  let confirmed = false
  try {
    await showDialog({
      variant: 'text-only',
      title: t`Move the vehicle home?`,
      message: t`The vehicle is armed. Uploading will also move its home, where it returns to on return to home and failsafes, to the mission home you set.`,
      // Only the two buttons decide: a stray tap outside would otherwise upload without the home the operator set.
      persistent: true,
      maxWidth: '640px',
      actions: [
        { text: t`Keep current home`, action: () => undefined },
        {
          text: t`Move home`,
          class: 'bg-[#FFFFFF33]',
          action: () => {
            confirmed = true
          },
        },
      ],
    })
  } catch {
    return false
  } finally {
    closeDialog()
  }
  logUserAction(confirmed ? 'Confirmed moving the armed vehicle home' : 'Kept the armed vehicle home')
  return confirmed
}

// ArduPilot keeps its own home and replaces an uploaded mission's first item with it, so the planned home is set with
// a command of its own. That also moves the home marker and reads back where the vehicle settled it.
const sendPlannedHomeToVehicle = async (coordinates: WaypointCoordinates): Promise<void> => {
  try {
    await vehicleStore.setHomeWaypoint(coordinates, 0)
    missionStore.plannedHomeSetByOperator = false
  } catch (error) {
    console.error('The vehicle refused the mission home:', error)
    openSnackbar({
      message: t`Mission uploaded, but the vehicle did not take the new home. Set the mission home again and re-upload.`,
      variant: 'error',
    })
  }
}

const uploadMissionToVehicle = async (): Promise<void> => {
  if (!home.value) {
    showHomePositionNotSetDialog.value = true
    return
  }

  if (!(await confirmMissionUpload())) return
  const sendPlannedHome = missionStore.plannedHomeSetByOperator && (await confirmHomeMoveIfArmed())

  logUserAction('Uploaded mission to vehicle')
  uploadingMission.value = true
  missionUploadProgress.value = 0
  const missionItemsToUpload = await prepareMissionUpload(toPlain(missionStore.currentPlanningWaypoints))

  const loadingCallback = async (loadingPerc: number): Promise<void> => {
    missionUploadProgress.value = loadingPerc
  }

  const homeWaypoint: Waypoint = {
    id: uuid(),
    coordinates: home.value,
    altitude: 0,
    altitudeReferenceType: currentWaypointAltitudeRefType.value,
    commands: makeDefaultNavCommands(),
  }

  missionItemsToUpload.unshift(homeWaypoint)

  // An empty speed field sends nothing, so the vehicle keeps the speed its own parameters define.
  const cruiseSpeedToCommand = validCruiseSpeed(localCruiseSpeed.value)
  if (missionItemsToUpload.length > 1) {
    const firstMissionItem = missionItemsToUpload[1]
    const existing = Array.isArray(firstMissionItem.commands) ? firstMissionItem.commands : []

    // A mission downloaded from the vehicle still carries the speed command an earlier upload added.
    firstMissionItem.commands = existing.filter((cmd) => cmd.command !== MavCmd.MAV_CMD_DO_CHANGE_SPEED)
    if (cruiseSpeedToCommand !== null) {
      firstMissionItem.commands.push({
        type: MissionCommandType.MAVLINK_NAV_COMMAND,
        command: MavCmd.MAV_CMD_DO_CHANGE_SPEED,
        param1: 1,
        param2: cruiseSpeedToCommand,
        param3: -1,
        param4: 0,
      })
    }
  }

  try {
    if (!vehicleStore.isVehicleOnline) {
      throw t`Vehicle is not online.`
    }
    await vehicleStore.uploadMission(missionItemsToUpload, loadingCallback)
    // Commit the local cruise speed back to the store so the chosen value persists across sessions and mission restarts.
    missionStore.defaultCruiseSpeed = cruiseSpeedToCommand
    missionStore.cruiseSpeed = cruiseSpeedToCommand
    if (sendPlannedHome) {
      await sendPlannedHomeToVehicle(homeWaypoint.coordinates)
    } else {
      // Read the home back so the map shows the one the vehicle holds. Not awaited, as the upload is done either way
      // and the map only needs the answer whenever it arrives.
      vehicleStore.fetchHomeWaypoint({ fresh: true }).catch(() => undefined)
    }
    // Keep the uploaded mission on the planner (draft) and store a restorable snapshot so quick edits
    // don't require re-downloading it from the vehicle.
    missionStore.setLastUploadedMission(buildCurrentMissionSnapshot())
    const message = t`Go to Flight Mode and click the “play” button to start the mission.`

    if (missionStore.alwaysSwitchToFlightMode) {
      router.push('/')
      missionStore.bumpVehicleMissionRevision(missionItemsToUpload)
      return
    }
    showDialog({
      variant: 'success',
      title: t`Mission upload succeeded`,
      message,
      persistent: false,
      timer: undefined,
      maxWidth: '750px',
      actions: [
        { text: t`Close`, color: 'white', action: closeDialog },
        {
          text: t`Always switch to Flight Mode`,
          color: 'white',
          action: () => {
            missionStore.alwaysSwitchToFlightMode = true
            openSnackbar({
              variant: 'info',
              message: t`You will be switched to Flight Mode automatically in the future. To change this, go to Mission Planning settings.`,
              duration: 5000,
            })
            router.push('/')
          },
        },
        { text: t`Switch to Flight Mode`, color: 'white', action: () => router.push('/') },
      ],
    })
    hasUploadedMission.value = true
    missionStore.bumpVehicleMissionRevision(missionItemsToUpload)
  } catch (error) {
    showDialog({
      variant: 'error',
      title: t`Mission upload failed`,
      message: messageFromError(error),
      timer: 3000,
      persistent: false,
    })
    hasUploadedMission.value = false
  } finally {
    uploadingMission.value = false
  }
}

// Allow fetching missions
const downloadMissionFromVehicle = async (): Promise<void> => {
  logUserAction('Downloaded mission from vehicle')
  missionStore.pushUndoSnapshot()
  clearCurrentMission()
  loading.value = true
  fetchingMission.value = true

  const loadingCallback = async (loadingPerc: number): Promise<void> => {
    missionFetchProgress.value = loadingPerc
  }
  try {
    const missionItemsInVehicle = await vehicleStore.fetchMission(loadingCallback)
    missionItemsInVehicle.forEach((wp: Waypoint, index) => {
      if (index === 0) {
        home.value = wp.coordinates
        missionStore.plannedHomeSetByOperator = false
      }
      if (index > 0) {
        missionStore.currentPlanningWaypoints.push(wp)
        addWaypointMarker(wp)
      }
    })
    updateWaypointMarkers()
    // The upload rewrites the speed command from the field, so the field starts from the one the mission carries.
    missionStore.plannedCruiseSpeed = commandedCruiseSpeed(missionItemsInVehicle[1]?.commands ?? [])

    openSnackbar({ variant: 'success', message: t`Mission download succeeded!`, duration: 3000 })
  } catch (error) {
    const errorMessage = messageFromError(error)
    openSnackbar({ variant: 'error', message: t`Mission download failed: ${errorMessage}`, duration: 5000 })
  } finally {
    loading.value = false
    fetchingMission.value = false
  }
}

const planningMap = shallowRef<Map | undefined>()
const layerSelectorControl = shallowRef<MapLayerControl>()
const mapContext = provideMapContext()
const { mapReady } = mapContext
const { observe: observeMapResize } = useMapAutoResize()

// Syncs user-loaded GeoTIFF overlays (sonar/bathymetry surveys) onto the planning map
const mapOverlays = useMapOverlays()
const overlayLoadingIds = mapOverlays.loadingIds
const overlaysDialogOpen = ref(false)

// Draws the overlays external software (BlueOS extensions, embedded pages) sent onto the planning map
const { init: initExternalOverlayLayers, destroy: destroyExternalOverlayLayers } = useExternalMapOverlayLayers()

// Draws the meshes external software (BlueOS extensions, embedded pages) sent onto the planning map
const { init: initExternalMeshLayers, destroy: destroyExternalMeshLayers } = useExternalMapMeshLayers()

// Draws the coastline, restricted-area and airspace advisories the operator has loaded
const { initHazardOverlay, destroyHazardOverlay, shownHazardAreaAt } = useHazardOverlay()
const hazardStore = useHazardStore()
const contextMenuHazardArea = ref<HazardArea>()
const exclusionDialogArea = ref<HazardArea>()

// Registers user-defined custom tile providers (URL templates and imported archives) as selectable base layers
const { init: initCustomTileProviders, destroy: destroyCustomTileProviders } = useCustomTileProviders()

// Draws the aircraft and vessels Cockpit is tracking around the vehicle
const { initTrafficOverlay } = useTrafficOverlay()

// Frame the map on a GeoTIFF overlay when requested from the configuration panel
watch(
  () => missionStore.mapOverlayFocusRequest.revision,
  () => mapOverlays.zoomToOverlay(missionStore.mapOverlayFocusRequest.id)
)

useBaseStationOverlay(planningMap, mapReady)

const mapCenter = ref<WaypointCoordinates>(missionStore.userLastMapCenter ?? missionStore.defaultMapCenter)
const zoom = ref(missionStore.userLastMapZoom ?? missionStore.defaultMapZoom)
const followerTarget = ref<string | undefined>(undefined)
const {
  altitude: currentWaypointAltitude,
  referenceType: currentWaypointAltitudeRefType,
  reset: resetWaypointAltitude,
  adopt: adoptWaypointAltitude,
  settle: settlePlacedWaypoint,
} = useNextWaypointAltitude()
const availableFrames = Object.values(AltitudeReferenceType).map((value: AltitudeReferenceType) => ({
  name: value,
  value,
}))
const plannedVehicleTypeItems = PLANNABLE_VEHICLE_TYPES

const onPlannedVehicleTypeChange = (value?: MavType): void => {
  logUserAction(`Selected "${vehicleTypeLabel(value)}" as the planning vehicle type`)
}
const waypointMarkers = shallowRef<{ [id: string]: Marker }>({})
const planningMode = ref<'mission' | 'geofence'>('mission')

watch(
  () => fenceDraft.isDrawingPolygon,
  (drawing) => {
    if (!drawing) {
      clearFencePolygonDrawingArtifacts()
      clearLiveMeasure()
    }
    setMapCursor()
  }
)

watch(
  () => fenceDraft.isDrawingCircle,
  (drawing) => {
    if (!drawing) {
      clearPendingFenceCircleArtifacts()
      clearLiveMeasure()
    }
    setMapCursor()
  }
)
const isCreatingSimplePath = ref(false)
const contextMenuVisible = ref(false)
const contextMenuPosition = ref({ x: 0, y: 0 })
const contextMenuNearestSegmentIndex = ref<number | null>(null)
const currentCursorGeoCoordinates = ref<[number, number] | null>(null)
const confirmButtonStyle = ref<Record<string, string>>({})
const surveyPolygonVertexesPositions = ref<L.LatLng[]>([])
const isCreatingSurvey = ref(false)
const isDrawingSurveyPolygon = ref(false)
const selectedSurveyId = ref<string>('')
const surveyPolygonLayers = ref<{ [key: string]: Polygon }>({})
const lastSelectedSurveyId = ref('')
const surveys = computed(() => missionStore.currentPlanningSurveys)

const surveysWithLiveWaypoints = computed<Survey[]>(() =>
  applyLiveWaypointCoordinates(surveys.value, missionStore.currentPlanningWaypoints)
)
const undoIsInProgress = ref(false)
const undoWaypointInsertIndex = ref<number | null>(null)
const undoSurveyInsertIndex = ref<number | null>(null)
let dragStartLatLng: L.LatLng | null = null
let polygonLatLngsAtDragStart: L.LatLng[] = []
const surveyPolygonUndoStack: L.LatLng[][] = []
const surveyPolygonRedoStack: L.LatLng[][] = []
let undoLimitShown = false
let redoLimitShown = false

// Fence drawing helpers live in the dedicated composable. The exposed
// `fencePolygonVertexesPositions` ref is what the template guards and the
// confirm-button repositioning watch react to; the rest of the API drives
// the click handlers, the confirm button and the cleanup paths below.
const {
  polygonVertexesPositions: fencePolygonVertexesPositions,
  addPolygonPoint: addFencePolygonPoint,
  finishPolygonDrawing: onFinishFencePolygonDrawing,
  clearPolygonDrawingArtifacts: clearFencePolygonDrawingArtifacts,
  setPendingCircleCenter: setPendingFenceCircleCenter,
  updatePendingCircleLayer: updatePendingFenceCircleLayer,
  clearPendingCircleArtifacts: clearPendingFenceCircleArtifacts,
} = useFenceDrawing({
  map: planningMap,
  formatArea: (m2) => missionEstimates.formatArea(m2),
  makeAreaMarker: (at, text) => makeAreaMarker(at, text),
  addAreaToMeasureLayer: (m) => addAreaToMeasureLayer(m),
})

const { handleFenceKeyDown, onFenceMapClick } = useFenceMapInteraction({
  planningMode,
  addFencePolygonPoint,
  setPendingFenceCircleCenter,
  clearLiveMeasure: () => clearLiveMeasure(),
})

const pushSurveyPolygonSnapshot = (): void => {
  surveyPolygonUndoStack.push(surveyPolygonVertexesPositions.value.map((ll) => ll.clone()))
  surveyPolygonRedoStack.length = 0
}

const clearSurveyPolygonUndoStack = (): void => {
  surveyPolygonUndoStack.length = 0
  surveyPolygonRedoStack.length = 0
}

const extentInput = useMeasureExtentInput({
  shortcutFocus: () => {
    if (isSizingRectangle.value) return 'width'
    return currentMeasureAnchor() ? 'segment' : null
  },
  onOpened: () => refreshLiveMeasureOnMapMove(),
})
const {
  extentBoxes,
  extentInputsOpen,
  openExtentInputs,
  focusExtentInput,
  closeExtentInputs,
  clearExtentValues,
  setExtentTarget,
  setExtentValue,
  applyExtent,
  isExtentCleared,
  projectToLockedExtent,
  initExtentInputs,
} = extentInput

const {
  shape: surveyDrawShape,
  isSizingRectangle,
  heldRectangleVertices,
  rectangleHandles,
  dimensions: surveyRectangleDimensions,
  setShape: setSurveyDrawShape,
  consumeSurveyClick,
  applyDimensions: applySurveyRectangleDimensions,
  freezeSizingRectangle,
  releaseLinesAngle: releaseSurveyLinesAngle,
  cancelSizing: cancelSurveyRectangleSizing,
  initRectangleDrawing,
} = useSurveyRectangleDrawing({
  vertices: surveyPolygonVertexesPositions,
  extentInput,
  onBeforeVerticesReplaced: pushSurveyPolygonSnapshot,
  onRectangleDrawn: (linesAngle) => {
    isDrawingSurveyPolygon.value = false
    surveyLinesAngle.value = linesAngle
    rebuildSurveyPolygonFromPositions()
  },
  onRectangleResized: (linesAngle) => {
    if (linesAngle !== null) surveyLinesAngle.value = linesAngle
    rebuildSurveyPolygonFromPositions()
  },
  onShapeChanged: () => {
    if (!isDrawingSurveyPolygon.value || surveyPolygonVertexesPositions.value.length === 0) return
    pushSurveyPolygonSnapshot()
    clearSurveyPath()
  },
})

// A rectangle taken hold of is resized by its edges before it is even fixed, so the shape those edges belong to
// is the one being placed while there is one, and the draft polygon otherwise.
const surveyEdgeVertices = computed(() =>
  isSizingRectangle.value ? heldRectangleVertices.value : surveyPolygonVertexesPositions.value
)

const {
  isEdgePressed: isPressingSurveyEdge,
  isDraggingEdge: isDraggingSurveyEdge,
  initEdgeDragging,
  destroyEdgeDragging,
} = useSurveyEdgeDragging({
  vertices: surveyEdgeVertices,
  isEditable: () => isCreatingSurvey.value && surveyEdgeVertices.value.length >= 3,
  onDragStart: () => {
    if (!isSizingRectangle.value) pushSurveyPolygonSnapshot()
  },
  onEdgeMoved: (corners) => applyDraftCorners(corners),
  onDragEnd: (moved) => {
    if (!moved) return
    ignoreNextClick = true
    createSurveyPath()
  },
})

const { isDraggingHandle: isDraggingRectangleHandle, initRectangleHandles } = useRectangleHandles({
  target: rectangleHandles,
  apply: freezeSizingRectangle,
  onDragEnd: (moved) => {
    if (!moved) return
    ignoreNextClick = true
    createSurveyPath()
  },
})

// A press that is already dragging one of the map's own handles belongs to that drag, so every gesture bound to the
// planning map has to stay out of it.
const isDraggingMapHandle = (): boolean =>
  isPressingSurveyEdge.value ||
  isDraggingMarker.value ||
  isDraggingSurveyVertex.value ||
  isDraggingRectangleHandle.value

const {
  pendingPoint: pendingDrawnPoint,
  clearPendingPoint,
  swallowsClick: touchDrawingSwallowsClick,
  initTouchDrawing,
  destroyTouchDrawing,
} = useTouchDrawing({
  // An area is drawn with the finger from its very first corner, a path only once it has a waypoint to draw from.
  drawsWithOneFinger: () =>
    (isCreatingSurvey.value && isDrawingSurveyPolygon.value) ||
    (isCreatingSimplePath.value && currentMeasureAnchor() !== null),
  confirmLabel: () => (isSizingRectangle.value ? 'survey size' : 'point'),
  hasAnchor: () => currentMeasureAnchor() !== null,
  isBlocked: isDraggingMapHandle,
  placePoint: (latlng) => placeDrawnPoint(latlng),
})

const { initMapBoxZoom } = useMapBoxZoom({
  onBoxStart: () => {
    targetFollower.setBoxPress(true)
    if (contextMenuVisible.value) hideContextMenu()
  },
  onBoxEnd: () => {
    targetFollower.setBoxPress(false)
  },
  onBoxCommit: () => targetFollower.unFollow(),
  isBlocked: () =>
    isDraggingMapHandle() ||
    isCreatingSimplePath.value ||
    isCreatingSurvey.value ||
    isPlacingMission.value ||
    isDraggingPolygon.value ||
    contextMenuVisible.value,
})

let ignoreNextClick = false
const selectedWaypoint = ref<Waypoint | undefined>(undefined)
const contextMenuType = ref<ContextMenuTypes>('map')
const cursorCoordinates = ref<[number, number] | null>(null)
const accessingSurveyContextMenu = ref(false)
const isDraggingPolygon = ref(false)
const isDraggingMarker = ref(false)
const isDraggingSurveyVertex = ref(false)

// The live preview is rebuilt on every pointer move of a reshape, so a polygon that is momentarily too thin for
// its line spacing must not raise the no-valid-path warning until the gesture is released.
const isReshapingSurveyPolygon = computed(
  () =>
    isDraggingSurveyVertex.value ||
    isDraggingPolygon.value ||
    isDraggingSurveyEdge.value ||
    isDraggingRectangleHandle.value
)

const showHomePositionNotSetDialog = ref(false)
const fetchingMission = ref(false)
const missionFetchProgress = ref(0)
const loading = ref(false)
const showMissionCreationTips = ref(missionStore.showMissionCreationTips)
const countdownToHideTips = ref<number | undefined>(undefined)
const isSurfaceBoat = computed(() => vehicleStore.vehicleType === MavType.MAV_TYPE_SURFACE_BOAT)

// The waypoint/survey panel and the base station panel both occupy the right edge, so the
// last one opened takes it.
const rightPanelShowsMissionConfig = computed(
  () => interfaceStore.configPanelVisible && (isCreatingSurvey.value || selectedWaypoint.value !== undefined)
)
watch(
  () => baseStationStore.configPanelOpen,
  (isOpen) => {
    if (isOpen && rightPanelShowsMissionConfig.value) interfaceStore.configPanelVisible = false
  }
)
watch(rightPanelShowsMissionConfig, (showsMissionConfig) => {
  if (showsMissionConfig) baseStationStore.configPanelOpen = false
})

const localCruiseSpeed = computed({
  get: () => missionStore.plannedCruiseSpeed,
  set: (value: number | null) => {
    missionStore.plannedCruiseSpeed = value
  },
})

const cruiseSpeedStatus = computed<'invalid' | 'unchanged' | 'valid'>(() => {
  const value = localCruiseSpeed.value
  if (value === null) return 'unchanged'
  if (!Number.isFinite(value) || value <= 0 || value > 3) return 'invalid'
  return 'valid'
})
const isSettingHomeWaypoint = ref(false)
const downloadMenuOpen = ref(false)
const gridLayer = shallowRef<L.LayerGroup | undefined>(undefined)
let esriLayer: OfflineTileLayer | undefined
let osmLayer: OfflineTileLayer | undefined
const nearMissionPathTolerance = 16 // in pixels
const waypointPickToleranceInPixels = 10
const measureLayer = shallowRef<L.LayerGroup | null>(null)
// Last cursor event kept so the live measure can be re-rendered while the map pans (no mousemove fires then)
let lastMeasureCursor: L.LeafletMouseEvent | null = null
const surveyAreaMarkers = shallowRef<Record<string, L.Marker>>({})
const liveSurveyAreaMarker = shallowRef<L.Marker | null>(null)

const home = computed({
  get: () => missionStore.plannedHomePosition,
  set: (value: WaypointCoordinates | undefined) => {
    missionStore.plannedHomePosition = value
  },
})

const {
  initLiveMeasure,
  renderLiveMeasure,
  clearLiveMeasure: clearMeasureOverlay,
  setLiveMeasureAnchor,
  setLiveMeasureTyping,
  refreshLiveMeasureOnMapMove,
  destroyLiveMeasure,
} = useLiveMeasureOverlay({
  redraw: (latlng, containerPoint) => {
    if (lastMeasureCursor) handleMapMouseMove({ ...lastMeasureCursor, latlng, containerPoint })
  },
  cursorPosition: () => L.point(cursorLivePositionX.value, cursorLivePositionY.value),
  heldPoint: () => pendingDrawnPoint.value,
  onTagPressed: () => {
    if (extentInputsOpen.value) {
      focusExtentInput('segment')
      return
    }
    logUserAction('Opened the distance field from the measure tag')
    openExtentInputs('segment')
    // A touch never moves a cursor, so the field is placed against the measure the tag is already showing.
    refreshLiveMeasureOnMapMove()
  },
  onTagTapped: () => focusExtentInput('segment'),
})

watch(extentInputsOpen, (open) => setLiveMeasureTyping(open))
// A point left waiting is what stands the tag clear of the pointer, so the tag is redrawn as it comes and goes.
watch(pendingDrawnPoint, () => refreshLiveMeasureOnMapMove())

const clearLiveMeasure = (): void => {
  clearMeasureOverlay()
  angleOverlay.clearVertexAngles()
  clearPendingPoint()
  // An extent typed for the segment just drawn does not carry over to the next one, which starts free again.
  setExtentTarget('segment', null)
  clearExtentValues()
  lastMeasureCursor = null
}

const currentMeasureAnchor = (): L.LatLng | null => {
  if (!planningMap.value) return null
  if (isCreatingSimplePath.value && missionStore.currentPlanningWaypoints.length > 0) {
    // Anchor at index 0 when the session was started near the start endpoint, so subsequent
    // inserts extend the path outward from whichever waypoint sits at the start of the array.
    const wps = missionStore.currentPlanningWaypoints
    const anchor = pendingSimplePathInsertIndex.value !== null ? wps[0] : wps[wps.length - 1]
    if (!anchor) return null
    return L.latLng(anchor.coordinates[0], anchor.coordinates[1])
  }
  if (isCreatingSurvey.value && surveyPolygonVertexesPositions.value.length > 0) {
    const last = surveyPolygonVertexesPositions.value[surveyPolygonVertexesPositions.value.length - 1]
    return L.latLng(last.lat, last.lng)
  }
  if (fenceDraft.isDrawingPolygon && fencePolygonVertexesPositions.value.length > 0) {
    const last = fencePolygonVertexesPositions.value[fencePolygonVertexesPositions.value.length - 1]
    return L.latLng(last.lat, last.lng)
  }
  if (fenceDraft.isDrawingCircle && fenceDraft.pendingCircleCenter) {
    return L.latLng(fenceDraft.pendingCircleCenter[0], fenceDraft.pendingCircleCenter[1])
  }

  return null
}

// Point before the measure anchor, used to measure the angle the segment being drawn makes with the previous one.
const currentMeasurePrevAnchor = (): L.LatLng | null => {
  if (!planningMap.value) return null
  if (isCreatingSimplePath.value && missionStore.currentPlanningWaypoints.length > 1) {
    const wp = missionStore.currentPlanningWaypoints[missionStore.currentPlanningWaypoints.length - 2]
    return L.latLng(wp.coordinates[0], wp.coordinates[1])
  }
  if (isCreatingSurvey.value && surveyPolygonVertexesPositions.value.length > 1) {
    const vertex = surveyPolygonVertexesPositions.value[surveyPolygonVertexesPositions.value.length - 2]
    return L.latLng(vertex.lat, vertex.lng)
  }

  return null
}

const placeSurveyPolygonPoint = (latlng: L.LatLng): void => {
  const consumedByRectangle = consumeSurveyClick(latlng)
  if (!consumedByRectangle) addSurveyPoint(latlng)
  // The rectangle's first corner is down, so the edge it raises can be typed rather than drawn. On touch the box
  // is left to be asked for by tapping the tag, since it has no keyboard waiting behind it.
  const placedFirstCorner = !consumedByRectangle && surveyPolygonVertexesPositions.value.length === 1
  const offersTyping = !isTouchDevice() && surveyDrawShape.value === 'rectangle' && placedFirstCorner
  if (offersTyping && !extentInputsOpen.value) openExtentInputs('segment')
  clearLiveMeasure()
}

// The waypoint a click at this spot picks up instead of adding to, if any.
const waypointMarkerNear = (latlng: L.LatLng): L.Marker | undefined => {
  const map = planningMap.value
  if (!map) return undefined

  const point = map.latLngToContainerPoint(latlng)
  return Object.values(waypointMarkers.value).find(
    (marker) => point.distanceTo(map.latLngToContainerPoint(marker.getLatLng())) < waypointPickToleranceInPixels
  )
}

// A waypoint only goes down where a click would put one, whichever gesture asked for it: not on top of an
// existing waypoint, and not while a context menu or the waypoint panel is taking the interaction.
const canAddWaypointAt = (latlng: L.LatLng): boolean =>
  !waypointMarkerNear(latlng) && !contextMenuVisible.value && !interfaceStore.configPanelVisible

// Lays a point down wherever the drawing is: a corner of the survey area, or the next waypoint of the path.
const placeDrawnPoint = (latlng: L.LatLng): boolean => {
  if (isCreatingSurvey.value && isDrawingSurveyPolygon.value) {
    placeSurveyPolygonPoint(latlng)
    return true
  }
  if (isCreatingSimplePath.value && canAddWaypointAt(latlng)) {
    const insertIndex = pendingSimplePathInsertIndex.value
    addWaypoint(
      [latlng.lat, latlng.lng],
      currentWaypointAltitude.value,
      currentWaypointAltitudeRefType.value,
      undefined,
      insertIndex ?? undefined
    )
    updateWaypointMarkers()
    clearLiveMeasure()
    return true
  }

  return false
}

// Enter takes the typed distance as the point itself, so a segment can be laid down without aiming a click at it.
const applyTypedSegment = (latlng: L.LatLng): void => {
  const cursorBeforePlacing = lastMeasureCursor
  if (!placeDrawnPoint(latlng)) return

  // A key press leaves the pointer where it was, so the cursor the measure was following is handed back and the
  // next segment is drawn from the point just laid rather than waiting for the mouse to move.
  lastMeasureCursor = cursorBeforePlacing
  refreshLiveMeasureOnMapMove()
}

const isMeasuringSegment = (): boolean => {
  const draggingExistingNode = isDraggingMarker.value || isDraggingPolygon.value || isDraggingSurveyEdge.value
  if (draggingExistingNode || isSizingRectangle.value) return false

  return (
    isCreatingSimplePath.value ||
    (isCreatingSurvey.value && isDrawingSurveyPolygon.value) ||
    fenceDraft.isDrawingPolygon ||
    (fenceDraft.isDrawingCircle && !!fenceDraft.pendingCircleCenter)
  )
}

// `evt` is optional so callers triggered without a mousemove (e.g. right after a context-menu
// action) can still draw the line; hover hit-testing (against survey handles or the last
// waypoint) is skipped in that case.
const renderMeasureOverlay = (cursorLatLng: L.LatLng, evt: L.LeafletMouseEvent | null): void => {
  if (!planningMap.value) return

  if (evt) lastMeasureCursor = evt

  const anchor = currentMeasureAnchor()
  if (!anchor || !isMeasuringSegment()) {
    clearMeasureOverlay()
    angleOverlay.clearVertexAngles()
    // No segment is being drawn, so there is nothing left for a typed distance to apply to.
    closeExtentInputs()
    return
  }

  // A typed distance holds the segment's length, so only its direction is still read off the cursor.
  const cursor = projectToLockedExtent('segment', anchor, cursorLatLng)
  // Measured the way the panel and the estimates measure, so a typed extent reads back as the number that was
  // typed instead of leaflet's 0.1% smaller earth.
  const dist = calculateHaversineDistance([anchor.lat, anchor.lng], [cursor.lat, cursor.lng])

  const hidePill = (evt && (isOverSurveyHandle(evt.originalEvent?.target) || isOverLastWaypointMarker(evt))) || dist < 1 // hide if closer than 1 meter to last wp on the array

  renderLiveMeasure({
    from: anchor,
    to: cursor,
    distanceInMeters: dist,
    bearingInDegrees: bearingBetween([anchor.lat, anchor.lng], [cursor.lat, cursor.lng]),
    hidesTag: hidePill,
    clearsLength: isExtentCleared('segment'),
    // Only a point already dragged out and left waiting has the tag standing clear of the pointer that drew it.
    tagTakesPresses: pendingDrawnPoint.value !== null,
  })

  setExtentTarget('segment', {
    label: 'distance',
    from: anchor,
    to: cursor,
    liveValue: dist,
    refresh: refreshLiveMeasureOnMapMove,
    apply: () => applyTypedSegment(cursor),
  })

  const prevAnchor = currentMeasurePrevAnchor()
  if (prevAnchor && !hidePill) {
    angleOverlay.renderVertexAngle([prevAnchor.lat, prevAnchor.lng], [anchor.lat, anchor.lng], [cursor.lat, cursor.lng])
  } else {
    angleOverlay.clearVertexAngles()
  }

  if (fenceDraft.isDrawingCircle && fenceDraft.pendingCircleCenter) {
    fenceDraft.setPendingCircleRadius(dist)
    updatePendingFenceCircleLayer()
  }
}

const handleMapMouseMove = (e: L.LeafletMouseEvent): void => {
  renderMeasureOverlay(e.latlng, e)
}

// A tap on the tag is echoed by a mouse move the browser raises over it, which would aim the line at the tag
// and take the tag itself out from under the finger before the tap is through.
const onMapMouseMove = (e: L.LeafletMouseEvent): void => {
  const movedOver = e.originalEvent?.target as HTMLElement | null
  if (movedOver?.closest?.('.live-measure-pill')) return

  handleMapMouseMove(e)
}

const saveEsri = (): void => {
  logUserAction('Saved visible Esri map tiles')
  if (planningMap.value && esriLayer) saveOfflineTiles(planningMap.value, esriLayer, 'Esri')
  downloadMenuOpen.value = false
}
const saveOSM = (): void => {
  logUserAction('Saved visible OSM map tiles')
  if (planningMap.value && osmLayer) saveOfflineTiles(planningMap.value, osmLayer, 'OSM')
  downloadMenuOpen.value = false
}

// Grid overlay functions for mission planning view
const createGridOverlayLocal = (): void => {
  if (!planningMap.value) return

  try {
    gridLayer.value = createGridOverlay(planningMap.value, gridLayer.value as L.LayerGroup)
  } catch (error) {
    console.error('Failed to create grid overlay:', error)
  }
}

const removeGridOverlayLocal = (): void => {
  if (gridLayer.value && planningMap.value) {
    planningMap.value.removeLayer(gridLayer.value as L.LayerGroup)
    gridLayer.value = undefined
  }
}

// Standard Leaflet scale control
const scaleControl = L.control.scale({
  position: 'bottomright',
  metric: true,
  imperial: false,
  maxWidth: 100,
})

const createScaleControl = (): void => {
  if (!planningMap.value) return

  // Remove existing scale control
  removeScaleControl()

  // Add standard Leaflet scale control
  scaleControl.addTo(planningMap.value)
}

const removeScaleControl = (): void => {
  if (planningMap.value) {
    try {
      planningMap.value.removeControl(scaleControl)
    } catch (e) {
      // Control might not be added yet, ignore error
    }
  }
}

// Creates an overlay on the map so elements can be added without interfering with the main map components and events
let mapActionsOverlayEl: HTMLDivElement | null = null
let mapActionsKnobEl: HTMLDivElement | null = null
let mapActionsKnobSegmentIndex: number | null = null
let knobShowTimer: number | null = null
let knobFadeOutTimer: number | null = null
let lastHoverSegmentIndex: number | null = null
let knobPendingShow = false
const segmentRadialMenuVisible = ref(false)
const segmentRadialMenuPosition = ref({ x: 0, y: 0 })
const segmentRadialMenuItems: RadialMenuItem[] = [
  { icon: 'mdi-vector-polyline', tooltip: t`Add waypoint` },
  { icon: 'mdi-transit-connection-variant', tooltip: t`Insert survey here` },
  { icon: 'mdi-bookshelf', tooltip: t`Insert mission from library here` },
]
const segmentSurveyInsertIndex = ref<number | null>(null)
const pendingSegmentInsertIndex = ref<number | null>(null)
// Non-null when simple-path mode was started from the context menu near the start endpoint.
// While set, every click inserts at this index (typically `0`) so the path extends outward from
// the start. Reset to null when leaving simple-path mode.
const pendingSimplePathInsertIndex = ref<number | null>(null)

const isCtrlDown = ref(false)
const isShiftDown = ref(false)
const cursorLivePositionX = ref(0)
const cursorLivePositionY = ref(0)
const cursorSymbol = computed(() => (isCtrlDown.value ? '+' : isShiftDown.value ? '−' : ''))
const showCursorDeco = computed(() => isCtrlDown.value || isShiftDown.value)

let cursorDecoEl: HTMLDivElement | null = null
let setHomeOnFirstClick: ((e: L.LeafletMouseEvent) => void) | null = null

watch(showMissionCreationTips, (newVal) => {
  if (!newVal) {
    countdownToHideTips.value = 10
    const interval = setInterval(() => {
      if (countdownToHideTips.value && countdownToHideTips.value > 0) {
        countdownToHideTips.value--
      }
      if (countdownToHideTips.value === 0) {
        clearInterval(interval)
        countdownToHideTips.value = undefined
      }
    }, 1000)
  }
})

const handleDoNotShowTipsAgain = (): void => {
  logUserAction('Dismissed mission creation tips permanently')
  countdownToHideTips.value = undefined
  missionStore.showMissionCreationTips = false
  openSnackbar({
    variant: 'info',
    message: t`Mission checklist will not be shown again. You can enable them back in the settings.`,
    duration: 5000,
  })
}

const handleAddHomeWaypointByClick = (): void => {
  if (home.value !== undefined) return
  logUserAction('Started setting the mission home')
  isSettingHomeWaypoint.value = true
  openSnackbar({
    variant: 'info',
    message: t`Click anywhere on the map to set the mission home`,
    duration: 5000,
  })
}

const goToFlightView = (): void => {
  logUserAction('Navigated to Flight view')
  router.push('/')
}

const handleOpenMissionSettings = (): void => {
  logUserAction('Opened mission settings')
  goToMenuPage(SubMenuComponentName.SettingsMission)
}

const poiManagerRef = ref<InstanceType<typeof PoiManager> | null>(null)
useMapPoiMarkers(planningMap, {
  iconClassName: 'poi-marker-icon',
  tooltipClassName: 'poi-tooltip',
  onClick: (poi) => poiManagerRef.value?.openDialog(undefined, poi),
})

const clearCurrentMission = (options?: {
  /**
   * Whether to assign a new automatic name and reset the mission start time. Defaults to true.
   */
  startNewMission?: boolean
}): void => {
  missionStore.clearMission(options)
  missionStore.clearUndoStack()
  resetWaypointAltitude()
  Object.values(waypointMarkers.value).forEach((marker) => {
    planningMap.value?.removeLayer(marker)
  })
  waypointMarkers.value = {}
  removeMissionPathSignalLayer()
  clearSurveyPath()
  selectedSurveyId.value = ''
  lastSelectedSurveyId.value = ''
  undoWaypointInsertIndex.value = null
  undoSurveyInsertIndex.value = null
  segmentSurveyInsertIndex.value = null
  clearSurveyPolygonUndoStack()
  interfaceStore.configPanelVisible = false
  clearLiveMeasure()
  clearAllSurveyAreas()
}

const openCLearMissionDialog = (): void => {
  logUserAction('Opened clear-mission dialog')
  showDialog({
    message: t`Clear current mission?`,
    maxWidth: '400px',
    variant: 'warning',
    persistent: false,
    actions: [
      {
        text: t`Cancel`,
        action: () => {
          closeDialog()
        },
      },
      {
        text: t`Clear`,
        action: () => {
          logUserAction('Cleared current mission')
          clearCurrentMission()
          closeDialog()
          openSnackbar({
            variant: 'success',
            message: t`Current mission cleared`,
          })
        },
      },
    ],
  })
}

const enableUndoForCurrentSurvey = computed(() => {
  return surveys.value.some((s) => s.id === selectedSurveyId.value)
})

const selectedSurvey = computed(() => {
  return surveys.value.find((survey) => survey.id === selectedSurveyId.value)
})

// Entrance and exit waypoints of every survey, coloured green in their marker markup so the state survives
// any icon re-render instead of being patched onto the DOM after the fact.
const surveyEntryExitWaypointIds = computed(() => {
  const ids = new Set<string>()
  surveys.value.forEach((survey) => {
    const first = survey.waypoints[0]
    const last = survey.waypoints.at(-1)
    if (first) ids.add(first.id)
    if (last) ids.add(last.id)
  })
  return ids
})

const addSurvey = (survey: Survey): void => {
  surveys.value.push(survey)
}

const updateSurvey = (id: string, updatedSurvey: Partial<Survey>): void => {
  const index = surveys.value.findIndex((s) => s.id === id)
  if (index !== -1) {
    surveys.value[index] = { ...surveys.value[index], ...updatedSurvey }
  }
}

// Footprint of the survey-confirm controls strip, plus the two hand-tuned offsets it has always
// carried on top of the shared placement maths.
const SURVEY_CONFIRM_LAYOUT = {
  footprint: {
    anchorLeftPx: 100,
    anchorRightPx: 60,
    anchorTopPx: 10,
    anchorBottomPx: 185,
    gapPx: 20,
    marginPx: 8,
  },
  extraRightGapPx: 100,
  extraLeftOffsetPx: 40,
} as const

const updateConfirmButtonPosition = (): void => {
  if (!planningMap.value) return

  if (isCreatingSurvey.value && surveyPolygonVertexesPositions.value.length >= 3) {
    const map = planningMap.value
    const container = map.getContainer()
    const pts = surveyPolygonVertexesPositions.value.map((ll) => map.latLngToContainerPoint(ll))
    const pos = positionPanelNearBounds(
      screenBounds(pts),
      SURVEY_CONFIRM_LAYOUT.footprint,
      container.clientWidth,
      container.clientHeight,
      SURVEY_CONFIRM_LAYOUT.extraRightGapPx
    )

    confirmButtonStyle.value = {
      left: `${pos.x + SURVEY_CONFIRM_LAYOUT.footprint.anchorLeftPx + SURVEY_CONFIRM_LAYOUT.extraLeftOffsetPx}px`,
      top: `${pos.y + SURVEY_CONFIRM_LAYOUT.footprint.anchorTopPx}px`,
    }
  } else {
    confirmButtonStyle.value = { display: 'none' }
  }
}

const setMapCursor = (): void => {
  const map = planningMap.value as any
  const el: HTMLElement | null = map && typeof map.getContainer === 'function' ? map.getContainer() : null
  if (!el) return

  // when setting home, keep the special cursor
  if (isSettingHomeWaypoint.value) return

  if (isCtrlDown.value || isShiftDown.value) {
    el.style.cursor = 'pointer'
    return
  }
  if (
    isCreatingSurvey.value ||
    isCreatingSimplePath.value ||
    fenceDraft.isDrawingPolygon ||
    fenceDraft.isDrawingCircle
  ) {
    el.style.cursor = 'crosshair'
  } else {
    el.style.cursor = ''
  }
}

const ensureCursorDeco = (): void => {
  if (!planningMap.value) return
  ensureMapActionsOverlay(planningMap.value)
  if (cursorDecoEl) return

  cursorDecoEl = document.createElement('div')
  cursorDecoEl.style.position = 'absolute'
  cursorDecoEl.style.transform = 'translate(15px, 15px)'
  cursorDecoEl.style.pointerEvents = 'none'
  cursorDecoEl.style.zIndex = '650'
  cursorDecoEl.style.fontSize = '18px'
  cursorDecoEl.style.fontWeight = '700'
  cursorDecoEl.style.color = 'white'
  cursorDecoEl.style.textShadow = '0 0 3px white'
  cursorDecoEl.style.display = 'none'
  mapActionsOverlayEl!.appendChild(cursorDecoEl)
}

const updateCursorDeco = (): void => {
  if (!planningMap.value) return
  ensureCursorDeco()
  if (!cursorDecoEl) return

  if (showCursorDeco.value) {
    cursorDecoEl.textContent = cursorSymbol.value
    cursorDecoEl.style.left = `${cursorLivePositionX.value}px`
    cursorDecoEl.style.top = `${cursorLivePositionY.value}px`
    cursorDecoEl.style.display = 'block'
  } else {
    cursorDecoEl.style.display = 'none'
  }
}

// global key/mouse handlers
const onGlobalKeyDown = (e: KeyboardEvent): void => {
  if (e.ctrlKey || e.metaKey) isCtrlDown.value = true
  if (e.shiftKey) isShiftDown.value = true
  setMapCursor()
  updateCursorDeco()
}
const onGlobalKeyUp = (e: KeyboardEvent): void => {
  if (e.key.toLowerCase() === 'control' || e.key === 'Meta') isCtrlDown.value = e.ctrlKey || e.metaKey
  if (e.key === 'Shift') isShiftDown.value = e.shiftKey
  if (!e.ctrlKey && !e.metaKey) isCtrlDown.value = false
  if (!e.shiftKey) isShiftDown.value = false
  setMapCursor()
  updateCursorDeco()
}
const onWindowBlur = (): void => {
  isCtrlDown.value = false
  isShiftDown.value = false
  setMapCursor()
  updateCursorDeco()
}
const onWindowMouseMove = (e: MouseEvent): void => {
  cursorLivePositionX.value = e.clientX
  cursorLivePositionY.value = e.clientY
  updateCursorDeco()
}

const ensureMapActionsOverlay = (map: L.Map): void => {
  if (mapActionsOverlayEl) return
  const container = map.getContainer()

  const el = document.createElement('div')
  el.className = 'map-actions-overlay'
  el.style.position = 'absolute'
  el.style.top = '0'
  el.style.left = '0'
  el.style.width = '100%'
  el.style.height = '100%'
  el.style.zIndex = '640'
  el.style.pointerEvents = 'none'
  container.appendChild(el)
  mapActionsOverlayEl = el
}

// Controls the "add waypoint" knob that appears when hovering near a mission path segment
const showSegmentAddKnobAt = (midpoint: L.LatLng, segmentIndex: number): void => {
  if (!planningMap.value) return
  ensureMapActionsOverlay(planningMap.value)
  const pt = planningMap.value.latLngToContainerPoint(midpoint)

  if (!mapActionsKnobEl) {
    const knob = document.createElement('div')
    knob.className = 'mission-segment-add-knob'
    knob.style.position = 'absolute'
    knob.style.transform = 'translate(-50%, -50%) scale(0.85)'
    knob.style.opacity = '0'
    knob.style.pointerEvents = 'none'
    knob.style.display = 'none'
    knob.style.cursor = 'pointer'
    knob.style.zIndex = '660'
    knob.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none"
           xmlns="http://www.w3.org/2000/svg">
        <circle cx="10" cy="10" r="9" fill="white" stroke="#3B82F6" stroke-width="2"/>
        <path d="M10 5V15M5 10H15" stroke="#3B82F6" stroke-width="2"/>
      </svg>
    `
    knob.addEventListener('click', (ev) => {
      ev.stopPropagation()
      if (mapActionsKnobSegmentIndex !== null) {
        showSegmentRadialMenu()
      }
    })
    mapActionsOverlayEl!.appendChild(knob)
    mapActionsKnobEl = knob
  }

  mapActionsKnobEl!.style.left = `${pt.x}px`
  mapActionsKnobEl!.style.top = `${pt.y}px`
  const segChanged = lastHoverSegmentIndex !== segmentIndex
  lastHoverSegmentIndex = segmentIndex
  mapActionsKnobSegmentIndex = segmentIndex

  if (knobFadeOutTimer && segChanged) {
    clearTimeout(knobFadeOutTimer)
    knobFadeOutTimer = null
  }
  const isVisible = mapActionsKnobEl!.classList.contains('visible')

  if (isVisible) {
    mapActionsKnobEl!.style.display = 'block'
    mapActionsKnobEl!.style.pointerEvents = 'auto'
    return
  }

  if (!segChanged && knobPendingShow) return

  mapActionsKnobEl!.style.display = 'block'
  mapActionsKnobEl!.style.pointerEvents = 'none'
  mapActionsKnobEl!.classList.remove('visible')

  if (segChanged && knobShowTimer) {
    clearTimeout(knobShowTimer)
    knobShowTimer = null
  }

  knobPendingShow = true
  knobShowTimer = window.setTimeout(() => {
    mapActionsKnobEl!.classList.add('visible')
    mapActionsKnobEl!.style.pointerEvents = 'auto'
    knobPendingShow = false
    knobShowTimer = null
  }, 300)
}

const hideSegmentAddKnob = (): void => {
  if (segmentRadialMenuVisible.value) return
  if (!mapActionsKnobEl) return

  if (knobShowTimer) {
    clearTimeout(knobShowTimer)
    knobShowTimer = null
  }
  knobPendingShow = false
  lastHoverSegmentIndex = null
  mapActionsKnobEl.classList.remove('visible')
  mapActionsKnobEl.style.pointerEvents = 'none'

  if (knobFadeOutTimer) clearTimeout(knobFadeOutTimer)
  knobFadeOutTimer = window.setTimeout(() => {
    if (!mapActionsKnobEl!.classList.contains('visible')) {
      mapActionsKnobEl!.style.display = 'none'
    }
    knobFadeOutTimer = null
  }, 180)

  mapActionsKnobSegmentIndex = null
}

let radialMenuSegmentIndex: number | null = null

const showSegmentRadialMenu = (): void => {
  if (!mapActionsKnobEl) return
  logUserAction('Opened mission segment radial menu')
  radialMenuSegmentIndex = mapActionsKnobSegmentIndex
  segmentRadialMenuPosition.value = {
    x: parseInt(mapActionsKnobEl.style.left),
    y: parseInt(mapActionsKnobEl.style.top),
  }
  segmentRadialMenuVisible.value = true
}

const openSegmentRadialMenuFromContextMenu = (segmentIndex: number): void => {
  const map = planningMap.value
  const wps = missionStore.currentPlanningWaypoints
  if (!map || segmentIndex < 0 || segmentIndex + 1 >= wps.length) return
  logUserAction('Opened mission segment radial menu from the map context menu')
  const a = wps[segmentIndex].coordinates
  const b = wps[segmentIndex + 1].coordinates
  const midpoint = L.latLng((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
  const pt = map.latLngToContainerPoint(midpoint)
  radialMenuSegmentIndex = segmentIndex
  segmentRadialMenuPosition.value = { x: pt.x, y: pt.y }
  segmentRadialMenuVisible.value = true
}

const dismissSegmentRadialMenu = (): void => {
  if (segmentRadialMenuVisible.value) {
    segmentRadialMenuVisible.value = false
    hideSegmentAddKnob()
  }
}

const onSegmentRadialMenuSelect = (index: number): void => {
  logUserAction(`Selected mission segment radial menu option ${index}`)
  if (index === 0) {
    if (radialMenuSegmentIndex !== null) insertWaypointAtSegmentMidpoint(radialMenuSegmentIndex)
  } else if (index === 1) {
    if (radialMenuSegmentIndex !== null) {
      segmentSurveyInsertIndex.value = radialMenuSegmentIndex + 1
    }
    dismissSegmentRadialMenu()
    toggleSurvey()
    return
  } else if (index === 2) {
    if (radialMenuSegmentIndex !== null) {
      openMissionLibrary({ segmentInsertIndex: radialMenuSegmentIndex })
    }
    dismissSegmentRadialMenu()
    return
  }
  dismissSegmentRadialMenu()
}

const getClosestMissionPathSegmentInfo = (segmentLatLngs: L.LatLng[], mouseLatLng: L.LatLng): ClosestSegmentInfo => {
  const map = planningMap.value!
  const mousePoint = map.latLngToLayerPoint(mouseLatLng)
  let bestIndex = -1
  let bestDistance = Infinity
  let bestProjectedPoint: L.Point = mousePoint

  for (let i = 0; i < segmentLatLngs.length - 1; i++) {
    const a = map.latLngToLayerPoint(segmentLatLngs[i])
    const b = map.latLngToLayerPoint(segmentLatLngs[i + 1])
    const projected = (L as any).LineUtil.closestPointOnSegment(mousePoint, a, b)
    const dist = mousePoint.distanceTo(projected)
    if (dist < bestDistance) {
      bestDistance = dist
      bestIndex = i
      bestProjectedPoint = projected
    }
  }
  return { segmentIndex: bestIndex, distanceInPixels: bestDistance, closestPointOnSegment: bestProjectedPoint }
}

const insertWaypointAtSegmentMidpoint = (segmentIndex: number): void => {
  if (!planningMap.value || missionStore.currentPlanningWaypoints.length < 2) return

  missionStore.pushUndoSnapshot()

  const wpLatLngs = missionStore.currentPlanningWaypoints.map((w) => L.latLng(w.coordinates[0], w.coordinates[1]))
  const a = wpLatLngs[segmentIndex]
  const b = wpLatLngs[segmentIndex + 1]
  const mid = L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2)

  const prev = missionStore.currentPlanningWaypoints[segmentIndex]
  const newWp: Waypoint = {
    id: uuid(),
    coordinates: [mid.lat, mid.lng],
    altitude: prev.altitude,
    altitudeReferenceType: prev.altitudeReferenceType,
    commands: makeDefaultNavCommands(),
  }

  missionStore.currentPlanningWaypoints.splice(segmentIndex + 1, 0, newWp)
  void settlePlacedWaypoint(newWp)
  addWaypointMarker(newWp)
  updateWaypointMarkers()
}

const handleMapMouseMoveNearMissionPath = (event: L.LeafletMouseEvent): void => {
  if (!planningMap.value || missionStore.currentPlanningWaypoints.length < 2) {
    hideSegmentAddKnob()
    return
  }

  if (isCreatingSurvey.value || isDraggingMarker.value || isDraggingPolygon.value) {
    hideSegmentAddKnob()
    return
  }

  const latlngs = missionStore.currentPlanningWaypoints.map((w) => L.latLng(w.coordinates[0], w.coordinates[1]))
  const { segmentIndex, distanceInPixels } = getClosestMissionPathSegmentInfo(latlngs, event.latlng)
  if (segmentIndex >= 0 && distanceInPixels <= nearMissionPathTolerance) {
    const A = latlngs[segmentIndex]
    const B = latlngs[segmentIndex + 1]
    const mid = L.latLng((A.lat + B.lat) / 2, (A.lng + B.lng) / 2)
    showSegmentAddKnobAt(mid, segmentIndex)
  } else {
    hideSegmentAddKnob()
  }
}

const handleMissionPathDoubleClick = (event: L.LeafletMouseEvent): void => {
  if (!planningMap.value || missionStore.currentPlanningWaypoints.length < 2) return
  const latlngs = missionStore.currentPlanningWaypoints.map((w) => L.latLng(w.coordinates[0], w.coordinates[1]))
  const { segmentIndex, distanceInPixels } = getClosestMissionPathSegmentInfo(latlngs, event.latlng)
  if (segmentIndex >= 0 && distanceInPixels <= nearMissionPathTolerance) {
    insertWaypointAtSegmentMidpoint(segmentIndex)
  }
}

const addWaypointFromClick = (latlng: L.LatLng): void => {
  if (!planningMap.value) return

  if (missionStore.currentPlanningWaypoints.length >= 2) {
    const latlngs = missionStore.currentPlanningWaypoints.map((w) => L.latLng(w.coordinates[0], w.coordinates[1]))
    const { segmentIndex, distanceInPixels } = getClosestMissionPathSegmentInfo(latlngs, latlng)
    if (segmentIndex >= 0 && distanceInPixels <= nearMissionPathTolerance) {
      insertWaypointAtSegmentMidpoint(segmentIndex)
      return
    }
  }

  addWaypoint([latlng.lat, latlng.lng], currentWaypointAltitude.value, currentWaypointAltitudeRefType.value)
  updateWaypointMarkers()
}

const addWaypointFromContextMenu = (): void => {
  if (!currentCursorGeoCoordinates.value) return
  logUserAction('Added a waypoint from the map context menu')
  const coordinates = currentCursorGeoCoordinates.value

  const insertIndex = endpointSplicePosition(coordinates, missionStore.currentPlanningWaypoints) ?? undefined
  addWaypoint(coordinates, currentWaypointAltitude.value, currentWaypointAltitudeRefType.value, undefined, insertIndex)
  updateWaypointMarkers()
}

const getContextMenuEndpointSplicePosition = (): number | null =>
  currentCursorGeoCoordinates.value
    ? endpointSplicePosition(currentCursorGeoCoordinates.value, missionStore.currentPlanningWaypoints)
    : null

const addSimplePathFromContextMenu = (): void => {
  // The same menu entry closes the tool while it is active, and toggleSimplePath logs that.
  if (!isCreatingSimplePath.value) {
    logUserAction('Started a simple path from the map context menu')
    const insertIndex = getContextMenuEndpointSplicePosition()
    if (insertIndex !== null) pendingSimplePathInsertIndex.value = insertIndex
  }
  toggleSimplePath()
  // Draw the live measure line right away using the live cursor position (not the menu-open
  // coords), so it has visible length even when the menu was opened next to the anchor waypoint.
  if (isCreatingSimplePath.value && planningMap.value) {
    const { latlng } = mapPointerPositionFromClient(
      planningMap.value,
      cursorLivePositionX.value,
      cursorLivePositionY.value
    )
    nextTick(() => renderMeasureOverlay(latlng, null))
  }
}

const addSurveyFromContextMenu = (): void => {
  if (!isCreatingSurvey.value) {
    logUserAction('Started a survey from the map context menu')
    const insertIndex = getContextMenuEndpointSplicePosition()
    if (insertIndex !== null) segmentSurveyInsertIndex.value = insertIndex
  }
  toggleSurvey()
}

const addMissionFromLibraryContextMenu = (): void => {
  // Prepend (segment -1) when the click sits closer to the mission's start endpoint; otherwise let
  // the placement flow append. The intent is passed in the same call that opens the library.
  const insertIndex = getContextMenuEndpointSplicePosition()
  openMissionLibrary({ segmentInsertIndex: insertIndex === 0 ? -1 : undefined })
}

const makeAreaMarker = (at: L.LatLng, text: string): L.Marker => {
  return L.marker(at, {
    pane: 'measurePane',
    interactive: false,
    keyboard: false,
    bubblingMouseEvents: false,
    icon: L.divIcon({
      className: 'measure-area-icon',
      html: `<div class="measure-area-pill">${text}</div>`,
    }),
  })
}

const addAreaToMeasureLayer = (m: L.Layer): void => {
  if (measureLayer.value) {
    measureLayer.value.addLayer(m)
  } else {
    planningMap.value?.addLayer(m)
  }
}

const updateLiveSurveyAreaLabel = (coords: WaypointCoordinates[]): void => {
  if (!coords.length) return

  const m2 = polygonAreaSquareMeters(coords)
  const label = missionEstimates.formatArea(m2)

  const centerTuple = centroidLatLng(coords)
  if (!Number.isFinite(centerTuple[0]) || !Number.isFinite(centerTuple[1])) return

  const center = L.latLng(centerTuple[0], centerTuple[1])

  if (!liveSurveyAreaMarker.value) {
    liveSurveyAreaMarker.value = makeAreaMarker(center, label)
    addAreaToMeasureLayer(liveSurveyAreaMarker.value)
  } else {
    liveSurveyAreaMarker.value.setLatLng(center)
    const el = liveSurveyAreaMarker.value.getElement()
    if (el) el.querySelector('.measure-area-pill')!.textContent = label
  }
}

const createSurveyAreaLabel = (surveyId: string, coords: [number, number][]): void => {
  const m2 = polygonAreaSquareMeters(coords)
  const label = missionEstimates.formatArea(m2)
  const centerTuple = centroidLatLng(coords)
  const center = L.latLng(centerTuple[0], centerTuple[1])

  const marker = makeAreaMarker(center, label)
  addAreaToMeasureLayer(marker)
  surveyAreaMarkers.value[surveyId] = marker
  setSurveyAreaSquareMeters(surveyId, m2)
}

const isOverLastWaypointMarker = (event: L.LeafletMouseEvent): boolean => {
  const el = event.originalEvent?.target as HTMLElement | null
  if (!el) return false
  const waypoints = missionStore.currentPlanningWaypoints
  if (!Array.isArray(waypoints) || waypoints.length === 0) return false
  const lastWp = waypoints[waypoints.length - 1]
  const lastMarker = waypointMarkers.value[lastWp.id]
  const lastElement = lastMarker?.getElement?.()
  return !!lastElement && (lastElement === el || lastElement.contains(el))
}

const onPolygonMouseDown = (event: L.LeafletMouseEvent): void => {
  // A press that landed on an edge is reshaping that edge, so the whole polygon must not follow the pointer too.
  if (isPressingSurveyEdge.value) return

  isDraggingPolygon.value = true
  dragStartLatLng = event.latlng
  pushSurveyPolygonSnapshot()
  polygonLatLngsAtDragStart = surveyPolygonVertexesPositions.value.map((latlng) => latlng.clone())
  planningMap.value?.dragging.disable()

  planningMap.value?.on('mousemove', onPolygonMouseMove)
  planningMap.value?.on('mouseup', onPolygonMouseUp)

  L.DomEvent.stopPropagation(event.originalEvent)
  L.DomEvent.preventDefault(event.originalEvent)
}

const onPolygonMouseUp = (event: L.LeafletMouseEvent): void => {
  const moved = !!dragStartLatLng && !event.latlng.equals(dragStartLatLng)

  isDraggingPolygon.value = false
  dragStartLatLng = null
  polygonLatLngsAtDragStart = []
  planningMap.value?.dragging.enable()

  planningMap.value?.off('mousemove', onPolygonMouseMove)
  planningMap.value?.off('mouseup', onPolygonMouseUp)

  ignoreNextClick = true
  // Every build during the drag was suppressed, so the polygon at rest is the one allowed to warn.
  if (moved) createSurveyPath()

  L.DomEvent.stopPropagation(event.originalEvent)
  L.DomEvent.preventDefault(event.originalEvent)
}

const onPolygonMouseMove = (event: L.LeafletMouseEvent): void => {
  if (!isDraggingPolygon.value || !dragStartLatLng) return

  if (surveyPolygonLayer.value && surveyPolygonVertexesPositions.value.length >= 3) {
    updateLiveSurveyAreaLabel(surveyPolygonVertexesPositions.value.map((p) => [p.lat, p.lng] as WaypointCoordinates))
  }

  const latDiff = event.latlng.lat - dragStartLatLng.lat
  const lngDiff = event.latlng.lng - dragStartLatLng.lng

  surveyPolygonVertexesPositions.value = polygonLatLngsAtDragStart.map((latlng) =>
    L.latLng(latlng.lat + latDiff, latlng.lng + lngDiff)
  )

  surveyPolygonLayer.value?.setLatLngs(surveyPolygonVertexesPositions.value)
  surveyPolygonVertexesMarkers.value.forEach((marker, index) => {
    marker.setLatLng(surveyPolygonVertexesPositions.value[index])
  })

  updateSurveyEdgeAddMarkers()
  createSurveyPath()
  updateConfirmButtonPosition()

  L.DomEvent.stopPropagation(event.originalEvent)
  L.DomEvent.preventDefault(event.originalEvent)
}

const enablePolygonDragging = (): void => {
  if (surveyPolygonLayer.value) {
    surveyPolygonLayer.value.off('mousedown', onPolygonMouseDown)
    surveyPolygonLayer.value.on('mousedown', onPolygonMouseDown)
  }
}

const disablePolygonDragging = (): void => {
  if (surveyPolygonLayer.value) {
    surveyPolygonLayer.value.off('mousedown', onPolygonMouseDown)
  }
}

const showContextMenu = (event: L.LeafletMouseEvent): void => {
  cursorCoordinates.value = [event.latlng.lat, event.latlng.lng]
  event.originalEvent.preventDefault()

  contextMenuNearestSegmentIndex.value = null
  if (contextMenuType.value === 'map' && missionStore.currentPlanningWaypoints.length >= 2) {
    const latlngs = missionStore.currentPlanningWaypoints.map((w) => L.latLng(w.coordinates[0], w.coordinates[1]))
    const { segmentIndex, distanceInPixels } = getClosestMissionPathSegmentInfo(latlngs, event.latlng)
    if (segmentIndex >= 0 && distanceInPixels <= nearMissionPathTolerance) {
      contextMenuNearestSegmentIndex.value = segmentIndex
    }
  }
  contextMenuHazardArea.value =
    contextMenuType.value === 'map' ? shownHazardAreaAt([event.latlng.lat, event.latlng.lng]) : undefined

  let x = event.originalEvent.clientX
  let y = event.originalEvent.clientY

  if (contextMenuType.value === 'survey' && planningMap.value && selectedSurvey.value) {
    const map = toRaw(planningMap.value)!
    const container = map.getContainer()
    const vw = container.clientWidth
    const vh = container.clientHeight
    const menuSize = 210
    const gap = 40

    const screenPoints = selectedSurvey.value.polygonCoordinates.map(([lat, lng]) =>
      map.latLngToContainerPoint(L.latLng(lat, lng))
    )
    const minX = Math.min(...screenPoints.map((p) => p.x))
    const maxX = Math.max(...screenPoints.map((p) => p.x))
    const minY = Math.min(...screenPoints.map((p) => p.y))
    const maxY = Math.max(...screenPoints.map((p) => p.y))
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2

    // Prefer the right side, 40px clear of the survey; only fall back to another side when it doesn't fit.
    const placement =
      vw - maxX >= menuSize + gap
        ? { x: maxX + gap, y: centerY - menuSize / 2 }
        : [
            { freeSpace: minX, x: minX - gap - menuSize, y: centerY - menuSize / 2 },
            { freeSpace: minY, x: centerX - menuSize / 2, y: minY - gap - menuSize },
            { freeSpace: vh - maxY, x: centerX - menuSize / 2, y: maxY + gap },
          ]
            .filter((candidate) => candidate.freeSpace >= menuSize + gap)
            .sort((a, b) => b.freeSpace - a.freeSpace)[0]

    if (placement) {
      x = placement.x
      y = placement.y
    } else {
      // Survey fills most of the viewport: drop the menu into the emptiest horizontal corner.
      x = vw - maxX > minX ? maxX + gap : minX - gap - menuSize
      y = 0
    }

    x = Math.max(gap, Math.min(x, vw - menuSize - gap))
    y = Math.max(gap, Math.min(y, vh - menuSize - gap))
  }

  contextMenuPosition.value = { x, y }
  contextMenuVisible.value = true
}

const hideContextMenu = (): void => {
  contextMenuVisible.value = false
  contextMenuNearestSegmentIndex.value = null
  selectedSurveyId.value = ''
}

const clearVehiclePathHistory = (): void => {
  logUserAction('Cleared vehicle path history')
  missionStore.clearVehicleHistory()
  openSnackbar({ message: t`Vehicle path history cleared`, variant: 'success' })
}

const createFenceExclusionFromContextMenu = (clearanceM?: number): void => {
  const area = contextMenuHazardArea.value
  if (!area) return
  if (clearanceM === undefined) {
    logUserAction(`Opened the exclusion zone clearance dialog for "${area.label}"`)
    exclusionDialogArea.value = area
    return
  }
  hazardStore.addAreaAsFenceExclusion(area.id, clearanceM)
}

const openHazardRecordFromContextMenu = (): void => {
  const record = contextMenuHazardArea.value?.sourceRecord
  if (!record) return
  logUserAction(`Opened ${record.label} from the context menu`)
  window.open(record.url, '_blank', 'noopener,noreferrer')
}

const setHomePositionFromContextMenu = (): void => {
  logUserAction('Set mission home position from context menu')
  setHomePosition()
}

const placeBaseStationFromContextMenu = (): void => {
  if (!currentCursorGeoCoordinates.value) {
    openSnackbar({
      variant: 'error',
      message: t`No map position under the cursor. Right-click on the map where the base station should go.`,
      duration: 4000,
    })
    return
  }
  baseStationStore.setPosition(currentCursorGeoCoordinates.value)
  baseStationStore.configPanelOpen = true
  logUserAction('Placed the base station via the mission-planning context menu')
}

// Planning never commands the vehicle. The home point is sent with its own set-home command once the mission is
// uploaded.
const setHomePosition = (): void => {
  if (!currentCursorGeoCoordinates.value) return
  const newHome: [number, number] = [currentCursorGeoCoordinates.value[0], currentCursorGeoCoordinates.value[1]]
  home.value = newHome
  missionStore.plannedHomeSetByOperator = true
  const coordinates = `${newHome[0].toFixed(5)}, ${newHome[1].toFixed(5)}`
  openSnackbar({
    variant: 'success',
    message: t`Mission home set to ${coordinates}. Upload the mission for the change to take effect.`,
  })
}

const toggleSimplePath = (): void => {
  if (isCreatingSimplePath.value) {
    logUserAction('Disabled mission simple-path tool')
    isCreatingSimplePath.value = false
    pendingSimplePathInsertIndex.value = null
    return
  }
  logUserAction('Enabled mission simple-path tool')
  isCreatingSimplePath.value = true
}

const toggleSurvey = (): void => {
  if (isCreatingSimplePath.value) {
    isCreatingSimplePath.value = false
    pendingSimplePathInsertIndex.value = null
  }
  if (isCreatingSurvey.value) {
    logUserAction('Disabled mission survey tool')
    isCreatingSurvey.value = false
    isDrawingSurveyPolygon.value = false
    segmentSurveyInsertIndex.value = null
    return
  }
  logUserAction('Enabled mission survey tool')
  surveyDraftEntryCorner.value = 0
  surveyDraftSensorCompensation.value = undefined
  isCreatingSurvey.value = true
  isDrawingSurveyPolygon.value = true
  hideContextMenu()
}

const startSurveyWithShape = (shape: SurveyDrawShape): void => {
  setSurveyDrawShape(shape)
  if (!isCreatingSurvey.value) addSurveyFromContextMenu()
}

const targetFollower = new TargetFollower(
  (newTarget: string | undefined) => (followerTarget.value = newTarget),
  (newCenter: WaypointCoordinates) => (mapCenter.value = newCenter)
)
targetFollower.setTrackableTarget(WhoToFollow.VEHICLE, () => vehiclePosition.value)
targetFollower.setTrackableTarget(WhoToFollow.HOME, () => home.value)
targetFollower.setTrackableTarget(WhoToFollow.BASE_STATION, () => baseStationStore.activePosition)

const addSurveyPolygonToMap = (survey: Survey): void => {
  if (!planningMap.value) return

  const surveyPolygonLayer = L.polygon(
    survey.polygonCoordinates.map((coord) => [coord[0], coord[1]]),
    {
      color: survey.id === selectedSurveyId.value ? '#FFD700' : '#3B82F6',
      fillColor: survey.id === selectedSurveyId.value ? '#FFD700' : '#60A5FA',
      fillOpacity: 0.2,
      weight: 3,
      className: 'survey-polygon',
    }
  ).addTo(planningMap.value)

  surveyPolygonLayers.value[survey.id] = surveyPolygonLayer

  surveyPolygonLayer.on('click', (event: LeafletMouseEvent) => {
    if (isCreatingSimplePath.value) return
    accessingSurveyContextMenu.value = false
    selectedSurveyId.value = survey.id
    lastSelectedSurveyId.value = survey.id
    selectedWaypoint.value = undefined
    L.DomEvent.stopPropagation(event)
  })

  surveyPolygonLayer.on('contextmenu', (event: L.LeafletMouseEvent) => {
    L.DomEvent.stopPropagation(event.originalEvent)
    L.DomEvent.preventDefault(event.originalEvent)

    accessingSurveyContextMenu.value = true
    contextMenuType.value = 'survey'
    if (selectedSurveyId.value !== survey.id && !isCreatingSimplePath.value) {
      selectedWaypoint.value = undefined
      selectedSurveyId.value = survey.id
      lastSelectedSurveyId.value = survey.id
    }

    L.DomEvent.stopPropagation(event.originalEvent)
    L.DomEvent.preventDefault(event.originalEvent)
    currentCursorGeoCoordinates.value = [event.latlng.lat, event.latlng.lng]
    showContextMenu(event)
  })

  let pressTimer: number | null = null
  const LONG_PRESS_DURATION = 500

  const handleTouchStart = (event: TouchEvent): void => {
    if (isCreatingSimplePath.value) return

    event.preventDefault()

    pressTimer = window.setTimeout(() => {
      if (selectedSurveyId.value !== survey.id) {
        selectedSurveyId.value = survey.id
      }
      const touch = event.touches[0]
      const x = touch.clientX
      const y = touch.clientY

      contextMenuPosition.value = { x, y }
      contextMenuVisible.value = true
    }, LONG_PRESS_DURATION)
  }

  const handleTouchEnd = (): void => {
    if (pressTimer) {
      clearTimeout(pressTimer)
      pressTimer = null
    }
  }

  createSurveyAreaLabel(survey.id, survey.polygonCoordinates)
  surveyPolygonLayer.on('touchstart', handleTouchStart as any) // eslint-disable @typescript-eslint/no-explicit-any
  surveyPolygonLayer.on('touchend', handleTouchEnd)
  surveyPolygonLayer.on('touchcancel', handleTouchEnd)
}

const clearSurveyVertexMarkers = (): void => {
  surveyPolygonVertexesMarkers.value.forEach((marker) => marker.remove())
  surveyPolygonVertexesMarkers.value = []
}

const rebuildSurveyPolygonFromPositions = (): void => {
  surveyPolygonVertexesMarkers.value.forEach((m) => m.remove())
  surveyPolygonVertexesMarkers.value = []
  surveyEdgeAddMarkers.forEach((m) => m.remove())
  surveyEdgeAddMarkers.length = 0

  if (surveyPolygonLayer.value) {
    planningMap.value?.removeLayer(surveyPolygonLayer.value as unknown as L.Layer)
    surveyPolygonLayer.value = null
  }
  if (surveyPathLayer.value) {
    planningMap.value?.removeLayer(surveyPathLayer.value as unknown as L.Layer)
    surveyPathLayer.value = null
  }
  surveyTurnaroundLayers.value.forEach((layer) => planningMap.value?.removeLayer(layer as unknown as L.Layer))
  surveyTurnaroundLayers.value = []

  surveyPolygonVertexesPositions.value.forEach((latLng) => {
    const newMarker = createSurveyVertexMarker(
      latLng,
      (marker) => {
        const idx = surveyPolygonVertexesMarkers.value.indexOf(marker)
        if (idx !== -1) onRemoveSurveyVertex(idx)
      },
      () => {
        updatePolygon()
        createSurveyPath()
      }
    ).addTo(planningMap.value!)
    surveyPolygonVertexesMarkers.value.push(newMarker)
  })

  if (surveyPolygonVertexesPositions.value.length >= 3) {
    surveyPolygonLayer.value = L.polygon(surveyPolygonVertexesPositions.value, {
      color: '#3B82F6',
      fillColor: '#60A5FA',
      fillOpacity: 0.2,
      weight: 3,
      className: 'survey-polygon',
    }).addTo(planningMap.value!)
    enablePolygonDragging()
    updateLiveSurveyAreaLabel(surveyPolygonVertexesPositions.value.map((p) => [p.lat, p.lng] as WaypointCoordinates))
  } else if (liveSurveyAreaMarker.value) {
    planningMap.value?.removeLayer(liveSurveyAreaMarker.value)
    liveSurveyAreaMarker.value = null
  }

  updateSurveyEdgeAddMarkers()
  createSurveyPath()
  updateConfirmButtonPosition()
}

const performSurveyPolygonUndo = (): boolean => {
  if (!isCreatingSurvey.value) return false

  logUserAction('Undid survey polygon edit')
  const snapshot = surveyPolygonUndoStack.pop()
  if (!snapshot) {
    clearSurveyCreation()
    return true
  }

  surveyPolygonRedoStack.push(surveyPolygonVertexesPositions.value.map((ll) => ll.clone()))

  if (snapshot.length === 0) {
    surveyPolygonVertexesPositions.value = []
    rebuildSurveyPolygonFromPositions()
    clearSurveyCreation()
    return true
  }

  surveyPolygonVertexesPositions.value = snapshot
  isDrawingSurveyPolygon.value = snapshot.length < 3
  rebuildSurveyPolygonFromPositions()
  return true
}

const performSurveyPolygonRedo = (): boolean => {
  if (!isCreatingSurvey.value) return false

  logUserAction('Redid survey polygon edit')
  const snapshot = surveyPolygonRedoStack.pop()
  if (!snapshot) return false

  surveyPolygonUndoStack.push(surveyPolygonVertexesPositions.value.map((ll) => ll.clone()))

  surveyPolygonVertexesPositions.value = snapshot
  isDrawingSurveyPolygon.value = snapshot.length < 3
  rebuildSurveyPolygonFromPositions()
  return true
}

const performUndo = (): void => {
  logUserAction('Triggered mission edit undo')
  const snapshot = missionStore.popUndoSnapshot()
  if (!snapshot) {
    if (!undoLimitShown) {
      openSnackbar({ variant: 'error', message: t`No more steps to undo.`, duration: 2000 })
      undoLimitShown = true
    }
    return
  }
  redoLimitShown = false

  const snapshotSurveyIds = new Set(snapshot.surveys.map((s) => s.id))
  const removedSurvey = missionStore.currentPlanningSurveys.find((s) => !snapshotSurveyIds.has(s.id))

  if (removedSurvey) {
    const surveyWpIds = new Set(removedSurvey.waypoints.map((w) => w.id))
    for (let i = missionStore.currentPlanningWaypoints.length - 1; i >= 0; i--) {
      if (surveyWpIds.has(missionStore.currentPlanningWaypoints[i].id)) {
        const marker = waypointMarkers.value[missionStore.currentPlanningWaypoints[i].id]
        if (marker) {
          planningMap.value?.removeLayer(marker)
          delete waypointMarkers.value[missionStore.currentPlanningWaypoints[i].id]
        }
        missionStore.currentPlanningWaypoints.splice(i, 1)
      }
    }

    const surveyIdx = missionStore.currentPlanningSurveys.findIndex((s) => s.id === removedSurvey.id)
    if (surveyIdx !== -1) missionStore.currentPlanningSurveys.splice(surveyIdx, 1)

    const polygonLayer = surveyPolygonLayers.value[removedSurvey.id]
    if (polygonLayer) {
      planningMap.value?.removeLayer(polygonLayer)
      delete surveyPolygonLayers.value[removedSurvey.id]
    }
    const areaMarker = surveyAreaMarkers.value[removedSurvey.id]
    if (areaMarker) {
      planningMap.value?.removeLayer(areaMarker)
      delete surveyAreaMarkers.value[removedSurvey.id]
      removeSurveyAreaSquareMeters(removedSurvey.id)
    }

    surveyPolygonVertexesPositions.value = removedSurvey.polygonCoordinates.map(([lat, lng]) => L.latLng(lat, lng))
    distanceBetweenSurveyLines.value = removedSurvey.distanceBetweenLines
    surveyLinesAngle.value = removedSurvey.surveyLinesAngle
    releaseSurveyLinesAngle()
    surveyCrosshatch.value = removedSurvey.crosshatch ?? false
    crosshatchDistanceBetweenLines.value =
      removedSurvey.crosshatchDistanceBetweenLines ?? removedSurvey.distanceBetweenLines
    surveyDraftEntryCorner.value = removedSurvey.entryCorner ?? 0
    surveyDraftSensorCompensation.value = removedSurvey.sensorCompensation

    clearSurveyPolygonUndoStack()
    const coords = removedSurvey.polygonCoordinates
    for (let i = 0; i <= coords.length; i++) {
      surveyPolygonUndoStack.push(coords.slice(0, i).map(([lat, lng]) => L.latLng(lat, lng)))
    }

    isCreatingSurvey.value = true
    isDrawingSurveyPolygon.value = false
    rebuildSurveyPolygonFromPositions()

    selectedWaypoint.value = undefined
    selectedSurveyId.value = ''
    interfaceStore.configPanelVisible = false
    updateWaypointMarkers()
    return
  }

  Object.values(waypointMarkers.value).forEach((marker) => {
    planningMap.value?.removeLayer(marker)
  })
  waypointMarkers.value = {}

  missionStore.currentPlanningWaypoints.splice(0, missionStore.currentPlanningWaypoints.length, ...snapshot.waypoints)
  missionStore.currentPlanningSurveys.splice(0, missionStore.currentPlanningSurveys.length, ...snapshot.surveys)

  missionStore.currentPlanningWaypoints.forEach((wp) => addWaypointMarker(wp))
  updateWaypointMarkers()

  selectedWaypoint.value = undefined
  selectedSurveyId.value = ''
  interfaceStore.configPanelVisible = false

  const anchor = currentMeasureAnchor()
  if (!anchor || !setLiveMeasureAnchor(anchor)) clearLiveMeasure()
}

const performRedo = (): void => {
  logUserAction('Triggered mission edit redo')
  const snapshot = missionStore.popRedoSnapshot()
  if (!snapshot) {
    if (!redoLimitShown) {
      openSnackbar({ variant: 'error', message: t`No more steps to redo.`, duration: 2000 })
      redoLimitShown = true
    }
    return
  }
  undoLimitShown = false

  if (isCreatingSurvey.value) {
    clearSurveyCreation()
    clearSurveyVertexMarkers()
  }

  Object.values(waypointMarkers.value).forEach((marker) => {
    planningMap.value?.removeLayer(marker)
  })
  waypointMarkers.value = {}

  missionStore.currentPlanningWaypoints.splice(0, missionStore.currentPlanningWaypoints.length, ...snapshot.waypoints)
  missionStore.currentPlanningSurveys.splice(0, missionStore.currentPlanningSurveys.length, ...snapshot.surveys)

  missionStore.currentPlanningWaypoints.forEach((wp) => addWaypointMarker(wp))
  updateWaypointMarkers()

  selectedWaypoint.value = undefined
  selectedSurveyId.value = ''
  interfaceStore.configPanelVisible = false

  const anchor = currentMeasureAnchor()
  if (!anchor || !setLiveMeasureAnchor(anchor)) clearLiveMeasure()
}

const handleKeyDown = (event: KeyboardEvent): void => {
  // Placement owns the whole map while it is live, so Escape backs out of it and the edit
  // shortcuts below stay off the mission sitting underneath the preview.
  if (isPlacingMission.value) {
    if (event.key === 'Escape') cancelFreePlacement()
    return
  }
  if (event.key === 'Escape') {
    const wasSizingRectangle = isCreatingSurvey.value && cancelSurveyRectangleSizing()
    if (isCreatingSurvey.value && !wasSizingRectangle) {
      if (isDrawingSurveyPolygon.value) {
        isDrawingSurveyPolygon.value = false
      }
    }
    if (isCreatingSimplePath.value) {
      isCreatingSimplePath.value = false
      pendingSimplePathInsertIndex.value = null
    }
  }
  handleFenceKeyDown(event)
  if (event.key === 'Enter' && isCreatingSurvey.value) {
    generateWaypointsFromSurvey()
  }
  const target = event.target as HTMLElement | null
  const typing = !!target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
  if (event.key === 'Delete' && !typing && !interfaceStore.configPanelVisible && !baseStationStore.configPanelOpen) {
    if (selectedWaypoint.value) {
      removeSelectedWaypoint()
      selectedWaypoint.value = undefined
      contextMenuType.value = 'map'
    } else if (selectedSurveyId.value) {
      deleteSelectedSurvey()
      selectedSurveyId.value = ''
      contextMenuType.value = 'map'
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
    event.preventDefault()
    if (!performSurveyPolygonUndo()) {
      performUndo()
    }
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    ((event.key.toLowerCase() === 'z' && event.shiftKey) || event.key.toLowerCase() === 'y')
  ) {
    event.preventDefault()
    if (!performSurveyPolygonRedo()) {
      performRedo()
    }
  }
}

const clearSurveyCreation = (): void => {
  logUserAction('Cancelled survey creation')
  clearSurveyPath()
  isCreatingSurvey.value = false
  isDrawingSurveyPolygon.value = false
  segmentSurveyInsertIndex.value = null
  clearSurveyPolygonUndoStack()
  clearLiveMeasure()
}

const deleteSelectedSurvey = (): void => {
  const surveyId = selectedSurveyId.value
  if (!surveyId) {
    openSnackbar({ variant: 'error', message: t`No survey selected to delete.`, duration: 2000 })
    return
  }

  const surveyIndex = surveys.value.findIndex((s) => s.id === surveyId)
  if (surveyIndex === -1) {
    openSnackbar({ variant: 'error', message: t`Selected survey does not exist.`, duration: 2000 })
    return
  }

  logUserAction('Deleted selected survey')
  missionStore.pushUndoSnapshot()

  const polygonLayer = surveyPolygonLayers.value[surveyId]
  if (polygonLayer) {
    planningMap.value?.removeLayer(polygonLayer)
    delete surveyPolygonLayers.value[surveyId]
  }

  clearSurveyVertexMarkers()

  const waypointsToRemove = surveys.value[surveyIndex].waypoints
  waypointsToRemove.forEach((waypoint) => {
    const waypointIndex = missionStore.currentPlanningWaypoints.findIndex((wp) => wp.id === waypoint.id)
    if (waypointIndex !== -1) {
      missionStore.currentPlanningWaypoints.splice(waypointIndex, 1)
    }
    const waypointMarker = waypointMarkers.value[waypoint.id]
    if (waypointMarker) {
      planningMap.value?.removeLayer(waypointMarker)
      delete waypointMarkers.value[waypoint.id]
    }
  })

  surveyEdgeAddMarkers.forEach((marker) => marker.remove())
  surveyEdgeAddMarkers.length = 0

  surveys.value.splice(surveyIndex, 1)

  if (selectedSurveyId.value === surveyId) {
    selectedSurveyId.value = surveys.value.length > 0 ? surveys.value[0].id : ''
  }

  const areaMarker = surveyAreaMarkers.value[surveyId]
  if (areaMarker) {
    planningMap.value?.removeLayer(areaMarker)
    delete surveyAreaMarkers.value[surveyId]
    removeSurveyAreaSquareMeters(surveyId)
  }

  openSnackbar({ variant: 'success', message: t`Survey deleted.`, duration: 2000 })
  hideContextMenu()
  updateWaypointMarkers()
}

const rotateSurveyEntryPoint = (): void => {
  const survey = selectedSurvey.value
  if (!survey || survey.waypoints.length < 2) return

  const nextCorner = ((survey.entryCorner ?? 0) + 1) % surveyEntryCornerCount(survey.crosshatch)
  logUserAction(`Rotated survey entry point to corner ${nextCorner + 1}`)
  missionStore.pushUndoSnapshot()

  survey.entryCorner = nextCorner
  regenerateSelectedSurveyWaypoints()
}

const homeWaypointCursor =
  'url("data:image/svg+xml;utf8,' +
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'>" +
  "<circle cx='12' cy='12' r='11' fill='%231e498f' stroke='%23ffffff55' stroke-width='1'/>" +
  // scale path to 90 % and re-center ( (24 − 24×0.9) / 2 = 1.2 )
  "<g transform='translate(4 3) scale(0.7)'>" +
  "<path fill='%23ffffff' d='M12,3L2,12H5V20H19V12H22L12,3M12,7.7C14.1,7.7 15.8,9.4 15.8,11.5C15.8,14.5 " +
  '12,18 12,18C12,18 8.2,14.5 8.2,11.5C8.2,9.4 9.9,7.7 12,7.7M12,10A1.5,1.5 0 0,0 10.5,11.5A1.5,1.5 ' +
  "0 0,0 12,13A1.5,1.5 0 0,0 13.5,11.5A1.5,1.5 0 0,0 12,10Z'/>" +
  '</g>' +
  '</svg>") 12 12, crosshair'

// Set home WP with a click
watch(isSettingHomeWaypoint, (active) => {
  if (!planningMap.value) return
  const mapContainer = planningMap.value.getContainer()

  if (active) {
    mapContainer.style.cursor = homeWaypointCursor
    setHomeOnFirstClick = (evt: L.LeafletMouseEvent): void => {
      currentCursorGeoCoordinates.value = [evt.latlng.lat, evt.latlng.lng]
      setHomePosition()
      planningMap.value?.off('click', setHomeOnFirstClick!)
      setHomeOnFirstClick = null
      isSettingHomeWaypoint.value = false
    }
    planningMap.value.on('click', setHomeOnFirstClick)
  } else {
    mapContainer.style.cursor = ''
    if (setHomeOnFirstClick) {
      planningMap.value?.off('click', setHomeOnFirstClick)
      setHomeOnFirstClick = null
    }
  }
})

// Keep an eye on the existent surveys and highlight the selected one
watch(selectedSurveyId, (newId, oldId) => {
  // Un-highlight old polygon
  if (oldId && surveyPolygonLayers.value[oldId]) {
    surveyPolygonLayers.value[oldId].setStyle({
      color: '#3B82F6',
      fillColor: '#60A5FA',
    })
  }

  // Highlight new polygon
  if (newId && surveyPolygonLayers.value[newId]) {
    surveyPolygonLayers.value[newId].setStyle({
      color: '#FFD700',
      fillColor: '#FFD700',
    })
  }
})

// Responsible for updating the survey polygon markers
watch(
  () => surveys.value.slice(),
  (newSurveys) => {
    // Remove old polygons from the map
    Object.values(surveyPolygonLayers.value).forEach((layer) => {
      planningMap.value?.removeLayer(layer)
    })
    surveyPolygonLayers.value = {}

    Object.values(surveyAreaMarkers.value).forEach((m) => {
      planningMap.value?.removeLayer(m)
    })

    // Add new polygons
    newSurveys.forEach((survey) => {
      addSurveyPolygonToMap(survey)
    })
  },
  { immediate: true }
)

watch(
  [surveyPolygonVertexesPositions, isCreatingSurvey],
  () => {
    updateConfirmButtonPosition()
  },
  { immediate: true, deep: true }
)

watch(zoom, (newZoom, oldZoom) => {
  if (newZoom === oldZoom) return
  if (!planningMap.value) return
  recenterMapOnFollowTarget(planningMap.value, zoom.value, targetFollower.currentCoordinates())
})

const addWaypoint = (
  coordinates: WaypointCoordinates,
  altitude: number,
  altitudeReferenceType: AltitudeReferenceType,
  commands?: MissionCommand[],
  insertIndex?: number
): void => {
  if (planningMap.value === undefined) throw new Error('Map not yet defined')

  missionStore.pushUndoSnapshot()

  const waypointId = uuid()
  const waypoint: Waypoint = {
    id: waypointId,
    coordinates,
    altitude,
    altitudeReferenceType,
    commands: cloneCommands(commands),
  }

  logUserAction(`Added mission waypoint at ${coordinates[0].toFixed(6)}, ${coordinates[1].toFixed(6)}`)
  if (insertIndex !== undefined) {
    missionStore.currentPlanningWaypoints.splice(insertIndex, 0, waypoint)
  } else {
    missionStore.currentPlanningWaypoints.push(waypoint)
  }
  void settlePlacedWaypoint(waypoint)

  const newMarker = L.marker(coordinates, { draggable: true })

  newMarker.on('dragstart', () => missionStore.pushUndoSnapshot())
  newMarker.on('drag', () => {
    const latlng = newMarker.getLatLng()
    missionStore.moveWaypoint(waypointId, [latlng.lat, latlng.lng])
    isDraggingMarker.value = true
    dragMeasureOverlay.renderDragMeasurePills(waypointId)
  })

  newMarker.on('dragend', () => {
    const latlng = newMarker.getLatLng()
    missionStore.moveWaypoint(waypointId, [latlng.lat, latlng.lng])
    isDraggingMarker.value = false
    dragMeasureOverlay.destroyDragMeasureOverlay()
  })
  newMarker.on('contextmenu', (e: L.LeafletMouseEvent) => {
    const oldId = selectedWaypoint.value?.id
    selectedWaypoint.value = waypoint
    applySelectedWaypointMarkerVisual(waypoint.id, oldId)
    contextMenuType.value = 'waypoint'
    currentCursorGeoCoordinates.value = [e.latlng.lat, e.latlng.lng]
    showContextMenu(e)
  })

  const currentMarkerSize = getEffectiveMarkerSize(zoom.value)
  const iconDimensions = getIconDimensionsFromMarkerSize(currentMarkerSize)
  const markerIcon = L.divIcon({
    html: createWaypointMarkerHtml(
      waypoint.commands.length,
      false,
      surveyEntryExitWaypointIds.value.has(waypoint.id),
      isEndpointWaypoint(waypointId),
      waypointId
    ),
    className: 'waypoint-marker-icon',
    iconSize: iconDimensions.iconSize,
    iconAnchor: iconDimensions.iconAnchor,
  })
  newMarker.setIcon(markerIcon)
  planningMap.value.addLayer(newMarker)
  waypointMarkers.value[waypointId] = newMarker

  // Update waypoint numbering to account for command counts
  updateWaypointMarkers()
}

const removeSelectedWaypoint = (): void => {
  const waypoint = selectedWaypoint.value
  if (!waypoint) return

  logUserAction(`Removed mission waypoint ${waypoint.id}`)
  missionStore.pushUndoSnapshot()

  const index = missionStore.currentPlanningWaypoints.findIndex((wp) => wp.id === waypoint.id)
  if (index !== -1) {
    missionStore.currentPlanningWaypoints.splice(index, 1)
  } else {
    console.warn(`Waypoint with id ${waypoint.id} not found in currentPlanningWaypoints`)
  }

  surveys.value.forEach((survey) => {
    const surveyWaypointIndex = survey.waypoints.findIndex((wp) => wp.id === waypoint.id)
    if (surveyWaypointIndex !== -1) {
      survey.waypoints.splice(surveyWaypointIndex, 1)
      updateSurvey(survey.id, { ...survey })
    }
  })

  const marker = waypointMarkers.value[waypoint.id]
  if (marker) {
    planningMap.value?.removeLayer(marker)
    delete waypointMarkers.value[waypoint.id]
  } else {
    console.warn(`No marker found for waypoint id: ${waypoint.id}`)
  }

  updateWaypointMarkers()
  hideContextMenu()
}

const handleShouldUpdateWaypoints = (): void => {
  updateWaypointMarkers()
}

const drawMissionOnTheMap = (waypoints: Waypoint[]): void => {
  waypoints
    .map((wp) => ({
      ...wp,
      id: wp.id ?? uuid(),
      commands: cloneCommands(wp.commands),
    }))
    .forEach((wp) => {
      missionStore.currentPlanningWaypoints.push(wp)
      addWaypointMarker(wp)
    })

  updateWaypointMarkers()
}

// When true, the next mount of `MissionLibraryModal` opens its "Save current mission" dialog.
const missionLibraryOpenSaveOnMount = ref(false)

const canSaveCurrentMissionToLibrary = computed(() =>
  hasLivePlanningMission(missionStore.currentPlanningWaypoints, missionStore.currentPlanningSurveys)
)

const openMissionLibraryWithSaveDialog = (): void => {
  if (!canSaveCurrentMissionToLibrary.value) return
  openMissionLibrary({ openSaveDialog: true })
}

// Merges a placed/loaded library mission into the current planning (append, segment-insert, or
// fresh load). The insert-segment intent is carried on `placementInsertSegmentIndex` so both
// placement outcomes ("Reposition" and "Keep original") route to the requested segment.
const { insertSegmentIndex: placementInsertSegmentIndex, finalizeMissionPlacement } = useMissionInsertion({
  cloneCommands: (commands) => cloneCommands(commands),
  addWaypointMarker: (waypoint) => addWaypointMarker(waypoint),
  updateWaypointMarkers: () => updateWaypointMarkers(),
  loadDraftMission: (mission, opts) => loadDraftMission(mission, opts),
})

// --- Mission free placement (drag/scale/rotate before committing) ---
const {
  isPlacingMission,
  placementScaleXPercent,
  placementScaleYPercent,
  placementRotationDeg,
  PLACEMENT_LIMITS,
  clampPlacementScaleX,
  clampPlacementScaleY,
  clampPlacementRotation,
  resetPlacementTransform,
  startFreePlacement,
  cancelFreePlacement: cancelPlacementInternal,
  confirmFreePlacement,
  placementToolbarStyle,
} = useMissionPlacement(planningMap, {
  onConfirm: (placedMission) => finalizeMissionPlacement(placedMission, { wasRepositioned: true }),
  toolbarFootprint: PLACEMENT_TOOLBAR_FOOTPRINT,
})

// Wrap the composable's cancel so the view-owned segment-insert routing intent is also dropped
// when the user actively cancels via the toolbar button.
const cancelFreePlacement = (): void => {
  logUserAction('Cancelled mission placement')
  cancelPlacementInternal()
  placementInsertSegmentIndex.value = null
}

const onConfirmPlacement = (): void => {
  logUserAction('Confirmed mission placement on the map')
  confirmFreePlacement()
}

const onResetPlacement = (): void => {
  logUserAction('Reset the mission placement scale and rotation')
  resetPlacementTransform()
}

const surveyPolygonVertexesMarkers = shallowRef<L.Marker[]>([])
const rawDistanceBetweenSurveyLines = ref(10)
const rawCrosshatchDistanceBetweenLines = ref(10)
const rawSurveyLinesAngle = ref(0)
const rawTurnaroundDistance = ref(0)
const surveyCrosshatch = ref(false)
const surveyDraftEntryCorner = ref(0)
const surveyDraftSensorCompensation = ref<Survey['sensorCompensation']>()
const existingWaypoints = ref<Waypoint[]>([])
const surveyWaypoints = ref<Waypoint[]>([])

// Distance between lines in the survey path
const distanceBetweenSurveyLines = computed({
  get: () => Math.max(1, rawDistanceBetweenSurveyLines.value),
  set: (value) => (rawDistanceBetweenSurveyLines.value = Math.max(1, value)), // Ensure the distance is at least 1
})

// Distance between lines in the crosshatch second pass
const crosshatchDistanceBetweenLines = computed({
  get: () => Math.max(1, rawCrosshatchDistanceBetweenLines.value),
  set: (value) => (rawCrosshatchDistanceBetweenLines.value = Math.max(1, value)),
})

const turnaroundDistance = computed({
  get: () => rawTurnaroundDistance.value,
  set: (value) => (rawTurnaroundDistance.value = value),
})

// Angle of the survey path lines
const surveyLinesAngle = computed({
  get: () => ((rawSurveyLinesAngle.value % 360) + 360) % 360, // This ensures the angle is always between 0 and 359
  set: (value) => (rawSurveyLinesAngle.value = ((value % 360) + 360) % 360),
})

const surveyLinesAngleDisplay = computed({
  get() {
    return Number(surveyLinesAngle.value.toFixed(1))
  },
  set(value) {
    releaseSurveyLinesAngle()
    surveyLinesAngle.value = value
  },
})

// The survey, the waypoints and the speed command are all built in meters and m/s, so only the fields showing them
// follow the unit the user reads.
const { toDisplayBound: metersToDisplayBound, unit: distanceUnit } = useUnitConversion('m')
const { displayedValue: displayedDistanceBetweenSurveyLines } = useUnitInput(distanceBetweenSurveyLines, 'm')
const { displayedValue: displayedCrosshatchDistanceBetweenLines } = useUnitInput(crosshatchDistanceBetweenLines, 'm')
const { displayedValue: displayedTurnaroundDistance } = useUnitInput(turnaroundDistance, 'm')
const { displayedValue: displayedWaypointAltitude, unit: altitudeUnit } = useUnitInput(
  currentWaypointAltitude,
  'm',
  'altitude'
)
const {
  toDisplayUnit: speedToDisplayUnit,
  toDisplayBound: metersPerSecondToDisplayBound,
  toRawUnit: speedToRawUnit,
  unit: speedUnit,
} = useUnitConversion('m/s')

// The speed fields are not bound through useUnitInput, which shows the stored number again in an emptied field,
// while here an empty field is how the operator leaves the vehicle on its own speed.
const cruiseSpeedEmptyHint = t`Leave empty to use the vehicle's own speed.`
const displayedCruiseSpeed = computed(() =>
  localCruiseSpeed.value === null ? '' : speedToDisplayUnit(localCruiseSpeed.value)
)
// A half-typed decimal ("4.") reads as '' too, so the speed is only cleared once the field is left empty.
const onCruiseSpeedInput = (event: Event): void => {
  const field = event.target as HTMLInputElement
  if (field.value === '') return
  localCruiseSpeed.value = speedToRawUnit(round(Number(field.value), 1))
}
const onCruiseSpeedChange = (event: Event): void => {
  const field = event.target as HTMLInputElement
  if (field.value === '' && !field.validity.badInput) localCruiseSpeed.value = null
  if (localCruiseSpeed.value === null) {
    logUserAction("Cleared the mission cruise speed to use the vehicle's own")
    return
  }
  logUserAction(`Set the mission cruise speed to ${displayedCruiseSpeed.value} ${speedUnit.value}`)
}

// The tested speeds are quoted in m/s, so they are read out in whatever the cruise-speed field beside them takes.
const testedSpeed = (metersPerSecond: number): number => metersPerSecondToDisplayBound(metersPerSecond, 1)
const testedSpeeds = computed(() => ({
  safeMin: testedSpeed(1),
  safeMax: testedSpeed(1.5),
  average: testedSpeed(2),
  max: testedSpeed(3),
}))

const onSurveyLinesAngleChange = (angle: number): void => {
  releaseSurveyLinesAngle()
  surveyLinesAngle.value = angle
}

const surveyPathLayer = shallowRef<L.Polyline | null>(null)
const surveyCrosshatchPathLayer = shallowRef<L.Polyline | null>(null)
const surveyTurnaroundLayers = shallowRef<L.Polyline[]>([])
const surveyPolygonLayer = shallowRef<L.Polygon | null>(null)
const surveyPreviewPath = shallowRef<SurveyPreview | null>(null)
const surveyEndpointMarkers = shallowRef<L.Layer[]>([])

const removeSurveyEndpointMarkers = (): void => {
  surveyEndpointMarkers.value.forEach((marker) => planningMap.value?.removeLayer(marker as unknown as L.Layer))
  surveyEndpointMarkers.value = []
}

// Small green chevron marking a survey entrance/exit, oriented perpendicular to the polygon edge it sits on:
// it sits just outside the boundary and points inward for the entrance, outward for the exit.
const createSurveyEndpointChevron = (position: L.LatLng, isEntrance: boolean): L.Marker => {
  const outwardBearing = surveyEndpointEdgeBearing(surveyPolygonVertexesPositions.value, position)
  // The endpoint sits at the box center (12, 20); the glyph sits above it (outward side) with its nearest edge
  // 8px out, clearing the 5px circle by 3px. The entrance points down (inward), the exit up (outward).
  const chevronPath = isEntrance ? 'M6 7 L12 12 L18 7' : 'M6 12 L12 7 L18 12'
  const html =
    `<div style="transform: rotate(${outwardBearing}deg);">` +
    '<svg width="24" height="40" viewBox="0 0 24 40" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    `<path d="${chevronPath}" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${chevronPath}" stroke="#034103" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
    '</svg></div>'
  return L.marker(position, {
    interactive: false,
    icon: L.divIcon({
      className: 'survey-endpoint-chevron',
      html,
      iconSize: [24, 40],
      iconAnchor: [12, 20],
    }),
  })
}

const removeSurveyCrosshatchPathLayer = (): void => {
  if (surveyCrosshatchPathLayer.value) {
    planningMap.value?.removeLayer(surveyCrosshatchPathLayer.value as unknown as L.Layer)
    surveyCrosshatchPathLayer.value = null
  }
}

const clearSurveyPathByUser = (): void => {
  logUserAction('Cleared survey path')
  clearSurveyPath()
  // Clearing the draft is how the user starts over, so vertex adding comes back on even when it had been
  // switched off.
  if (isCreatingSurvey.value) isDrawingSurveyPolygon.value = true
}

const clearSurveyPath = (): void => {
  cancelSurveyRectangleSizing()
  surveyPreviewPath.value = null
  if (surveyPathLayer.value) {
    planningMap.value?.removeLayer(surveyPathLayer.value as unknown as L.Layer)
    surveyPathLayer.value = null
  }
  removeSurveyCrosshatchPathLayer()
  removeSurveyEndpointMarkers()
  surveyTurnaroundLayers.value.forEach((layer) => planningMap.value?.removeLayer(layer as unknown as L.Layer))
  surveyTurnaroundLayers.value = []
  if (surveyPolygonLayer.value) {
    disablePolygonDragging()
    planningMap.value?.removeLayer(surveyPolygonLayer.value as unknown as L.Layer)
    surveyPolygonLayer.value = null
  }
  if (liveSurveyAreaMarker.value) {
    planningMap.value?.removeLayer(liveSurveyAreaMarker.value)
    liveSurveyAreaMarker.value = null
  }
  surveyPolygonVertexesMarkers.value.forEach((marker) => marker.remove())
  surveyEdgeAddMarkers.forEach((marker) => marker.remove())
  surveyPolygonVertexesMarkers.value = []
  surveyPolygonVertexesPositions.value = []
  renderMissionPathSignal()
}

watch([isCreatingSurvey, isCreatingSimplePath], (isCreatingNow) => {
  if (!isCreatingNow) clearSurveyPath()
  clearLiveMeasure()

  if (planningMap.value) {
    const mapContainer = planningMap.value.getContainer()
    mapContainer.style.cursor = 'crosshair'
    planningMap.value.on('mousedown', () => {
      mapContainer.style.cursor = 'grabbing'
    })
    planningMap.value.on('mouseup', () => {
      mapContainer.style.cursor = 'crosshair'
    })
    planningMap.value.on('mouseout', () => {
      mapContainer.style.cursor = 'crosshair'
    })
    if (isCreatingNow) {
      mapContainer.classList.add('survey-cursor')
    } else {
      mapContainer.classList.remove('survey-cursor')
    }
  }
})

// Watches for outside WP coordinate changes
watch(
  () => missionStore.currentPlanningWaypoints,
  (newWaypoints) => {
    newWaypoints.forEach((wp) => {
      const marker = waypointMarkers.value[wp.id]
      if (!marker) return

      const currentLatLng = marker.getLatLng()
      if (
        Math.abs(currentLatLng.lat - wp.coordinates[0]) > 1e-8 ||
        Math.abs(currentLatLng.lng - wp.coordinates[1]) > 1e-8
      ) {
        // Only set if there's an actual difference
        marker.setLatLng(wp.coordinates)
      }
    })
  },
  { deep: true }
)

const updateSurveyMarkersPositions = (): void => {
  surveyPolygonVertexesMarkers.value.forEach((marker, index) => {
    const latlng = surveyPolygonVertexesPositions.value[index]
    marker.setLatLng(latlng)
  })
  updateSurveyEdgeAddMarkers()
}

const updatePolygon = (): void => {
  surveyPolygonVertexesPositions.value = surveyPolygonVertexesMarkers.value.map((marker) => marker.getLatLng())
  if (surveyPolygonLayer.value) {
    surveyPolygonLayer.value.setLatLngs(surveyPolygonVertexesPositions.value)
  } else if (surveyPolygonVertexesPositions.value.length >= 3) {
    surveyPolygonLayer.value = L.polygon(surveyPolygonVertexesPositions.value, {
      color: '#3B82F6',
      fillColor: '#60A5FA',
      fillOpacity: 0.2,
      weight: 3,
      className: 'survey-polygon',
    }).addTo(toRaw(planningMap.value)!)

    enablePolygonDragging()
  }
  if (surveyPolygonLayer.value && surveyPolygonVertexesPositions.value.length >= 3) {
    updateLiveSurveyAreaLabel(surveyPolygonVertexesPositions.value.map((p) => [p.lat, p.lng] as WaypointCoordinates))
  }
  updateSurveyMarkersPositions()
}

// The rectangle's handles and the polygon's edges both hand over the whole ring they have moved, which lands on
// the preview while the area is still being swept and on the draft's own markers once it has been fixed.
const applyDraftCorners = (corners: WaypointCoordinates[]): void => {
  if (isSizingRectangle.value) {
    freezeSizingRectangle(corners)
    return
  }

  surveyPolygonVertexesMarkers.value.forEach((marker, index) => marker.setLatLng(corners[index]))
  updatePolygon()
  createSurveyPath()
  updateConfirmButtonPosition()
}

// A rectangle being sized carries a handle on each corner of the edge it was drawn from, so the vertex that edge
// was started from must come off the map while it lasts: it stands under the handle that has taken it over, and
// would be left behind the moment the rectangle is carried away from it.
watch(isSizingRectangle, (sizing) => {
  const map = planningMap.value
  if (!map) return
  surveyPolygonVertexesMarkers.value.forEach((marker) => {
    if (sizing) marker.remove()
    else marker.addTo(map)
  })
})

const checkAndRemoveSurveyPath = (): void => {
  if (surveyPolygonVertexesPositions.value.length >= 4 || !surveyPathLayer.value) return
  surveyPreviewPath.value = null
  planningMap.value?.removeLayer(surveyPathLayer.value as unknown as L.Layer)
  surveyPathLayer.value = null
  removeSurveyCrosshatchPathLayer()
  removeSurveyEndpointMarkers()
  surveyTurnaroundLayers.value.forEach((layer) => planningMap.value?.removeLayer(layer as unknown as L.Layer))
  surveyTurnaroundLayers.value = []
  renderMissionPathSignal()
}

const createSurveyPath = (): void => {
  if (surveyPolygonVertexesPositions.value.length < 4) {
    checkAndRemoveSurveyPath()
    return
  }

  try {
    const adjustedAngle = 90 - surveyLinesAngle.value
    const result: SurveyPath = orderedSurveyPath(
      {
        polygonPoints: surveyPolygonVertexesPositions.value,
        distanceBetweenLines: distanceBetweenSurveyLines.value,
        linesAngle: adjustedAngle,
        turnaroundDistance: turnaroundDistance.value,
        crosshatch: surveyCrosshatch.value,
        crosshatchDistanceBetweenLines: crosshatchDistanceBetweenLines.value,
      },
      surveyDraftEntryCorner.value
    )

    if (result.path.length === 0) {
      surveyPreviewPath.value = null
      if (!isReshapingSurveyPolygon.value) {
        showDialog({
          variant: 'error',
          message: t`No valid path could be generated. Try adjusting the angle or distance between lines.`,
          timer: 5000,
        })
      }
      return
    }

    if (surveyPathLayer.value) {
      planningMap.value?.removeLayer(surveyPathLayer.value as unknown as L.Layer)
    }
    removeSurveyCrosshatchPathLayer()
    removeSurveyEndpointMarkers()

    surveyTurnaroundLayers.value.forEach((layer) => planningMap.value?.removeLayer(layer as unknown as L.Layer))
    surveyTurnaroundLayers.value = []

    const crosshatchStart = result.crosshatchStartIndex
    const firstPassPath = crosshatchStart !== undefined ? result.path.slice(0, crosshatchStart) : result.path
    // Include the last point of the first pass so the transit leg into the second pass is drawn.
    const crosshatchPath = crosshatchStart !== undefined ? result.path.slice(Math.max(0, crosshatchStart - 1)) : []

    surveyPreviewPath.value = {
      firstPass: firstPassPath.map((point) => [point.lat, point.lng]),
      crosshatch: crosshatchPath.map((point) => [point.lat, point.lng]),
    }

    surveyPathLayer.value = L.polyline(firstPassPath, {
      color: '#2563EB',
      weight: 3,
      opacity: 0.8,
      className: 'survey-path',
    }).addTo(toRaw(planningMap.value)!)

    if (crosshatchStart !== undefined) {
      surveyCrosshatchPathLayer.value = L.polyline(crosshatchPath, {
        color: '#A855F7',
        weight: 1.5,
        opacity: 0.8,
        className: 'survey-path-crosshatch',
      }).addTo(toRaw(planningMap.value)!)
    }

    if (result.turnaroundSegments.length > 0) {
      surveyTurnaroundLayers.value = result.turnaroundSegments.map((segment) =>
        L.polyline(segment, {
          color: '#F97316',
          weight: 5,
          opacity: 0.6,
          className: 'survey-turnaround-path',
        }).addTo(toRaw(planningMap.value)!)
      )
    }

    // Mark the entrance (first point) and exit (last point) of the ordered path so the operator can
    // see where the vehicle enters and leaves the survey while still editing it.
    const entrance = result.path[0]
    const exit = result.path[result.path.length - 1]
    const map = toRaw(planningMap.value)!
    const endpointCircle = (latLng: L.LatLng): L.CircleMarker =>
      L.circleMarker(latLng, {
        radius: 5,
        color: '#ffffff99',
        weight: 2,
        fillColor: '#034103',
        fillOpacity: 1,
        className: 'survey-endpoint-marker',
      }).addTo(map)
    surveyEndpointMarkers.value = [
      endpointCircle(entrance),
      endpointCircle(exit),
      createSurveyEndpointChevron(entrance, true).addTo(map),
      createSurveyEndpointChevron(exit, false).addTo(map),
    ]

    renderMissionPathSignal()
  } catch (error) {
    surveyPreviewPath.value = null
    const errorMessage = (error as Error).message
    showDialog({
      variant: 'error',
      message: t`Failed to generate survey path: ${errorMessage}`,
      timer: 5000,
    })
  }
}

watch(
  () => interfaceStore.configPanelVisible,
  async (isVisible, wasVisible) => {
    if (!isVisible || wasVisible) return

    await nextTick()

    const currentId = selectedWaypoint.value?.id
    if (currentId) applySelectedWaypointMarkerVisual(currentId, undefined)
  }
)

// Watch for changes in distanceBetweenSurveyLines, surveyLinesAngle, and turnaroundDistance
watch(
  [
    distanceBetweenSurveyLines,
    surveyLinesAngle,
    turnaroundDistance,
    surveyCrosshatch,
    crosshatchDistanceBetweenLines,
    surveyDraftEntryCorner,
  ],
  () => createSurveyPath()
)

const surveyEdgeAddMarkers: L.Marker[] = []

const updateSurveyEdgeAddMarkers = (): void => {
  // Remove existing edge markers
  surveyEdgeAddMarkers.forEach((marker) => marker.remove())
  surveyEdgeAddMarkers.length = 0

  // Add new edge markers
  if (surveyPolygonVertexesPositions.value.length >= 3) {
    for (let i = 0; i < surveyPolygonVertexesPositions.value.length; i++) {
      const start = surveyPolygonVertexesPositions.value[i]
      const end = surveyPolygonVertexesPositions.value[(i + 1) % surveyPolygonVertexesPositions.value.length]
      const middle = L.latLng((start.lat + end.lat) / 2, (start.lng + end.lng) / 2)

      const surveyEdgeAddMarker = L.marker(middle, {
        icon: L.divIcon({
          html: `
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: block;">
              <circle cx="10" cy="10" r="9" fill="white" stroke="#3B82F6" stroke-width="2"/>
              <path d="M10 5V15M5 10H15" stroke="#3B82F6" stroke-width="2"/>
            </svg>
          `,
          className: 'edge-marker',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })

      surveyEdgeAddMarker.on('click', (e: L.LeafletMouseEvent) => addSurveyPoint(e.latlng, i))
      surveyEdgeAddMarker.addTo(toRaw(planningMap.value)!)
      surveyEdgeAddMarkers.push(surveyEdgeAddMarker)
    }
  }
}

const onUpdateSurveyVertex = (index: number, latlng: L.LatLng): void => {
  const marker = surveyPolygonVertexesMarkers.value[index]
  if (marker) {
    marker.setLatLng(latlng)
    updatePolygon()
    createSurveyPath()
  }
}

const onRemoveSurveyVertex = (index: number): void => {
  const marker = surveyPolygonVertexesMarkers.value[index]
  if (marker) {
    logUserAction('Removed survey polygon vertex')
    pushSurveyPolygonSnapshot()
    surveyPolygonVertexesPositions.value.splice(index, 1)
    surveyPolygonVertexesMarkers.value.splice(index, 1)
    marker.remove()
    updatePolygon()
    updateSurveyEdgeAddMarkers()
    checkAndRemoveSurveyPath()
    createSurveyPath()
  }
}

const addSurveyPoint = (latlng: L.LatLng, edgeIndex: number | undefined = undefined): void => {
  if (!isCreatingSurvey.value) return

  logUserAction('Added survey polygon vertex')
  pushSurveyPolygonSnapshot()

  if (edgeIndex === undefined) {
    surveyPolygonVertexesPositions.value.push(latlng)
  } else {
    surveyPolygonVertexesPositions.value.splice(edgeIndex + 1, 0, latlng)
  }

  const newMarker = createSurveyVertexMarker(
    latlng,
    // onClick callback
    (marker) => {
      const index = surveyPolygonVertexesMarkers.value.indexOf(marker)
      if (index !== -1) {
        onRemoveSurveyVertex(index)
      }
    },
    // onDrag callback
    () => {
      updatePolygon()
      createSurveyPath()
    }
  ).addTo(toRaw(planningMap.value)!)

  if (edgeIndex === undefined) {
    surveyPolygonVertexesMarkers.value.push(newMarker)
  } else {
    surveyPolygonVertexesMarkers.value.splice(edgeIndex + 1, 0, newMarker)
  }

  updatePolygon()
  updateSurveyEdgeAddMarkers()
  createSurveyPath()
}

watch(isCreatingSurvey, (isCreatingNow) => {
  if (isCreatingNow) {
    existingWaypoints.value = [...missionStore.currentPlanningWaypoints]
    surveyWaypoints.value = []
    // The vertex list stays folded away behind its own arrow, since the map is what the area is drawn on.
    interfaceStore.configPanelVisible = false
  } else {
    clearSurveyPath()
    // The format row sits in the folded panel, so a survey started from the toolbox must not inherit the last one.
    surveyDrawShape.value = 'free-form'
  }
})

const generateWaypointsFromSurvey = (): void => {
  if (!surveyPathLayer.value) {
    showDialog({ variant: 'error', message: t`No survey path to generate waypoints from.`, timer: 2000 })
    return
  }

  logUserAction('Generated waypoints from survey')

  missionStore.pushUndoSnapshot()

  const newSurveyId = uuid()

  const polygonCoordinates: WaypointCoordinates[] = surveyPolygonVertexesPositions.value.map((latLng) => [
    latLng.lat,
    latLng.lng,
  ])

  const adjustedAngle = 90 - surveyLinesAngle.value
  const { path: continuousPath } = orderedSurveyPath(
    {
      polygonPoints: surveyPolygonVertexesPositions.value,
      distanceBetweenLines: distanceBetweenSurveyLines.value,
      linesAngle: adjustedAngle,
      turnaroundDistance: turnaroundDistance.value,
      crosshatch: surveyCrosshatch.value,
      crosshatchDistanceBetweenLines: crosshatchDistanceBetweenLines.value,
    },
    surveyDraftEntryCorner.value
  )

  if (!continuousPath.length) {
    showDialog({
      variant: 'error',
      message: t`No valid path could be generated. Try adjusting the angle or distance between lines.`,
      timer: 3000,
    })
    return
  }

  const newSurveyWaypoints: Waypoint[] = continuousPath.map((latLng: L.LatLng) => ({
    id: uuid(),
    coordinates: [latLng.lat, latLng.lng],
    altitude: currentWaypointAltitude.value,
    altitudeReferenceType: currentWaypointAltitudeRefType.value,
    commands: makeDefaultNavCommands(),
  }))

  const segInsertIdx = segmentSurveyInsertIndex.value
  const waypointInsertIdx = undoWaypointInsertIndex.value
  const surveyInsertIdx = undoSurveyInsertIndex.value
  segmentSurveyInsertIndex.value = null
  undoWaypointInsertIndex.value = null
  undoSurveyInsertIndex.value = null

  const effectiveInsertIdx = segInsertIdx ?? waypointInsertIdx
  if (effectiveInsertIdx !== null) {
    missionStore.currentPlanningWaypoints.splice(effectiveInsertIdx, 0, ...newSurveyWaypoints)
  } else {
    missionStore.currentPlanningWaypoints.push(...newSurveyWaypoints)
  }

  const newSurvey: Survey = {
    id: newSurveyId,
    polygonCoordinates: polygonCoordinates,
    distanceBetweenLines: distanceBetweenSurveyLines.value,
    surveyLinesAngle: surveyLinesAngle.value,
    turnaroundDistance: turnaroundDistance.value,
    crosshatch: surveyCrosshatch.value,
    crosshatchDistanceBetweenLines: crosshatchDistanceBetweenLines.value,
    entryCorner: surveyDraftEntryCorner.value,
    sensorCompensation: surveyDraftSensorCompensation.value,
    waypoints: newSurveyWaypoints,
  }

  if (surveyInsertIdx !== null) {
    surveys.value.splice(surveyInsertIdx, 0, newSurvey)
  } else {
    addSurvey(newSurvey)
  }
  selectedSurveyId.value = newSurvey.id
  newSurveyWaypoints.forEach((waypoint) => addWaypointMarker(waypoint))
  clearSurveyPath()
  isCreatingSurvey.value = false
  isDrawingSurveyPolygon.value = false
  updateWaypointMarkers()
  if (newSurvey.sensorCompensation) scheduleCompensation(newSurvey.id)

  openSnackbar({ variant: 'success', message: t`Waypoints generated from survey path.`, duration: 1000 })
}

// A waypoint is numbered by its first command, so one carrying several commands advances the next number by that many.
const waypointNumbers = computed(() => {
  const numbers: Record<string, number> = {}
  let next = 1
  missionStore.currentPlanningWaypoints.forEach((wp) => {
    numbers[wp.id] = next
    next += wp.commands.length
  })
  return numbers
})

// Helper function to create waypoint marker HTML with command count indicator
const createWaypointMarkerHtml = (
  commandCount: number,
  isSelected = false,
  isEntryExit = false,
  isEndpoint = false,
  waypointId = ''
): string => {
  const baseClass = isSelected ? 'selected-marker' : 'marker-icon'
  const size = getEffectiveMarkerSize(zoom.value)
  const markerSizeClass = `wp-marker-${size}`
  const showSmallCommandCount = size !== 'md' && commandCount > 1
  const showCommandCount = size === 'md' && commandCount > 1
  const entryExitClass = isEntryExit ? ' green-marker' : ''
  const endpointClass = isEndpoint ? ' endpoint-marker' : ''
  const breachTitle = waypointId ? breachTitleFor(waypointId) : ''
  const breachClass = breachTitle ? ' breaching-marker' : ''
  // A marker is a Leaflet divIcon rather than a component, so the reason rides on the native
  // `title`, which the browser shows at every zoom without a second tooltip fighting the number.
  const breachAttribute = breachTitle ? ` title="${escapeHtml(breachTitle)}"` : ''
  const number = size === 'md' ? waypointNumbers.value[waypointId] : undefined

  return `
    <div class="${markerSizeClass}">
      <div class="${baseClass} waypoint-main-marker${entryExitClass}${endpointClass}${breachClass}"${breachAttribute}></div>
      ${number === undefined ? '' : `<span class="waypoint-number">${number}</span>`}
      ${showCommandCount ? `<div class="command-count-indicator">${commandCount}</div>` : ''}
      ${showSmallCommandCount ? `<div class="command-count-indicator small">${commandCount}</div>` : ''}
    </div>
  `
}

const isEndpointWaypoint = (waypointId: string): boolean => {
  const wps = missionStore.currentPlanningWaypoints
  if (wps.length === 0) return false
  return waypointId === wps[0].id || waypointId === wps[wps.length - 1].id
}

const updateWaypointMarkers = (): void => {
  if (!planningMap.value) return

  const currentZoom = zoom.value
  const markerSize = getEffectiveMarkerSize(currentZoom)

  const wps = missionStore.currentPlanningWaypoints
  wps.forEach((wp, idx) => {
    const marker = waypointMarkers.value[wp.id]
    if (marker) {
      // Update marker icon to show command count
      const isSelected = selectedWaypoint.value?.id === wp.id
      const isEndpoint = idx === 0 || idx === wps.length - 1
      const dimensions = getIconDimensionsFromMarkerSize(markerSize)

      marker.setIcon(
        L.divIcon({
          html: createWaypointMarkerHtml(
            wp.commands.length,
            isSelected,
            surveyEntryExitWaypointIds.value.has(wp.id),
            isEndpoint,
            wp.id
          ),
          className: 'waypoint-marker-icon',
          iconSize: dimensions.iconSize,
          iconAnchor: dimensions.iconAnchor,
        })
      )
    }
  })
}

// Toggles the crosshatch option while drawing a new survey. Bound to the button and checkbox so the
// programmatic resets (undo / survey load) that also set surveyCrosshatch are not logged as user actions.
const setSurveyCrosshatch = (value: boolean | null): void => {
  const enabled = Boolean(value)
  logUserAction(`${enabled ? 'Enabled' : 'Disabled'} 90° crosshatch re-fly for survey`)
  surveyCrosshatch.value = enabled
  // A crosshatch survey exposes 8 entry corners, a plain one only 4: keep the draft corner in range.
  surveyDraftEntryCorner.value = surveyDraftEntryCorner.value % surveyEntryCornerCount(enabled)
}

const rotateDraftSurveyEntryPoint = (): void => {
  const nextCorner = (surveyDraftEntryCorner.value + 1) % surveyEntryCornerCount(surveyCrosshatch.value)
  logUserAction(`Rotated draft survey entry point to corner ${nextCorner + 1}`)
  surveyDraftEntryCorner.value = nextCorner
}

const toggleSurveyCrosshatch = (): void => {
  if (!selectedSurvey.value) {
    openSnackbar({ variant: 'error', message: t`No survey selected.`, duration: 2000 })
    return
  }
  logUserAction(`${selectedSurvey.value.crosshatch ? 'Disabled' : 'Enabled'} 90° crosshatch on survey`)
  missionStore.pushUndoSnapshot()
  selectedSurvey.value.crosshatch = !selectedSurvey.value.crosshatch
  // Keep the entry corner in range: a crosshatch survey exposes 8 corners, a plain one only 4.
  selectedSurvey.value.entryCorner =
    (selectedSurvey.value.entryCorner ?? 0) % surveyEntryCornerCount(selectedSurvey.value.crosshatch)
  regenerateSurveyWaypoints()
}

const regenerateSurveyWaypoints = (angle?: number): void => {
  if (!selectedSurveyId.value) {
    openSnackbar({ variant: 'error', message: t`No survey selected.`, duration: 2000 })
    return
  }

  logUserAction('Regenerated survey waypoints')
  regenerateSelectedSurveyWaypoints(angle)
}

// Rebuilds the selected survey's waypoints from its polygon and current settings. Kept separate from the
// logged handler so entry-point rotation can reuse it without logging a spurious "regenerated" action.
const regenerateSelectedSurveyWaypoints = (angle?: number): void => {
  if (selectedSurvey.value) {
    selectedSurvey.value?.waypoints.forEach((waypoint) => {
      const marker = waypointMarkers.value[waypoint.id]
      if (marker) {
        planningMap.value?.removeLayer(marker)
        delete waypointMarkers.value[waypoint.id]
      }
    })

    const adjustedAngle = 90 - (angle || selectedSurvey.value.surveyLinesAngle)
    const { path: continuousPath } = orderedSurveyPath(
      {
        polygonPoints: selectedSurvey.value.polygonCoordinates.map((coord) => L.latLng(coord[0], coord[1])),
        distanceBetweenLines: selectedSurvey.value.distanceBetweenLines,
        linesAngle: adjustedAngle,
        turnaroundDistance: selectedSurvey.value.turnaroundDistance,
        crosshatch: selectedSurvey.value.crosshatch,
        crosshatchDistanceBetweenLines:
          selectedSurvey.value.crosshatchDistanceBetweenLines ?? selectedSurvey.value.distanceBetweenLines,
      },
      selectedSurvey.value.entryCorner ?? 0
    )

    if (!continuousPath.length) {
      openSnackbar({
        message: t`No valid path could be generated. Try adjusting the angle or distance between lines.`,
        variant: 'error',
        duration: 2000,
      })
      return
    }

    const existingWaypoint = selectedSurvey.value.waypoints[0]
    const surveyAltitude = existingWaypoint?.altitude ?? currentWaypointAltitude.value
    const surveyAltitudeRefType = existingWaypoint?.altitudeReferenceType ?? currentWaypointAltitudeRefType.value

    const newWaypoints: Waypoint[] = continuousPath.map((latLng: L.LatLng) => ({
      id: uuid(),
      coordinates: [latLng.lat, latLng.lng],
      altitude: surveyAltitude,
      altitudeReferenceType: surveyAltitudeRefType,
      commands: makeDefaultNavCommands(),
    }))

    const firstOldWaypointIndex = missionStore.currentPlanningWaypoints.findIndex(
      (wp) => wp.id === selectedSurvey.value!.waypoints[0].id
    )

    if (firstOldWaypointIndex === -1) {
      openSnackbar({ variant: 'error', message: t`Failed to find old waypoints.`, duration: 2000 })
      return
    }

    missionStore.currentPlanningWaypoints.splice(
      firstOldWaypointIndex,
      selectedSurvey.value.waypoints.length,
      ...newWaypoints
    )

    selectedSurvey.value.waypoints = newWaypoints
    selectedSurvey.value.surveyLinesAngle = angle || selectedSurvey.value.surveyLinesAngle
    updateSurvey(selectedSurveyId.value, { ...selectedSurvey.value })

    newWaypoints.forEach((waypoint) => addWaypointMarker(waypoint))
    updateWaypointMarkers()
    if (selectedSurvey.value.sensorCompensation) scheduleCompensation(selectedSurvey.value.id)
  }
}

const createSurveyVertexMarker = (
  latlng: L.LatLng,
  onClick: (marker: L.Marker, evt: L.LeafletEvent) => void,
  onDrag: () => void
): L.Marker => {
  let justCreated = true

  return L.marker(latlng, {
    icon: L.divIcon({
      html: `
        <div class="survey-vertex-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="12" cy="12" r="5" fill="#3B82F6" stroke="white" stroke-width="2"/>
          </svg>
          <div class="delete-popup" style="display: none;">
            <button class="delete-button">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2 4h12M4 4v10a2 2 0 002 2h4a2 2 0 002-2V4M6 4V2h4v2"
                      stroke="white" stroke-width="1.5"
                      stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
          </div>
        </div>
      `,
      className: 'custom-div-icon',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    }),
    draggable: true,
  })
    .on('dragstart', () => {
      isDraggingSurveyVertex.value = true
      pushSurveyPolygonSnapshot()
    })
    .on('drag', () => {
      onDrag()
    })
    .on('dragend', () => {
      isDraggingSurveyVertex.value = false
      onDrag()
    })
    .on('mouseover', (event: L.LeafletEvent) => {
      if (justCreated) {
        justCreated = false
        return
      }
      const target = event.target as L.Marker
      const popup = target.getElement()?.querySelector('.delete-popup') as HTMLDivElement
      if (popup) popup.style.display = 'block'
    })
    .on('mouseout', (event: L.LeafletEvent) => {
      const target = event.target as L.Marker
      const popup = target.getElement()?.querySelector('.delete-popup') as HTMLDivElement
      if (popup) popup.style.display = 'none'
    })
    .on('click', (event: L.LeafletMouseEvent) => {
      // While the area is still being drawn, a click on any corner closes it, leaving deletion to the trash button.
      const clickedTrash = (event.originalEvent.target as Element | null)?.closest('.delete-popup')
      if (isDrawingSurveyPolygon.value && surveyPolygonVertexesPositions.value.length >= 3 && !clickedTrash) {
        logUserAction('Closed survey polygon by clicking a vertex')
        isDrawingSurveyPolygon.value = false
        return
      }
      const target = event.target as L.Marker
      onClick(target, event)
    })
}

const undoGenerateWaypoints = (): void => {
  if (undoIsInProgress.value) return
  logUserAction('Undid generated survey waypoints')
  contextMenuVisible.value = false
  undoIsInProgress.value = true

  missionStore.pushUndoSnapshot()

  const surveyId = selectedSurveyId.value

  const survey = surveys.value.find((s) => s.id === surveyId)
  if (!surveyId || !survey) {
    openSnackbar({ variant: 'error', message: t`Nothing to undo.`, duration: 2000 })
    undoIsInProgress.value = false
    return
  }

  const firstWp = survey.waypoints[0]
  const waypointIdx = firstWp
    ? missionStore.currentPlanningWaypoints.findIndex((wp) => wp.id === firstWp.id)
    : missionStore.currentPlanningWaypoints.length
  const surveyIdx = surveys.value.findIndex((s) => s.id === surveyId)

  undoWaypointInsertIndex.value = waypointIdx !== -1 ? waypointIdx : null
  undoSurveyInsertIndex.value = surveyIdx !== -1 ? surveyIdx : null

  survey.waypoints.forEach((waypoint) => {
    const index = missionStore.currentPlanningWaypoints.findIndex((wp) => wp.id === waypoint.id)
    if (index !== -1) {
      missionStore.currentPlanningWaypoints.splice(index, 1)
    }
    const marker = waypointMarkers.value[waypoint.id]
    if (marker) {
      planningMap.value?.removeLayer(marker)
      delete waypointMarkers.value[waypoint.id]
    }
  })

  planningMap.value?.eachLayer((layer) => {
    if (layer instanceof L.Polyline && layer.options.className === 'waypoint-connection') {
      planningMap.value?.removeLayer(layer)
    }
  })

  if (surveyIdx !== -1) {
    surveys.value.splice(surveyIdx, 1)
  }
  selectedSurveyId.value = ''

  surveyPolygonVertexesPositions.value = survey.polygonCoordinates.map(([lat, lng]) => L.latLng(lat, lng))
  distanceBetweenSurveyLines.value = survey.distanceBetweenLines
  surveyLinesAngle.value = survey.surveyLinesAngle
  releaseSurveyLinesAngle()
  surveyCrosshatch.value = survey.crosshatch ?? false
  crosshatchDistanceBetweenLines.value = survey.crosshatchDistanceBetweenLines ?? survey.distanceBetweenLines
  surveyDraftEntryCorner.value = survey.entryCorner ?? 0
  surveyDraftSensorCompensation.value = survey.sensorCompensation

  isCreatingSurvey.value = true
  isDrawingSurveyPolygon.value = false

  rebuildSurveyPolygonFromPositions()
  clearSurveyPolygonUndoStack()
  updateWaypointMarkers()
  openSnackbar({ variant: 'success', message: t`Undo successful.`, duration: 1000 })
  undoIsInProgress.value = false
  removeSurveyAreaSquareMeters(surveyId)
}

const addWaypointMarker = (waypoint: Waypoint): void => {
  if (!planningMap.value) return

  const newMarker = L.marker(waypoint.coordinates, { draggable: true })

  newMarker.on('dragstart', () => missionStore.pushUndoSnapshot())
  newMarker.on('drag', () => {
    const latlng = newMarker.getLatLng()
    missionStore.moveWaypoint(waypoint.id, [latlng.lat, latlng.lng])
    isDraggingMarker.value = true
    dragMeasureOverlay.renderDragMeasurePills(waypoint.id)
  })

  newMarker.on('dragend', () => {
    const latlng = newMarker.getLatLng()
    missionStore.moveWaypoint(waypoint.id, [latlng.lat, latlng.lng])
    isDraggingMarker.value = false
    dragMeasureOverlay.destroyDragMeasureOverlay()
  })

  newMarker.on('contextmenu', (event: LeafletMouseEvent) => {
    contextMenuType.value = 'waypoint'
    const oldId = selectedWaypoint.value?.id
    selectedWaypoint.value = waypoint
    applySelectedWaypointMarkerVisual(waypoint.id, oldId)
    selectedSurveyId.value = ''
    interfaceStore.configPanelVisible = false
    currentCursorGeoCoordinates.value = [event.latlng.lat, event.latlng.lng]
    showContextMenu(event)
  })

  newMarker.on('click', (event: LeafletMouseEvent) => {
    L.DomEvent.stopPropagation(event)
    L.DomEvent.preventDefault(event.originalEvent)

    const mouse = event.originalEvent as MouseEvent
    if (mouse.shiftKey) {
      const oldId = selectedWaypoint.value?.id
      selectedWaypoint.value = waypoint
      applySelectedWaypointMarkerVisual(waypoint.id, oldId)
      removeSelectedWaypoint()
      return
    }

    // Default: open config panel
    hideContextMenu()
    openWaypointConfig(waypoint)
  })

  const currentMarkerSize = getEffectiveMarkerSize(zoom.value)
  const dimensions = getIconDimensionsFromMarkerSize(currentMarkerSize)
  const markerIcon = L.divIcon({
    html: createWaypointMarkerHtml(
      waypoint.commands.length,
      false,
      surveyEntryExitWaypointIds.value.has(waypoint.id),
      isEndpointWaypoint(waypoint.id),
      waypoint.id
    ),
    className: 'waypoint-marker-icon',
    iconSize: dimensions.iconSize,
    iconAnchor: dimensions.iconAnchor,
  })
  newMarker.setIcon(markerIcon)

  newMarker.addTo(planningMap.value)
  waypointMarkers.value[waypoint.id] = newMarker
}

const { getEffectiveMarkerSize } = useWaypointMarkerSize(() => {
  if (planningMap.value) updateWaypointMarkers()
})

const getIconDimensionsFromMarkerSize = (size: MarkerSizes): IconDimensions => {
  if (size === 'xs') {
    return { iconSize: [6, 6], iconAnchor: [3, 3] }
  }
  if (size === 'sm') {
    return { iconSize: [12, 12], iconAnchor: [6, 6] }
  }
  return { iconSize: [26, 26], iconAnchor: [13, 13] } // md size
}

const openWaypointConfig = (waypoint: Waypoint): void => {
  const oldId = selectedWaypoint.value?.id
  selectedWaypoint.value = waypoint
  applySelectedWaypointMarkerVisual(waypoint.id, oldId)
  selectedSurveyId.value = ''
  interfaceStore.configPanelVisible = true
}

const selectWaypointByIndex = (index: number): void => {
  const waypoint = missionStore.currentPlanningWaypoints[index]
  if (!waypoint) return
  const oldId = selectedWaypoint.value?.id
  // Only an already open waypoint panel follows the selection, so a stale flag must not open it.
  if (!oldId) interfaceStore.configPanelVisible = false
  selectedWaypoint.value = waypoint
  applySelectedWaypointMarkerVisual(waypoint.id, oldId)
  selectedSurveyId.value = ''
}

// single source of truth for selected-marker visuals
const applySelectedWaypointMarkerVisual = (newWaypointId?: string, oldWaypointId?: string): void => {
  const markerSize = getEffectiveMarkerSize(zoom.value)

  if (oldWaypointId) {
    const oldMarker = waypointMarkers.value[oldWaypointId]
    if (oldMarker) {
      const oldWp = missionStore.currentPlanningWaypoints.find((w) => w.id === oldWaypointId)
      const dimensions = getIconDimensionsFromMarkerSize(markerSize)
      oldMarker.setIcon(
        L.divIcon({
          html: createWaypointMarkerHtml(
            oldWp?.commands.length ?? 0,
            false,
            surveyEntryExitWaypointIds.value.has(oldWaypointId),
            isEndpointWaypoint(oldWaypointId),
            oldWaypointId
          ),
          className: 'waypoint-marker-icon',
          iconSize: dimensions.iconSize,
          iconAnchor: dimensions.iconAnchor,
        })
      )
    }
  }

  if (newWaypointId) {
    const newMarker = waypointMarkers.value[newWaypointId]
    if (newMarker) {
      const newWp = missionStore.currentPlanningWaypoints.find((w) => w.id === newWaypointId)
      const dimensions = getIconDimensionsFromMarkerSize(markerSize)
      newMarker.setIcon(
        L.divIcon({
          html: createWaypointMarkerHtml(
            newWp?.commands.length ?? 0,
            true,
            surveyEntryExitWaypointIds.value.has(newWaypointId),
            isEndpointWaypoint(newWaypointId),
            newWaypointId
          ),
          className: 'waypoint-marker-icon',
          iconSize: dimensions.iconSize,
          iconAnchor: dimensions.iconAnchor,
        })
      )
    }
  }
}

const loadDraftMission = async (
  mission: CockpitMission,
  options?: {
    /** Keep the host map's current center/zoom instead of restoring the saved-mission settings. */
    preserveMapView?: boolean
    /**
     * Whether to assign a new automatic name and reset the mission start time. Defaults to true.
     */
    startNewMission?: boolean
  }
): Promise<void> => {
  clearCurrentMission({ startNewMission: options?.startNewMission })

  try {
    if (!options?.preserveMapView) {
      mapCenter.value = mission.settings.mapCenter
      zoom.value = mission.settings.zoom
    }
    currentWaypointAltitude.value = mission.settings.currentWaypointAltitude
    currentWaypointAltitudeRefType.value = mission.settings.currentWaypointAltitudeRefType
    missionStore.plannedCruiseSpeed = missionCruiseSpeed(mission.settings)

    drawMissionOnTheMap(mission.waypoints)

    if (mission.surveys?.length) {
      missionStore.currentPlanningSurveys.push(...mission.surveys)
    }

    openSnackbar({ variant: 'success', message: t`Draft mission loaded.`, duration: 2000 })
  } catch (error) {
    openSnackbar({ variant: 'error', message: t`Failed to load draft mission: ${error}`, duration: 3000 })
  }
}

// Edited in place, like undo, so the undo history, a survey being drawn and the open config panel all survive.
const replaceMissionFromTerrain = (mission: TerrainMissionEdit, message: string, undoable = true): void => {
  if (undoable) missionStore.pushUndoSnapshot('terrain')
  Object.values(waypointMarkers.value).forEach((marker) => planningMap.value?.removeLayer(marker))
  waypointMarkers.value = {}
  const byId: Record<string, Waypoint | undefined> = Object.fromEntries(
    mission.waypoints.map((waypoint) => [waypoint.id, waypoint])
  )
  const linkedSurveys = mission.surveys.map((survey) => ({
    ...survey,
    waypoints: survey.waypoints.map((waypoint) => byId[waypoint.id] ?? waypoint),
  }))
  missionStore.currentPlanningWaypoints.splice(0, missionStore.currentPlanningWaypoints.length, ...mission.waypoints)
  missionStore.currentPlanningSurveys.splice(0, missionStore.currentPlanningSurveys.length, ...linkedSurveys)
  missionStore.currentPlanningWaypoints.forEach((waypoint) => addWaypointMarker(waypoint))
  if (selectedWaypoint.value) selectedWaypoint.value = byId[selectedWaypoint.value.id]
  updateWaypointMarkers()
  openSnackbar({ variant: 'success', message, duration: 2000 })
}

const { compensationLabel, scheduleCompensation, compensatingIds } = useSurveyCompensation(
  replaceMissionFromTerrain,
  true
)

const toggleSurveySensorCompensation = (): void => {
  const survey = selectedSurvey.value
  if (!survey) return
  logUserAction(`${survey.sensorCompensation ? 'Disabled' : 'Enabled'} sensor compensation on survey`)
  if (!survey.sensorCompensation) {
    scheduleCompensation(survey.id, true)
    return
  }
  missionStore.pushUndoSnapshot()
  delete survey.sensorCompensation
  regenerateSelectedSurveyWaypoints()
}

// Backed by a debounced watcher so the deep clone runs at most once per change burst, instead of
// firing on every reactive read of the prop while the library modal is open.
const buildCurrentMissionSnapshot = (): CockpitMission =>
  toPlain({
    version: 0,
    settings: {
      mapCenter: mapCenter.value,
      zoom: zoom.value,
      currentWaypointAltitude: currentWaypointAltitude.value,
      currentWaypointAltitudeRefType: currentWaypointAltitudeRefType.value,
      // Use the local (in-input) cruise speed so library saves capture pending changes the user
      // typed but hasn't committed back to the store yet (e.g. by uploading the mission).
      ...cruiseSpeedSettings(localCruiseSpeed.value),
    },
    waypoints: missionStore.currentPlanningWaypoints,
    surveys: missionStore.currentPlanningSurveys,
  })

const currentMissionSnapshot = ref<CockpitMission>(buildCurrentMissionSnapshot())

watchDebounced(
  [
    () => missionStore.currentPlanningWaypoints,
    () => missionStore.currentPlanningSurveys,
    mapCenter,
    zoom,
    currentWaypointAltitude,
    currentWaypointAltitudeRefType,
    localCruiseSpeed,
  ],
  () => {
    currentMissionSnapshot.value = buildCurrentMissionSnapshot()
  },
  { debounce: 100, deep: true }
)

const currentMissionEstimatesSnapshot = computed<MissionEstimatesSnapshot>(() => ({
  pathLength: missionEstimates.totalMissionLength.value,
  duration: missionEstimates.totalMissionDuration.value,
  energy: missionEstimates.totalMissionEnergy.value,
  totalSurveyCoverage: missionEstimates.totalSurveyCoverage.value,
  missionCoverageArea: missionEstimates.missionCoverageAreaSquareMeters.value,
}))

const openMissionLibrary = (
  options: {
    /** Segment index to splice the loaded mission into; omit for a normal placement. */
    segmentInsertIndex?: number | null
    /** Open the library straight into the "save current mission" form. */
    openSaveDialog?: boolean
  } = {}
): void => {
  // Set the segment-insert / save intent in the same call that opens the library, so callers never
  // have to poke `pendingSegmentInsertIndex` around the open; a plain toolbar open clears it.
  pendingSegmentInsertIndex.value = options.segmentInsertIndex ?? null
  missionLibraryOpenSaveOnMount.value = options.openSaveDialog ?? false
  const insertIndex = options.segmentInsertIndex
  logUserAction(
    options.openSaveDialog
      ? 'Opened the mission library to save the current mission'
      : insertIndex == null
      ? 'Opened the mission library'
      : insertIndex < 0
      ? 'Opened the mission library to prepend a mission before the first waypoint'
      : 'Opened the mission library to insert a mission into a segment'
  )
  interfaceStore.missionLibraryVisibility = true
}

const { hasLastUploadedMission, restoreLastUploadedMission } = useMissionOperations({
  loadDraftMission,
  showDialog,
  closeDialog,
  openSnackbar,
})

const missionToolboxSidebarRef = ref<InstanceType<typeof MissionPlanningSidebar> | null>(null)
const missionToolboxRef = computed<HTMLElement | null>(() => missionToolboxSidebarRef.value?.rootEl ?? null)
const missionActionsMenuExpanded = ref(false)
const missionToolboxPinnedTop = ref<number | null>(null)
const { height: missionToolboxHeight } = useElementSize(missionToolboxRef, undefined, { box: 'border-box' })

// Centered against the window band between the bars, rather than left to the flex container, whose box
// can be taller than the window and then leaves a tall toolbox running under the bottom bar.
const missionToolboxTop = computed<number>(() => {
  const topBound = widgetStore.currentTopBarHeightPixels + MISSION_TOOLBOX_BAR_GAP_PX
  const bottomBound = windowHeight.value - widgetStore.currentBottomBarHeightPixels - MISSION_TOOLBOX_BAR_GAP_PX

  // The top is held while the actions menu is open, so the frames of its expand transition grow the box
  // downward instead of re-centering it and sliding the chevron out from under the pointer.
  if (missionToolboxPinnedTop.value !== null) {
    const bottomOverflow = missionToolboxPinnedTop.value + missionToolboxHeight.value - bottomBound
    if (bottomOverflow <= 0) return missionToolboxPinnedTop.value
    return Math.max(topBound, missionToolboxPinnedTop.value - bottomOverflow)
  }

  return Math.max(topBound, topBound + (bottomBound - topBound - missionToolboxHeight.value) / 2)
})

watch(missionActionsMenuExpanded, (expanded) => {
  missionToolboxPinnedTop.value = expanded ? missionToolboxTop.value : null
})

const missionToolboxCollapsed = ref(false)
let toolboxCollapsedBeforeTerrain = false

const onTerrainDockOpen = (open: boolean): void => {
  if (open) toolboxCollapsedBeforeTerrain = missionToolboxCollapsed.value
  missionToolboxCollapsed.value = open || toolboxCollapsedBeforeTerrain
}

const handleLoadMissionFromLibrary = (mission: SavedMission): void => {
  if (mission.vehicleType && !vehicleStore.isVehicleOnline) {
    missionStore.plannedVehicleType = mission.vehicleType
  }

  // Move the pending intent into a placement-scoped tracker so it survives the dialog/flow.
  placementInsertSegmentIndex.value = pendingSegmentInsertIndex.value
  pendingSegmentInsertIndex.value = null
  const isInserting = placementInsertSegmentIndex.value !== null
  // Anything already on the planner is merged with rather than replaced, so the labels have to say
  // "add" instead of "load" and the message has to name what happens to the existing work.
  const isMerging = isInserting || canSaveCurrentMissionToLibrary.value

  showDialog({
    variant: 'info',
    title: isInserting ? t`Insert mission` : isMerging ? t`Add mission` : t`Load mission`,
    message: isMerging
      ? t`"${mission.name}" will be added to the mission you are already planning. Where should it go?`
      : t`Where should "${mission.name}" be placed?`,
    persistent: false,
    maxWidth: 620,
    actions: [
      {
        text: t`Cancel`,
        action: () => {
          placementInsertSegmentIndex.value = null
          closeDialog()
        },
      },
      {
        text: isMerging ? t`At its original location` : t`Keep original location`,
        action: () => {
          closeDialog()
          logUserAction(`Loaded mission "${mission.name}" at its original location`)
          finalizeMissionPlacement(mission)
        },
      },
      {
        text: t`Reposition on map`,
        class: 'bg-[#FFFFFF33]',
        action: () => {
          closeDialog()
          logUserAction(`Started repositioning mission "${mission.name}" on the map`)
          startFreePlacement(mission)
        },
      },
    ],
  })
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
})

const onMapClick = (e: L.LeafletMouseEvent): void => {
  // Swallow map clicks during placement; confirm/cancel happen via the dedicated overlay buttons.
  if (isPlacingMission.value) return
  hideContextMenu()

  // The dedicated home-setting handler owns this click; bail so we don't also drop a survey vertex or waypoint here.
  if (isSettingHomeWaypoint.value) return

  // A drag that aimed the line has already said where the point goes, so a click the browser raises out of that
  // same gesture is not another point.
  if (touchDrawingSwallowsClick()) return

  if (onFenceMapClick(e)) return

  const oldWaypoint = selectedWaypoint.value
  if (oldWaypoint) {
    const oldMarker = waypointMarkers.value[oldWaypoint.id]
    if (oldMarker) {
      const markerSize = getEffectiveMarkerSize(zoom.value)
      const dimensions = getIconDimensionsFromMarkerSize(markerSize)
      oldMarker.setIcon(
        L.divIcon({
          html: createWaypointMarkerHtml(
            oldWaypoint.commands.length,
            false,
            surveyEntryExitWaypointIds.value.has(oldWaypoint.id),
            isEndpointWaypoint(oldWaypoint.id),
            oldWaypoint.id
          ),
          className: 'waypoint-marker-icon',
          iconSize: dimensions.iconSize,
          iconAnchor: dimensions.iconAnchor,
        })
      )
    }
  }

  if (interfaceStore.configPanelVisible && !isCreatingSurvey.value) {
    selectedWaypoint.value = undefined
    interfaceStore.configPanelVisible = false
  }

  if (ignoreNextClick) {
    ignoreNextClick = false
    return
  }

  const mouse = e.originalEvent as MouseEvent
  if (!isCreatingSurvey.value && (mouse.ctrlKey || mouse.metaKey)) {
    addWaypointFromClick(e.latlng)
    return
  }

  if (mouse.shiftKey && planningMap.value) {
    const clickPoint = planningMap.value.latLngToContainerPoint(e.latlng)
    let targetWpId: string | null = null
    for (const [id, marker] of Object.entries(waypointMarkers.value)) {
      const markerPoint = planningMap.value.latLngToContainerPoint(marker.getLatLng())
      if (clickPoint.distanceTo(markerPoint) <= nearMissionPathTolerance) {
        targetWpId = id
        break
      }
    }
    if (targetWpId) {
      const wp = missionStore.currentPlanningWaypoints.find((w) => w.id === targetWpId)
      if (wp) {
        selectedWaypoint.value = wp
        removeSelectedWaypoint()
      }
      return
    }
  }

  // A typed distance places the point at that exact distance from the last one, in the direction of the click.
  const measureAnchor = currentMeasureAnchor()
  const latlng = measureAnchor ? projectToLockedExtent('segment', measureAnchor, e.latlng) : e.latlng

  if (planningMap.value) {
    // Check if there is an existing waypoint near the click location
    const markerUnderMouse = waypointMarkerNear(e.latlng)
    if (markerUnderMouse) {
      const markerPosition = markerUnderMouse.getLatLng()
      selectedWaypoint.value = missionStore.currentPlanningWaypoints.find(
        (wp) => wp.coordinates[0] === markerPosition.lat && wp.coordinates[1] === markerPosition.lng
      )
      interfaceStore.configPanelVisible = true
    }

    placeDrawnPoint(latlng)
    clearLiveMeasure()
  }
}

let detachTileFallbacks: (() => void)[] = []
let stopTileFallbackWatcher: (() => void) | undefined
let stopUnFollowOnUserDrag: (() => void) | undefined
let fallbackLayers: L.TileLayer[] = []
// The view can unmount during any await in onMounted; nothing may be set up after that.
let unmounted = false

onMounted(async () => {
  // Build the shared base maps, overlays and extra OSM overlay (tile-provider definitions live in useMapTileLayers)
  const tileLayers = useMapTileLayers({ extraOsm: true, seamarks: true, marineProfile: true })
  const { osm, esri, extraOsm } = tileLayers

  // Restore and persist the user's base-map and overlay selection
  const { preferredBaseLayer, getInitialLayers, createLayerControl, registerLayerSync } =
    useMapTileLayerSelection(tileLayers)

  planningMap.value = L.map('planningMap', {
    layers: getInitialLayers(),
    ...singleStepZoomMapOptions,
  }).setView(mapCenter.value as LatLngTuple, zoom.value)

  // Expose the Leaflet instance to descendant components via the map context
  mapContext.map.value = planningMap.value
  mapContext.mapReady.value = true

  observeMapResize(planningMap.value)

  extraOsm?.addTo(planningMap.value)
  planningMap.value.zoomControl.setPosition('bottomright')
  planningMap.value.attributionControl.setPosition('topleft')

  // Replace failed tiles with a procedural noise background sampled by lat/lon, so
  // operators retain a motion-trackable backdrop where imagery is unavailable.
  const getTileFallbackOptions = (): NoiseTileOptions => ({
    baseColor: missionStore.mapFallbackBaseColor,
    seed: missionStore.mapFallbackSeed,
    intensity: missionStore.mapFallbackNoiseIntensity,
  })
  fallbackLayers = [osm, esri, extraOsm].filter((layer): layer is L.TileLayer => layer !== undefined)
  detachTileFallbacks = fallbackLayers.map((layer) => attachTileNoiseFallback(layer, getTileFallbackOptions))
  stopTileFallbackWatcher = watch(
    () => [missionStore.mapFallbackBaseColor, missionStore.mapFallbackSeed, missionStore.mapFallbackNoiseIntensity],
    () => {
      const options = getTileFallbackOptions()
      fallbackLayers.forEach((layer) => refreshNoiseFallbackTiles(layer, options))
    }
  )

  const pane = planningMap.value!.createPane('measurePane')
  pane.style.zIndex = '640'
  pane.style.pointerEvents = 'none'
  angleOverlay.initAngleOverlay(planningMap.value!)
  surveyArrowOverlay.initArrowOverlay(planningMap.value!)
  dragMeasureOverlay.initDragMeasureOverlay(planningMap.value!)
  initExtentInputs(planningMap.value!)
  initLiveMeasure(planningMap.value!)
  initRectangleDrawing(planningMap.value!)
  initRectangleHandles(planningMap.value!)
  initEdgeDragging(planningMap.value!)
  initTouchDrawing(planningMap.value!)
  measureLayer.value = L.layerGroup().addTo(planningMap.value!) as L.LayerGroup

  registerLayerSync(planningMap.value)

  planningMap.value.on('moveend', () => {
    if (planningMap.value === undefined) return
    let { lat, lng } = planningMap.value.getCenter()
    if (lat && lng) {
      mapCenter.value = [lat, lng]
    }
  })
  planningMap.value.on('zoomstart', clearLiveMeasure)
  planningMap.value.on('zoomend', () => {
    if (planningMap.value === undefined) return
    zoom.value = planningMap.value?.getZoom() ?? mapCenter.value
  })

  esriLayer = esri
  osmLayer = osm

  await nextTick()
  if (unmounted) return

  planningMap.value.on('mousemove', handleMapMouseMoveNearMissionPath)
  window.addEventListener('keydown', onGlobalKeyDown)
  window.addEventListener('keyup', onGlobalKeyUp)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('mousemove', onWindowMouseMove)

  planningMap.value.on('contextmenu', (e: LeafletMouseEvent) => {
    if (isCreatingSurvey.value) return
    if (isPlacingMission.value) return
    selectedWaypoint.value = undefined
    contextMenuType.value = selectedSurveyId.value === '' ? 'map' : contextMenuType.value
    currentCursorGeoCoordinates.value = [e.latlng.lat, e.latlng.lng]
    showContextMenu(e)
  })

  planningMap.value.on('drag', updateConfirmButtonPosition)
  planningMap.value.on('drag', refreshLiveMeasureOnMapMove)
  planningMap.value.on('mousemove', onMapMouseMove)
  planningMap.value.on('click', (e: L.LeafletMouseEvent) => {
    onMapClick(e)
  })

  const layerControl = createLayerControl(() => planningMap.value)
  layerSelectorControl.value = layerControl

  // Render any user-loaded GeoTIFF overlays and keep them in sync with the stored metadata
  await mapOverlays.initOverlays(planningMap.value, layerControl)
  if (unmounted) return
  initExternalOverlayLayers(planningMap.value, layerControl)
  initExternalMeshLayers(planningMap.value)

  initHazardOverlay(planningMap.value, layerControl)

  // Register any user-defined custom tile providers as selectable base layers on the layer control
  initCustomTileProviders(planningMap.value, layerControl, Object.values(tileLayers.baseMaps), preferredBaseLayer)

  initTrafficOverlay(planningMap.value, layerControl)

  // Initialize scale control (always show)
  createScaleControl()

  // Initialize grid overlay
  if (missionStore.showGridOnMissionPlanning) {
    createGridOverlayLocal()
  }

  targetFollower.enableAutoUpdate()
  stopUnFollowOnUserDrag = targetFollower.unFollowOnUserDrag(planningMap.value)
  initMapBoxZoom(planningMap.value)
  clearAllSurveyAreas()

  // Live Pinia arrays survive the route change; only an empty planner loads the BlueOS draft.
  if (hasLivePlanningMission(missionStore.currentPlanningWaypoints, missionStore.currentPlanningSurveys)) {
    const firstWaypoint = missionStore.currentPlanningWaypoints[0]
    if (firstWaypoint) {
      currentWaypointAltitude.value = firstWaypoint.altitude
      currentWaypointAltitudeRefType.value = firstWaypoint.altitudeReferenceType
    }
    missionStore.currentPlanningWaypoints.forEach((wp) => addWaypointMarker(wp))
    updateWaypointMarkers()
    missionStore.currentPlanningSurveys.forEach((survey) => addSurveyPolygonToMap(survey))
  } else if (instanceOfCockpitMission(missionStore.draftMission)) {
    loadDraftMission(missionStore.draftMission, { startNewMission: false })
  }

  missionStore.clearUndoStack()

  if (missionStore.followVehicleOnMap === true) {
    targetFollower.follow(WhoToFollow.VEHICLE)
  } else {
    targetFollower.unFollow()
  }
  if (planningMap.value) applyFollowZoomMode(planningMap.value, !!followerTarget.value)
})

watch(followerTarget, (newTarget) => {
  if (newTarget === WhoToFollow.VEHICLE) {
    missionStore.followVehicleOnMap = true
  } else {
    missionStore.followVehicleOnMap = false
  }
  if (planningMap.value) applyFollowZoomMode(planningMap.value, !!newTarget)
})

onUnmounted(() => {
  unmounted = true
  // Debounced saves may still be pending; write the live view now so Flight Mode mounts with it.
  persistLiveMapView(missionStore.saveLastMapPosition, planningMap.value, zoom.value, mapCenter.value)

  targetFollower.disableAutoUpdate()
  stopUnFollowOnUserDrag?.()
  // The side panel's visibility is app-wide, so a flag left set by a selected waypoint would block waypoint placement
  // and the Delete key on the next visit.
  interfaceStore.configPanelVisible = false
  if (planningMap.value) {
    planningMap.value.off('mousemove', handleMapMouseMoveNearMissionPath)
    window.removeEventListener('keydown', onGlobalKeyDown)
    window.removeEventListener('keyup', onGlobalKeyUp)
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('mousemove', onWindowMouseMove)
  }
  planningMap.value?.off('mousemove', onMapMouseMove)
  planningMap.value?.off('drag', refreshLiveMeasureOnMapMove)
  clearLiveMeasure()
  dragMeasureOverlay.destroyDragMeasureOverlay()
  angleOverlay.destroyAngleOverlay()
  surveyArrowOverlay.destroyArrowOverlay()
  destroyLiveMeasure()
  destroyEdgeDragging()
  destroyTouchDrawing()

  detachTileFallbacks.forEach((detach) => detach())
  detachTileFallbacks = []
  fallbackLayers = []
  stopTileFallbackWatcher?.()
  stopTileFallbackWatcher = undefined
  mapOverlays.destroyOverlays()
  destroyExternalOverlayLayers()
  destroyExternalMeshLayers()
  destroyHazardOverlay()
  destroyCustomTileProviders()

  // Reset the map context so descendants stop reacting to the destroyed instance
  mapContext.mapReady.value = false
  mapContext.map.value = undefined
})

const vehiclePosition = computed((): [number, number] | undefined =>
  vehicleStore.coordinates.latitude
    ? [vehicleStore.coordinates.latitude, vehicleStore.coordinates.longitude]
    : undefined
)

// Calculate live vehicle heading
const vehicleHeading = computed(() => (vehicleStore.attitude.yaw ? degrees(vehicleStore.attitude?.yaw) : 0))

// Calculate time since last vehicle heartbeat
const timeAgoSeenText = computed(() => {
  const lastBeat = vehicleStore.lastHeartbeat
  return lastBeat ? `${formatDistanceToNow(lastBeat ?? 0, { includeSeconds: true })} ago` : 'never'
})

const planningVehicleIconUrl = computed(() =>
  vehicleMarkerImageUrl(vehicleStore.vehicleType, vehicleStore.subFrameConfig)
)

const vehicleTooltipState = computed<VehicleTooltipState>(() => ({
  coordinates: vehiclePosition.value,
  groundVelocityInMetersPerSecond: vehicleStore.velocity.ground,
  headingInDegrees: vehicleHeading.value,
  isArmed: vehicleStore.isArmed,
  timeAgoSeenText: timeAgoSeenText.value,
}))

// Create marker for the vehicle
const vehicleMarker = useMapVehicleMarker(planningMap, {
  position: () => vehiclePosition.value,
  iconUrl: () => planningVehicleIconUrl.value,
  tooltipContent: () => vehicleTooltipContent(vehicleTooltipState.value, interfaceStore.displayUnitPreferences),
  headingInDegrees: () => vehicleHeading.value,
  iconAppearance: () => missionStore.vehicleIconAppearance,
  modelUrl: () => vehicleModelUrl(vehicleStore.vehicleType, vehicleStore.subFrameConfig),
  isArmed: () => vehicleStore.isArmed,
  isAerial: () => isAerialVehicle(vehicleStore.vehicleType),
  tooltipClassName: 'vehicle-tooltip',
})

const homeMarker = shallowRef<L.Marker>()

watch(home, () => {
  if (planningMap.value === undefined) throw new Error('Map not yet defined')

  const position = home.value
  if (position === undefined) return

  if (!homeMarker.value) {
    homeMarker.value = L.marker(position as LatLngTuple, {
      icon: L.divIcon({ className: 'marker-icon', iconSize: [24, 24], iconAnchor: [12, 12] }),
      draggable: true,
    })
    const homeMarkerTooltip = L.tooltip({
      content: '<i class="mdi mdi-home-map-marker text-[18px]"></i>',
      permanent: true,
      direction: 'center',
      className: 'waypoint-tooltip',
      opacity: 1,
    })
    homeMarker.value.bindTooltip(homeMarkerTooltip)
    homeMarker.value.on('dragend', (e: L.DragEndEvent) => {
      const marker = e.target as L.Marker
      const latlng = marker.getLatLng()
      currentCursorGeoCoordinates.value = [latlng.lat, latlng.lng]
      setHomePosition()
    })
    planningMap.value.addLayer(homeMarker.value)
  } else {
    homeMarker.value.setLatLng(position as LatLngTuple)
  }
})

// Watch for grid overlay changes
watch(
  () => missionStore.showGridOnMissionPlanning,
  (show) => {
    if (!planningMap.value) return
    if (show) {
      createGridOverlayLocal()
    } else {
      removeGridOverlayLocal()
    }
  }
)

const saveLastMapPositionDebounced = useDebounceFn(
  () => {
    missionStore.saveLastMapPosition(zoom.value, mapCenter.value)
  },
  3000,
  { maxWait: 8000 }
)

// Watch for zoom/move changes to update grid and scale
watch([zoom, mapCenter], () => {
  if (missionStore.showGridOnMissionPlanning && planningMap.value) {
    createGridOverlayLocal()
  }
  if (planningMap.value) {
    createScaleControl()
  }
  saveLastMapPositionDebounced()
})

// Watch for zoom level changes to update waypoint marker sizes
watch(zoom, () => {
  if (planningMap.value) {
    updateWaypointMarkers()
  }
})

const surveyExtraPathLayers = computed(() => [
  ...(surveyCrosshatchPathLayer.value ? [surveyCrosshatchPathLayer.value] : []),
  ...surveyTurnaroundLayers.value,
])

const { polyline: missionWaypointsPolyline } = useMapMissionLayer(planningMap, {
  waypoints: () => missionStore.currentPlanningWaypoints,
  show: () => missionStore.currentPlanningWaypoints.length > 0,
  onDblClick: (event) => {
    L.DomEvent.stopPropagation(event)
    handleMissionPathDoubleClick(event)
  },
  onRedraw: () => renderMissionPathSignal(),
})

const { renderMissionPathSignal, removeMissionPathSignalLayer } = useMissionPathSignalOverlay(
  planningMap,
  surveyPathLayer,
  missionWaypointsPolyline,
  surveyExtraPathLayers
)

const {
  reports: fenceBreachReports,
  breachedCount: fenceBreachedCount,
  breachTitleFor,
  recheck: recheckFenceBreaches,
  focusBreaches,
} = useMissionFenceBreaches(planningMap, {
  waypoints: () => missionStore.currentPlanningWaypoints,
  refreshMarkers: updateWaypointMarkers,
})

// Gates the upload on the geofence breach and hazard advisory checks
const { confirmMissionUpload, prepareMissionUpload } = useMissionPreflightChecks({
  fenceBreaches: { reports: fenceBreachReports, recheck: recheckFenceBreaches, focusBreaches },
})

const hasFenceToRespect = computed<boolean>(
  () => fenceBreachReports.value.vehicle !== undefined || fenceBreachReports.value.draft !== undefined
)

const fenceChecklistLabel = computed<string>(() => {
  const count = fenceBreachedCount.value
  if (count === 0) return t`Inside the geofence`
  return ngettext(msgid`${count} waypoint breaches the geofence`, `${count} waypoints breach the geofence`, count)
})

useMapVehiclePathLayer(planningMap, {
  path: () => missionStore.vehiclePositionHistory,
  revision: () => missionStore.vehiclePositionHistoryRevision,
  show: () => vehicleMarker.value !== undefined,
})

watch([isCtrlDown, isShiftDown, isCreatingSurvey, isCreatingSimplePath, isSettingHomeWaypoint], () => setMapCursor())
watch(planningMap, () => setMapCursor())

useMapCenterFromUserLocation(mapCenter, () => Boolean(home.value || vehiclePosition.value))

watch(
  () => interfaceStore.mainMenuCurrentStep,
  (step) => {
    if (step > 1) {
      isCreatingSimplePath.value = false
      pendingSimplePathInsertIndex.value = null
      isCreatingSurvey.value = false
      return
    }
  }
)

// If vehicle position is updated and map was not yet centered on it, center
let initialVehiclePanDone = false
watch(
  [() => planningMap.value, () => vehiclePosition.value],
  ([mapInstance, vehiclePos]) => {
    if (mapInstance && vehiclePos && !initialVehiclePanDone) {
      mapInstance.setView(vehiclePos, zoom.value)
      mapCenter.value = [...vehiclePos]
      initialVehiclePanDone = true
    }
  },
  { immediate: true }
)

// If home position is updated and map was not yet centered on it, center
watch(
  () => mapCenter.value,
  (newCenter, oldCenter) => {
    if (!planningMap.value || !newCenter) return
    if (oldCenter && newCenter.toString() === oldCenter.toString()) return

    const currentZoom = planningMap.value.getZoom()

    planningMap.value.setView(newCenter as LatLngTuple, currentZoom, { animate: true })
  }
)

const missionFitCoordinates = computed<WaypointCoordinates[]>(() => {
  const waypointCoords = missionStore.currentPlanningWaypoints.map((wp) => wp.coordinates)
  const surveyCoords = missionStore.currentPlanningSurveys.flatMap((survey) => [
    ...survey.polygonCoordinates,
    ...survey.waypoints.map((wp) => wp.coordinates),
  ])
  return [...waypointCoords, ...surveyCoords]
})

const hasMissionWaypoints = computed(() => missionFitCoordinates.value.length > 0)

const centerOnMission = (): void => {
  if (!planningMap.value || !hasMissionWaypoints.value) return
  logUserAction('Centered map on mission')
  targetFollower.unFollow()
  fitMapToWaypoints(planningMap.value, missionFitCoordinates.value)
}

const openPoiDialog = (): void => {
  if (cursorCoordinates.value && poiManagerRef.value) {
    logUserAction('Opened point of interest dialog')
    poiManagerRef.value.openDialog(cursorCoordinates.value)
  } else if (!cursorCoordinates.value) {
    showDialog({
      variant: 'error',
      title: t`Error`,
      message: t`Cannot place Point of Interest without map coordinates.`,
    })
    console.error('Cannot open POI dialog without click coordinates for new POI')
  } else if (!poiManagerRef.value) {
    showDialog({ variant: 'error', title: t`Error`, message: t`POI Manager is not available.` })
    console.error('Cannot open POI dialog, POI Manager ref is not set.')
  }
  hideContextMenu()
}
// React to "center on coordinates" requests (e.g. from the Map tools menu).
watch(
  () => missionStore.mapCenterOnRequest,
  (request) => {
    if (!request || !planningMap.value) return
    applyMapCenterRequest(planningMap.value, request)
  }
)
</script>

<style>
#planningMap {
  position: absolute;
  z-index: 0;
  height: 100%;
  width: 100%;
}
.mission-planning {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
}
.waypoint-marker-icon {
  background: none;
  border: none;
}

.waypoint-main-marker {
  width: 25px;
  height: 25px;
  border-radius: 50%;
  position: absolute;
}

.wp-marker-xs .waypoint-main-marker {
  width: 4px;
  height: 4px;
  top: 1px;
  left: 1px;
}

.wp-marker-xs .selected-marker {
  border: 1px solid #ffff0099;
  box-shadow: 0 0 2px 1px rgba(255, 235, 59, 0.2);
  filter: drop-shadow(0 0 2px rgba(255, 235, 59, 0.1));
  outline: none;
}

.wp-marker-sm .waypoint-main-marker {
  width: 10px;
  height: 10px;
  top: 1px;
  left: 1px;
}

.wp-marker-sm .selected-marker {
  border: 1.5px solid #ffff0099;
  box-shadow: 0 0 3px 1.5px rgba(255, 235, 59, 0.2), 0 0 9px 4px rgba(255, 193, 7, 0.12);
  filter: drop-shadow(0 0 3px rgba(255, 235, 59, 0.1));
  outline: 0.5px solid rgba(255, 235, 59, 0.1);
}

.marker-icon {
  background-color: #1e498f;
  border: 1px solid #ffffff55;
  border-radius: 50%;
  z-index: 100 !important;
}

.mission-segment-add-knob {
  transition: opacity 180ms ease, transform 180ms ease;
  will-change: opacity, transform;
}

.mission-segment-add-knob.visible {
  opacity: 1 !important;
  transform: translate(-50%, -50%) scale(1) !important;
}

.selected-marker {
  border: 2px solid #ffff0099;
  background-color: #1e498f;
  box-shadow: 0 0 5px 2px rgba(255, 235, 59, 0.2), 0 0 18px 8px rgba(255, 193, 7, 0.12);
  filter: drop-shadow(0 0 6px rgba(255, 235, 59, 0.1));
  outline: 1px solid rgba(255, 235, 59, 0.1);
}

/* Two classes rather than one, here and on the marker fills below it: `Map.vue` emits
   `.marker-icon` through `:global()`, so an equally specific fill would win or lose on
   stylesheet order alone. */
.waypoint-main-marker.green-marker {
  border-radius: 50%;
  border: 2px solid #ffffff99;
  background-color: #034103;
}

/* Carried on the ring rather than the fill so a waypoint that is both an endpoint and a survey
   entry/exit keeps the green of `.green-marker` underneath it. */
.waypoint-main-marker.endpoint-marker {
  border: 2px solid #ff9800;
  transform: scale(1.25);
  transform-origin: center;
}

.waypoint-main-marker.breaching-marker {
  background-color: #f44336;
}

/* Sized up at the far zooms, where the marker is a dot too small to read a color off. */
.wp-marker-xs .breaching-marker {
  width: 4.8px;
  height: 4.8px;
  top: 0.6px;
  left: 0.6px;
}

.command-count-indicator {
  position: absolute;
  top: -6px;
  right: -6px;
  background-color: #ff6b35;
  color: white;
  border-radius: 50%;
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: bold;
  border: 2px solid white;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  z-index: 200 !important;
}
.command-count-indicator.small {
  font-size: 2px;
  width: 5px;
  height: 5px;
  border: 1px solid white;
  top: -2px;
  right: -2px;
}
.waypoint-tooltip {
  background-color: transparent;
  border: 0;
  box-shadow: none;
  color: white;
}

.vehicle-marker {
  z-index: 300 !important;
}
.live-measure-line {
  pointer-events: none;
}

.live-measure-tag {
  pointer-events: none;
}
.live-measure-pill {
  position: relative;
  left: -50%;
  top: -50%;
  display: inline-block;
  padding: 6px 10px;
  border-radius: 16px;
  background: var(--glass-background);
  color: var(--glass-color);
  font-size: 14px;
  line-height: 18px;
  border: var(--glass-border);
  box-shadow: var(--glass-box-shadow);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  white-space: nowrap;
  transform: translate(0, -50%);
}
.live-measure-pill.typing {
  border-color: #3b82f6;
}
/* A tag is small for a finger, so it presses from a halo around it without looking any bigger. */
.live-measure-pill::before {
  content: '';
  position: absolute;
  inset: -10px;
}
/* A number typed away holds the room it had, so the tag does not collapse around the caret left behind. */
.measure-length:empty {
  display: inline-block;
  min-width: 3ch;
}
/* The field over the tag is invisible, so the tag carries the caret that says it is being typed into. */
.measure-caret {
  display: none;
  width: 1px;
  height: 14px;
  margin: 0 1px;
  vertical-align: -2px;
  background: #fff;
}
.live-measure-pill.typing .measure-caret {
  display: inline-block;
  animation: measure-caret-blink 1.1s step-end infinite;
}
@keyframes measure-caret-blink {
  50% {
    opacity: 0;
  }
}
.measure-area-icon {
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.measure-angle-tag {
  background: transparent;
  border: none;
}
.survey-arrow {
  background: transparent;
  border: none;
}
.measure-angle-pill {
  position: absolute;
  transform: translate(-50%, -50%);
  padding: 3px 8px;
  border-radius: 16px;
  background: var(--glass-background);
  color: var(--glass-color);
  font-size: 12px;
  line-height: 16px;
  border: var(--glass-border);
  box-shadow: var(--glass-box-shadow);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  white-space: nowrap;
}
.measure-area-pill {
  transform: translate(-50%, -50%);
  display: inline-block;
  padding: 4px 8px;
  border-radius: 12px;
  background: var(--glass-background);
  color: var(--glass-color);
  font-size: 12px;
  line-height: 16px;
  border: var(--glass-border);
  box-shadow: var(--glass-box-shadow);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  white-space: nowrap;
}
.set-home-cursor {
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='11' fill='%231e498f' stroke='%23ffffff55' stroke-width='2'/%3E%3Cpath d='M12 2c5 0 9 4 9 9 0 3.73-2.63 7.43-8.03 13.2a1 1 0 0 1-1.42 0C5.63 18.43 3 14.73 3 11a9 9 0 0 1 9-9z' fill='white'/%3E%3Cpath d='M8.5 10L12 6.5 15.5 10h-2.5v3h-2v-3H8.5z' fill='%231e498f'/%3E%3C/svg%3E")
      12 12,
    crosshair;
}
.leaflet-top {
  margin-top: 50px;
}
.active-events-on-disabled {
  pointer-events: all;
}
.survey-polygon {
  fill-opacity: 0.2;
  stroke-width: 2;
  stroke: #3b82f6;
  cursor: crosshair;
}
.survey-path {
  stroke-width: 2;
  stroke-dasharray: 16, 16;
  stroke: #2563eb;
}
.survey-cursor {
  cursor: crosshair;
}
.custom-div-icon {
  background: none;
  border: none;
}

.custom-div-icon svg {
  display: block;
}

/* Increase clickable area */
.custom-div-icon::after {
  content: '';
  cursor: grab;
  position: absolute;
  top: -10px;
  left: -10px;
  right: -10px;
  bottom: -10px;
}

.edge-marker {
  background: none;
  border: none;
}

.edge-marker svg {
  transition: all 0.3s ease;
}

.edge-marker:hover svg {
  transform: scale(1.2);
}

/* Add hover effect to survey point markers */
.custom-div-icon:hover .delete-icon {
  display: block;
}

/* Add animation to survey path */
@keyframes move {
  0% {
    stroke-dashoffset: 0;
  }
  100% {
    stroke-dashoffset: -100%;
  }
}

.survey-path {
  animation: move 30s infinite linear;
}

.survey-vertex-icon {
  position: relative;
}

.delete-popup {
  position: absolute;
  top: -20px;
  left: -20px;
  background-color: rgba(239, 68, 68, 0.8);
  border-radius: 50%;
  padding: 6px;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
}

.delete-button {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.poi-marker-icon {
  /* Style for POI markers, if needed, e.g., cursor */
  cursor: pointer;
  background: none;
  color: white;
  border: none;
}

.poi-marker-container {
  font-size: 20px;
  position: relative;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.poi-marker-background {
  position: absolute;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.7);
  z-index: 1;
}

.poi-tooltip {
  /* Style for POI tooltips */
  background-color: rgba(0, 0, 0, 0.7);
  color: white;
  border: none;
  border-radius: 4px;
  padding: 5px 8px;
}
</style>

<style scoped>
.mission-planning--fence-mode :deep(.leaflet-marker-pane > *),
.mission-planning--fence-mode :deep(.leaflet-overlay-pane > svg path:not(.fence-path)) {
  opacity: 0.45;
  filter: saturate(0.5);
}

.mission-planning--fence-mode :deep(.leaflet-marker-pane > .vehicle-marker) {
  opacity: 0.68;
  filter: saturate(0.75);
}

.mission-planning--fence-mode :deep(.leaflet-vehiclePath-pane) {
  opacity: 0.3;
  filter: saturate(0.5);
}

.speed-dial-group {
  display: flex;
  align-items: center;
  position: relative;
  margin: 0 4px;
}

.speed-dial-chevron {
  min-width: 14px !important;
  width: 14px !important;
  height: 20px !important;
  padding: 0 !important;
  margin-left: 6px;
  margin-right: -2px;
  opacity: 0.6;
}

.speed-dial-chevron:hover {
  opacity: 1;
}

.speed-dial-popover {
  display: flex;
  padding: 4px;
  border-radius: 8px;
  margin-bottom: 4px;
}

.speed-dial-load-label {
  display: flex;
  cursor: pointer;
}

/* Static north reference, stacked just above the bottom-right zoom control. */
.north-indicator {
  position: absolute;
  right: 10px;
  bottom: 136px;
}
/* Style the standard Leaflet scale control */
:deep(.leaflet-control-scale) {
  position: absolute;
  right: 424px; /* Position to the left of the buttons */
  bottom: 54px;
  background: rgba(255, 255, 255, 0.8);
  border-radius: 1px;
  padding: 6px 6px;
  background: var(--glass-background);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-box-shadow);
  color: var(--glass-color);
  border: var(--glass-border);
  font-weight: bolder;
}

/* Style the Leaflet zoom control */
:deep(.leaflet-control-zoom.leaflet-bar) {
  bottom: 50px;
  background: var(--glass-background);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-box-shadow);
  color: var(--glass-color);
  border: var(--glass-border);
}

:deep(.leaflet-control-zoom.leaflet-bar a) {
  background: transparent !important;
  border: none;
  color: var(--glass-color);
}

:deep(.leaflet-control-zoom.leaflet-bar a:hover),
:deep(.leaflet-control-zoom.leaflet-bar a:focus) {
  background: transparent !important;
}

:deep(.leaflet-control-attribution) {
  white-space: nowrap;
  opacity: 0.15;
  transition: opacity 150ms;
}

:deep(.leaflet-control-attribution:hover),
:deep(.leaflet-control-attribution:active),
:deep(.leaflet-control-attribution:focus-within) {
  opacity: 0.5;
}
</style>
