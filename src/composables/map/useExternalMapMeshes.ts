import { type ComputedRef, computed, ref, watch } from 'vue'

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
import {
  type MapMeshOwner,
  type MapMeshWrittenSlots,
  MapMeshStore,
  mayChangeMapMesh,
} from '@/libs/map/external-map-meshes'
import { mapMeshGlRenderer } from '@/libs/map/external-map-meshes-gl'
import { messageFromError } from '@/libs/utils'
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

// The mesh a command names, read before validation, so even a malformed command can be reported against it.
const sentMeshId = (message: Record<string, unknown>): string => {
  const id = message.id ?? (message.mesh as Record<string, unknown> | null | undefined)?.id
  return typeof id === 'string' ? id : ''
}

let state: ExternalMapMeshesState | undefined

const createState = (): ExternalMapMeshesState => {
  const meshes = new MapMeshStore()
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

  const applyMeshCommand = (command: ExternalMapMeshCommand, id: string, sender?: MapMeshOwner): MeshCommandOutcome => {
    if (!mayChangeMapMesh(meshes.meshes.get(id)?.owner, sender)) {
      return { id, ok: false, error: `Mesh '${id}' belongs to another sender.`, code: 'owner' }
    }
    let written: MapMeshWrittenSlots | undefined
    try {
      written = applyCommand(command, sender)
    } catch (error) {
      return { id, ok: false, error: messageFromError(error) }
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
      reply?.(externalMapCapabilities(parsed.data.requestId, mapMeshGlRenderer(meshes) !== undefined))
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
