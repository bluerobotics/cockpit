<template>
  <BaseConfigurationView>
    <template #help-icon> </template>
    <template #title>{{ t`Video configuration` }}</template>
    <template #content>
      <div class="flex-col h-full ml-[1vw] w-[950px] max-h-[85vh] overflow-y-auto pr-3">
        <ExpansiblePanel no-top-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Streams mapping` }}</template>
          <template #info>
            {{
              t`Here you can map your external video streams to internal names and manage ignored streams. Active streams allow you to easily switch between different video sources in Cockpit. The widgets will be connected to the internal names, and the external video stream will be mapped to the internal name. Ignored streams (shown with "--" as internal name) can be restored by clicking the restore button.`
            }}
          </template>
          <template #content>
            <div class="flex justify-center flex-col w-full ml-2 mt-2">
              <v-data-table
                :items="streamsToShow"
                items-per-page="10"
                class="elevation-1 bg-transparent rounded-lg mb-2"
                theme="dark"
                :style="interfaceStore.globalGlassMenuStyles"
              >
                <template #headers>
                  <tr>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Internal name` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`External name` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Type` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Video source` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Resolution` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Status` }}</p>
                    </th>
                    <th class="text-center">
                      <p class="text-[16px] font-bold">{{ t`Actions` }}</p>
                    </th>
                  </tr>
                </template>
                <template #item="{ item }">
                  <tr>
                    <td>
                      <div class="flex items-center justify-center">
                        <ScrollingText :text="item.name" max-width="120px" class="text-sm text-gray-300" />
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <ScrollingText :text="item.externalId" max-width="120px" class="text-sm text-gray-300" />
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <v-chip
                          size="small"
                          :color="protocolChip(item.externalId, item.protocol).color"
                          variant="flat"
                          label
                          class="text-white text-xs font-medium"
                        >
                          {{ protocolChip(item.externalId, item.protocol).label }}
                        </v-chip>
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <ScrollingText
                          :text="getStreamDisplayInfo(item.externalId).source"
                          max-width="120px"
                          class="text-sm text-gray-300"
                        />
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <div class="text-center">
                          <p class="text-sm text-gray-300 leading-tight">
                            {{ getStreamDisplayInfo(item.externalId).resolution }}
                          </p>
                          <p
                            v-if="getStreamDisplayInfo(item.externalId).fps"
                            class="text-xs text-gray-400 leading-tight"
                          >
                            @ {{ getStreamDisplayInfo(item.externalId).fps }}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <div class="flex items-center justify-center border-[1px] border-[#ffffff44] rounded-md">
                          <div
                            class="flex items-center rounded-md p-1 text-[#ffffffa5]"
                            :style="{ backgroundColor: getStreamStatus(item).color }"
                          >
                            <v-icon size="small">
                              {{ getStreamStatus(item).icon }}
                            </v-icon>
                            <span class="text-xs ml-1">
                              {{ streamStatusLabels[getStreamStatus(item).status] }}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="flex items-center justify-center">
                        <v-btn v-if="!item.isIgnored" icon variant="text" size="small" @click="openEditDialog(item)">
                          <v-icon>mdi-pencil</v-icon>
                        </v-btn>
                        <v-btn
                          v-if="item.isIgnored"
                          icon
                          variant="text"
                          size="small"
                          class="text-gray-400"
                          @click="restoreIgnoredStream(item.externalId)"
                        >
                          <v-icon>mdi-eye-refresh</v-icon>
                        </v-btn>
                        <v-btn v-else icon variant="text" size="small" @click="deleteStream(item)">
                          <v-icon>mdi-eye-remove</v-icon>
                        </v-btn>
                      </div>
                    </td>
                  </tr>
                </template>
                <template #no-data>
                  <div class="text-gray-400 py-4 w-[200px] text-end">{{ t`No available streams found.` }}</div>
                </template>
                <template #bottom></template>
              </v-data-table>
              <div class="flex items-center justify-between w-[95%]">
                <div class="flex items-center justify-start">
                  <v-checkbox
                    v-model="showIgnoredStreams"
                    :label="t`Show ignored streams`"
                    hide-details
                    class="text-sm"
                  />
                  <span v-if="ignoredStreamExternalIds.length > 0" class="text-gray-400 text-sm ml-2">
                    {{ t`(${ignoredStreamExternalIds.length} ignored)` }}
                  </span>
                </div>
                <div class="flex items-center justify-end">
                  <v-checkbox
                    v-model="videoStore.broadcastCameraActionsOverMavlink"
                    :label="t`Broadcast camera actions over MAVLink`"
                    class="text-sm mx-2"
                    hide-details
                    @update:model-value="handleBroadcastCameraActionsUpdate"
                  />
                  <v-tooltip
                    :text="
                      t`Send MAVLink camera commands when recording or taking a snapshot, so systems like BlueOS can mirror the action (e.g. start in-vehicle recording)`
                    "
                  >
                    <template #activator="{ props }">
                      <v-icon v-bind="props" size="small" color="white" class="ml-2">mdi-information-outline</v-icon>
                    </template>
                  </v-tooltip>
                </div>
              </div>
              <div v-if="show4kCamBrowserNote" class="text-gray-400 text-sm mt-2 mr-2 w-[95%]">
                {{
                  t`The video from your 4K camera may stutter in this browser version of Cockpit. The desktop version plays this camera through its own connection, which is smoother — install it if the stuttering bothers you.`
                }}
                <span v-if="videoStore.hasDisregarded4kCamIgnore">
                  {{
                    t`If you had hidden this camera before, it is showing again: hide it once more and it will stay hidden.`
                  }}
                </span>
              </div>
              <div v-if="isElectron()" class="mt-4 mr-2 mb-2 w-[95%]">
                <div class="text-sm text-gray-300 mb-2">{{ t`Add direct RTSP stream (standalone)` }}</div>
                <div class="flex items-end gap-2 w-full">
                  <v-text-field
                    v-model="rtspUrlInput"
                    :label="t`RTSP URL`"
                    density="compact"
                    variant="outlined"
                    class="flex-1 min-w-0"
                    hide-details
                    @keyup.enter="addRtspStream"
                    @input="rtspInputError = ''"
                  />
                  <v-btn variant="text" class="shrink-0 mb-[3px]" @click="addRtspStream">{{ t`Add` }}</v-btn>
                </div>
                <div v-if="rtspInputError" class="text-red-300 text-sm mt-2">
                  {{ rtspInputError }}
                </div>
              </div>
              <div v-if="isElectron()" class="mt-4 mr-2 mb-2 w-[95%]">
                <div class="text-sm text-gray-300 mb-2">{{ t`Add UDP video stream (Standalone)` }}</div>
                <div class="flex items-end gap-2 w-full">
                  <v-text-field
                    v-model="rtpPortInput"
                    :label="t`Port`"
                    type="number"
                    density="compact"
                    variant="outlined"
                    class="flex-1 min-w-0"
                    hide-details
                    @keyup.enter="addRtpStream"
                    @input="rtpInputError = ''"
                  />
                  <v-select
                    v-model="rtpCodecInput"
                    :items="rtpCodecOptions"
                    :label="t`Codec`"
                    density="compact"
                    variant="outlined"
                    theme="dark"
                    class="w-[150px] shrink-0"
                    hide-details
                  />
                  <v-btn variant="text" class="shrink-0 mb-[3px]" @click="addRtpStream">{{ t`Add` }}</v-btn>
                </div>
                <div v-if="rtpInputError" class="text-red-300 text-sm mt-2">
                  {{ rtpInputError }}
                </div>
                <div class="text-xs text-gray-400 mt-2">
                  {{
                    t`Receives video sent straight to this computer over the network, the way ArduPilot and PX4 companion computers send it.`
                  }}
                  {{
                    t`Pick the port it is sent to and the codec the sender is using, as this kind of stream does not announce it.`
                  }}
                </div>
              </div>
            </div>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel no-top-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Allowed WebRTC remote IP Addresses` }}</template>
          <template #info>
            {{
              t`Select the IP addresses to allow connecting to for WebRTC video streaming. For best performance it is recommended to only use the most reliable interfaces - e.g. avoid wireless interfaces if there is a tethered/wired interface available. If no value is specified, all available routes are allowed. This list is kept on this computer for each vehicle, and not synced with the vehicle.`
            }}
          </template>
          <template #content>
            <div class="flex justify-center flex-col w-[90%] ml-2">
              <v-combobox
                :model-value="allowedIceIps"
                multiple
                :items="availableIceIps"
                :label="t`Allowed WebRTC remote IP Addresses`"
                class="uri-input"
                variant="outlined"
                chips
                theme="dark"
                density="compact"
                clearable
                hide-details
                @update:model-value="handleAllowedIpsUpdate"
              />
              <v-checkbox
                v-model="videoStore.enableAutoIceIpFetch"
                :label="t`Enable auto-retrieval of allowed IP addresses`"
                hide-details
                class="mb-2"
              />
            </div>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Allowed WebRTC protocols:` }}</template>
          <template #info>
            <li>
              {{
                t`Video stream quality may be enhanced by enforcing a protocol that is well-suited to the available network infrastructure.`
              }}
            </li>
            <li>
              {{
                t`UDP can be lower latency but may drop frames, while TCP enforces frame ordering at the cost of some increased latency and jitter.`
              }}
            </li>
          </template>
          <template #content>
            <div class="flex items-center justify-start">
              <v-checkbox
                v-for="protocol in availableICEProtocols"
                :key="protocol"
                v-model="allowedIceProtocols"
                :label="protocol.toUpperCase()"
                :value="protocol"
                :disabled="
                  allowedIceProtocols.length === 1 && allowedIceProtocols[0].toLowerCase() === protocol.toLowerCase()
                "
                class="text-sm mx-2"
              />
            </div>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`RTP Jitter Buffer (Target) duration:` }}</template>
          <template #info>
            <li>
              {{
                t`Increasing the buffer duration causes additional video latency, but can help to compensate for network jitter and provide more consistent frame timing in the display.`
              }}
            </li>
            <li>
              {{
                t`Cockpit's default is zero milliseconds, but you can set a custom value, or leave the field empty to use your browser's default.`
              }}
            </li>
          </template>
          <template #content>
            <div class="flex items-center justify-start w-[50%] ml-2">
              <v-text-field
                v-model.number="jitterBufferTarget"
                variant="filled"
                :placeholder="t`auto`"
                type="number"
                class="uri-input mt-4"
                theme="dark"
                density="compact"
                max="4000"
                min="0"
                :rules="jitterBufferTargetRules"
                @input="handleJitterBufferTargetInput"
              />
              <a class="ml-3">ms</a>
            </div>
          </template>
        </ExpansiblePanel>
        <ExpansiblePanel no-bottom-divider :is-expanded="!interfaceStore.isOnPhoneScreen">
          <template #title>{{ t`Video library options:` }}</template>
          <template #info>
            <li>
              {{
                t`Configure live video processing to process videos in real-time during recording for instant availability when recording stops. This is only available in Cockpit standalone.`
              }}
            </li>
            <li>
              {{
                t`Choose whether to save backup raw chunks alongside the final video file. This provides safety for video reconstruction if something goes wrong, but uses approximately double the storage space.`
              }}
            </li>
            <li>
              {{
                t`Select whether video and subtitle files should be bundled together in a ZIP archive, or downloaded individually. Zipping allows a single download of a group of files, but requires waiting for the files to get zipped together. Depending on file sizes, the zipping process may complete within seconds or could take minutes.`
              }}
            </li>
          </template>
          <template #content>
            <div class="flex items-start justify-between w-[96%] ml-2 mb-2">
              <div class="flex flex-col">
                <div class="flex items-center justify-start">
                  <v-checkbox
                    v-model="videoStore.enableLiveProcessing"
                    :label="t`Live video processing (standalone)`"
                    class="text-sm mx-2"
                    hide-details
                    :disabled="!isElectron()"
                  />
                  <v-tooltip
                    :text="
                      isElectron()
                        ? t`Process videos in real-time during recording for instant availability when recording stops`
                        : t`Live video processing is only available in Cockpit standalone`
                    "
                  >
                    <template #activator="{ props }">
                      <v-icon v-bind="props" class="ml-2 text-slate-400">mdi-information-outline</v-icon>
                    </template>
                  </v-tooltip>
                </div>

                <div class="flex items-center justify-start">
                  <v-checkbox
                    v-model="videoStore.keepRawVideoChunksAsBackup"
                    :label="t`Save backup raw chunks`"
                    class="text-sm mx-2"
                    :disabled="!isElectron()"
                    hide-details
                  />
                  <v-tooltip max-width="400px">
                    <template #activator="{ props }">
                      <v-icon v-bind="props" class="ml-2 text-slate-400">mdi-information-outline</v-icon>
                    </template>
                    <div class="text-sm">
                      <p class="mb-2">
                        {{ t`Save the raw video chunks alongside the final video file for backup purposes.` }}
                      </p>
                      <p class="mb-2">
                        <strong>{{ t`Enabled:` }}</strong>
                        {{
                          t`Raw chunks are preserved after recording. Videos use ~2x storage space but provide safety for reconstruction if the final video is corrupted.`
                        }}
                      </p>
                      <p>
                        <strong>{{ t`Disabled:` }}</strong>
                        {{
                          t`Raw chunks are automatically deleted after successful processing, using minimal storage space.`
                        }}
                      </p>
                      <p class="mt-2 text-gray-300">
                        {{
                          t`You can always manually clean up backup chunks later using the "Temporary" tab in the Video Library.`
                        }}
                      </p>
                      <p class="mt-2 text-gray-300">{{ t`In Cockpit Lite the chunks are always saved by default.` }}</p>
                    </div>
                  </v-tooltip>
                </div>

                <div class="flex items-center justify-start">
                  <v-checkbox
                    v-model="snapshotStore.zipMultipleFiles"
                    :label="t`Zip multiple files`"
                    class="text-sm mx-2"
                    hide-details
                  />
                </div>
              </div>

              <v-btn variant="flat" class="bg-[#FFFFFF22] px-3 elevation-1" @click="openVideoLibrary">
                <template #append>
                  <v-divider vertical></v-divider>
                  <v-badge color="info" dot class="cursor-pointer" @click="openVideoLibrary">
                    <v-icon class="w-6 h-6 ml-1 text-slate-100" @click="openVideoLibrary">
                      mdi-video-box
                    </v-icon></v-badge
                  >
                </template>
                {{ t`Video Library` }}
              </v-btn>
            </div>
            <!-- Browser Environment Notice -->
            <div v-if="!isElectron()" class="bg-amber-900/30 border border-amber-500/30 rounded-lg p-4 mx-2 mb-4">
              <div class="flex items-start gap-3">
                <v-icon color="amber" class="mt-1">mdi-information</v-icon>
                <div>
                  <h4 class="text-amber-200 font-medium mb-2">Cockpit Lite</h4>
                  <p class="text-amber-100 text-sm">
                    {{
                      t`Video processing is not available in Cockpit Lite. Your recordings will be saved as raw chunks that can be downloaded and processed using Cockpit standalone.`
                    }}
                  </p>
                </div>
              </div>
            </div>
          </template>
        </ExpansiblePanel>
      </div>
    </template>
  </BaseConfigurationView>

  <!-- Edit Stream Name Dialog -->
  <InteractionDialog
    v-model:show-dialog="showEditDialog"
    :title="t`Edit stream`"
    variant="text-only"
    :persistent="true"
    :actions="[
      { text: t`Cancel`, size: 'small', action: onCancelStreamRename },
      { text: t`Save`, size: 'small', disabled: !newStreamName.trim(), action: saveStreamNameFromDialog },
    ]"
  >
    <template #content>
      <div class="flex flex-col gap-6 px-4 mb-6">
        <div class="text-sm text-gray-400">
          <span>{{ t`External stream name:` }} </span>
          <span class="text-gray-200">{{ editingStream?.externalId }}</span>
        </div>
        <v-text-field
          v-model="newStreamName"
          :label="t`Internal stream name`"
          variant="outlined"
          density="compact"
          hide-details
          autofocus
          @keyup.enter="saveStreamNameFromDialog"
          @input="editDialogError = ''"
        />
        <div v-if="editDialogError" class="text-red-400 text-sm bg-red-900/20 border border-red-400/30 rounded-md p-3">
          <div class="flex items-center gap-2">
            <v-icon size="small" color="red-400">mdi-alert-circle</v-icon>
            <span>{{ editDialogError }}</span>
          </div>
        </div>
      </div>
    </template>
  </InteractionDialog>

  <!-- Unavailable Stream Confirmation Dialog -->
  <InteractionDialog
    v-model:show-dialog="showUnavailableStreamDialog"
    :title="t`Stream is not available`"
    variant="text-only"
    :persistent="true"
    max-width="520px"
    :actions="[
      { text: t`KEEP IGNORED`, size: 'small', action: closeUnavailableStreamDialog },
      { text: t`DELETE PERMANENTLY`, size: 'small', action: deleteStreamPermanently },
    ]"
  >
    <template #content>
      <div class="flex flex-col gap-4 px-4 mb-6">
        <p class="text-sm text-gray-300">
          {{ t`The stream` }} <span class="text-gray-100 font-medium">'{{ unavailableStreamId }}'</span>
          {{ t`you're trying to restore is not available anymore.` }}
        </p>
        <p class="text-sm text-gray-300">{{ t`You have two options:` }}</p>
        <ul class="text-sm text-gray-300 ml-4 space-y-1">
          <li>
            • <strong>{{ t`Keep it ignored:` }}</strong>
            {{ t`Maintain it in the ignored list so it won't be mapped automatically if it becomes available again` }}
          </li>
          <li>
            • <strong>{{ t`Delete it permanently:` }}</strong>
            {{ t`Remove it from the ignored list, so if it becomes available again it will be mapped automatically.` }}
          </li>
        </ul>
      </div>
    </template>
  </InteractionDialog>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { t } from 'ttag'
import { computed, onMounted, ref } from 'vue'

import ExpansiblePanel from '@/components/ExpansiblePanel.vue'
import InteractionDialog from '@/components/InteractionDialog.vue'
import ScrollingText from '@/components/ScrollingText.vue'
import { openSnackbar } from '@/composables/snackbar'
import { type RtpCodec, rtpConfigError } from '@/libs/rtp-source'
import { isElectron, isValidIpv4Address, messageFromError, sanitizeIpv4Address } from '@/libs/utils'
import { protocolFromExternalId, streamProtocolChips } from '@/libs/video-stream-protocol'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useSnapshotStore } from '@/stores/snapshot'
import { useVideoStore } from '@/stores/video'
import { type VideoStreamProtocol, VideoStreamCorrespondency } from '@/types/video'

import BaseConfigurationView from './BaseConfigurationView.vue'

/**
 * Available ICE protocols as described in
 * https://developer.mozilla.org/en-US/docs/Web/API/RTCIceCandidate/protocol
 */
const availableICEProtocols = ['udp', 'tcp']

const videoStore = useVideoStore()
const interfaceStore = useAppInterfaceStore()
const snapshotStore = useSnapshotStore()

// Edit dialog state
const showEditDialog = ref(false)
const editingStream = ref<VideoStreamCorrespondency | null>(null)
const newStreamName = ref('')
const editDialogError = ref('')

// Unavailable stream dialog state
const showUnavailableStreamDialog = ref(false)
const unavailableStreamId = ref('')

const showIgnoredStreams = ref(false)
const rtspUrlInput = ref('rtsp://user:password@camera-ip:554/stream')
const rtspInputError = ref('')

const rtpPortInput = ref('5600')
const rtpCodecInput = ref<RtpCodec>('h264')
const rtpInputError = ref('')
const rtpCodecOptions = [
  { title: 'H.264', value: 'h264' as RtpCodec },
  { title: 'H.265 (HEVC)', value: 'h265' as RtpCodec },
]

// Falls back rather than indexing blindly, since a vehicle-synced entry may name a protocol this version
// does not know about, and a missing chip would break the whole page.
const protocolChip = (
  externalId: string,
  protocol?: VideoStreamProtocol
): (typeof streamProtocolChips)[VideoStreamProtocol] =>
  streamProtocolChips[protocol ?? videoStore.getStreamProtocol(externalId)] ?? streamProtocolChips.webrtc

const streamsToShow = computed(() => {
  return [
    ...videoStore.streamsCorrespondency.map((item) => ({ ...item, isIgnored: false })),
    ...(showIgnoredStreams.value
      ? ignoredStreamExternalIds.value.map((id) => ({
          name: '--',
          externalId: id,
          isIgnored: true,
          protocol: protocolFromExternalId(id),
        }))
      : []),
  ].filter((item) => item.name !== '')
})

const show4kCamBrowserNote = computed(
  () =>
    !isElectron() &&
    videoStore.streamsCorrespondency.some((corr) => videoStore.isBlueRobotics4kCamStreamName(corr.externalId))
)

const openEditDialog = (item: VideoStreamCorrespondency): void => {
  logUserAction(`Opened rename dialog for video stream '${item.name}'`)
  editingStream.value = item
  newStreamName.value = item.name
  editDialogError.value = ''
  showEditDialog.value = true
}

const saveStreamNameFromDialog = (): void => {
  if (editingStream.value && newStreamName.value.trim()) {
    try {
      editDialogError.value = ''
      logUserAction(`Renamed video stream '${editingStream.value.name}' to '${newStreamName.value.trim()}'`)
      videoStore.renameStreamInternalNameById(editingStream.value.externalId, newStreamName.value.trim())
      cancelEditDialog()
    } catch (error) {
      editDialogError.value = (error as Error).message
    }
  }
}

const cancelEditDialog = (): void => {
  showEditDialog.value = false
  editingStream.value = null
  newStreamName.value = ''
  editDialogError.value = ''
}

const onCancelStreamRename = (): void => {
  logUserAction('Cancelled video stream rename')
  cancelEditDialog()
}

const addRtspStream = (): void => {
  try {
    rtspInputError.value = ''
    if (!rtspUrlInput.value.trim()) {
      rtspInputError.value = t`Please provide an RTSP URL.`
      return
    }
    logUserAction(`Added RTSP stream '${rtspUrlInput.value.trim()}'`)
    videoStore.addRtspStreamCorrespondency(rtspUrlInput.value.trim())
    rtspUrlInput.value = ''
  } catch (error) {
    rtspInputError.value = (error as Error).message
  }
}

const addRtpStream = (): void => {
  const config = { port: Number(rtpPortInput.value), codec: rtpCodecInput.value }

  rtpInputError.value = rtpConfigError(config) ?? ''
  if (rtpInputError.value) return

  try {
    const streamName = videoStore.addRtpStreamCorrespondency(config).name
    logUserAction(`Added UDP video stream on port ${config.port} (${config.codec})`)
    openSnackbar({ variant: 'success', message: t`Video stream '${streamName}' added.` })
  } catch (error) {
    rtpInputError.value = messageFromError(error)
  }
}

const deleteStream = (item: VideoStreamCorrespondency): void => {
  logUserAction(`Removed video stream '${item.name}'`)
  videoStore.deleteStreamCorrespondency(item.externalId)
}

const restoreIgnoredStream = (externalId: string): void => {
  // go2rtc-backed streams are described entirely by their id, so they can always be brought back.
  const isStreamAvailable =
    protocolFromExternalId(externalId) !== 'webrtc' || videoStore.namesAvailableStreams.includes(externalId)

  // If the stream is available, restore normally, otherwise ask the user to confirm they want to delete it permanently
  if (isStreamAvailable) {
    logUserAction(`Restored video stream '${externalId}'`)
    videoStore.restoreIgnoredStream(externalId)
  } else {
    // Stream is not available, show confirmation dialog
    unavailableStreamId.value = externalId
    showUnavailableStreamDialog.value = true
  }
}

const closeUnavailableStreamDialog = (): void => {
  logUserAction('Kept unavailable video stream ignored')
  showUnavailableStreamDialog.value = false
  unavailableStreamId.value = ''
}

const deleteStreamPermanently = (): void => {
  logUserAction(`Permanently deleted unavailable video stream '${unavailableStreamId.value}'`)
  videoStore.restoreIgnoredStream(unavailableStreamId.value)
  closeUnavailableStreamDialog()
}

const getStreamDisplayInfo = (
  externalId: string
): {
  /** Video source description */
  source: string
  /** Resolution string */
  resolution: string
  /** FPS string */
  fps: string
} => {
  return videoStore.getStreamDisplayInfo(externalId)
}

const streamStatusLabels = {
  Available: t`Available`,
  Unavailable: t`Unavailable`,
  Offline: t`Offline`,
  Unknown: t`Unknown`,
}

// eslint-disable-next-line
const getStreamStatus = (item: { externalId: string; protocol?: string }): { status: 'Available' | 'Unavailable' | 'Offline' | 'Unknown'; icon: string; color: string } => {
  const protocol = item.protocol ?? videoStore.getStreamProtocol(item.externalId)
  if (protocol !== 'webrtc') {
    return isElectron()
      ? { status: 'Available', icon: 'mdi-check-circle', color: '#297e1944' }
      : { status: 'Unavailable', icon: 'mdi-close-circle', color: '#ff000044' }
  }

  const isInAvailableList = videoStore.namesAvailableStreams.includes(item.externalId)
  const isRunning = videoStore.streamInformation.find((i) => i.name === item.externalId)?.running ?? false

  if (isInAvailableList && isRunning) {
    return { status: 'Available', icon: 'mdi-check-circle', color: '#297e1944' }
  } else if (!isInAvailableList) {
    return { status: 'Unavailable', icon: 'mdi-close-circle', color: '#ff000044' }
  } else if (isInAvailableList && !isRunning) {
    return { status: 'Offline', icon: 'mdi-pause-circle', color: '#ffa50044' }
  } else {
    return { status: 'Unknown', icon: 'mdi-help-circle', color: '#80808044' }
  }
}

onMounted(async () => {
  if (allowedIceProtocols.value.length === 0) {
    allowedIceProtocols.value = availableICEProtocols
  }
})

/**
 * Sanitizes the list of allowed WebRTC IPs, stripping schemes/ports/paths from prefixed entries and
 * dropping ones with no extractable IPv4 address, notifying the user of any changes made.
 * @param {string[] | null} newValue - The raw list of IPs coming from the combobox.
 */
function handleAllowedIpsUpdate(newValue: string[] | null): void {
  if (!newValue) {
    allowedIceIps.value = []
    return
  }

  const cleanedIps: string[] = []
  const cleanedNotes: string[] = []
  const rejectedValues: string[] = []

  newValue.forEach((value) => {
    if (isValidIpv4Address(value)) {
      cleanedIps.push(value)
      return
    }

    const sanitized = sanitizeIpv4Address(value)
    if (sanitized === undefined) {
      rejectedValues.push(value)
      return
    }

    cleanedIps.push(sanitized)
    cleanedNotes.push(`'${value}' -> '${sanitized}'`)
  })

  allowedIceIps.value = [...new Set(cleanedIps)]

  if (cleanedNotes.length > 0) {
    const notes = cleanedNotes.join(', ')
    openSnackbar({
      message: t`Cleaned up allowed WebRTC IP(s): ${notes}.`,
      variant: 'info',
      persistent: true,
    })
  }
  if (rejectedValues.length > 0) {
    const rejected = rejectedValues.join(', ')
    openSnackbar({
      message: t`Could not extract a valid IP address from: ${rejected}. Entry not added.`,
      variant: 'warning',
    })
  }
  logUserAction(`Updated allowed WebRTC IPs to [${allowedIceIps.value.join(', ')}]`)
}

const openVideoLibrary = (): void => {
  logUserAction('Opened Video Library')
  interfaceStore.videoLibraryVisibility = true
}

const handleBroadcastCameraActionsUpdate = (value: boolean | null): void => {
  logUserAction(`${value ? 'Enabled' : 'Disabled'} broadcasting camera actions over MAVLink`)
}

/**
 * Handles the input for setting the jitter buffer target
 * @param {string} input - The input value to be processed
 */
function handleJitterBufferTargetInput(input: InputEvent): void {
  if (input.data === null || input.data === '' || input.data === undefined) {
    jitterBufferTarget.value = 0
  }
}

const jitterBufferTargetRules = [
  (value: number | '') => value === '' || value >= 0 || t`Must be >= 0`,
  (value: number | '') => value === '' || value <= 4000 || t`Must be <= 4000`,
]

const { allowedIceIps, allowedIceProtocols, availableIceIps, jitterBufferTarget, ignoredStreamExternalIds } =
  storeToRefs(videoStore)
</script>
<style scoped>
.uri-input {
  width: 95%;
  margin-block: 10px;
}
</style>
