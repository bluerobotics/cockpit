import type { VehicleAttitudeRenderer } from '@/libs/map/vehicle-attitude-model'

// The canvas overhangs the 64 px marker by 26.5% so the model reads larger than the vehicle pictures.
const vehicleAttitudeModelSizePx = 64 * 1.265

/**
 * A model loaded for every canvas showing it, so several maps share one download and one WebGL context.
 */
interface PooledModel {
  /** Canvases showing the model, each with what to call if the model cannot be drawn. */
  canvases: Map<HTMLCanvasElement, () => void>
  /** The renderer, once the model has loaded. */
  renderer?: VehicleAttitudeRenderer
}

const pool = new Map<string, PooledModel>()
// Kept for the session, so a device without WebGL does not download and retry a model every time a map mounts.
const failedModelUrls = new Set<string>()
const visibleCanvases = new Set<Element>()
let visibilityObserver: IntersectionObserver | undefined
const renderSizePx = vehicleAttitudeModelSizePx * Math.min(window.devicePixelRatio, 2)
// Below this change the tilt is not visible at marker size, so telemetry jitter does not cost a render.
const redrawThresholdRad = (0.5 * Math.PI) / 180

const propellerWindDownMs = 2000
// Half the joystick preview's rate: at marker size the spin reads the same, for half the renders over an armed flight.
const spinFrameIntervalMs = 1000 / 15

// Below these the wheels are left still, so GPS and gyro noise on a parked rover does not keep them creeping.
const minDrivingSpeed = 0.1
const minTurningRate = (3 * Math.PI) / 180

let attitude = { roll: 0, pitch: 0 }
let motion = { speed: 0, yawRate: 0 }
let armed = false
let disarmedAt: number | undefined
let frame: number | undefined
let lastSpin: number | undefined

// Full speed while armed, then easing out to a stop after disarming, the way a freewheeling propeller winds down.
const propellerSpeedFactor = (now: number): number => {
  if (armed) return 1
  if (disarmedAt === undefined) return 0
  return Math.max(0, 1 - (now - disarmedAt) / propellerWindDownMs) ** 2
}

const hasPropellers = (): boolean => [...pool.values()].some(({ renderer }) => renderer?.hasPropellers)
const hasWheels = (): boolean => [...pool.values()].some(({ renderer }) => renderer?.hasWheels)

// Wheels only roll under power: a disarmed rover being carried or towed reports a speed too.
const isDriving = (): boolean => armed && (motion.speed !== 0 || motion.yawRate !== 0) && hasWheels()

// While the propellers or wheels turn the models keep being drawn, but only into markers on screen: an armed flight
// with every marker panned away or behind another view costs no renders.
const drawAll = (now: number): void => {
  frame = undefined
  const speedFactor = propellerSpeedFactor(now)
  if (speedFactor === 0) disarmedAt = undefined
  // With no marker on screen there is nothing to draw into, and the next drawn frame starts the motion afresh.
  if (visibleCanvases.size === 0) {
    lastSpin = undefined
    return
  }
  const spinning = speedFactor > 0 && hasPropellers()
  const driving = isDriving()
  const moving = spinning || driving
  if (moving && lastSpin !== undefined && now - lastSpin < spinFrameIntervalMs) {
    frame = requestAnimationFrame(drawAll)
    return
  }
  // A stopped propeller has a speed factor of 0, so the spin needs no guard of its own.
  const elapsedSeconds = lastSpin === undefined ? 0 : (now - lastSpin) / 1000
  const spinSeconds = elapsedSeconds * speedFactor
  const drivenSeconds = driving ? elapsedSeconds : 0
  lastSpin = moving ? now : undefined
  pool.forEach(({ renderer, canvases }) => {
    const targets = [...canvases.keys()].filter((canvas) => visibleCanvases.has(canvas))
    if (targets.length === 0 || renderer === undefined) return
    const { roll, pitch } = attitude
    renderer.draw(roll, pitch, targets, spinSeconds, motion.speed * drivenSeconds, motion.yawRate * drivenSeconds)
    targets.forEach((canvas) => (canvas.dataset.drawn = ''))
  })
  if (moving) frame = requestAnimationFrame(drawAll)
}

const scheduleDraw = (): void => {
  if (pool.size > 0) frame ??= requestAnimationFrame(drawAll)
}

const observeVisibility = (canvas: HTMLCanvasElement): void => {
  visibilityObserver ??= new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      if (isIntersecting) visibleCanvases.add(target)
      else visibleCanvases.delete(target)
    })
    scheduleDraw()
  })
  visibilityObserver.observe(canvas)
}

const failCanvases = (entry: PooledModel): void => [...entry.canvases.values()].forEach((onFailure) => onFailure())

const load = async (modelUrl: string, entry: PooledModel, sizePx: number): Promise<void> => {
  try {
    const { createVehicleAttitudeRenderer } = await import('@/libs/map/vehicle-attitude-model')
    // A lost context is usually transient (a GPU reset, too many contexts), so unlike a failed load it is not
    // remembered, and the next map mount tries a fresh renderer.
    const renderer = await createVehicleAttitudeRenderer(modelUrl, sizePx, () => failCanvases(entry))
    if (pool.get(modelUrl) !== entry) return renderer.dispose()
    entry.renderer = renderer
    scheduleDraw()
  } catch (error) {
    console.error('Could not draw the vehicle model on the map.', error)
    failedModelUrls.add(modelUrl)
    failCanvases(entry)
  }
}

/**
 * Sets the attitude every vehicle model is drawn at, redrawing them on the next frame if it changed visibly.
 * @param {number} roll - Roll in radians, positive with the right side down.
 * @param {number} pitch - Pitch in radians, positive with the nose up.
 */
export const setVehicleModelAttitude = (roll: number, pitch: number): void => {
  const changed =
    Math.abs(roll - attitude.roll) >= redrawThresholdRad || Math.abs(pitch - attitude.pitch) >= redrawThresholdRad
  if (!changed) return
  attitude = { roll, pitch }
  scheduleDraw()
}

/**
 * Sets how the vehicle is moving over the ground, which rolls the wheels of every model that has them while it is
 * armed: both sides together for the speed, and against each other for the turn.
 * @param {number} speed - Ground speed in metres per second.
 * @param {number} yawRate - Turn rate in radians per second, positive to the right.
 */
export const setVehicleModelMotion = (speed: number, yawRate: number): void => {
  // ponytail: ground speed carries no sign, so a rover reversing shows its wheels rolling forward; read the body-frame
  // velocity instead if that ever matters.
  motion = {
    speed: Math.abs(speed) < minDrivingSpeed ? 0 : speed,
    yawRate: Math.abs(yawRate) < minTurningRate ? 0 : yawRate,
  }
  if (isDriving()) scheduleDraw()
}

/**
 * Sets whether the vehicle is armed, which keeps the propellers of every model that has them turning, and winds them
 * down once it disarms.
 * @param {boolean} isArmed - Whether the vehicle is armed.
 */
export const setVehicleModelArmed = (isArmed: boolean): void => {
  if (isArmed === armed) return
  armed = isArmed
  disarmedAt = isArmed ? undefined : performance.now()
  scheduleDraw()
}

/**
 * Starts drawing a vehicle model into a canvas, loading the model if no other canvas shows it yet.
 * @param {HTMLCanvasElement} canvas - Canvas to draw into; its pixel size is set here.
 * @param {string} modelUrl - URL of the vehicle's glTF model.
 * @param {() => void} onFailure - Called if the model cannot be drawn, so the caller can show something else.
 * @param {number} scale - How much larger than the standard marker size the model is drawn, the same for every
 * canvas showing that model.
 * @returns {() => void} Stops drawing into the canvas, releasing the model once no canvas shows it.
 */
export const attachVehicleModel = (
  canvas: HTMLCanvasElement,
  modelUrl: string,
  onFailure: () => void,
  scale = 1
): (() => void) => {
  if (failedModelUrls.has(modelUrl)) {
    onFailure()
    return () => undefined
  }
  const sizePx = Math.round(renderSizePx * scale)
  canvas.width = sizePx
  canvas.height = sizePx
  canvas.style.scale = String(scale)

  let entry = pool.get(modelUrl)
  if (entry === undefined) {
    entry = { canvases: new Map() }
    pool.set(modelUrl, entry)
    load(modelUrl, entry, sizePx)
  }
  entry.canvases.set(canvas, onFailure)
  observeVisibility(canvas)
  scheduleDraw()

  const attached = entry
  return () => {
    attached.canvases.delete(canvas)
    visibilityObserver?.unobserve(canvas)
    visibleCanvases.delete(canvas)
    delete canvas.dataset.drawn
    canvas.style.scale = ''
    if (attached.canvases.size > 0) return
    attached.renderer?.dispose()
    if (pool.get(modelUrl) === attached) pool.delete(modelUrl)
    if (pool.size > 0) return
    // Nothing tracks the vehicle while no map shows it, so the next map starts from a parked vehicle, not a stale one.
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    lastSpin = undefined
    armed = false
    disarmedAt = undefined
    motion = { speed: 0, yawRate: 0 }
  }
}
