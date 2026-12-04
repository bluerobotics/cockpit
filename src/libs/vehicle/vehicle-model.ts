import { type Material, type Object3D, type WebGLRenderer, Box3, Mesh, PMREMGenerator, Texture, Vector3 } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import dracoWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'
import dracoWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * Every material a node draws with, whether it holds one or several.
 * @param {Object3D} object - Node of a loaded model.
 * @returns {Material[]} Its materials, empty when it draws nothing.
 */
export const materialsOf = (object: Object3D): Material[] =>
  ([] as Material[]).concat((object as Partial<Mesh>).material ?? [])

/**
 * Releases the geometry, materials and textures of every node under a root.
 * @param {Object3D} root - Node whose subtree is released.
 */
export const disposeObject = (root: Object3D): void => {
  root.traverse((object) => {
    ;(object as Partial<Mesh>).geometry?.dispose()
    materialsOf(object).forEach((material) => {
      Object.values(material).forEach((value) => value instanceof Texture && value.dispose())
      material.dispose()
    })
  })
}

const enclosureOpacity = 0.18
// A plane's canopy is tinted well darker than an enclosure, so its bubble reads against the fuselage.
const canopyOpacity = 0.44

/**
 * Draws every part of a model solid except the acrylic of the enclosure and the light lenses, which read as see-through.
 * @param {Object3D} model - Loaded vehicle model.
 */
export const prepareMaterials = (model: Object3D): void => {
  model.traverse((object) => {
    materialsOf(object).forEach((material) => {
      const name = material.name.toLowerCase()
      const acrylic = name.includes('acrilic')
      const clearOpacity = name.includes('canopy') ? canopyOpacity : enclosureOpacity
      material.transparent = acrylic
      material.opacity = acrylic ? clearOpacity : 1
      material.depthWrite = !acrylic
    })
  })
}

// The BlueROV2 tether trails well behind the frame, so it is left out of the body the motions are scaled by.
export const tetherNodeName = 'BezierCurve012'

/**
 * Bounds of a model's body, leaving the tether out.
 * @param {Object3D} model - Loaded vehicle model.
 * @returns {Box3} The box around every mesh but the tether.
 */
export const bodyBounds = (model: Object3D): Box3 => {
  const bounds = new Box3()
  const visit = (object: Object3D): void => {
    if (object.name === tetherNodeName) return
    if ((object as Partial<Mesh>).isMesh) bounds.expandByObject(object)
    object.children.forEach(visit)
  }
  model.updateWorldMatrix(true, true)
  visit(model)
  return bounds
}

/**
 * Loads a Draco-compressed glTF model.
 * @param {string} url - URL of the model.
 * @returns {Promise<Object3D>} The model's scene root.
 */
export const loadModel = async (url: string): Promise<Object3D> => {
  const draco = new DRACOLoader().setDecoderPath({ js: dracoWrapperUrl, wasm: dracoWasmUrl })
  try {
    return (await new GLTFLoader().setDRACOLoader(draco).loadAsync(url)).scene
  } finally {
    draco.dispose()
  }
}

/**
 * Builds the soft studio lighting the vehicle materials reflect.
 * @param {WebGLRenderer} renderer - Renderer the environment map is made for.
 * @returns {Texture} The environment map, to be disposed with the scene.
 */
export const roomEnvironment = (renderer: WebGLRenderer): Texture => {
  const pmrem = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const texture = pmrem.fromScene(room, 0.04).texture
  room.dispose()
  pmrem.dispose()
  return texture
}

/**
 * A wheel of the model, rolling about its axle.
 */
export interface Wheel {
  /**
   * Node holding the wheel, with its origin on the hub and its X axis along the axle.
   */
  node: Object3D
  /**
   * 1 for a wheel on the left side of the vehicle, -1 for one on the right.
   */
  side: number
  /**
   * Rolling radius, in model units.
   */
  radius: number
  /**
   * Distance from the centreline to the wheel, in model units.
   */
  halfTrack: number
}

/**
 * Finds the wheels of a model, which marks them with nodes named `wheel-left-*` or `wheel-right-*`.
 * @param {Object3D} model - Loaded vehicle model.
 * @returns {Wheel[]} Its wheels, empty when it has none.
 */
export const wheelsOf = (model: Object3D): Wheel[] => {
  const wheels: Wheel[] = []
  model.traverse((node) => {
    const side = /^wheel-(left|right)-/.exec(node.name)?.[1]
    if (side === undefined) return
    const radius = new Box3().setFromObject(node).getSize(new Vector3()).y / 2
    wheels.push({ node, side: side === 'left' ? 1 : -1, radius, halfTrack: Math.abs(node.position.x) })
  })
  return wheels
}

/**
 * Rolls the wheels of a differential-drive vehicle by a movement: both sides together to go forward, and against each
 * other to turn, the inner side running backwards.
 * @param {Wheel[]} wheels - Wheels to roll.
 * @param {number} forward - Distance moved forward, in model units.
 * @param {number} turnRight - Angle turned to the right, in radians.
 */
export const rollWheels = (wheels: Wheel[], forward: number, turnRight: number): void => {
  wheels.forEach(({ node, side, radius, halfTrack }) => node.rotateX((forward + side * turnRight * halfTrack) / radius))
}

/**
 * A propeller of the model, turning about its hub.
 */
export interface Propeller {
  /**
   * Node holding the propeller, with its origin on the hub and its Y axis along the shaft.
   */
  node: Object3D
  /**
   * 1 when it turns counter-clockwise seen from above, -1 when clockwise.
   */
  spin: number
}

/**
 * Finds the propellers of a model, which marks them with nodes named `propeller-cw-*` or `propeller-ccw-*` for the
 * rotation seen from above.
 * @param {Object3D} model - Loaded vehicle model.
 * @returns {Propeller[]} Its propellers, empty when it has none.
 */
export const propellersOf = (model: Object3D): Propeller[] => {
  const propellers: Propeller[] = []
  model.traverse((node) => {
    const rotation = /^propeller-(cw|ccw)-/.exec(node.name)?.[1]
    if (rotation !== undefined) propellers.push({ node, spin: rotation === 'ccw' ? 1 : -1 })
  })
  return propellers
}

/**
 * A hinged control surface of a plane.
 */
export interface ControlSurface {
  /**
   * Node holding the surface, with its origin on the hinge line and its X axis along it. Turning it about X swings
   * the trailing edge up, or to the right for a rudder.
   */
  node: Object3D
  /**
   * Which control the surface belongs to.
   */
  kind: 'aileron' | 'elevator' | 'rudder'
  /**
   * 1 for a surface on the left side of the vehicle, -1 for one on the right, 0 for one on the centreline.
   */
  side: number
}

/**
 * Finds the control surfaces of a model, which marks them with nodes named `aileron-left`, `aileron-right`,
 * `elevator-left`, `elevator-right` and `rudder`.
 * @param {Object3D} model - Loaded vehicle model.
 * @returns {ControlSurface[]} Its control surfaces, empty when it has none.
 */
export const controlSurfacesOf = (model: Object3D): ControlSurface[] => {
  const surfaces: ControlSurface[] = []
  model.traverse((node) => {
    const [, kind, side] = /^(aileron|elevator|rudder)(?:-(left|right))?$/.exec(node.name) ?? []
    if (kind === undefined) return
    surfaces.push({ node, kind: kind as ControlSurface['kind'], side: side === 'left' ? 1 : side === 'right' ? -1 : 0 })
  })
  return surfaces
}
