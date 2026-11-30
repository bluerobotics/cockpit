import { useThrottleFn } from '@vueuse/core'
import { t } from 'ttag'
import { type ComputedRef, type Ref, computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import { openSnackbar } from '@/composables/snackbar'
import { listenToGenericWebSocketConnections, listenToGenericWebSocketJsonMessages } from '@/libs/generic-websocket'
import {
  type ExternalMapMeshCommand,
  type ExternalMapMeshResult,
  type ExternalMapReply,
  externalMapCapabilities,
  externalMapMeshCommandSchema,
  externalMapRequestIdSchema,
  isExternalMapMeshCommand,
} from '@/libs/map/external-map-mesh-api'
import { MapMeshBudgetError } from '@/libs/map/external-map-mesh-budget'
import { meshReservedBytes } from '@/libs/map/external-map-mesh-layout'
import {
  type MapMeshOwner,
  type MapMeshWrittenSlots,
  MapMeshStore,
  mayChangeMapMesh,
} from '@/libs/map/external-map-meshes'
import { mapMeshGlRenderer } from '@/libs/map/external-map-meshes-gl'
import { formatBytes, messageFromError } from '@/libs/utils'
import { useWidgetManagerStore } from '@/stores/widgetManager'

/**
 * Shared state of the map meshes received from external software
 */
export interface ExternalMapMeshesState {
  /**
   * Every received map mesh, kept in memory only
   */
  meshes: MapMeshStore
  /**
   * How many map meshes exist
   */
  meshCount: ComputedRef<number>
  /**
   * Applies a map mesh command from external software, ignoring any other message. Mesh commands carrying a
   * `requestId`, and capability queries, are answered through `reply`. A mesh belongs to the `sender` that set it, and
   * any other sender's commands on it are refused. Without a `sender`, a command can only set or change a mesh that
   * belongs to none.
   */
  handleExternalMapMeshMessage: (message: unknown, reply?: ExternalMapReply, sender?: MapMeshOwner) => void
  /**
   * Removes the meshes an IFrame widget owns, for when its page goes away
   */
  removeWidgetMeshes: (widgetHash: string) => void
}

type MeshCommandOutcome = Omit<ExternalMapMeshResult, 'type' | 'requestId'>

/**
 * Local storage key holding how many bytes all map meshes together may reserve on this computer, as a positive whole
 * number. Machine-local, never synced with the vehicle: what memory the meshes can take depends on this computer.
 */
export const mapMeshBudgetKey = 'cockpit-map-mesh-budget-bytes'

// The mesh a command names, read before validation, so even a malformed command can be reported against it.
const sentMeshId = (message: Record<string, unknown>): string => {
  const id = message.id ?? (message.mesh as Record<string, unknown> | null | undefined)?.id
  return typeof id === 'string' ? id : ''
}

let state: ExternalMapMeshesState | undefined

const createState = (): ExternalMapMeshesState => {
  const meshes = new MapMeshStore(() => localStorage.getItem(mapMeshBudgetKey))
  // Runs on every quad write, but only a changed count reaches the components reading it.
  const meshCount = ref(0)
  meshes.subscribe(() => (meshCount.value = meshes.meshes.size))

  const applyCommand = (command: ExternalMapMeshCommand, sender?: MapMeshOwner): MapMeshWrittenSlots | undefined => {
    switch (command.type) {
      case 'cockpit:setMapMesh':
        meshes.set(command.mesh, sender)
        return
      case 'cockpit:setMapMeshQuads':
        return meshes.writeQuads(command.id, command)
      case 'cockpit:removeMapMeshQuads':
        meshes.removeQuads(command.id, command.first, command.count)
        return
      case 'cockpit:clearMapMesh':
        meshes.clear(command.id)
        return
      case 'cockpit:removeMapMesh':
        meshes.remove(command.id)
    }
  }

  // A sender repeats its commands many times a second, so each kind of rejection, its message with the numbers masked,
  // is only worth one warning per mesh.
  const warnedRejections = new Set<string>()
  const warnRejection = (id: string, error: string): void => {
    const kind = `${id}:${error.replace(/\d+/g, '#')}`
    if (warnedRejections.has(kind)) return
    warnedRejections.add(kind)
    console.warn(`[ExternalMapMeshes] Ignoring command for mesh '${id}'. ${error}`)
  }

  // A sender retries a refused mesh, so the operator is told about each mesh once a session.
  const reportedBudgetRefusals = new Set<string>()
  const reportBudgetRefusal = (id: string, name: string, error: MapMeshBudgetError): void => {
    if (reportedBudgetRefusals.has(id)) return
    reportedBudgetRefusals.add(id)
    const needed = formatBytes(error.requestedBytes)
    const free = formatBytes(Math.max(0, error.budgetBytes - error.usedBytes + error.previousBytes))
    const limit = formatBytes(error.budgetBytes)
    const message = t`Cannot show the map mesh "${name}": it needs ${needed} of memory, but only ${free} of the ${limit} map mesh memory limit is free. Raise the limit in the general configuration.`
    openSnackbar({ message, variant: 'error' })
  }

  const applyMeshCommand = (command: ExternalMapMeshCommand, id: string, sender?: MapMeshOwner): MeshCommandOutcome => {
    if (!mayChangeMapMesh(meshes.meshes.get(id)?.owner, sender)) {
      return { id, ok: false, error: `Mesh '${id}' belongs to another sender.`, code: 'owner' }
    }
    let written: MapMeshWrittenSlots | undefined
    try {
      written = applyCommand(command, sender)
    } catch (error) {
      if (!(error instanceof MapMeshBudgetError)) return { id, ok: false, error: messageFromError(error) }
      reportBudgetRefusal(id, command.type === 'cockpit:setMapMesh' ? command.mesh.name : id, error)
      const { code, usedBytes, previousBytes, requestedBytes, budgetBytes } = error
      return { id, ok: false, error: error.message, code, usedBytes, previousBytes, requestedBytes, budgetBytes }
    }
    const mesh = meshes.meshes.get(id)
    const slots = mesh ? { head: mesh.head % mesh.capacity, capacity: mesh.capacity } : {}
    return { id, ok: true, ...written, ...slots }
  }

  const handleExternalMapMeshMessage = (message: unknown, reply?: ExternalMapReply, sender?: MapMeshOwner): void => {
    if (!isExternalMapMeshCommand(message)) return
    const sent = message as Record<string, unknown>
    const isMeshCommand = String(sent.type).includes('MapMesh')
    const parsed = externalMapMeshCommandSchema.safeParse(message)
    // A malformed command is still answered when its own requestId is valid.
    const requestId = parsed.success ? parsed.data.requestId : externalMapRequestIdSchema.safeParse(sent.requestId).data
    let outcome: MeshCommandOutcome
    if (!parsed.success) {
      // A malformed mesh can fail on every position, so only the first problem is worth reading.
      const [issue] = parsed.error.issues
      const others = parsed.error.issues.length - 1
      const more = others > 0 ? ` (and ${others} more)` : ''
      const problem = `${issue.path.join('.')}: ${issue.message}${more}`
      if (!isMeshCommand) {
        console.warn(`[ExternalMapMeshes] Ignoring invalid command. ${problem}`)
        return
      }
      outcome = { id: sentMeshId(sent), ok: false, error: `Invalid command. ${problem}` }
    } else if (parsed.data.type === 'cockpit:getMapCapabilities') {
      // This creates the renderer every map shares, which a sender asking for capabilities is about to need anyway.
      const budget = { budgetBytes: meshes.budgetBytes(), usedBytes: meshes.reservedBytes() }
      reply?.(externalMapCapabilities(parsed.data.requestId, mapMeshGlRenderer(meshes) !== undefined, budget))
      return
    } else {
      outcome = applyMeshCommand(parsed.data, sentMeshId(sent), sender)
    }
    if (outcome.error) warnRejection(outcome.id, outcome.error)
    if (requestId !== undefined) reply?.({ type: 'cockpit:mapMeshResult', requestId, ...outcome })
  }

  const removeMeshesOwnedBy = (owns: (owner: MapMeshOwner) => boolean): void => {
    for (const { id, owner } of [...meshes.meshes.values()]) if (owner && owns(owner)) meshes.remove(id)
  }

  const removeWidgetMeshes = (widgetHash: string): void => {
    removeMeshesOwnedBy((owner) => owner.kind === 'widget' && owner.widgetHash === widgetHash)
  }

  // Only a widget that left the profile loses its meshes, so one that only unmounted, like a hidden view's, keeps
  // them for when it mounts again.
  const widgetStore = useWidgetManagerStore()
  const profileWidgetHashes = (): Set<string> =>
    new Set(widgetStore.currentProfile.views.flatMap((view) => view.widgets.map((widget) => widget.hash)))
  watch(profileWidgetHashes, (hashes, previousHashes) => {
    previousHashes.forEach((hash) => {
      if (!hashes.has(hash)) removeWidgetMeshes(hash)
    })
  })

  // The singleton outlives every consumer, so these listeners are never removed.
  listenToGenericWebSocketJsonMessages((message, reply, url) =>
    handleExternalMapMeshMessage(message, reply, { kind: 'websocket', url })
  )
  // Only a connection the operator removed leaves the list, so one that dropped keeps its meshes for its reconnection.
  let connectionUrls = new Set<string>()
  listenToGenericWebSocketConnections((connections) => {
    const urls = new Set(Object.keys(connections))
    connectionUrls.forEach((url) => {
      if (!urls.has(url)) removeMeshesOwnedBy((owner) => owner.kind === 'websocket' && owner.url === url)
    })
    connectionUrls = urls
  })

  return { meshes, meshCount: computed(() => meshCount.value), handleExternalMapMeshMessage, removeWidgetMeshes }
}

/**
 * Map meshes sent by external software (BlueOS extensions through a WebSocket connection, or pages embedded in an
 * iframe widget), kept in memory only. State is created once and shared across all callers.
 * @returns {ExternalMapMeshesState} The shared meshes and the command handler
 */
export const useExternalMapMeshes = (): ExternalMapMeshesState => {
  if (!state) state = createState()
  return state
}

/**
 * What the operator is shown of a map mesh
 */
export interface ExternalMapMeshSummary {
  /**
   * Id the sender gave the mesh
   */
  id: string
  /**
   * Name the sender gave the mesh
   */
  name: string
  /**
   * Slots written since the mesh was set or cleared
   */
  usedQuads: number
  /**
   * How many quads the mesh holds
   */
  capacity: number
  /**
   * Bytes the mesh reserves against the map mesh memory limit
   */
  reservedBytes: number
  /**
   * Sender that last set the mesh
   */
  owner?: MapMeshOwner
}

/**
 * Summaries of the received map meshes, kept current only while `isActive` says they are shown, and at most twice a
 * second, as senders write quads many times a second.
 * @param {() => boolean} isActive - Whether the summaries are shown
 * @returns {Readonly<Ref<ExternalMapMeshSummary[]>>} The summaries
 */
export const useExternalMapMeshSummaries = (isActive: () => boolean): Readonly<Ref<ExternalMapMeshSummary[]>> => {
  const { meshes } = useExternalMapMeshes()
  const summaries = shallowRef<ExternalMapMeshSummary[]>([])
  const refresh = (): void => {
    summaries.value = [...meshes.meshes.values()].map((mesh) => ({
      id: mesh.id,
      name: mesh.name,
      usedQuads: mesh.highWater,
      capacity: mesh.capacity,
      reservedBytes: meshReservedBytes(mesh),
      owner: mesh.owner,
    }))
  }
  const throttledRefresh = useThrottleFn(refresh, 500, true)
  let unsubscribe: (() => void) | undefined
  watch(
    isActive,
    (active) => {
      unsubscribe?.()
      unsubscribe = active ? meshes.subscribe(throttledRefresh) : undefined
      if (active) refresh()
    },
    { immediate: true }
  )
  onScopeDispose(() => unsubscribe?.())
  return summaries
}
