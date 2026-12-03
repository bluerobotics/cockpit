<template>
  <BaseConfigurationView>
    <template #title>{{ t`General configuration` }}</template>
    <template #content>
      <div
        class="flex-col h-full overflow-y-auto ml-[10px] pr-3 -mr-[10px]"
        :class="interfaceStore.isOnSmallScreen ? 'max-w-[80vw] max-h-[90vh]' : 'max-w-[650px] max-h-[85vh]'"
      >
        <ExpansiblePanel no-top-divider no-bottom-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`User settings` }}</template>
          <template #info>
            <p class="w-full">
              {{
                t`User related configuration. Here you can set the user that is currently set for this device as well as create a new user account.`
              }}
              <br />
              <br />
              <span class="font-semibold">{{ t`Pirate mode` }}</span>
              {{
                t`allows Cockpit to expose advanced features, like setting the frequency of MAVLink messages. Take care when enabling this mode.`
              }}
            </p>
          </template>
          <template #content>
            <div class="flex flex-col w-full items-start">
              <div class="flex align-center w-full justify-between pr-2 mt-1 mb-3">
                <div>
                  <span class="mr-2">{{ t`Current user:` }}</span>
                  <span class="font-semibold text-2xl cursor-pointer" @click="manageUsers">{{
                    missionStore.username
                  }}</span>
                </div>
                <div class="flex justify-end">
                  <v-btn
                    id="select-profile"
                    size="small"
                    append-icon="mdi-account"
                    class="bg-[#FFFFFF22] shadow-2 -mr-2"
                    variant="flat"
                    @click="manageUsers"
                    >{{ t`Manage users` }}</v-btn
                  >
                </div>
              </div>
              <v-divider class="w-full opacity-[0.08]" />
              <div class="flex flex-row w-full items-center justify-between py-3 gap-x-2 gap-y-3 flex-wrap">
                <v-btn size="x-small" class="bg-[#FFFFFF22] shadow-1" variant="flat" @click="openTutorial">
                  {{ t`Show tutorial` }}
                </v-btn>
                <v-btn size="x-small" class="bg-[#FFFFFF22] shadow-1" variant="flat" @click="openCockpitSettingsDialog">
                  {{ t`Manage Cockpit settings` }}
                </v-btn>
                <v-btn size="x-small" class="bg-[#FFFFFF22] shadow-1" variant="flat" @click="togglePirateMode">
                  {{ interfaceStore.pirateMode ? t`Disable pirate mode` : t`Enable pirate mode` }}
                </v-btn>
                <v-btn size="x-small" class="bg-[#FFFFFF22] shadow-1" variant="flat" @click="openExternalFeaturesModal">
                  {{ t`Extension features` }}
                </v-btn>
                <v-btn
                  size="x-small"
                  class="bg-[#FFFFFF22] shadow-1"
                  variant="flat"
                  prepend-icon="mdi-shield-lock-outline"
                  @click="openDataPrivacyModal"
                >
                  {{ t`Shared Data` }}
                </v-btn>
              </div>
              <v-divider v-if="isElectron()" class="w-full opacity-[0.08]" />
              <div v-if="isElectron()" class="flex flex-col w-full py-4 gap-1">
                <span class="text-md mb-1 text-slate-200">{{ t`Cockpit folder location:` }}</span>
                <div class="flex items-center gap-6">
                  <v-tooltip
                    :text="cockpitFolderPath"
                    :disabled="cockpitFolderPath !== defaultCockpitFolderPath"
                    location="bottom"
                    open-delay="300"
                  >
                    <template #activator="{ props: tooltipProps }">
                      <v-text-field
                        v-bind="tooltipProps"
                        :model-value="cockpitFolderPath"
                        variant="filled"
                        density="compact"
                        hide-details
                        readonly
                        class="cursor-pointer"
                        @click="browseCockpitFolder"
                      >
                        <template #append-inner>
                          <v-icon
                            v-if="cockpitFolderPath !== defaultCockpitFolderPath"
                            v-tooltip.bottom="t`Reset to default folder location`"
                            color="white"
                            @click.stop="resetCockpitFolderPath"
                          >
                            mdi-restore
                          </v-icon>
                        </template>
                      </v-text-field>
                    </template>
                  </v-tooltip>
                  <v-btn
                    size="small"
                    append-icon="mdi-folder-open-outline"
                    class="bg-[#FFFFFF22] shadow-2"
                    variant="flat"
                    @click="openCockpitFolder"
                  >
                    {{ t`Open folder` }}
                  </v-btn>
                </div>
              </div>
            </div>
          </template>
        </ExpansiblePanel>

        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Vehicle network connection (global address)` }}</template>
          <template #subtitle>{{ t`Current address: ${mainVehicleStore.globalAddress}` }}</template>
          <template #info>{{ t`Sets the network address for device communication. E.g: blueos.local` }}</template>
          <template #content>
            <v-btn
              v-if="isElectron()"
              size="x-small"
              class="bg-[#FFFFFF22] mt-3 mb-2 shadow-2"
              variant="flat"
              @click="openVehicleDiscoveryDialog"
            >
              {{ t`Search for vehicles` }}
            </v-btn>
            <v-form
              ref="globalAddressForm"
              v-model="globalAddressFormValid"
              class="flex w-full mt-2 mb-2"
              @submit.prevent="setGlobalAddress"
            >
              <div
                class="flex justify-start items-center w-[86%] mb-4"
                :class="interfaceStore.isOnSmallScreen ? 'scale-80' : 'scale-100'"
                :style="
                  interfaceStore.highlightedComponent === 'vehicle-address' && {
                    animation: 'highlightBackground 0.5s alternate 20',
                    borderRadius: '10px',
                  }
                "
              >
                <v-text-field
                  v-model="newGlobalAddress"
                  variant="filled"
                  type="input"
                  density="compact"
                  :hint="t`Address of the Vehicle. E.g: blueos.local`"
                  hide-details
                  class="w-[80%]"
                  :rules="[isValidHostAddress, isValidConnectionURI]"
                  @click:append-inner="resetGlobalAddress"
                >
                  <template #append-inner>
                    <v-icon v-tooltip.bottom="t`Reset global address`" color="white" @click="resetGlobalAddress">
                      mdi-restore
                    </v-icon>
                  </template>
                </v-text-field>
                <v-btn
                  :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                  :disabled="!globalAddressFormValid"
                  class="bg-transparent"
                  :class="interfaceStore.isOnSmallScreen ? 'ml-1' : 'ml-5'"
                  variant="text"
                  type="submit"
                >
                  {{ t`Apply` }}
                </v-btn>
              </div>
            </v-form>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel no-top-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>Vehicle connection</template>
          <template #subtitle>
            {{ t`Current address:` }} {{ ConnectionManager.mainConnection()?.uri().toString() ?? t`none` }}<br />
            {{ t`Status:` }}
            {{
              vehicleConnected ? t`connected` : vehicleConnected === undefined ? t`connecting...` : t`failed to connect`
            }}
          </template>
          <template #content>
            <v-progress-circular v-if="vehicleConnected === undefined" indeterminate size="24" class="mr-3" />
            <VehicleConnectionForm
              :uri="mavlink2RestWebsocketURI.toString()"
              :using-default="usingDefaultMainConnection"
              :uri-rules="[isValidMainConnectionURI]"
              @apply="setMainVehicleConnectionURI"
            />
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel no-top-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Other vehicles (telemetry only)` }}</template>
          <template #subtitle>{{ t`${secondaryVehicleUris.length} configured` }}</template>
          <template #info>
            <div class="w-full">
              <p>
                {{
                  t`Receives telemetry from other vehicles on your network, each one on its own address. Their data becomes available as data-lake variables named after the vehicle's system ID, so widgets can read it and a point of interest can follow it on the map. Use the map button next to a vehicle to place it on the map, or reference its position variables yourself, e.g.`
                }}
                <span class="font-mono">{{ exampleSecondaryVehicleCoordinate }}</span>
              </p>
              <p class="mt-2">
                {{
                  t`These vehicles cannot be controlled or armed from here, and no command is ever sent to them. Give each one a different system ID, otherwise only the first one to announce each ID is received, and one using the piloted vehicle's ID is ignored entirely. To change it, set the autopilot's SYSID_THISMAV parameter on the vehicle's autopilot parameters page in BlueOS, then reboot the autopilot.`
                }}
              </p>
            </div>
          </template>
          <template #content>
            <ConnectionsList
              v-model="newSecondaryVehicleUri"
              :rows="secondaryVehicleRows"
              :empty-message="t`No other vehicles configured.`"
              :address-label="t`Vehicle telemetry address`"
              :address-placeholder="exampleSecondaryVehicleUri"
              :add-button-label="t`Add vehicle`"
              :remove-tooltip="t`Remove vehicle`"
              @add="addNewSecondaryVehicle"
              @remove="removeSecondaryVehicle"
            >
              <template #row-actions="{ row }">
                <v-btn
                  v-tooltip.bottom="placeOnMapTooltip(row.key)"
                  :aria-label="placeOnMapTooltip(row.key)"
                  :class="canPlaceOnMap(row.key) ? '' : '!pointer-events-auto'"
                  :disabled="!canPlaceOnMap(row.key)"
                  icon="mdi-map-marker-plus"
                  size="x-small"
                  variant="text"
                  @click="placeSecondaryVehiclesOnMap(secondaryVehicleSystemIds(row.key))"
                />
              </template>
              <template #warning>
                <div v-if="secondaryVehicleUsesMainVehicleSystemId" class="text-sm text-yellow-400 mb-4">
                  {{
                    t`A vehicle is using the same system ID as the vehicle you are piloting, so it is not being received. Change its system ID.`
                  }}
                </div>
                <div v-if="duplicatedSecondaryVehicleSystemIds.length > 0" class="text-sm text-yellow-400 mb-4">
                  {{ t`More than one vehicle is using system ID` }} {{ duplicatedSecondaryVehicleSystemIds.join(', ')
                  }}{{
                    t`, so only the first one to announce it is being received. Give each vehicle a different system ID.`
                  }}
                </div>
              </template>
            </ConnectionsList>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel no-top-divider no-bottom-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Video connection (WebRTC)` }}</template>
          <template #subtitle
            >{{ t`Current address:` }} {{ mainVehicleStore.webRTCSignallingURI?.toString() ?? '' }}</template
          >
          <template #content>
            <v-form
              ref="webRTCSignallingForm"
              v-model="webRTCSignallingFormValid"
              class="justify-center d-flex align-center mt-2"
              @submit.prevent="setWebRTCSignallingURI"
            >
              <div class="flex flex-row w-full justify-start gap-x-8 align-center">
                <div
                  class="flex justify-start items-center"
                  :class="interfaceStore.isOnSmallScreen ? 'scale-80 w-[80%]' : 'scale-100 w-[76%]'"
                >
                  <v-text-field
                    v-model="webRTCSignallingURI"
                    :disabled="!mainVehicleStore.customWebRTCSignallingURI.enabled"
                    variant="filled"
                    type="input"
                    density="compact"
                    :hint="t`URI of a WebRTC Signalling Server URI`"
                    :rules="[isValidSocketConnectionURI]"
                  >
                    <template #append-inner>
                      <v-icon
                        v-tooltip.bottom="t`Reset to default`"
                        color="white"
                        :disabled="!mainVehicleStore.customWebRTCSignallingURI.enabled"
                        @click="resetWebRTCSignallingURI"
                      >
                        mdi-restore
                      </v-icon>
                    </template>
                  </v-text-field>
                </div>
                <v-btn
                  :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                  :disabled="!mainVehicleStore.customWebRTCSignallingURI.enabled || !webRTCSignallingFormValid"
                  class="bg-transparent -mt-5 -ml-6"
                  variant="text"
                  type="submit"
                >
                  {{ t`Apply` }}
                </v-btn>
              </div>
              <div>
                <div
                  class="flex flex-col align-end text-[10px]"
                  :class="interfaceStore.isOnSmallScreen ? '-mt-3' : '-mt-5'"
                >
                  <v-switch
                    v-model="mainVehicleStore.customWebRTCSignallingURI.enabled"
                    v-tooltip.bottom="t`Enable custom`"
                    class="-mt-5 bg-transparent mr-1 mb-[7px]"
                    density="compact"
                    hide-details
                  />
                  <div class="-mt-[4px]">
                    {{ mainVehicleStore.customWebRTCSignallingURI.enabled ? t`Enabled` : t`Disabled` }}
                  </div>
                </div>
              </div>
            </v-form>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Custom WebRTC configuration` }}</template>
          <template #content>
            <div class="flex justify-between mt-2 w-full">
              <v-textarea
                id="rtcConfigTextInput"
                v-model="customRtcConfiguration"
                :disabled="!mainVehicleStore.customWebRTCConfiguration.enabled"
                variant="outlined"
                :label="t`Custom WebRTC Configuration`"
                :rows="6"
                hint="e.g.: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }"
                class="w-full"
              />
              <div class="flex flex-col justify-around align-center w-[100px] -mr-6">
                <v-btn
                  :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                  :disabled="!mainVehicleStore.customWebRTCConfiguration.enabled"
                  class="bg-transparent -mb-5"
                  variant="text"
                  type="submit"
                  @click="handleCustomRtcConfiguration"
                >
                  {{ t`Apply` }}
                </v-btn>

                <div class="flex flex-col align-end text-[10px] -mt-8">
                  <v-switch
                    v-model="mainVehicleStore.customWebRTCConfiguration.enabled"
                    v-tooltip.bottom="t`Enable custom`"
                    class="-mt-5 bg-transparent"
                    rounded="lg"
                    hide-details
                  />
                  <div class="-mt-[4px]">
                    {{ mainVehicleStore.customWebRTCConfiguration.enabled ? t`Enabled` : t`Disabled` }}
                  </div>
                </div>
              </div>
            </div>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Generic WebSocket connections` }}</template>
          <template #info>
            <div class="w-full">
              <p>{{ t`Connect to external WebSocket servers to receive data and inject it into the data-lake.` }}</p>
              <ul class="list-disc list-inside mt-2">
                <li>
                  {{ t`Messages should be in the format` }} <span class="font-mono">variableName=value</span
                  >{{ t`, one per message, or a JSON object with one entry per variable, for example:` }}
                  <span class="font-mono">{{ exampleJsonWebSocketMessage }}</span
                  >{{
                    t`. JSON values keep their type, and nested objects and arrays become one variable per value, named by their path`
                  }}
                  (<span class="font-mono">external/payload/temp</span>,
                  <span class="font-mono">external/cells/0</span>).
                </li>
                <li>
                  {{ t`JSON messages whose` }} <span class="font-mono">type</span> {{ t`starts with` }}
                  <span class="font-mono">cockpit:</span>
                  {{ t`add, update or remove points of interest instead, for example:` }}
                  <span class="font-mono">{{ examplePoiWebSocketMessage }}</span
                  >{{ t`. Update with` }} <span class="font-mono">cockpit:updatePointOfInterest</span>
                  {{ t`and the fields to change, or remove with` }}
                  <span class="font-mono">{{ exampleRemovePoiWebSocketMessage }}</span
                  >{{
                    t`. Every change is synced to the vehicle, so send occasional updates rather than a stream of positions.`
                  }}
                </li>
                <li>
                  {{ t`They can also draw GeoJSON overlays on the map:` }}
                  <span class="font-mono">{{ exampleMapOverlayWebSocketMessage }}</span
                  >{{ t`. Sending the same id again replaces the overlay,` }}
                  <span class="font-mono">cockpit:appendMapOverlayFeatures</span> {{ t`adds features to it,` }}
                  <span class="font-mono">cockpit:clearMapOverlay</span> {{ t`empties it, and` }}
                  <span class="font-mono">cockpit:removeMapOverlay</span>
                  {{ t`removes it. Overlays are saved on this computer unless` }}
                  <span class="font-mono">live</span> {{ t`is true. For a GeoTIFF, send` }}
                  <span class="font-mono">cockpit:setMapGeoTiff</span>
                  {{
                    t`with its URL instead, and Cockpit downloads it once. Every sender shares the same ids, so prefix them with your software's name.`
                  }}
                </li>
                <li>
                  {{ t`For georeferenced imagery sent many times a second, they can draw meshes of textured quads:` }}
                  <span class="font-mono">cockpit:setMapMesh</span>
                  {{
                    t`defines one (id, name, capacity, and the r8 or rgba8 format and size of every quad's strip of texels), keeping its quads when sent again with the same layout and emptying it otherwise;`
                  }}
                  <span class="font-mono">cockpit:setMapMeshQuads</span> {{ t`writes quads into its slots;` }}
                  <span class="font-mono">cockpit:removeMapMeshQuads</span>,
                  <span class="font-mono">cockpit:clearMapMesh</span> {{ t`and` }}
                  <span class="font-mono">cockpit:removeMapMesh</span>
                  {{
                    t`manage it. Arrays are the base64 of their little-endian bytes. Each map's transparency range hides low-alpha texels and draws high-alpha ones opaque, so give low alphas to faint readings and high alphas to whatever should always show. The fields, how quads are drawn and how to replay a mesh are documented on the matching helpers of the Cockpit widget API. Every sender shares the same ids, so prefix them with your software's name.`
                  }}
                </li>
                <li>
                  {{ t`A mesh command with a` }} <span class="font-mono">requestId</span>
                  {{
                    t`(an integer, or a string of 1 to 256 characters) is answered on the same connection, in order, with a`
                  }}
                  <span class="font-mono">cockpit:mapMeshResult</span>{{ t`; one with any other` }}
                  <span class="font-mono">requestId</span> {{ t`is neither applied nor answered.` }}
                  <span class="font-mono">{{ exampleMapCapabilitiesWebSocketMessage }}</span> {{ t`is answered with` }}
                  <span class="font-mono">cockpit:mapCapabilities</span
                  >{{
                    t`: the version (1), whether meshes are drawn (they need WebGL2), the limits and the formats. Meshes are kept in memory only: a reloaded Cockpit has none and a dropped connection keeps them, so set them again on every connection. Removing the connection here removes its meshes. A mesh reserves its whole capacity when set, and one past the map mesh memory limit below is refused with`
                  }}
                  <span class="font-mono">code: 'budget'</span>.
                </li>
                <li>
                  {{ t`You can use data-lake variables to compose the URL, for example:` }}
                  <span class="font-mono">{{ exampleGenericWebSocketUrl }}</span>
                </li>
              </ul>
            </div>
          </template>
          <template #content>
            <ConnectionsList
              v-model="newGenericWebSocketUrl"
              :rows="genericWebSocketRows"
              :empty-message="t`No connections configured.`"
              :address-label="t`WebSocket address`"
              :address-placeholder="exampleGenericWebSocketUrl"
              :add-button-label="t`Add connection`"
              :remove-tooltip="t`Remove connection`"
              @add="addGenericWebSocket"
              @remove="removeGenericWebSocket"
            />
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Map mesh memory limit` }}</template>
          <template #info>
            <p class="w-full">
              {{
                t`The maximum memory that map meshes sent by external software may reserve, together, on this computer. A mesh reserves its whole capacity when it is created, and one that would go past this limit is refused. Drawn meshes take about as much again on the graphics card. Lowering the limit removes no mesh: it only refuses new or larger ones. The default, ${defaultMapMeshBudgetMiB} MiB, holds 16 meshes of 13.6 MiB each. This setting stays on this computer and is not synced with the vehicle.`
              }}
            </p>
          </template>
          <template #content>
            <v-form
              ref="mapMeshBudgetForm"
              v-model="mapMeshBudgetFormValid"
              class="w-full mt-2 pb-2"
              @submit.prevent="setMapMeshBudget"
            >
              <div class="flex items-start gap-2">
                <v-text-field
                  v-model.number="newMapMeshBudgetMiB"
                  variant="filled"
                  type="number"
                  density="compact"
                  theme="dark"
                  class="flex-1"
                  suffix="MiB"
                  :rules="[isValidMapMeshBudget]"
                >
                  <template #append-inner>
                    <v-btn
                      v-tooltip.bottom="t`Reset to default`"
                      icon="mdi-restore"
                      variant="text"
                      size="x-small"
                      :aria-label="t`Reset to default`"
                      @click="resetMapMeshBudget"
                    />
                  </template>
                </v-text-field>
                <v-btn
                  :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                  :disabled="!mapMeshBudgetFormValid"
                  class="bg-transparent mt-1"
                  variant="text"
                  type="submit"
                >
                  {{ t`Apply` }}
                </v-btn>
              </div>
            </v-form>
          </template>
        </ExpansiblePanel>
        <McpSettings />
        <ExpansiblePanel no-bottom-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Vehicle connection timeouts` }}</template>
          <template #info>
            <p class="w-full">
              {{
                t`Heartbeat timeout: Time without heartbeats before Cockpit considers the vehicle offline. Increase this value when using high-latency or lossy links (e.g. cellular modems) where heartbeat packets may take longer than the default 5 seconds to arrive. Unrelated to the autopilot's GCS (heartbeat) failsafe.`
              }}
            </p>
            <br />
            <p class="w-full">
              {{
                t`Watchdog timeout: Time the MAVLink websocket may stay open without receiving any message before Cockpit forcibly recycles it and reconnects. This is the recovery threshold, not the offline indicator: setting it lower than the heartbeat timeout (above) means a brief link drop can be silently recovered before Cockpit ever flips to "vehicle offline". On high-latency links where short stalls are normal, raise this value so the socket is not torn down on every minor delivery delay.`
              }}
            </p>
          </template>
          <template #content>
            <div
              class="grid w-full mt-2 pb-2 gap-12"
              :class="interfaceStore.isOnPhoneScreen ? 'grid-cols-1' : 'grid-cols-2'"
            >
              <div class="min-w-0">
                <div class="mb-1 text-sm">{{ t`Heartbeat timeout` }}</div>
                <v-form
                  ref="connectionTimeoutForm"
                  v-model="connectionTimeoutFormValid"
                  class="w-full"
                  @submit.prevent="setConnectionTimeout"
                >
                  <div class="flex items-start gap-2">
                    <v-text-field
                      v-model.number="newVehicleConnectionTimeoutSeconds"
                      variant="filled"
                      type="number"
                      density="compact"
                      theme="dark"
                      class="flex-1"
                      suffix="s"
                      :rules="[isValidConnectionTimeout]"
                    >
                      <template #append-inner>
                        <v-icon v-tooltip.bottom="t`Reset to default`" color="white" @click="resetConnectionTimeout">
                          mdi-restore
                        </v-icon>
                      </template>
                    </v-text-field>
                    <v-btn
                      :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                      :disabled="!connectionTimeoutFormValid"
                      class="bg-transparent mt-1"
                      variant="text"
                      type="submit"
                    >
                      {{ t`Apply` }}
                    </v-btn>
                  </div>
                </v-form>
              </div>
              <div class="min-w-0">
                <div class="mb-1 text-sm">{{ t`Watchdog timeout` }}</div>
                <v-form
                  ref="watchdogTimeoutForm"
                  v-model="watchdogTimeoutFormValid"
                  class="w-full"
                  @submit.prevent="setWatchdogTimeout"
                >
                  <div class="flex items-start gap-2">
                    <v-text-field
                      v-model.number="newVehicleConnectionWatchdogTimeoutSeconds"
                      variant="filled"
                      type="number"
                      density="compact"
                      theme="dark"
                      class="flex-1"
                      suffix="s"
                      :rules="[isValidWatchdogTimeout]"
                    >
                      <template #append-inner>
                        <v-icon v-tooltip.bottom="t`Reset to default`" color="white" @click="resetWatchdogTimeout">
                          mdi-restore
                        </v-icon>
                      </template>
                    </v-text-field>
                    <v-btn
                      :size="interfaceStore.isOnSmallScreen ? 'small' : 'default'"
                      :disabled="!watchdogTimeoutFormValid"
                      class="bg-transparent mt-1"
                      variant="text"
                      type="submit"
                    >
                      {{ t`Apply` }}
                    </v-btn>
                  </div>
                </v-form>
              </div>
            </div>
          </template>
        </ExpansiblePanel>
      </div>
    </template>
  </BaseConfigurationView>
  <VehicleDiscoveryDialog v-model="showDiscoveryDialog" />
  <ManageCockpitSettings v-model:openConfigDialog="showCockpitSettingsDialog" />
</template>

<script setup lang="ts">
import { useIntervalFn, useStorage } from '@vueuse/core'
import { t } from 'ttag'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { defaultGlobalAddress } from '@/assets/defaults'
import ManageCockpitSettings from '@/components/configuration/CockpitSettingsManager.vue'
import ConnectionsList from '@/components/configuration/ConnectionsList.vue'
import McpSettings from '@/components/configuration/McpSettings.vue'
import VehicleConnectionForm from '@/components/configuration/VehicleConnectionForm.vue'
import ExpansiblePanel from '@/components/ExpansiblePanel.vue'
import VehicleDiscoveryDialog from '@/components/VehicleDiscoveryDialog.vue'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { mapMeshBudgetKey } from '@/composables/map/useExternalMapMeshes'
import {
  addSecondaryVehicle,
  canPlaceSecondaryVehiclesOnMap,
  duplicatedSecondaryVehicleSystemIds,
  placeSecondaryVehiclesOnMap,
  refreshSecondaryVehicleStates,
  removeSecondaryVehicle,
  secondaryVehicleStates,
  secondaryVehicleUris,
  secondaryVehicleUsesMainVehicleSystemId,
} from '@/composables/secondaryVehicles'
import { useSnackbar } from '@/composables/snackbar'
import * as Connection from '@/libs/connection/connection'
import { ConnectionManager } from '@/libs/connection/connection-manager'
import { isSitlAvailable } from '@/libs/connection/sitl-connection'
import {
  addGenericWebSocketConnection,
  GenericWebSocketConnection,
  listenToGenericWebSocketConnections,
  removeGenericWebSocketConnection,
} from '@/libs/generic-websocket'
import {
  bytesPerMiB,
  defaultMapMeshBudgetBytes,
  mapMeshBudgetBytes,
  mapMeshBudgetFromMiB,
} from '@/libs/map/external-map-mesh-budget'
import { isElectron, isValidNetworkAddress } from '@/libs/utils'
import { replaceDataLakeInputsInString } from '@/libs/utils-data-lake'
import { reloadCockpitAndWarnUser } from '@/libs/utils-vue'
import {
  getSecondaryConnectionState,
  secondaryConnectionStatus,
  secondaryConnectionStatusLabel,
} from '@/libs/vehicle/mavlink/secondary-connections'
import * as Protocol from '@/libs/vehicle/protocol/protocol'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useMissionStore } from '@/stores/mission'

import BaseConfigurationView from './BaseConfigurationView.vue'

const mainVehicleStore = useMainVehicleStore()
const interfaceStore = useAppInterfaceStore()
const missionStore = useMissionStore()
const { openSnackbar } = useSnackbar()
const { showDialog, closeDialog } = useInteractionDialog()

const globalAddressForm = ref()
const globalAddressFormValid = ref(false)
const newGlobalAddress = ref(mainVehicleStore.globalAddress)
const showCockpitSettingsDialog = ref(false)

const cockpitFolderPath = ref('')
const defaultCockpitFolderPath = ref('')

const loadCockpitFolderPath = async (): Promise<void> => {
  if (!isElectron() || !window.electronAPI) return
  cockpitFolderPath.value = await window.electronAPI.getCockpitFolderPath()
  defaultCockpitFolderPath.value = await window.electronAPI.getDefaultCockpitFolderPath()
}

const applyFolderPath = async (path: string): Promise<void> => {
  if (!window.electronAPI) return
  await window.electronAPI.setCockpitFolderPath(path)
  cockpitFolderPath.value = path
}

const browseCockpitFolder = async (): Promise<void> => {
  if (!window.electronAPI) return
  logUserAction('Browsed for a custom Cockpit folder')
  const selected = await window.electronAPI.selectCockpitFolder()
  if (!selected) return

  const folderName = selected.split(/[/\\]/).filter(Boolean).pop()
  if (folderName === 'Cockpit') {
    await applyFolderPath(selected)
    return
  }

  const selectedName = selected.split(/[/\\]/).filter(Boolean).pop() ?? ''
  showDialog({
    title: t`Cockpit folder location`,
    message: t`The selected folder is not named "Cockpit". Would you like to use ${selected} directly, or create and use a Cockpit subfolder inside it?`,
    variant: 'info',
    persistent: true,
    maxWidth: 700,
    actions: [
      { text: t`Cancel`, size: 'small', action: () => closeDialog() },
      {
        text: t`Use ${selectedName}`,
        size: 'small',
        action: () => {
          closeDialog()
          applyFolderPath(selected)
        },
      },
      {
        text: t`Use ${selectedName}/Cockpit`,
        size: 'small',
        action: () => {
          closeDialog()
          applyFolderPath(`${selected}/Cockpit`)
        },
      },
    ],
  })
}

const resetCockpitFolderPath = async (): Promise<void> => {
  if (!window.electronAPI) return
  logUserAction('Reset Cockpit folder path to default')
  await window.electronAPI.setCockpitFolderPath(defaultCockpitFolderPath.value)
  cockpitFolderPath.value = defaultCockpitFolderPath.value
}

const setGlobalAddress = async (): Promise<void> => {
  await globalAddressForm.value.validate()

  const validation = isValidConnectionURI(newGlobalAddress.value)
  if (validation !== true) {
    alert(validation)
    return
  }

  logUserAction(`Set vehicle global address to '${newGlobalAddress.value}'`)
  mainVehicleStore.globalAddress = newGlobalAddress.value

  // Temporary solution to actually set the address and connect the vehicle, since this is non-reactive today.
  // TODO: Modify the store variables to be reactive.
  reloadCockpitAndWarnUser()
}

const resetGlobalAddress = async (): Promise<void> => {
  newGlobalAddress.value = defaultGlobalAddress

  await setGlobalAddress()
}

const handleCustomRtcConfiguration = (): void => {
  logUserAction(
    `${mainVehicleStore.customWebRTCConfiguration.enabled ? 'Enabled' : 'Disabled'} custom WebRTC configuration`
  )
  if (mainVehicleStore.customWebRTCConfiguration.enabled) {
    updateWebRtcConfiguration()
  }
}

/** Main vehicle connection */

const vehicleConnected = ref<boolean | undefined>(mainVehicleStore.isVehicleOnline)
watch(
  () => mainVehicleStore.isVehicleOnline,
  () => (vehicleConnected.value = mainVehicleStore.isVehicleOnline)
)

// A link that takes over without a gap never changes isVehicleOnline, so a heartbeat after the switch is what
// shows it works.
let mainConnectionSwitchedAt = 0
watch(
  () => mainVehicleStore.lastHeartbeat,
  (heartbeat) => {
    if (vehicleConnected.value !== undefined || !heartbeat) return
    if (heartbeat.getTime() > mainConnectionSwitchedAt) vehicleConnected.value = true
  }
)

const mavlink2RestWebsocketURI = ref(mainVehicleStore.MAVLink2RestWebsocketURI)
const usingDefaultMainConnection = computed(() => {
  const defaultUri = new Connection.URI(mainVehicleStore.defaultMAVLink2RestWebsocketURI).toString()
  const usesDefaultUri = mainVehicleStore.MAVLink2RestWebsocketURI.toString() === defaultUri
  return !mainVehicleStore.customMAVLink2RestWebsocketURI.enabled && usesDefaultUri
})

const addNewVehicleConnection = async (conn: Connection.URI): Promise<void> => {
  mavlink2RestWebsocketURI.value = conn
  vehicleConnected.value = undefined
  setTimeout(() => (vehicleConnected.value ??= false), 5000)
  try {
    ConnectionManager.addConnection(new Connection.URI(conn), Protocol.Type.MAVLink, {
      websocket: { getWatchdogTimeoutMs: () => mainVehicleStore.vehicleConnectionWatchdogTimeoutMs },
    }).catch((error: Error) => openSnackbar({ message: error.message, variant: 'error', persistent: true }))
    mainConnectionSwitchedAt = Date.now()
  } catch (error) {
    console.error(error)
    alert(t`Could not update main connection. ${error}.`)
    return
  }
  console.debug(`New connection successfully configured to ${conn.toString()}.`)
}

watch(
  () => mainVehicleStore.MAVLink2RestWebsocketURI,
  (val: Connection.URI) => {
    if (val.toString() === mavlink2RestWebsocketURI.value.toString()) {
      return
    }

    addNewVehicleConnection(val)
  }
)

// A connection given in the page address (e.g. the demo link) wins over this setting
const removeConnectionFromAddress = (): void => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('MAVLink2RestWebsocketURI')) return
  url.searchParams.delete('MAVLink2RestWebsocketURI')
  window.history.replaceState(window.history.state, '', url)
}

const setMainVehicleConnectionURI = async (newUri: string | null): Promise<void> => {
  if (newUri === null) return resetMainVehicleConnectionURI()

  const uri = new Connection.URI(newUri)
  mavlink2RestWebsocketURI.value = uri
  if (uri.type() === Connection.Type.Sitl && !window.crossOriginIsolated) {
    logUserAction('Opened the simulator reload confirmation')
    showDialog({
      title: t`Start the simulator`,
      message: t`Cockpit will reload to start the ArduSub simulator.`,
      variant: 'info',
      actions: [
        {
          text: t`Cancel`,
          size: 'small',
          action: () => {
            logUserAction('Cancelled starting the simulator')
            closeDialog()
          },
        },
        {
          text: t`Reload`,
          size: 'small',
          action: () => {
            closeDialog()
            applyMainVehicleConnectionURI()
          },
        },
      ],
    })
    return
  }
  applyMainVehicleConnectionURI()
}

const applyMainVehicleConnectionURI = (): void => {
  removeConnectionFromAddress()
  logUserAction(`Set custom main vehicle connection URI to '${mavlink2RestWebsocketURI.value.toString()}'`)
  mainVehicleStore.customMAVLink2RestWebsocketURI = {
    data: mavlink2RestWebsocketURI.value.toString(),
    enabled: true,
  }

  addNewVehicleConnection(mavlink2RestWebsocketURI.value)
}

const resetMainVehicleConnectionURI = async (): Promise<void> => {
  logUserAction('Reset main vehicle connection URI to default')
  removeConnectionFromAddress()
  mainVehicleStore.customMAVLink2RestWebsocketURI = {
    enabled: false,
    data: mainVehicleStore.defaultMAVLink2RestWebsocketURI.toString(),
  }
}

const webRTCSignallingForm = ref()
const webRTCSignallingFormValid = ref(false)
// Starts as the store's URI, then holds whatever string the user types into the field
const webRTCSignallingURI = ref<Connection.URI | string | undefined>(mainVehicleStore.webRTCSignallingURI)

const addWebRTCConnection = async (conn: Connection.URI | string): Promise<void> => {
  webRTCSignallingURI.value = conn

  // This works as a reset for the custom URI, and its not needed in MAVLink2RestWebsocketURI since on Add from
  // ConnectionManager it will be set.
  if (!mainVehicleStore.customWebRTCSignallingURI.enabled) {
    mainVehicleStore.customWebRTCSignallingURI.data = conn.toString()
  }

  // Temporary solution to actually set WebRTC URI, since right now we cannot just make reactive because streams will
  // be kept open.
  // TODO: handle video stream re connection
  reloadCockpitAndWarnUser()
}

watch(
  () => mainVehicleStore.webRTCSignallingURI,
  (val) => {
    if (val === undefined || val.toString() === webRTCSignallingURI.value?.toString()) {
      return
    }

    addWebRTCConnection(val)
  }
)

const setWebRTCSignallingURI = async (): Promise<void> => {
  const res = await webRTCSignallingForm.value.validate()

  const uri = webRTCSignallingURI.value
  if (!res.valid || uri === undefined) {
    return
  }

  logUserAction(`Set custom WebRTC signalling URI to '${uri.toString()}'`)
  mainVehicleStore.customWebRTCSignallingURI = {
    data: uri.toString(),
    enabled: true,
  }

  addWebRTCConnection(uri)
}

const resetWebRTCSignallingURI = (): void => {
  logUserAction('Reset WebRTC signalling URI to default')
  mainVehicleStore.customWebRTCSignallingURI = {
    enabled: false,
    data: mainVehicleStore.defaultWebRTCSignallingURI.toString(),
  }
}

/** Vehicle connection timeout */

const defaultVehicleConnectionTimeoutSeconds = 5
const minVehicleConnectionTimeoutSeconds = 1

const connectionTimeoutForm = ref()
const connectionTimeoutFormValid = ref(true)
const vehicleConnectionTimeoutSeconds = computed(
  () => Math.round(mainVehicleStore.vehicleConnectionTimeoutMs / 100) / 10
)
const newVehicleConnectionTimeoutSeconds = ref<number>(vehicleConnectionTimeoutSeconds.value)

watch(vehicleConnectionTimeoutSeconds, (value) => (newVehicleConnectionTimeoutSeconds.value = value))

const isValidConnectionTimeout = (value: number | string): boolean | string => {
  const numericValue = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(numericValue)) return t`Timeout must be a valid number.`
  if (numericValue < minVehicleConnectionTimeoutSeconds) {
    return t`Minimum timeout is ${minVehicleConnectionTimeoutSeconds} s.`
  }
  return true
}

const setConnectionTimeout = async (): Promise<void> => {
  const validation = await connectionTimeoutForm.value.validate()
  if (!validation.valid) return

  logUserAction(`Set vehicle connection timeout to ${newVehicleConnectionTimeoutSeconds.value}s`)
  mainVehicleStore.vehicleConnectionTimeoutMs = Math.round(newVehicleConnectionTimeoutSeconds.value * 1000)
}

const resetConnectionTimeout = (): void => {
  logUserAction('Reset vehicle connection timeout to default')
  newVehicleConnectionTimeoutSeconds.value = defaultVehicleConnectionTimeoutSeconds
  mainVehicleStore.vehicleConnectionTimeoutMs = defaultVehicleConnectionTimeoutSeconds * 1000
}

/** Reconnection watchdog timeout */

const defaultVehicleConnectionWatchdogTimeoutSeconds = 4
const minVehicleConnectionWatchdogTimeoutSeconds = 1

const watchdogTimeoutForm = ref()
const watchdogTimeoutFormValid = ref(true)
const vehicleConnectionWatchdogTimeoutSeconds = computed(
  () => Math.round(mainVehicleStore.vehicleConnectionWatchdogTimeoutMs / 100) / 10
)
const newVehicleConnectionWatchdogTimeoutSeconds = ref<number>(vehicleConnectionWatchdogTimeoutSeconds.value)

watch(vehicleConnectionWatchdogTimeoutSeconds, (value) => (newVehicleConnectionWatchdogTimeoutSeconds.value = value))

const isValidWatchdogTimeout = (value: number | string): boolean | string => {
  const numericValue = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(numericValue)) return t`Must be a valid number.`
  if (numericValue < minVehicleConnectionWatchdogTimeoutSeconds) {
    return t`Minimum timeout is ${minVehicleConnectionWatchdogTimeoutSeconds} s.`
  }
  return true
}

const setWatchdogTimeout = async (): Promise<void> => {
  const validation = await watchdogTimeoutForm.value.validate()
  if (!validation.valid) return

  logUserAction(`Set reconnection watchdog timeout to ${newVehicleConnectionWatchdogTimeoutSeconds.value}s`)
  mainVehicleStore.vehicleConnectionWatchdogTimeoutMs = Math.round(
    newVehicleConnectionWatchdogTimeoutSeconds.value * 1000
  )
}

const resetWatchdogTimeout = (): void => {
  logUserAction('Reset reconnection watchdog timeout to default')
  newVehicleConnectionWatchdogTimeoutSeconds.value = defaultVehicleConnectionWatchdogTimeoutSeconds
  mainVehicleStore.vehicleConnectionWatchdogTimeoutMs = defaultVehicleConnectionWatchdogTimeoutSeconds * 1000
}

/** Map mesh memory limit */

const defaultMapMeshBudgetMiB = defaultMapMeshBudgetBytes / bytesPerMiB
const storedMapMeshBudget = useStorage<string | null>(mapMeshBudgetKey, null)
const mapMeshBudgetMiB = computed(() => mapMeshBudgetBytes(storedMapMeshBudget.value) / bytesPerMiB)

const mapMeshBudgetForm = ref()
const mapMeshBudgetFormValid = ref(true)
const newMapMeshBudgetMiB = ref<number>(mapMeshBudgetMiB.value)

watch(mapMeshBudgetMiB, (value) => (newMapMeshBudgetMiB.value = value))

const isValidMapMeshBudget = (value: number | string): boolean | string => {
  const bytes = mapMeshBudgetFromMiB(value)
  return typeof bytes === 'number' || bytes
}

const setMapMeshBudget = async (): Promise<void> => {
  const validation = await mapMeshBudgetForm.value.validate()
  const bytes = mapMeshBudgetFromMiB(newMapMeshBudgetMiB.value)
  if (!validation.valid || typeof bytes === 'string') return

  logUserAction(`Set the map mesh memory limit to ${bytes} bytes`)
  // The default is stored as no override, so the setting follows a later default.
  storedMapMeshBudget.value = bytes === defaultMapMeshBudgetBytes ? null : String(bytes)
  const message = t`Map mesh memory limit set to ${bytes / bytesPerMiB} MiB. Existing meshes are kept.`
  openSnackbar({ message, variant: 'success' })
}

const resetMapMeshBudget = (): void => {
  logUserAction('Reset the map mesh memory limit to default')
  storedMapMeshBudget.value = null
  newMapMeshBudgetMiB.value = defaultMapMeshBudgetMiB
}

const isValidHostAddress = (value: string): boolean | string => {
  return isValidNetworkAddress(value) ?? t`Invalid host address. Should be an IP address or a hostname`
}

const isValidConnectionURI = (value: string): boolean | string => {
  const forbiddenStartStrings = ['http://', 'https://', 'ws://', 'wss://']
  if (forbiddenStartStrings.some((protocol) => value.startsWith(protocol))) {
    return t`Address should not include protocol (e.g.: "http://", "wss://").`
  }

  try {
    new Connection.URI(`ws://${value}:6040/`)
  } catch (error) {
    return t`Invalid connection URI. ${error}.`
  }
  return true
}

const isValidSocketConnectionURI = (value: string): boolean | string => {
  try {
    const conn = new Connection.URI(value)
    if (!isElectron() && conn.type() !== Connection.Type.WebSocket && conn.type() !== Connection.Type.Serial) {
      throw new Error(t`URI should be of type WebSocket or Serial`)
    }
    if (
      isElectron() &&
      conn.type() !== Connection.Type.WebSocket &&
      conn.type() !== Connection.Type.Serial &&
      conn.type() !== Connection.Type.UdpIn &&
      conn.type() !== Connection.Type.UdpOut &&
      conn.type() !== Connection.Type.UdpBroadcast &&
      conn.type() !== Connection.Type.TcpIn &&
      conn.type() !== Connection.Type.TcpOut
    ) {
      throw new Error(t`URI should be of type WebSocket, Serial, Udp or Tcp.`)
    }
  } catch (error) {
    return t`Invalid connection URI. ${error}.`
  }
  return true
}

const sitlAvailable = isSitlAvailable()

const isValidMainConnectionURI = (value: string): boolean | string => {
  try {
    if (sitlAvailable && new Connection.URI(value).type() === Connection.Type.Sitl) return true
  } catch (error) {
    return t`Invalid connection URI. ${error}.`
  }
  return isValidSocketConnectionURI(value)
}

const customRtcConfiguration = ref<string>(JSON.stringify(mainVehicleStore.customWebRTCConfiguration.data, null, 4))
const updateWebRtcConfiguration = (): void => {
  try {
    logUserAction('Updated custom WebRTC configuration')
    const newConfig = JSON.parse(customRtcConfiguration.value)
    mainVehicleStore.customWebRTCConfiguration.data = newConfig
    reloadCockpitAndWarnUser()
  } catch (error) {
    alert(t`Could not update WebRTC configuration. ${error}.`)
  }
}

const tryToPrettifyRtcConfig = (): void => {
  try {
    const ugly = customRtcConfiguration.value
    const obj = JSON.parse(ugly)
    const pretty = JSON.stringify(obj, null, 4)
    if (ugly !== pretty) {
      customRtcConfiguration.value = pretty
    }
  } catch (error) {
    // Do nothing if the JSON is invalid
  }
}

const openTutorial = (): void => {
  logUserAction('Opened Tutorial')
  interfaceStore.isMainMenuVisible = false
  interfaceStore.isTutorialVisible = true
}

const openDataPrivacyModal = (): void => {
  logUserAction('Opened Data Privacy dialog')
  interfaceStore.isDataPrivacyModalVisible = true
}

const manageUsers = (): void => {
  logUserAction('Opened user management')
  missionStore.changeUsername()
}

const openCockpitSettingsDialog = (): void => {
  logUserAction('Opened Cockpit settings management dialog')
  showCockpitSettingsDialog.value = true
}

const openVehicleDiscoveryDialog = (): void => {
  logUserAction('Opened Vehicle Discovery dialog')
  showDiscoveryDialog.value = true
}

const togglePirateMode = (): void => {
  logUserAction(`${!interfaceStore.pirateMode ? 'Enabled' : 'Disabled'} pirate mode`)
  interfaceStore.pirateMode = !interfaceStore.pirateMode
}

const openExternalFeaturesModal = (): void => {
  logUserAction('Opened External Features dialog')
  interfaceStore.isMainMenuVisible = false
  interfaceStore.isExternalFeaturesModalVisible = true
}

watch(customRtcConfiguration, () => tryToPrettifyRtcConfig())

const showDiscoveryDialog = ref(false)

// Other vehicles, connected for telemetry only
const exampleSecondaryVehicleUri = 'ws://192.168.2.4/mavlink2rest/ws/mavlink'
const exampleSecondaryVehicleCoordinate = '{{ /mavlink/3/1/GLOBAL_POSITION_INT/lat }} / 1e7'
const newSecondaryVehicleUri = ref('')

const secondaryVehicleSystemIds = (uri: string): number[] => secondaryVehicleStates.value[uri]?.systemIds ?? []

const canPlaceOnMap = (uri: string): boolean => canPlaceSecondaryVehiclesOnMap(secondaryVehicleSystemIds(uri))

const placeOnMapTooltip = (uri: string): string => {
  const isPlural = secondaryVehicleSystemIds(uri).length > 1
  if (canPlaceOnMap(uri)) return isPlural ? t`Place these vehicles on the map` : t`Place this vehicle on the map`
  return isPlural
    ? t`Waiting for these vehicles to report their positions`
    : t`Waiting for this vehicle to report its position`
}

const secondaryVehicleRows = computed(() =>
  secondaryVehicleUris.value.map((uri) => {
    const state = secondaryVehicleStates.value[uri] ?? getSecondaryConnectionState(uri)
    const watchdogTimeoutMs = mainVehicleStore.vehicleConnectionWatchdogTimeoutMs
    const systemIds = state.systemIds.join(', ')
    return {
      key: uri,
      address: uri,
      status: secondaryConnectionStatus(state, watchdogTimeoutMs),
      statusLabel: secondaryConnectionStatusLabel(state, watchdogTimeoutMs),
      details: systemIds === '' ? undefined : t`System ID ${systemIds}`,
    }
  })
)

// The connections keep no reactive state of their own, so their status is polled while this view is open
// instead of being pushed on every incoming message.
useIntervalFn(refreshSecondaryVehicleStates, 1000, { immediateCallback: true })

const addNewSecondaryVehicle = (): void => {
  if (addSecondaryVehicle(newSecondaryVehicleUri.value)) {
    newSecondaryVehicleUri.value = ''
  }
}

// Generic WebSocket connections
const exampleGenericWebSocketUrl = 'ws://{{ vehicle-address }}:1234'
const examplePoiWebSocketMessage = JSON.stringify({
  type: 'cockpit:addPointOfInterest',
  poi: { id: 'target-1', name: 'Target 1', latitude: -27.5935, longitude: -48.5585 },
})
const exampleRemovePoiWebSocketMessage = JSON.stringify({ type: 'cockpit:removePointOfInterest', id: 'target-1' })
const exampleMapOverlayWebSocketMessage = JSON.stringify({
  type: 'cockpit:setMapOverlay',
  overlay: {
    id: 'my-extension-route',
    name: 'Route',
    live: true,
    geojson: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { stroke: '#FFFF00' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [-48.5585, -27.5935],
              [-48.5575, -27.5925],
            ],
          },
        },
      ],
    },
  },
})
const exampleMapCapabilitiesWebSocketMessage = JSON.stringify({ type: 'cockpit:getMapCapabilities', requestId: '1' })
const exampleJsonWebSocketMessage = JSON.stringify({
  WaterTemp: 23.5,
  Payload: { Temp: 21.2, Locked: true },
  Cells: [3.9, 4],
})
const genericWebSocketConnections = ref<Record<string, GenericWebSocketConnection>>({})
const newGenericWebSocketUrl = ref(exampleGenericWebSocketUrl)
let unsubscribeGenericWebSocket: (() => void) | null = null

const genericWebSocketRows = computed(() =>
  Object.entries(genericWebSocketConnections.value).map(([url, connection]) => ({
    key: url,
    address: replaceDataLakeInputsInString(url),
    title: url,
    status: connection.status,
    statusLabel: connection.status,
  }))
)

onMounted(() => {
  loadCockpitFolderPath()
  tryToPrettifyRtcConfig()
  unsubscribeGenericWebSocket = listenToGenericWebSocketConnections((connections) => {
    genericWebSocketConnections.value = connections
  })
})

onUnmounted(() => {
  if (unsubscribeGenericWebSocket) {
    unsubscribeGenericWebSocket()
  }
})

const addGenericWebSocket = (): void => {
  const url = newGenericWebSocketUrl.value.trim()
  if (!url) return

  logUserAction(`Added generic WebSocket connection '${url}'`)
  addGenericWebSocketConnection(url)
  newGenericWebSocketUrl.value = ''
}

const removeGenericWebSocket = (url: string): void => {
  logUserAction(`Removed generic WebSocket connection '${url}'`)
  removeGenericWebSocketConnection(url)
}

const openCockpitFolder = (): void => {
  logUserAction('Opened Cockpit folder')
  if (isElectron() && window.electronAPI) {
    window.electronAPI?.openCockpitFolder()
  } else {
    openSnackbar({
      message: t`This feature is only available in Cockpit standalone.`,
      duration: 3000,
      variant: 'error',
      closeButton: true,
    })
  }
}
</script>
<style scoped>
.uri-input {
  width: 100% !important;
}
</style>
