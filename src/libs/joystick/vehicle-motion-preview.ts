import {
  Box3,
  DirectionalLight,
  GridHelper,
  Group,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
} from 'three'

import type { VehicleMotion } from '@/libs/joystick/stick-modes'
import { idleFrameIntervalMs, idlePropellerSpeed } from '@/libs/vehicle/propeller-spin'
import {
  bodyBounds,
  controlSurfacesOf,
  disposeObject,
  loadModel,
  materialsOf,
  prepareMaterials,
  propellersOf,
  rollWheels,
  roomEnvironment,
  wheelsOf,
} from '@/libs/vehicle/vehicle-model'

/**
 * A rendered vehicle that acts out the motions a stick commands.
 */
export interface VehicleMotionPreview {
  /**
   * Moves the vehicle one body length along a linear motion, or 30 degrees about a rotational one, and back to rest.
   * A throttle motion speeds the propellers up or slows them down instead, and a model with control surfaces
   * deflects them with the motion they command.
   */
  play: (motion: VehicleMotion, direction: number) => void
  /**
   * Sets where the throttle stands, from 0 (closed) to 1 (wide open). A vehicle with a throttle motion turns its
   * propellers in proportion to it; the others ignore it.
   */
  setThrottle: (level: number) => void
  /**
   * Stops the animation and releases the renderer and every GPU resource the vehicle holds.
   */
  dispose: () => void
}

/**
 * One command of a motion, played out to its full amplitude and back.
 */
interface MotionAnimation {
  /**
   * Motion being played.
   */
  motion: VehicleMotion
  /**
   * 1 for the positive direction of the motion, -1 for the opposite one.
   */
  direction: number
  /**
   * When the motion started, on the `performance.now()` clock.
   */
  start: number
}

const rotationAmplitude = Math.PI / 6
const motionDurationMs = 1600
const framingMargin = 1.1
const commandedPropellerSpeedFactor = 1.5
// A throttled propeller turns in proportion to the throttle, from standing still up to 200 rpm.
const fullThrottlePropellerSpeed = (200 * 2 * Math.PI) / 60
// How far a throttle motion played on its own moves the throttle from where it stands.
const throttleMotionSwing = 0.5
// A three-bladed propeller drawn more than 60 degrees further each frame reads as turning backwards, and one hovering
// around that reads as shaking, so on a slow frame a throttled propeller turns less instead of stepping past it.
const maxThrottledPropellerStep = (50 * Math.PI) / 180
// A turning throttled propeller is drawn at 60 fps, since at 30 its three blades would step close to landing on each other.
const throttledFrameIntervalMs = 1000 / 60
const controlSurfaceAmplitude = (25 * Math.PI) / 180
const hingeAxis = new Vector3(1, 0, 0)
// How far below itself a flying vehicle keeps the floor, in body heights.
const flightHeight = 1.5

// glTF models face +Z with +Y up, which leaves their right side towards -X. Turning right is clockwise seen from above,
// so a negative turn about +Y; pitching nose down turns about the left side, and rolling right about the nose.
const motionAxes: Record<Exclude<VehicleMotion, 'throttle'>, Vector3> = {
  surge: new Vector3(0, 0, 1),
  sway: new Vector3(-1, 0, 0),
  heave: new Vector3(0, 1, 0),
  yaw: new Vector3(0, -1, 0),
  pitch: new Vector3(1, 0, 0),
  roll: new Vector3(0, 0, 1),
}

// Looking from above the vehicle's left front quarter, so its nose faces the viewer: forward reads down and to the left
// on screen, and right reads up and to the left.
const isometricDirection = new Vector3(1, 1, 1).normalize()

type MotionOffsets = Partial<Record<VehicleMotion, number>>

const linearMotions = ['surge', 'sway', 'heave'] as const
// In the aerospace order: heading first, then pitch, then roll about the pitched nose.
const rotationalMotions = ['yaw', 'pitch', 'roll'] as const

const offsetOf = (offsets: MotionOffsets, motion: VehicleMotion): number =>
  Math.min(1, Math.max(-1, offsets[motion] ?? 0))

// Linear motions are along the body axes, so they follow the heading the yaw has turned the vehicle to.
const poseMatrix = (size: Vector3, offsets: MotionOffsets): Matrix4 => {
  const rotation = rotationalMotions.reduce(
    (turned, motion) =>
      turned.multiply(
        new Quaternion().setFromAxisAngle(motionAxes[motion], rotationAmplitude * offsetOf(offsets, motion))
      ),
    new Quaternion()
  )
  const translation = linearMotions.reduce(
    (sum, motion) =>
      sum.addScaledVector(motionAxes[motion], Math.abs(motionAxes[motion].dot(size)) * offsetOf(offsets, motion)),
    new Vector3()
  )
  return new Matrix4().compose(translation.applyQuaternion(rotation), rotation, new Vector3(1, 1, 1))
}

// Every corner of the whole model at rest and at each combination of extremes it can be driven to, so the camera
// frames all of them at once.
const framingPoints = (extent: Box3, size: Vector3, motions: VehicleMotion[]): Vector3[] => {
  const { min, max } = extent
  const corners = [min.x, max.x].flatMap((x) =>
    [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z)))
  )
  const poses = motions.reduce<MotionOffsets[]>(
    (all, motion) => all.flatMap((offsets) => [-1, 0, 1].map((offset) => ({ ...offsets, [motion]: offset }))),
    [{}]
  )
  return poses.flatMap((offsets) => {
    const pose = poseMatrix(size, offsets)
    return corners.map((corner) => corner.clone().applyMatrix4(pose))
  })
}

/**
 * Renders a vehicle model inside a host element, seen in isometric projection, ready to act out stick motions.
 * @param {HTMLElement} host - Element the canvas fills; it should be sized by its container, not by its content.
 * @param {string} modelUrl - URL of the Draco-compressed glTF model to show.
 * @param {VehicleMotion[]} motions - Motions the vehicle can be asked to play, which the camera leaves room for.
 * @returns {Promise<VehicleMotionPreview>} The preview, once the model has loaded.
 */
export const createVehicleMotionPreview = async (
  host: HTMLElement,
  modelUrl: string,
  motions: VehicleMotion[]
): Promise<VehicleMotionPreview> => {
  const model = await loadModel(modelUrl)
  prepareMaterials(model)

  const bounds = bodyBounds(model)
  const size = bounds.getSize(new Vector3())
  model.position.sub(bounds.getCenter(new Vector3()))
  const extent = new Box3().setFromObject(model)

  const pivot = new Group().add(model)
  const scene = new Scene().add(pivot)

  const points = framingPoints(extent, size, motions)
  const reach = Math.max(...points.map((point) => Math.max(Math.abs(point.x), Math.abs(point.z))))
  const floor = new GridHelper(reach * 3, 12, 0xffffff, 0xffffff)
  materialsOf(floor).forEach((material) => {
    material.transparent = true
    material.opacity = 0.15
  })
  // A vehicle with a throttle to play is a plane, shown in level flight well clear of the floor.
  const isThrottled = motions.includes('throttle')
  floor.position.y = extent.min.y - (motions.includes('heave') ? size.y : 0) - (isThrottled ? size.y * flightHeight : 0)
  scene.add(floor)

  // Lit from straight above, so the shadow stays under the vehicle and the gap to it shows how far it rose or sank.
  const sunHeight = extent.max.y + size.y + reach
  const sun = new DirectionalLight(0xffffff, 0.6)
  sun.position.set(0, sunHeight, 0)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.radius = 4
  const shadowReach = reach * 1.5
  Object.assign(sun.shadow.camera, {
    left: -shadowReach,
    right: shadowReach,
    top: shadowReach,
    bottom: -shadowReach,
    near: 0.01,
    far: sunHeight - floor.position.y + 1,
  })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun)
  model.traverse((object) => {
    object.castShadow = true
  })

  const shadowFloor = new Mesh(new PlaneGeometry(reach * 3, reach * 3), new ShadowMaterial({ opacity: 0.35 }))
  shadowFloor.rotation.x = -Math.PI / 2
  shadowFloor.position.y = floor.position.y - size.y * 0.01
  shadowFloor.receiveShadow = true
  scene.add(shadowFloor)

  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  host.appendChild(renderer.domElement)

  scene.environment = roomEnvironment(renderer)

  const distance = reach * 10
  const camera = new OrthographicCamera()
  camera.position.copy(isometricDirection).multiplyScalar(distance)
  camera.lookAt(0, 0, 0)
  camera.near = 0.01
  camera.far = distance * 2
  // Framing every combined extreme leaves the vehicle small at rest, so zoom in and let the furthest combinations clip.
  camera.zoom = 1.8
  camera.updateMatrixWorld()
  const projected = points.map((point) => point.clone().applyMatrix4(camera.matrixWorldInverse))
  const halfWidth = Math.max(...projected.map((point) => Math.abs(point.x)))
  const halfHeight = Math.max(...projected.map((point) => Math.abs(point.y)))

  const render = (): void => renderer.render(scene, camera)

  const resize = (): void => {
    const { clientWidth: width, clientHeight: height } = host
    if (width === 0 || height === 0) return
    const aspect = width / height
    const top = Math.max(halfHeight, halfWidth / aspect) * framingMargin
    Object.assign(camera, { top, bottom: -top, left: -top * aspect, right: top * aspect })
    camera.updateProjectionMatrix()
    renderer.setSize(width, height)
    render()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  // Each command plays as its own pulse and the pulses add up, so motions commanded one after another combine instead
  // of the newer one cutting the older one short.
  let animations: MotionAnimation[] = []
  let frame: number | undefined
  let lastTick: number | undefined

  // Propellers keep turning while the vehicle rests, so a model that has them keeps being drawn.
  const propellers = propellersOf(model)
  // Wheels roll by however far the pose moved since the last frame, so they turn back as the vehicle returns to rest.
  const wheels = wheelsOf(model)
  let wheelPose = { surge: 0, yaw: 0 }
  let throttleLevel = 0.5
  const controlSurfaces = controlSurfacesOf(model).map((surface) => ({
    ...surface,
    rest: surface.node.quaternion.clone(),
  }))

  const tick = (now: number): void => {
    animations = animations.filter((animation) => now - animation.start < motionDurationMs)
    // ponytail: the idle spin redraws the shadowed scene at 30 fps; freeze the shadow map while idle if that costs too much.
    const frameIntervalMs = isThrottled && throttleLevel > 0 ? throttledFrameIntervalMs : idleFrameIntervalMs
    if (animations.length === 0 && lastTick !== undefined && now - lastTick < frameIntervalMs) {
      frame = requestAnimationFrame(tick)
      return
    }
    const offsets: MotionOffsets = {}
    animations.forEach(({ motion, direction, start }) => {
      // Out to the full amplitude and back, easing away from rest, through the turn and into rest again.
      const pulse = 0.5 - 0.5 * Math.cos((2 * Math.PI * (now - start)) / motionDurationMs)
      offsets[motion] = (offsets[motion] ?? 0) + direction * pulse
    })
    poseMatrix(size, offsets).decompose(pivot.position, pivot.quaternion, pivot.scale)
    const pose = { surge: size.z * offsetOf(offsets, 'surge'), yaw: rotationAmplitude * offsetOf(offsets, 'yaw') }
    rollWheels(wheels, pose.surge - wheelPose.surge, pose.yaw - wheelPose.yaw)
    wheelPose = pose
    const elapsedSeconds = lastTick === undefined ? 0 : (now - lastTick) / 1000
    const throttle = Math.min(1, Math.max(0, throttleLevel + throttleMotionSwing * offsetOf(offsets, 'throttle')))
    const commanded = idlePropellerSpeed * (animations.length > 0 ? commandedPropellerSpeedFactor : 1)
    const turned = (isThrottled ? fullThrottlePropellerSpeed * throttle : commanded) * elapsedSeconds
    const step = isThrottled ? Math.min(turned, maxThrottledPropellerStep) : turned
    propellers.forEach(({ node, spin }) => node.rotateY(spin * step))
    // Pitch is positive nose down, which the elevators give with their trailing edges down; rolling right raises the
    // right aileron and lowers the left; the rudder swings to the side the nose is to go.
    controlSurfaces.forEach(({ node, kind, side, rest }) => {
      const commands = { aileron: -side * offsetOf(offsets, 'roll'), elevator: -offsetOf(offsets, 'pitch') }
      const command = kind === 'rudder' ? offsetOf(offsets, 'yaw') : commands[kind]
      node.quaternion
        .copy(rest)
        .multiply(new Quaternion().setFromAxisAngle(hingeAxis, controlSurfaceAmplitude * command))
    })
    lastTick = now
    render()
    frame = animations.length > 0 || propellers.length > 0 ? requestAnimationFrame(tick) : undefined
  }
  if (propellers.length > 0) frame = requestAnimationFrame(tick)

  return {
    play: (motion, direction) => {
      if (direction === 0) return
      animations.push({ motion, direction, start: performance.now() })
      frame ??= requestAnimationFrame(tick)
    },
    setThrottle: (level) => {
      throttleLevel = Math.min(1, Math.max(0, level))
    },
    dispose: () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      animations = []
      observer.disconnect()
      disposeObject(scene)
      sun.shadow.dispose()
      scene.environment?.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
