import {
  type Mesh,
  type Object3D,
  Box3,
  DirectionalLight,
  Group,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'

import {
  bodyBounds,
  disposeObject,
  loadModel,
  materialsOf,
  prepareMaterials,
  roomEnvironment,
} from '@/libs/vehicle/vehicle-model'
import type { Point2D } from '@/types/general'

/**
 * A vehicle model drawn from its right side, nose to the right, pitched about its body centre.
 */
export interface SideViewRenderer {
  /**
   * Renders the vehicle at a pitch, or returns the last image when the view has not changed since.
   * @param {number} pitchRadians - Pitch, positive with the nose up, which turns it counter-clockwise on screen.
   * Drawn to the nearest 0.1°.
   * @param {number} vehicleRadiusPx - Distance from the image centre to the farthest corner of the body's profile.
   * @param {number} sizePx - Width and height of the image.
   * @returns {HTMLCanvasElement} The rendered image, with a transparent background, centred on the body centre.
   */
  render: (pitchRadians: number, vehicleRadiusPx: number, sizePx: number) => HTMLCanvasElement
  /**
   * Where the camera dome sits in the image at zero pitch.
   * @param {number} vehicleRadiusPx - Same radius the image is rendered at.
   * @returns {Point2D} Offset from the image centre in pixels, x to the right and y down.
   */
  domeOffset: (vehicleRadiusPx: number) => Point2D
  /**
   * Releases this view, and with the last view of its model the shared WebGL renderer, its context and every GPU
   * resource the vehicle holds. Safe to call more than once.
   */
  dispose: () => void
}

/**
 * Called when the renderer's WebGL context is lost or restored.
 */
export interface SideViewContextCallbacks {
  /**
   * Called when the context is lost, after which nothing should be rendered until it is restored.
   */
  onContextLost: () => void
  /**
   * Called when the context is back and the vehicle can be rendered again.
   */
  onContextRestored: () => void
}

/**
 * Pixels per model unit that put the farthest corner of a side profile at a radius from its centre.
 * @param {Point2D} halfProfile - Half the profile's length (x) and height (y), in model units.
 * @param {number} radiusPx - Distance the farthest corner should land at.
 * @returns {number} The scale, in pixels per model unit.
 */
export const profileScale = (halfProfile: Point2D, radiusPx: number): number =>
  radiusPx / Math.hypot(halfProfile.x, halfProfile.y)

/**
 * Where a point of the side profile lands in the image.
 * @param {Point2D} profilePoint - Point ahead of (x) and above (y) the profile centre, in model units.
 * @param {number} scale - Pixels per model unit.
 * @returns {Point2D} Offset from the image centre in pixels, x to the right and y down.
 */
export const profileToImage = (profilePoint: Point2D, scale: number): Point2D => ({
  x: profilePoint.x * scale,
  y: -profilePoint.y * scale,
})

// glTF models face +Z with +Y up, which leaves their right side towards -X, so a pitch up turns them about -X.
const rightAxis = new Vector3(-1, 0, 0)

// The BlueROV2 tether and the cable runs to its penetrators.
const isCable = (node: Object3D): boolean => node.name.startsWith('BezierCurve')

const removeCables = (model: Object3D): void => {
  const cables: Object3D[] = []
  model.traverse((node) => isCable(node) && cables.push(node))
  cables.forEach((cable) => {
    cable.removeFromParent()
    disposeObject(cable)
  })
}

const isEnclosureAcrylic = (object: Object3D): boolean =>
  materialsOf(object).some(({ name }) => {
    const lowerCaseName = name.toLowerCase()
    return lowerCaseName.includes('acrilic') && !lowerCaseName.includes('lights')
  })

// glTF lengths are in metres
const domeTipDepth = 0.005

// The camera looks out through the tip of the main enclosure's dome. The same acrylic also makes the battery tube
// below it, so the tip's height is the mean of the front-most vertices, not the centre of the acrylic's bounds.
const domePosition = (model: Object3D): Vector3 => {
  let acrylic: Mesh | undefined
  model.traverse((object) => {
    if ((object as Partial<Mesh>).isMesh && isEnclosureAcrylic(object)) acrylic ??= object as Mesh
  })
  if (acrylic === undefined) throw new Error('The vehicle model has no enclosure dome to place the camera on.')
  const front = new Box3().setFromObject(acrylic).max.z
  const position = acrylic.geometry.getAttribute('position')
  const vertex = new Vector3()
  const tipHeights: number[] = []
  for (let index = 0; index < position.count; index++) {
    vertex.fromBufferAttribute(position, index).applyMatrix4(acrylic.matrixWorld)
    if (vertex.z > front - domeTipDepth) tipHeights.push(vertex.y)
  }
  return new Vector3(0, tipHeights.reduce((sum, height) => sum + height, 0) / tipHeights.length, front)
}

/**
 * What the shared renderer keeps of each view drawing from it
 */
interface SideViewHandleState {
  /**
   * Told when the shared WebGL context is lost and restored
   */
  callbacks: SideViewContextCallbacks
  /**
   * View last copied into the handle's own canvas, cleared when it has to be drawn again
   */
  lastView?: string
}

/**
 * A loaded vehicle model on the WebGL renderer every view of it shares
 */
interface SharedSideView {
  /**
   * Half the body's side profile, in model units
   */
  halfProfile: Point2D
  /**
   * Tip of the camera dome, in model units from the body centre
   */
  dome: Vector3
  /**
   * Draws the vehicle on the shared WebGL canvas
   */
  render: (pitchDecidegrees: number, vehicleRadiusPx: number, sizePx: number) => HTMLCanvasElement
  /**
   * Releases the WebGL renderer, its context and every GPU resource the vehicle holds
   */
  dispose: () => void
}

/**
 * The shared side view of one model URL and the views using it
 */
interface SharedSideViewEntry {
  /**
   * The prepared vehicle and its renderer, once the model has loaded
   */
  view: Promise<SharedSideView>
  /**
   * Handles acquired and not yet disposed, including those still waiting for the model
   */
  references: number
  /**
   * Handles told when the WebGL context is lost and restored
   */
  handles: Set<SideViewHandleState>
}

const loadSharedSideView = async (modelUrl: string, handles: Set<SideViewHandleState>): Promise<SharedSideView> => {
  const model = await loadModel(modelUrl)
  removeCables(model)
  prepareMaterials(model)

  const bounds = bodyBounds(model)
  model.position.sub(bounds.getCenter(new Vector3()))
  model.updateMatrixWorld(true)
  const size = bounds.getSize(new Vector3())
  const halfProfile = { x: size.z / 2, y: size.y / 2 }
  const dome = domePosition(model)
  const radius = size.length() / 2

  const pivot = new Group().add(model)
  const sun = new DirectionalLight(0xffffff, 2)
  sun.position.set(-1, 2, 2)
  const scene = new Scene().add(pivot, sun)

  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
  })
  renderer.setClearColor(0x000000, 0)
  scene.environment = roomEnvironment(renderer)

  const camera = new OrthographicCamera()
  camera.position.set(-2 * radius, 0, 0)
  camera.lookAt(0, 0, 0)
  camera.near = radius
  camera.far = 3 * radius

  const onContextLost = (event: Event): void => {
    event.preventDefault()
    handles.forEach(({ callbacks }) => callbacks.onContextLost())
  }

  // The environment map is a render target, whose contents do not survive the context, and neither does the last image.
  const onContextRestored = (): void => {
    scene.environment?.dispose()
    scene.environment = roomEnvironment(renderer)
    handles.forEach((handle) => {
      handle.lastView = undefined
      handle.callbacks.onContextRestored()
    })
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost)
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored)

  return {
    halfProfile,
    dome,
    render: (pitchDecidegrees, vehicleRadiusPx, sizePx) => {
      if (renderer.domElement.width !== sizePx || renderer.domElement.height !== sizePx) {
        renderer.setSize(sizePx, sizePx, false)
      }
      const halfFrame = sizePx / 2 / profileScale(halfProfile, vehicleRadiusPx)
      Object.assign(camera, { left: -halfFrame, right: halfFrame, top: halfFrame, bottom: -halfFrame })
      camera.updateProjectionMatrix()
      pivot.quaternion.setFromAxisAngle(rightAxis, (pitchDecidegrees * Math.PI) / 1800)
      renderer.render(scene, camera)
      return renderer.domElement
    },
    dispose: () => {
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored)
      disposeObject(model)
      scene.environment?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

// Every widget drawing the same model shares one decoded model and one WebGL context
const sharedSideViews = new Map<string, SharedSideViewEntry>()

const sharedSideViewEntry = (modelUrl: string): SharedSideViewEntry => {
  const existing = sharedSideViews.get(modelUrl)
  if (existing) return existing
  const handles = new Set<SideViewHandleState>()
  const entry = { view: loadSharedSideView(modelUrl, handles), references: 0, handles }
  sharedSideViews.set(modelUrl, entry)
  entry.view.catch(() => sharedSideViews.get(modelUrl) === entry && sharedSideViews.delete(modelUrl))
  return entry
}

const releaseSharedSideView = (modelUrl: string, entry: SharedSideViewEntry): void => {
  entry.references--
  if (entry.references > 0) return
  if (sharedSideViews.get(modelUrl) === entry) sharedSideViews.delete(modelUrl)
  entry.view.then((view) => view.dispose())
}

/**
 * Loads a vehicle model and prepares a side view of it, sharing the model and one WebGL renderer with every other
 * view of the same model.
 * @param {string} modelUrl - URL of the Draco-compressed glTF model.
 * @param {SideViewContextCallbacks} callbacks - Told when the WebGL context is lost and restored.
 * @returns {Promise<SideViewRenderer>} This caller's view, once the model has loaded.
 */
export const acquireSideViewRenderer = async (
  modelUrl: string,
  callbacks: SideViewContextCallbacks
): Promise<SideViewRenderer> => {
  const entry = sharedSideViewEntry(modelUrl)
  entry.references++
  const shared = await entry.view
  const handle: SideViewHandleState = { callbacks }
  entry.handles.add(handle)
  const canvas = document.createElement('canvas')

  let isDisposed = false

  return {
    render: (pitchRadians, vehicleRadiusPx, sizePx) => {
      const pitchDecidegrees = Math.round((pitchRadians * 1800) / Math.PI)
      const view = `${pitchDecidegrees} ${vehicleRadiusPx} ${sizePx}`
      if (view === handle.lastView) return canvas
      const image = shared.render(pitchDecidegrees, vehicleRadiusPx, sizePx)
      if (canvas.width !== sizePx || canvas.height !== sizePx) Object.assign(canvas, { width: sizePx, height: sizePx })
      // Copied in the same task as the render, before the browser clears the WebGL drawing buffer
      const context = canvas.getContext('2d')
      context?.clearRect(0, 0, sizePx, sizePx)
      context?.drawImage(image, 0, 0)
      handle.lastView = view
      return canvas
    },
    domeOffset: (vehicleRadiusPx) =>
      profileToImage({ x: shared.dome.z, y: shared.dome.y }, profileScale(shared.halfProfile, vehicleRadiusPx)),
    dispose: () => {
      if (isDisposed) return
      isDisposed = true
      entry.handles.delete(handle)
      releaseSharedSideView(modelUrl, entry)
    },
  }
}
