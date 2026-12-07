<template>
  <BaseConfigurationView>
    <template #title>{{ t`Controllers configuration` }}</template>
    <template #content>
      <div
        :class="interfaceStore.isOnSmallScreen ? 'max-w-[88vw] max-h-[95vh]' : 'max-w-[880px] max-h-[80vh]'"
        class="overflow-y-auto"
        style="scrollbar-gutter: stable"
      >
        <v-tabs
          :model-value="controllerTab"
          theme="dark"
          density="compact"
          align-tabs="center"
          class="mb-2"
          @update:model-value="setControllerTab"
        >
          <v-tab value="joystick">{{ t`Joystick` }}</v-tab>
          <v-tab value="keyboard">{{ t`Keyboard` }}</v-tab>
        </v-tabs>
        <div
          v-if="controllerTab === 'joystick' && !controllerStore.joysticks.size"
          class="px-6 pb-2 flex-centered flex-column position-relative"
          :class="interfaceStore.isOnSmallScreen ? 'pt-1' : 'pt-3'"
        >
          <p class="text-sm text-center opacity-80 mt-2 mb-1">
            {{
              t`No joystick connected. Live input is unavailable, but you can still configure mappings, import defaults, and import or export joystick configurations below.`
            }}
          </p>
        </div>
        <div v-if="controllerTab === 'joystick'">
          <ExpansiblePanel
            no-top-divider
            no-bottom-divider
            :is-expanded="!interfaceStore.isOnPhoneScreen"
            compact
            follow-window-width
          >
            <template #title>{{ t`General settings` }}</template>
            <template #info>
              <div class="flex flex-col items-start px-5 font-medium">
                <li>
                  {{
                    t`View and configure your controller button and joystick behaviors, in a diagram and/or table display.`
                  }}
                </li>
                <li>
                  {{
                    t`Button presses and joystick movements are highlighted, and can be assigned to vehicle functions or Cockpit Actions.`
                  }}
                </li>
                <li>{{ t`Advanced configuration is available for setting axis limits.` }}</li>
              </div>
            </template>
            <template v-if="showJoystickControlPaused || showJoystickWarningMessage" #warning>
              <p v-if="showJoystickControlPaused" role="status" class="text-center text-yellow-200 font-medium">
                {{ t`Joystick input is paused in these settings. Leave this page to resume control when safe.` }}
              </p>
              <div v-if="showJoystickWarningMessage" class="text-center text-yellow-200">
                <p class="font-semibold">{{ t`System update is recommended` }}</p>
                <br />
                <p class="font-medium">
                  {{
                    t`It seems like you're running versions of Mavlink2Rest (BlueOS) and/or ArduPilot that do not support the extended MAVLink MANUAL_CONTROL message. We strongly suggest upgrading both so you can have support for additional buttons and axes on the joystick. This is especially important if you sometimes use other control station software, like QGroundControl, as Cockpit can preferentially use the extended buttons to reduce configuration clashes. We recommend using BlueOS ≥ 1.2.0, and ≥ version 4.1.2 for ArduPilot-based autopilot firmware.`
                  }}
                </p>
                <p />
              </div>
            </template>
            <template #content>
              <div v-if="availableModifierKeys" class="w-full flex justify-start -mt-1 pb-1 pl-5">
                <v-switch
                  :model-value="controllerStore.holdLastInputWhenWindowHidden"
                  :label="t`Hold last joystick input when window is hidden (tab changed or window minimized)`"
                  density="compact"
                  hide-details
                  @update:model-value="setHoldLastInputWhenWindowHidden"
                />
              </div>
              <v-divider v-if="availableModifierKeys" class="mx-8 mt-[5px] mb-[13px] opacity-10" />
              <div class="flex flex-col items-center">
                <div class="flex flex-col items-center">
                  <div
                    v-if="
                      controllerStore.availableButtonActions.every((b) => b.protocol === JoystickProtocol.CockpitAction)
                    "
                    class="flex flex-col items-center px-5 py-3 m-5 font-bold border rounded-md text-blue-grey-darken-1 bg-blue-lighten-5 w-fit"
                  >
                    <p>{{ t`Could not stablish communication with the vehicle.` }}</p>
                    <p>
                      {{
                        t`Button functions will appear as numbers. If connection is restablished, function names will appear.`
                      }}
                    </p>
                  </div>

                  <div class="flex w-full justify-center mb-2">
                    <span class="text-lg font-medium" :class="{ 'text-sm': interfaceStore.isOnSmallScreen }">
                      {{ controllerStore.protocolMapping.name }}
                    </span>
                  </div>
                </div>
                <div class="flex w-full h-[47px] mb-6">
                  <v-tabs
                    :model-value="currentTabVIew"
                    class="w-full h-full my-3 rounded-lg elevation-2 bg-[#FFFFFF23]"
                    theme="dark"
                    @update:model-value="setTabView"
                  >
                    <v-tab value="svg">{{ t`Visual` }}</v-tab>
                    <v-tab value="table">{{ t`Table` }}</v-tab>
                    <div class="flex w-full h-[46px] justify-end align-center mr-[5px]">
                      <div />
                      <div class="flex justify-between mr-5">
                        <div
                          class="flex border-[1px] border-[#FFFFFF22] rounded-md elevation-1"
                          :style="interfaceStore.globalGlassMenuStyles"
                        >
                          <v-btn
                            v-for="button in availableModifierKeys"
                            :key="button.id"
                            variant="text"
                            size="x-small"
                            class="py-0"
                            :class="[
                              currentModifierKey.id !== button.id ? 'text-[#FFFFFF73]' : 'bg-[#FFFFFF22]',
                              {
                                'text-sm': interfaceStore.isOnSmallScreen,
                              },
                            ]"
                            @click="changeModifierKeyTab(button.id as CockpitModifierKeyOption)"
                          >
                            {{ button.name }}
                          </v-btn>
                        </div>
                      </div>
                      <div
                        class="flex border-[1px] border-[#FFFFFF22] rounded-md elevation-1 mb-[2px] mr-[4px]"
                        :style="interfaceStore.globalGlassMenuStyles"
                      >
                        <v-tooltip location="top" :text="t`Download joystick mappings`">
                          <template #activator="{ props }">
                            <v-btn
                              v-bind="props"
                              icon="mdi-tray-arrow-down"
                              variant="text"
                              size="24"
                              class="text-[12px] mx-3 mt-[2px] mb-[1px]"
                              @click="handleExportFunctionsMapping"
                          /></template>
                        </v-tooltip>
                        <v-divider vertical />
                        <v-tooltip location="top" :text="t`Upload joystick mappings`">
                          <template #activator="{ props }">
                            <label v-bind="props">
                              <input
                                type="file"
                                accept="application/json"
                                hidden
                                @change="handleImportFunctionsMapping"
                              />
                              <v-icon class="text-[16px] cursor-pointer mx-3 mt-[1px]">mdi-tray-arrow-up</v-icon>
                            </label>
                          </template>
                        </v-tooltip>
                        <v-divider vertical />
                        <v-tooltip location="top" :text="t`Import default mapping for this vehicle`">
                          <template #activator="{ props }">
                            <v-btn
                              v-bind="props"
                              icon="mdi-import"
                              variant="text"
                              size="24"
                              class="text-[12px] mx-3 mt-[2px] mb-[1px]"
                              @click="openVehicleDefaultsImportModal"
                          /></template>
                        </v-tooltip>
                      </div>
                    </div>
                  </v-tabs>
                </div>
              </div>
              <div v-if="currentTabVIew === 'svg'" class="flex flex-col justify-between">
                <div v-if="!controllerStore.joysticks.size" class="text-center py-12 opacity-70 text-sm">
                  {{ t`Connect a joystick to see its visual layout and live input.` }}
                </div>
                <div
                  v-for="[key, joystick] in controllerStore.joysticks"
                  :key="key"
                  class="w-[95%] h-full mx-auto flex-centered flex-column position-relative"
                >
                  <div class="flex w-full items-center justify-between mt-[10px]">
                    <div class="flex-1" />
                    <p class="text-md font-semibold">{{ joystick.model }} controller</p>
                    <div class="flex flex-1 justify-end">
                      <StickModeButton />
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <v-switch
                      :model-value="!controllerStore.disabledJoysticks.includes(joystick.model)"
                      :label="controllerStore.disabledJoysticks.includes(joystick.model) ? t`Disabled` : t`Enabled`"
                      hide-details
                      class="-mt-2"
                      @update:model-value="toggleJoystickEnabling(joystick.model)"
                    />
                  </div>
                  <div
                    v-if="showJoystickLayout"
                    class="flex flex-col items-center justify-center"
                    :class="interfaceStore.isOnSmallScreen ? 'w-[90%]' : 'w-[80%]'"
                  >
                    <JoystickPS
                      class="w-[100%]"
                      :model="joystick.model"
                      :disabled="controllerStore.disabledJoysticks.includes(joystick.model)"
                      :left-axis-horiz="joystick.state.axes[0]"
                      :left-axis-vert="joystick.state.axes[1]"
                      :right-axis-horiz="joystick.state.axes[2]"
                      :right-axis-vert="joystick.state.axes[3]"
                      :b0="joystick.state.buttons[0]"
                      :b1="joystick.state.buttons[1]"
                      :b2="joystick.state.buttons[2]"
                      :b3="joystick.state.buttons[3]"
                      :b4="joystick.state.buttons[4]"
                      :b5="joystick.state.buttons[5]"
                      :b6="joystick.state.buttons[6]"
                      :b7="joystick.state.buttons[7]"
                      :b8="joystick.state.buttons[8]"
                      :b9="joystick.state.buttons[9]"
                      :b10="joystick.state.buttons[10]"
                      :b11="joystick.state.buttons[11]"
                      :b12="joystick.state.buttons[12]"
                      :b13="joystick.state.buttons[13]"
                      :b14="joystick.state.buttons[14]"
                      :b15="joystick.state.buttons[15]"
                      :b16="joystick.state.buttons[16]"
                      :b17="joystick.state.buttons[17]"
                      :buttons-actions-correspondency="currentButtonActions"
                      @click="(e) => setCurrentInputs(joystick, e)"
                    />
                  </div>
                  <div
                    v-if="getButtonsNotInSvg(joystick).length || getAxesNotInSvg(joystick).length"
                    class="flex flex-row items-start justify-end w-full gap-4 -mr-8 mb-[20px]"
                  >
                    <div class="flex w-[60%] flex-col items-center">
                      <p class="text-xs font-semibold opacity-80 mb-2">{{ t`Additional buttons` }}</p>
                      <div class="grid grid-cols-3 sm:grid-cols-3 xl:grid-cols-4 gap-3 w-full">
                        <div
                          v-for="buttonId in getButtonsNotInSvg(joystick)"
                          :key="buttonId"
                          class="flex items-center gap-2 px-2 py-2 rounded-md border border-[#FFFFFF22] bg-[#FFFFFF12] cursor-pointer hover:border-[#FFFFFF55]"
                          @click="
                            setCurrentInputs(joystick, [{ type: InputType.Button, id: buttonId as JoystickButton }])
                          "
                        >
                          <v-icon
                            :icon="isExtraButtonPressed(joystick, buttonId) ? 'mdi-circle' : 'mdi-circle-outline'"
                            :class="[
                              'text-[22px]',
                              isExtraButtonPressed(joystick, buttonId) ? 'text-[#5089b4]' : 'text-[#5089b4] opacity-50',
                            ]"
                          />
                          <div class="flex flex-col leading-4">
                            <span class="text-xs font-semibold">{{ t`Button ${buttonId}` }}</span>
                            <v-tooltip location="top" :text="getButtonActionName(buttonId)">
                              <template #activator="{ props }">
                                <span
                                  v-bind="props"
                                  class="text-[11px] opacity-70 max-w-[110px] truncate cursor-pointer"
                                >
                                  {{ getButtonActionName(buttonId) }}
                                </span>
                              </template>
                            </v-tooltip>
                          </div>
                        </div>
                      </div>
                    </div>
                    <v-divider vertical />
                    <div v-if="getAxesNotInSvg(joystick).length" class="flex-1 w-1 /5 flex flex-col items-center">
                      <p class="text-xs font-semibold opacity-80 mb-2">{{ t`Additional axes` }}</p>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                        <div
                          v-for="axisId in getAxesNotInSvg(joystick)"
                          :key="axisId"
                          class="flex items-center gap-3 px-3 py-2 rounded-md border border-[#FFFFFF22] bg-[#FFFFFF12] cursor-pointer hover:border-[#FFFFFF55]"
                          @click="setCurrentInputs(joystick, [{ type: InputType.Axis, id: axisId as JoystickAxis }])"
                        >
                          <div class="flex flex-col text-xs font-semibold w-[72px]">
                            <span>{{ t`Axis ${axisId}` }}</span>
                            <span class="text-[11px] opacity-70 max-w-[160px] truncate">{{
                              getAxisActionName(axisId)
                            }}</span>
                          </div>
                          <AxisVisualization
                            class="flex-1"
                            :raw-value="joystick.state.axes[axisId] || 0"
                            :processed-value="scaledAxisValue(joystick, axisId as JoystickAxis)"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div v-if="currentTabVIew === 'table'" class="w-full flex-centered flex-column position-relative">
                <!-- Per-joystick header (model name + enable switch). Skipped entirely when no joystick is
                     connected so the mapping editor below still renders. -->
                <div
                  v-for="[key, joystick] in controllerStore.joysticks"
                  :key="key"
                  class="w-full flex-centered flex-column"
                >
                  <div class="flex w-[93%] items-center justify-between mt-[10px]">
                    <div class="flex-1" />
                    <span class="text-md font-semibold">{{ joystick.model }} controller</span>
                    <div class="flex flex-1 justify-end">
                      <StickModeButton />
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <v-switch
                      :model-value="!controllerStore.disabledJoysticks.includes(joystick.model)"
                      :label="controllerStore.disabledJoysticks.includes(joystick.model) ? t`Disabled` : t`Enabled`"
                      hide-details
                      class="-mt-2 -mb-1"
                      @update:model-value="toggleJoystickEnabling(joystick.model)"
                    />
                  </div>
                </div>

                <div class="w-full flex-centered flex-column">
                  <div class="flex items-baseline justify-between w-[93%] mb-1">
                    <p class="text-sm font-bold">{{ t`Axes` }}</p>
                    <p class="text-xs opacity-70">{{ rangeCheckDescription }}</p>
                  </div>
                  <v-data-table
                    :items="axisTableItems"
                    class="elevation-1 bg-transparent rounded-lg mb-[20px] [&_td]:!px-2 [&_th]:!px-2 [&_td:first-child]:!pl-4 [&_th:first-child]:!pl-4"
                    theme="dark"
                    no-data-text=""
                    :style="interfaceStore.globalGlassMenuStyles"
                  >
                    <template #headers>
                      <tr>
                        <th class="w-[100px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Name` }}</p>
                        </th>
                        <th class="w-[120px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Preview` }}</p>
                        </th>
                        <th class="w-[50px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Direction` }}</p>
                        </th>
                        <th class="w-[110px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Min` }}</p>
                        </th>
                        <th class="w-[120px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Axis` }}</p>
                        </th>
                        <th class="w-[110px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Max` }}</p>
                        </th>
                        <th class="w-[96px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Actions` }}</p>
                        </th>
                      </tr>
                      <p v-if="axisTableItems.length === 0" class="fixed top-[67%] left-[40%]">
                        {{ t`Press a key or move an axis` }}
                      </p>
                    </template>
                    <template #item="{ item }">
                      <tr>
                        <td class="w-[100px] text-center">
                          <div class="flex items-center justify-center gap-x-4">
                            <p>{{ item.type }}</p>
                            <p>{{ item.id }}</p>
                          </div>
                        </td>
                        <td class="w-[120px] text-center">
                          <AxisVisualization
                            v-if="currentJoystick"
                            :raw-value="currentJoystick.state.axes[item.id as JoystickAxis] || 0"
                            :processed-value="scaledAxisValue(currentJoystick, item.id as JoystickAxis)"
                          />
                          <span v-else class="text-xs opacity-50">—</span>
                        </td>
                        <td class="w-[50px] text-center">
                          <v-icon>
                            {{
                              [JoystickAxis.A0, JoystickAxis.A2].includes(Number(item.id))
                                ? 'mdi-pan-horizontal'
                                : 'mdi-pan-vertical'
                            }}
                          </v-icon>
                        </td>
                        <td class="w-[110px] text-center">
                          <v-text-field
                            :model-value="axisRangeField(item.id as JoystickAxis, 'min')"
                            type="number"
                            density="compact"
                            variant="plain"
                            hide-details
                            class="min-w-[96px] [&_input]:text-center"
                            @update:model-value="(v) => editAxisRange(item.id as JoystickAxis, 'min', v)"
                          />
                        </td>
                        <td class="w-[120px] text-center">
                          <v-select
                            :model-value="axisMapping(item.id as JoystickAxis).action"
                            :items="filteredAndSortedAxisActions"
                            item-title="name"
                            hide-details
                            class="mb-2 min-w-[140px] [&_.v-select\_\_selection]:grow [&_.v-select\_\_selection]:justify-center"
                            density="compact"
                            variant="plain"
                            theme="dark"
                            return-object
                            @update:model-value="(a) => editAxisAction(item.id as JoystickAxis, a)"
                          />
                        </td>
                        <td class="w-[110px] text-center">
                          <v-text-field
                            :model-value="axisRangeField(item.id as JoystickAxis, 'max')"
                            type="number"
                            density="compact"
                            variant="plain"
                            hide-details
                            class="min-w-[96px] [&_input]:text-center"
                            @update:model-value="(v) => editAxisRange(item.id as JoystickAxis, 'max', v)"
                          />
                        </td>
                        <td class="w-[104px]">
                          <AxisDraftActions
                            :dirty="isAxisDirty(item.id as JoystickAxis)"
                            :can-save="canSaveAxis(item.id as JoystickAxis)"
                            :blocking-axis="blockingAxis(item.id as JoystickAxis)"
                            :range-issues="rangeIssues(item.id as JoystickAxis)?.issues"
                            @save="requestAxisSave(item.id as JoystickAxis)"
                            @revert="revertAxisDraft(item.id as JoystickAxis)"
                          />
                        </td>
                      </tr>
                    </template>
                    <template #bottom>
                      <div class="h-[1px]">
                        <v-progress-linear
                          v-if="remappingAxisInput !== false"
                          v-model="remapAxisTimeProgress"
                          color="blue"
                          height="4"
                          striped
                          class="w-[98%]"
                        /></div
                    ></template>
                  </v-data-table>

                  <p class="text-start text-sm font-bold w-[93%] mb-1">{{ t`Buttons` }}</p>
                  <v-data-table
                    :headers="headers"
                    :items="buttonTableItems"
                    :items-per-page="128"
                    class="elevation-1 bg-transparent rounded-lg mt-2 mb-10"
                    theme="dark"
                    :style="interfaceStore.globalGlassMenuStyles"
                  >
                    <template #headers>
                      <tr>
                        <th class="w-[120px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Name` }}</p>
                        </th>
                        <th class="w-[120px] text-center">
                          <div
                            class="flex justify-center w-full"
                            :class="{ '-mr-3': currentModifierKey.id !== 'regular' }"
                          >
                            <p class="text-[16px] font-bold">{{ t`Function` }}</p>
                            <p v-if="currentModifierKey.id !== 'regular'" class="text-[10px] text-end ml-2">
                              ({{ currentModifierKey.id }})
                            </p>
                          </div>
                        </th>
                        <th class="w-[150px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Custom label` }}</p>
                        </th>
                        <th class="w-[50px] text-center">
                          <p class="text-[16px] font-bold">{{ t`Actions` }}</p>
                        </th>
                      </tr>
                    </template>
                    <template #item="{ item }">
                      <tr>
                        <td class="w-[120px]">
                          <div
                            class="flex items-center justify-center gap-x-4 rounded-xl"
                            :class="isButtonPressed(item.id as JoystickButton) ? 'bg-[#2c99ce]' : 'bg-transparent'"
                          >
                            <p>{{ item.type }}</p>
                            <p>{{ item.id }}</p>
                          </div>
                        </td>
                        <td class="w-[120px]">
                          <div>
                            <p class="text-center">
                              {{ getButtonActionName(item.id as JoystickButton) }}
                            </p>
                          </div>
                        </td>
                        <td class="w-[150px]">
                          <v-text-field
                            v-model="selectedProfileButtonsCorrespondencies
                              [currentModifierKey.id as CockpitModifierKeyOption][item.id as JoystickButton].label"
                            dense
                            variant="plain"
                            hide-details
                            class="w-full"
                          />
                        </td>
                        <td class="text-center w-[50px]">
                          <v-btn
                            v-tooltip:top="t`Unmap`"
                            icon="mdi-delete-circle"
                            variant="text"
                            @click="unbindCurrentInput(item as JoystickButtonInput)"
                          >
                          </v-btn>
                          <v-btn
                            v-tooltip="t`Map function to button`"
                            icon="mdi-circle-edit-outline"
                            variant="text"
                            class="text-[16px]"
                            @click="setCurrentInputFromTable(currentJoystick ?? null, item as JoystickInput)"
                          >
                          </v-btn>
                        </td>
                      </tr>
                    </template>
                    <template #bottom></template>
                  </v-data-table>
                </div>
              </div>
            </template>
          </ExpansiblePanel>
          <ExpansiblePanel
            no-top-divider
            no-bottom-divider
            :is-expanded="!interfaceStore.isOnPhoneScreen"
            compact
            follow-window-width
          >
            <template #title>{{ t`Axis Calibration` }}</template>
            <template #info>
              <div class="flex flex-col items-start px-5 font-medium">
                <li>{{ t`Calibrate your joystick to ensure accurate axis inputs.` }}</li>
                <li>
                  {{
                    t`Click the button to open the calibration dialog, then follow the instructions to calibrate your joystick axes.`
                  }}
                </li>
              </div>
            </template>
            <template #content>
              <div class="mb-6">
                <JoystickCalibration />
              </div>
            </template>
          </ExpansiblePanel>
          <ExpansiblePanel no-top-divider no-bottom-divider compact follow-window-width>
            <template #title>Vehicle button functions</template>
            <template #content>
              <div class="flex flex-col items-start px-5 pb-4">
                <v-switch
                  :model-value="controllerStore.autoAssignVehicleButtonFunctions"
                  label="Let Cockpit change the vehicle's button functions to match this mapping"
                  density="compact"
                  hide-details
                  @update:model-value="setAutoAssignVehicleButtonFunctions"
                />
                <div
                  v-if="
                    !controllerStore.autoAssignVehicleButtonFunctions &&
                    mainVehicleStore.unassignedButtonFunctions.length
                  "
                  class="w-full mt-1 p-3 rounded-md bg-[#FFFFFF11]"
                >
                  <p class="text-sm text-yellow-200">
                    These mapped functions have no matching button on the vehicle, so pressing them does nothing.
                  </p>
                  <div
                    v-for="item in mainVehicleStore.unassignedButtonFunctions"
                    :key="`${item.modifier}-${item.button}`"
                    class="flex items-center justify-between gap-2 mt-2"
                  >
                    <span class="text-sm">
                      Button {{ item.button }}{{ item.modifier === 'shift' ? ' (shift)' : '' }}: {{ item.action.name }}
                    </span>
                    <div class="flex gap-2">
                      <v-btn size="small" variant="text" @click="unmapUnassignedButtonFunction(item)">Remove</v-btn>
                      <v-btn size="small" color="#FFFFFF22" @click="assignUnassignedButtonFunction(item)">
                        Assign
                      </v-btn>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </ExpansiblePanel>
        </div>
        <KeyboardMappingConfig v-else />
      </div>
    </template>
  </BaseConfigurationView>
  <teleport to="body">
    <InteractionDialog :show-dialog="inputClickedDialog" max-width="auto" variant="text-only" persistent>
      <template #title>
        <div class="flex justify-center w-full font-bold mt-1">{{ t`Input mapping` }}</div>
      </template>
      <template #content>
        <v-icon class="fixed top-3 right-3 cursor-pointer" @click="closeInputMappingDialog">mdi-close</v-icon>
        <div class="flex flex-col mb-3 -mt-4">
          <div
            v-for="input in currentButtonInputs"
            :key="input.id"
            class="flex flex-row justify-between w-full h-full align-center gap-x-16"
          >
            <div class="flex flex-col w-[30%] h-full">
              <div class="flex-1"></div>
              <div class="flex-1"></div>
              <div class="flex-1"></div>
              <div class="flex flex-col gap-y-2">
                <v-btn
                  variant="elevated"
                  class="bg-[#FFFFFF33]"
                  @click="updateButtonAction(input, shiftFunction as ProtocolAction)"
                >
                  {{ t`Assign as Shift` }}
                </v-btn>
                <v-btn
                  variant="elevated"
                  class="bg-[#FFFFFF33]"
                  @click="unbindCurrentInput(input as JoystickButtonInput)"
                >
                  {{ t`Unmap Input` }}
                </v-btn>
              </div>
              <div class="flex-1 my-4"></div>
              <div class="flex flex-col items-start text-sm font-semibold gap-y-1">
                <div class="flex items-center">
                  <img src="@/assets/cockpit-logo.avif" class="w-4 h-4 mr-2" alt="Cockpit" />
                  <span>{{ t`Cockpit Action` }}</span>
                </div>
                <div class="flex items-center">
                  <img src="@/assets/mavlink-logo.avif" class="w-4 h-4 mr-2 ml-[1px] mt-[4px]" alt="MAVLink" />
                  <span>MAVLink Manual Control</span>
                </div>
                <div class="flex items-center">
                  <v-icon icon="mdi-database" size="small" class="mr-2" />
                  <span>{{ t`Data Lake Variable` }}</span>
                </div>
              </div>
            </div>
            <div class="flex flex-col w-[320px] justify-evenly">
              <div class="p-1">
                <v-text-field
                  v-model="searchText"
                  density="compact"
                  variant="outlined"
                  theme="dark"
                  type="text"
                  :placeholder="t`Search actions...`"
                  class="mb-1"
                  hide-details
                />
                <div class="h-[360px] p-1 overflow-y-auto">
                  <Button
                    v-for="action in filteredAndSortedJoystickActions"
                    :key="action.name"
                    class="w-full my-1 text-sm hover:bg-slate-700 flex flex-col py-2 relative align-center"
                    :class="{ 'bg-slate-700': currentButtonActions[input.id].action.id == action.id }"
                    @click="updateButtonAction(input, action as ProtocolAction)"
                  >
                    <div class="absolute left-3 top-1/2 -translate-y-1/2">
                      <img
                        v-if="action.protocol === JoystickProtocol.CockpitAction"
                        src="@/assets/cockpit-logo.avif"
                        class="w-4 h-4"
                        alt="Cockpit"
                      />
                      <img
                        v-else-if="action.protocol === JoystickProtocol.MAVLinkManualControl"
                        src="@/assets/mavlink-logo.avif"
                        class="w-4 h-4 ml-[2px] mt-[3px]"
                        alt="MAVLink"
                      />
                      <v-icon
                        v-else-if="action.protocol === JoystickProtocol.DataLakeVariable"
                        icon="mdi-database"
                        size="small"
                      />
                    </div>
                    <p class="text-center text-xs px-8">
                      {{ action.name }}
                    </p>
                  </Button>
                </div>
              </div>
            </div>
          </div>
          <template v-if="currentAxisInputs.length > 0">
            <p class="flex items-center justify-center w-full text-lg font-semibold mb-2 mt-2">{{ t`Axis mapping` }}</p>
          </template>
          <div class="flex flex-col items-center justify-between my-2">
            <Transition>
              <p v-if="showAxisRemappingText" class="font-medium">{{ axisRemappingText }}</p>
            </Transition>
            <Transition>
              <v-progress-linear v-if="remappingAxisInput" v-model="remapAxisTimeProgress" />
            </Transition>
          </div>
          <div
            v-for="input in currentAxisInputs"
            :key="input.id"
            class="flex items-center justify-between p-2 mb-1 rounded bg-[#FFFFFF11]"
          >
            <v-icon class="mr-3">
              {{
                [JoystickAxis.A0, JoystickAxis.A2].includes(Number(input.id))
                  ? 'mdi-pan-horizontal'
                  : 'mdi-pan-vertical'
              }}
            </v-icon>
            <v-text-field
              :model-value="axisRangeField(input.id, 'min')"
              class="bg-transparent w-[110px]"
              :label="t`Min`"
              type="number"
              density="compact"
              variant="outlined"
              hide-details
              @update:model-value="(v) => editAxisRange(input.id, 'min', v)"
            />
            <v-select
              :model-value="axisMapping(input.id).action"
              :items="filteredAndSortedAxisActions"
              item-title="name"
              hide-details
              density="compact"
              variant="outlined"
              class="bg-transparent w-[120px] mx-2"
              theme="dark"
              return-object
              @update:model-value="(a) => editAxisAction(input.id, a)"
            />
            <v-text-field
              :model-value="axisRangeField(input.id, 'max')"
              class="bg-transparent w-[110px]"
              :label="t`Max`"
              type="number"
              density="compact"
              variant="outlined"
              hide-details
              @update:model-value="(v) => editAxisRange(input.id, 'max', v)"
            />
            <AxisDraftActions
              :dirty="isAxisDirty(input.id)"
              :can-save="canSaveAxis(input.id)"
              :blocking-axis="blockingAxis(input.id)"
              :range-issues="rangeIssues(input.id)?.issues"
              class="ml-2"
              @save="requestAxisSave(input.id)"
              @revert="revertAxisDraft(input.id)"
            />
          </div>
        </div>
      </template>
      <template #actions>
        <div class="flex justify-end w-full">
          <v-btn variant="text" class="m-1" @click="closeInputMappingDialog">{{ t`Close` }}</v-btn>
        </div>
      </template>
    </InteractionDialog>
    <AxisRangeWarningDialog
      v-if="rangeWarning"
      :axis="rangeWarning.axis"
      :action-name="axisMapping(rangeWarning.axis).action.name"
      :vehicle-type-name="rangeWarning.vehicleName"
      :min="axisMapping(rangeWarning.axis).min"
      :max="axisMapping(rangeWarning.axis).max"
      :default-min="rangeWarning.defaultMapping.min"
      :default-max="rangeWarning.defaultMapping.max"
      :issues="rangeWarning.issues"
      :off-endpoints="rangeWarning.offEndpoints"
      @use-defaults="saveAxisWithDefaultRange"
      @keep-values="saveAxisKeepingRange"
    />
  </teleport>
</template>

<script setup lang="ts">
import semver from 'semver'
import { t } from 'ttag'
import { type Ref, computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import Button from '@/components/Button.vue'
import KeyboardMappingConfig from '@/components/configuration/KeyboardMappingConfig.vue'
import ExpansiblePanel from '@/components/ExpansiblePanel.vue'
import InteractionDialog from '@/components/InteractionDialog.vue'
import AxisDraftActions from '@/components/joysticks/AxisDraftActions.vue'
import AxisRangeWarningDialog from '@/components/joysticks/AxisRangeWarningDialog.vue'
import AxisVisualization from '@/components/joysticks/AxisVisualization.vue'
import JoystickCalibration from '@/components/joysticks/JoystickCalibration.vue'
import JoystickPS from '@/components/joysticks/JoystickPS.vue'
import StickModeButton from '@/components/joysticks/StickModeButton.vue'
import { useSnackbar } from '@/composables/snackbar'
import { type AxisRangeReview, useAxisMappingDrafts } from '@/composables/useAxisMappingDrafts'
import { getDataLakeVariableInfo } from '@/libs/actions/data-lake'
import { isCompoundDataLakeVariable } from '@/libs/actions/data-lake-transformations'
import { getArdupilotVersion, getMavlink2RestVersion } from '@/libs/blueos'
import { getDefaultMapping } from '@/libs/joystick/default-mappings'
import { JoystickModel } from '@/libs/joystick/manager'
import { isAssignableToButton } from '@/libs/joystick/protocols'
import { actionDisplayName } from '@/libs/joystick/protocols/cockpit-actions'
import { isMavlinkButtonInput } from '@/libs/joystick/protocols/mavlink-buttons'
import { type UnassignedButtonFunction } from '@/libs/joystick/protocols/mavlink-manual-control'
import { modifierKeyActions, otherAvailableActions } from '@/libs/joystick/protocols/other'
import { setKeyboardControlPaused } from '@/libs/keyboard'
import { scale } from '@/libs/utils'
import { vehicleTypeName } from '@/migration/default-profile-importer'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useControllerStore } from '@/stores/controller'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import {
  type AxisCorrespondence,
  type Joystick,
  type JoystickInput,
  type ProtocolAction,
  CockpitModifierKeyOption,
  InputType,
  JoystickAction,
  JoystickAxis,
  JoystickAxisInput,
  JoystickButton,
  JoystickButtonInput,
  JoystickProtocol,
} from '@/types/joystick'

import BaseConfigurationView from './BaseConfigurationView.vue'

const controllerStore = useControllerStore()
const mainVehicleStore = useMainVehicleStore()
const { globalAddress } = mainVehicleStore
const interfaceStore = useAppInterfaceStore()
const { openSnackbar } = useSnackbar()

const showJoystickWarningMessage = ref(false)
const showJoystickControlPaused = ref(false)
const searchText = ref('')

onMounted(async () => {
  showJoystickControlPaused.value =
    controllerStore.enableForwarding && controllerStore.joysticks.size > 0 && mainVehicleStore.isVehicleOnline
  controllerStore.enableForwarding = false
  setKeyboardControlPaused(true)
  warnIfJoystickDoesNotSupportExtendedManualControl()
})

// Does not let the joystick forwarding to be enabled while the user is in this page
// This could happen, for example, when the joystick is reconnected while in this page
watch(
  () => controllerStore.enableForwarding,
  () => (controllerStore.enableForwarding = false)
)

// A visual layout only exists for recognized models, so anything else belongs on the mapping table
const tabViewForModel = (model?: JoystickModel): string =>
  model === undefined || model === JoystickModel.Unknown ? 'table' : 'svg'

const currentJoystick = ref(controllerStore.joysticks.values().next().value) as Ref<Joystick | undefined>
const currentButtonInputs = ref<JoystickButtonInput[]>([])
const currentAxisInputs = ref<JoystickAxisInput[]>([])
const remappingAxisInput = ref<false | JoystickAxis>(false)
const remapAxisTimeProgress = ref()
const showAxisRemappingText = ref(false)
const justRemappedInput = ref<boolean>()
const justRemappedAxisInput = ref<boolean>()
const inputClickedDialog = ref(false)
const currentModifierKey: Ref<ProtocolAction> = ref(modifierKeyActions.regular)
const availableModifierKeys: ProtocolAction[] = Object.values(modifierKeyActions)
const showJoystickLayout = ref(true)
const currentTabVIew = ref(tabViewForModel(currentJoystick.value?.model))
const maxVisibleInputs = 64

// Track buttons and axes that are represented in the SVG joystick layouts
const svgButtons = new Set<number>(Object.values(JoystickButton).filter((btn) => typeof btn === 'number') as number[])
const svgAxes = new Set<JoystickAxis>([JoystickAxis.A0, JoystickAxis.A1, JoystickAxis.A2, JoystickAxis.A3])

// Throttled button states implementation for performance optimization
const throttledButtonStates = ref<Record<number, number | undefined>>({})
const lastButtonUpdateTime = ref(0)
const buttonUpdateThrottleMs = 30

// Optimized shallow watcher instead of deep watcher
let buttonUpdateScheduled = false
watch(
  () => currentJoystick.value?.state.buttons,
  (newButtonStates) => {
    if (!newButtonStates || buttonUpdateScheduled) return

    buttonUpdateScheduled = true
    requestAnimationFrame(() => {
      const now = Date.now()
      if (now - lastButtonUpdateTime.value > buttonUpdateThrottleMs) {
        // Only update changed buttons instead of copying entire object
        for (const [buttonId, value] of Object.entries(newButtonStates)) {
          if (throttledButtonStates.value[Number(buttonId)] !== value) {
            throttledButtonStates.value[Number(buttonId)] = value
          }
        }
        lastButtonUpdateTime.value = now
      }
      buttonUpdateScheduled = false
    })
  }
)

const isButtonPressed = (buttonId: JoystickButton): boolean => {
  return (throttledButtonStates.value[buttonId] ?? 0) > 0.5
}

const getButtonsNotInSvg = (joystick: Joystick): number[] => {
  if (!joystick?.state?.buttons?.length) return []
  return joystick.state.buttons.map((_, index) => index).filter((buttonId) => !svgButtons.has(buttonId))
}

const isExtraButtonPressed = (joystick: Joystick, buttonId: number): boolean => {
  return (joystick.state.buttons[buttonId] ?? 0) > 0.5
}

const getButtonActionName = (buttonId: number): string => {
  const action = currentButtonActions.value[buttonId as JoystickButton]?.action
  return action === undefined ? t`unassigned` : actionDisplayName(action)
}

const getAxesNotInSvg = (joystick: Joystick): number[] => {
  if (!joystick?.state?.axes?.length) return []
  return joystick.state.axes.map((_, index) => index).filter((axisId) => !svgAxes.has(axisId as JoystickAxis))
}

const getAxisActionName = (axisId: number): string => {
  const action = selectedProfileAxesCorrespondencies.value[axisId as JoystickAxis]?.action
  return action?.name ?? t`unassigned`
}

const shiftFunction = {
  protocol: 'cockpit-modifier-key',
  id: 'shift',
  name: 'Shift',
}

watch(
  () => currentJoystick.value?.model,
  (newModel) => (currentTabVIew.value = tabViewForModel(newModel))
)

const controllerTab = ref('joystick')

const setControllerTab = (tab: unknown): void => {
  controllerTab.value = String(tab)
  logUserAction(`Switched to the "${controllerTab.value === 'joystick' ? 'Joystick' : 'Keyboard'}" controller tab`)
}

const setTabView = (view: unknown): void => {
  const newView = String(view)
  logUserAction(`Switched joystick configuration to '${newView === 'svg' ? 'Visual' : 'Table'}' view`)
  currentTabVIew.value = newView
}

const warnIfJoystickDoesNotSupportExtendedManualControl = async (): Promise<void> => {
  try {
    const m2rVersion = await getMavlink2RestVersion(globalAddress)
    const m2rSupportsExtendedManualControl = semver.gte(m2rVersion, '0.11.19')
    const ardupilotVersion = await getArdupilotVersion(globalAddress)
    const ardupilotSupportsExtendedManualControl = semver.gte(ardupilotVersion, '4.1.2')

    showJoystickWarningMessage.value = !m2rSupportsExtendedManualControl || !ardupilotSupportsExtendedManualControl
  } catch (error) {
    console.error(`Error getting Mavlink2Rest or Ardupilot version. ${error}. Will try again in 10 seconds.`)
    setTimeout(warnIfJoystickDoesNotSupportExtendedManualControl, 10000)
  }
}

const filteredAndSortedJoystickActions = computed((): JoystickAction[] => {
  const allowedProtocols = [
    JoystickProtocol.MAVLinkManualControl,
    JoystickProtocol.CockpitAction,
    JoystickProtocol.DataLakeVariable,
  ]

  return buttonActionsToShow.value
    .filter((action: JoystickAction) => action.name.toLowerCase().includes(searchText.value.toLowerCase()))
    .filter((action: JoystickAction) => allowedProtocols.includes(action.protocol as JoystickProtocol))
    .filter((action: JoystickAction) => isAssignableToButton(action.id))
    .filter((action: JoystickAction) => !isMavlinkButtonInput(action.id))
    .sort((a: JoystickAction, b: JoystickAction) => a.name.localeCompare(b.name))
})

const filteredAndSortedAxisActions = computed((): ProtocolAction[] => {
  return controllerStore.availableAxesActions.filter((action: ProtocolAction) => {
    if (isCompoundDataLakeVariable(action.id) || isMavlinkButtonInput(action.id)) return false
    const dataLakeVariableInfo = getDataLakeVariableInfo(action.id)
    if (!dataLakeVariableInfo) return true
    return dataLakeVariableInfo.allowUserToChangeValue && dataLakeVariableInfo.type === 'number'
  })
})

const headers = ref([
  { text: t`Type`, value: 'type' },
  { text: t`Index`, value: 'index' },
  { text: t`Actions`, value: 'actions', sortable: false },
])

/**
 * Cache for table items to avoid recreating objects
 */
const tableItemsCache = ref<{
  /**
   * The key of the cache
   */
  key: string
  /**
   * The items of the cache
   */
  items: any[]
} | null>(null)

/**
 * Optimized table items with memoization to reduce object creation. When a connected joystick has
 * reported its state we use its actual axes/buttons counts; otherwise we fall back to the protocol
 * mapping's known axes/buttons so the mapping editor still renders and is editable without a joystick.
 */
const tableItems = computed(() => {
  let axesLength: number
  let buttonsLength: number

  const joystickState = currentJoystick.value?.state
  if (joystickState?.axes.length) {
    axesLength = joystickState.axes.length
    buttonsLength = joystickState.buttons.length
  } else {
    axesLength = Object.keys(selectedProfileAxesCorrespondencies.value).length
    const buttons =
      selectedProfileButtonsCorrespondencies.value[currentModifierKey.value.id as CockpitModifierKeyOption]
    buttonsLength = buttons ? Object.keys(buttons).length : 0
  }

  const cacheKey = `${axesLength}-${buttonsLength}`

  // Check if we can use cached items
  if (tableItemsCache.value?.key === cacheKey) {
    return tableItemsCache.value.items
  }

  // Create new items if cache is not defined yet
  const axesItems = Array.from({ length: Math.min(maxVisibleInputs, axesLength) }, (_, index) => ({
    type: 'axis',
    id: index,
  }))

  const buttonItems = Array.from({ length: Math.min(maxVisibleInputs, buttonsLength) }, (_, index) => ({
    type: 'button',
    id: index,
  }))

  const items = [...axesItems, ...buttonItems]

  // Update cache outside of computed (in nextTick to avoid side effects)
  nextTick(() => {
    tableItemsCache.value = { key: cacheKey, items }
  })

  return items
})

// Each table only iterates its own rows, so neither pays for the other's items
const axisTableItems = computed(() => tableItems.value.filter((item) => item.type === 'axis'))
const buttonTableItems = computed(() => tableItems.value.filter((item) => item.type === 'button'))

onUnmounted(() => {
  // Going through the helper so a session where another ground station was detected stays silent until the user
  // re-enables forwarding by hand, instead of leaving this page bringing the sticks back live.
  controllerStore.enableJoystickForwardingIfSafe()
  setKeyboardControlPaused(false)
})

watch(inputClickedDialog, () => {
  justRemappedInput.value = undefined
  justRemappedAxisInput.value = undefined
})

const setCurrentInputFromTable = (joystick: Joystick | null, input: JoystickInput): void => {
  const inputs = [input]
  setCurrentInputs(joystick, inputs)
}

const setCurrentInputs = (joystick: Joystick | null, inputs: JoystickInput[]): void => {
  const inputsDescription = inputs.map((i) => `${i.type === InputType.Button ? 'button' : 'axis'} ${i.id}`).join(', ')
  logUserAction(`Opened input mapping dialog for ${inputsDescription}`)

  // Keep the previously-set currentJoystick (if any) when called without one, so the live joystick
  // reference is preserved across mapping-editor interactions that don't carry a joystick context.
  if (joystick) currentJoystick.value = joystick

  currentButtonInputs.value = inputs
    .filter((i) => i.type === InputType.Button)
    .map((i) => new JoystickButtonInput(i.id as JoystickButton))
  currentAxisInputs.value = inputs
    .filter((i) => i.type === InputType.Axis)
    .map((i) => new JoystickAxisInput(i.id as JoystickAxis))

  inputClickedDialog.value = true
}

const currentButtonActions = computed(
  () => selectedProfileButtonsCorrespondencies.value[currentModifierKey.value.id as CockpitModifierKeyOption]
)

const unbindCurrentInput = (input: JoystickButtonInput): void => {
  const actions: ProtocolAction = {
    id: 'no_function',
    name: 'No function',
    protocol: JoystickProtocol.CockpitAction,
  }
  updateButtonAction(input, actions)
}

const updateButtonAction = (input: JoystickButtonInput, action: ProtocolAction): void => {
  const modifierContext = currentModifierKey.value.id === 'regular' ? '' : ` (modifier: ${currentModifierKey.value.id})`
  if (action.id === 'no_function') {
    logUserAction(`Unmapped button ${input.id}${modifierContext}`)
  } else {
    logUserAction(`Mapped button ${input.id} to function '${action.name}'${modifierContext}`)
  }

  selectedProfileButtonsCorrespondencies.value[currentModifierKey.value.id as CockpitModifierKeyOption][
    input.id
  ].action = action
  setTimeout(() => {
    showJoystickLayout.value = false
    nextTick(() => (showJoystickLayout.value = true))
  }, 1000)
  openSnackbar({ message: t`Button ${input.id} remapped to function '${action.name}'.`, variant: 'success' })
}

// Automatically set the current joystick when it changes for the first time.
// Watches the size rather than the map itself, since the store reassigns each joystick's gamepad on
// every poll and a watcher on the map would deep-traverse it at that rate.
watch(
  () => controllerStore.joysticks.size,
  () => {
    if (currentJoystick.value !== undefined) return
    currentJoystick.value = controllerStore.joysticks.values().next().value
  }
)

let lastModTabChange = new Date().getTime()
const changeModifierKeyTab = (modKeyOption: CockpitModifierKeyOption): void => {
  if (!Object.keys(modifierKeyActions).includes(modKeyOption)) return

  // Buffer so we change tab once per button press
  if (new Date().getTime() - lastModTabChange < 200) return
  lastModTabChange = new Date().getTime()

  if (currentModifierKey.value.id !== modKeyOption) {
    logUserAction(`Switched to '${modKeyOption}' modifier key tab`)
  }
  currentModifierKey.value = modifierKeyActions[modKeyOption]
}

const axisRemappingText = computed(() => {
  return remappingAxisInput.value
    ? t`Make a full range move on the axis you want to use for this input.`
    : justRemappedAxisInput.value === undefined
    ? ''
    : justRemappedAxisInput.value
    ? t`Axis input remapped.`
    : t`No axis detected.`
})

const buttonActionsToShow = computed(() =>
  controllerStore.availableButtonActions.filter((a) => {
    // Do not show the action to the regular modifier key, as it's the default behavior when not pressing any modifier key
    return JSON.stringify(a) !== JSON.stringify(modifierKeyActions.regular)
  })
)

const selectedProfileAxesCorrespondencies = computed(() => controllerStore.protocolMapping.axesCorrespondencies)
const selectedProfileButtonsCorrespondencies = computed(() => controllerStore.protocolMapping.buttonsCorrespondencies)

const closeInputMappingDialog = (): void => {
  logUserAction('Closed input mapping dialog')
  inputClickedDialog.value = false
}

const {
  axisMapping,
  isAxisDirty,
  editAxis,
  blockingAxis,
  canSaveAxis,
  rangeCheckVehicleType,
  rangeIssues,
  saveAxis,
  revertAxis,
} = useAxisMappingDrafts()

const rangeCheckDescription = computed(() => {
  if (!rangeCheckVehicleType.value) return t`Ranges are not checked until a vehicle connects`
  if (!getDefaultMapping(rangeCheckVehicleType.value)) {
    return t`Ranges are not checked: Cockpit has no default joystick mapping for this vehicle`
  }
  const vehicleName = vehicleTypeName(rangeCheckVehicleType.value)
  return mainVehicleStore.isVehicleOnline
    ? t`Ranges checked against the ${vehicleName} defaults`
    : t`Ranges checked against the ${vehicleName} defaults (last vehicle connected)`
})

// A number field holding only "-" reads as empty, and showing the resulting NaN in it would wipe the "-" mid-typing.
const axisRangeField = (axis: JoystickAxis, endpoint: 'min' | 'max'): number | '' => {
  const value = axisMapping(axis)[endpoint]
  return Number.isNaN(value) ? '' : value
}

const editAxisRange = (axis: JoystickAxis, endpoint: 'min' | 'max', value: unknown): void => {
  // An emptied field is NaN rather than 0, so it blocks the save instead of silently becoming a valid range.
  editAxis(axis, { [endpoint]: value === '' ? NaN : Number(value) })
}

const editAxisAction = (axis: JoystickAxis, action: ProtocolAction | null): void => {
  if (!action) return
  logUserAction(`Selected function '${action.name}' for axis ${axis}`)
  editAxis(axis, { action })
}

const rangeWarning = ref<
  AxisRangeReview & {
    /** Axis waiting to be saved */
    axis: JoystickAxis
    /** Friendly name of the vehicle the default belongs to */
    vehicleName: string
  }
>()

// A sync or an import can drop the pending edit while the warning is open, leaving nothing for it to save.
watch(
  () => rangeWarning.value && !isAxisDirty(rangeWarning.value.axis),
  (editDiscarded) => {
    if (editDiscarded) rangeWarning.value = undefined
  }
)

const commitAxis = (axis: JoystickAxis, range?: Pick<AxisCorrespondence, 'min' | 'max'>): void => {
  saveAxis(axis, range)
  const { action, min, max } = axisMapping(axis)
  logUserAction(`Saved axis ${axis} mapping ('${action.name}', ${min} / ${max})`)
  openSnackbar({ message: t`Axis ${axis} saved: '${action.name}' (${min} / ${max}).`, variant: 'success' })
}

const requestAxisSave = (axis: JoystickAxis): void => {
  const found = rangeIssues(axis)
  if (found === undefined) {
    commitAxis(axis)
    return
  }
  logUserAction(`Opened the unusual axis range warning for axis ${axis} (${found.issues.join(', ')})`)
  const vehicleName = vehicleTypeName(found.vehicleType)
  const source = mainVehicleStore.isVehicleOnline ? '' : ' (the last vehicle connected)'
  rangeWarning.value = { axis, ...found, vehicleName: `${vehicleName}${source}` }
}

const revertAxisDraft = (axis: JoystickAxis): void => {
  logUserAction(`Reverted unsaved changes on axis ${axis}`)
  revertAxis(axis)
}

const saveAxisWithDefaultRange = (): void => {
  if (!rangeWarning.value) return
  const { axis, defaultMapping } = rangeWarning.value
  logUserAction(`Chose the vehicle default range for axis ${axis}`)
  rangeWarning.value = undefined
  commitAxis(axis, { min: defaultMapping.min, max: defaultMapping.max })
}

const saveAxisKeepingRange = (): void => {
  if (!rangeWarning.value) return
  const { axis } = rangeWarning.value
  logUserAction(`Chose to keep a range that differs from the vehicle default for axis ${axis}`)
  rangeWarning.value = undefined
  commitAxis(axis)
}

const scaledAxisValue = (joystick: Joystick, axisId: JoystickAxis): number => {
  const calibratedValue = joystick.calibratedState.axes[axisId] || 0
  const min = selectedProfileAxesCorrespondencies.value[axisId]?.min ?? -1
  const max = selectedProfileAxesCorrespondencies.value[axisId]?.max ?? +1
  return scale(calibratedValue, -1, 1, min, max)
}

const openVehicleDefaultsImportModal = (): void => {
  logUserAction('Opened vehicle defaults joystick import modal')
  interfaceStore.openVehicleDefaultsJoystickImport()
}

const handleExportFunctionsMapping = (): void => {
  logUserAction('Downloaded joystick mappings')
  controllerStore.exportFunctionsMapping(controllerStore.protocolMapping)
}

const handleImportFunctionsMapping = (e: Event): void => {
  logUserAction('Uploaded joystick mappings file')
  controllerStore.importFunctionsMapping(e)
}

const setHoldLastInputWhenWindowHidden = (value: boolean | null): void => {
  const enabled = value ?? false
  logUserAction(`${enabled ? 'Enabled' : 'Disabled'} holding last joystick input when window is hidden`)
  controllerStore.holdLastInputWhenWindowHidden = enabled
}

const setAutoAssignVehicleButtonFunctions = (value: boolean | null): void => {
  const enabled = value ?? false
  logUserAction(`${enabled ? 'Enabled' : 'Disabled'} letting Cockpit change the vehicle's button functions`)
  controllerStore.autoAssignVehicleButtonFunctions = enabled
}

const unmapUnassignedButtonFunction = (item: UnassignedButtonFunction): void => {
  logUserAction(`Removed unassigned function '${item.action.name}' from button ${item.button} (${item.modifier})`)
  controllerStore.protocolMapping.buttonsCorrespondencies[item.modifier][item.button].action =
    otherAvailableActions.no_function
  openSnackbar({ message: `Removed '${item.action.name}' from button ${item.button}.`, variant: 'success' })
}

const assignUnassignedButtonFunction = (item: UnassignedButtonFunction): void => {
  const error = mainVehicleStore.assignButtonFunction(item.modifier, item.action.id)
  const outcome = error ? 'Failed to assign' : 'Assigned'
  logUserAction(`${outcome} function '${item.action.name}' to a free vehicle button (${item.modifier})`)
  if (error) {
    openSnackbar({ message: error, variant: 'error' })
    return
  }
  openSnackbar({ message: `Assigned '${item.action.name}' to a free vehicle button.`, variant: 'success' })
}

const toggleJoystickEnabling = (joystickModel: string): void => {
  const willDisable = !controllerStore.disabledJoysticks.includes(joystickModel)
  logUserAction(`${willDisable ? 'Disabled' : 'Enabled'} joystick '${joystickModel}'`)
  if (controllerStore.disabledJoysticks.includes(joystickModel)) {
    controllerStore.disabledJoysticks = controllerStore.disabledJoysticks.filter((model) => model !== joystickModel)
  } else {
    controllerStore.disabledJoysticks.push(joystickModel)
  }
}
</script>
