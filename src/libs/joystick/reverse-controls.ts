import { type VehicleMotion } from '@/libs/joystick/stick-modes'

/**
 * Every motion a vehicle can move along, in the order the settings list them.
 *
 * A reversed vehicle moves along the same motions, in the opposite direction: it is the pilot who has to think in
 * terms of the motion, not of the stick axis, because the axis that commands `surge` on a Sub commands `yaw` on a
 * Rover.
 */
export const allReversibleMotions: VehicleMotion[] = ['surge', 'sway', 'heave', 'yaw']

/**
 * The motions a reversed vehicle flips unless the pilot says otherwise.
 *
 * Only the horizontal translation ones: a vehicle keeps climbing when the stick is pushed up and keeps turning the
 * same way, which is what a pilot flying a reversed vehicle expects, and reversing the climb of a Sub would dive on
 * a command meant to surface.
 */
export const defaultReversedMotions: VehicleMotion[] = ['surge', 'sway']

/**
 * Reads the motions the pilot selected to reverse from the stored value of the data-lake variable.
 *
 * The variable holds a comma-separated list, which is what a text widget and the action that cycles it can write
 * without the user learning a syntax. An empty value keeps the defaults, so a fresh install reverses the same
 * motions it always did, and an unknown motion is dropped rather than failing the whole value.
 * @param {string | number | boolean | undefined} stored Value of the data-lake variable
 * @returns {VehicleMotion[]} The selected motions, or the defaults when nothing usable is stored
 */
export const reversedMotionsFrom = (stored: string | number | boolean | undefined): VehicleMotion[] => {
  if (typeof stored !== 'string') return defaultReversedMotions
  const motions = stored
    .split(',')
    .map((motion) => motion.trim().toLowerCase())
    .filter((motion): motion is VehicleMotion => allReversibleMotions.includes(motion as VehicleMotion))
  // 'none' is a deliberate choice to reverse nothing, which an empty list would otherwise turn back into the
  // defaults. It is stored so that the pilot can fly a vehicle whose sticks must stay as they are.
  if (motions.length === 0 && stored.trim().toLowerCase() !== 'none') return defaultReversedMotions
  return motions
}

/**
 * Writes the motions to reverse as the value of the data-lake variable.
 * @param {VehicleMotion[]} motions Motions to reverse
 * @returns {string} The value to store
 */
export const reversedMotionsValue = (motions: VehicleMotion[]): string =>
  motions.length === 0 ? 'none' : motions.join(',')

/**
 * The combination the cycle action moves to: the defaults, then each motion alone, then nothing.
 *
 * A button can only step through a list, so the list is the useful choices rather than every subset: the defaults are
 * where most vehicles live, one motion at a time covers a pilot whose vehicle only needs one axis flipped, and
 * nothing is there so the action can also undo itself without leaving the reversed controls on a set the pilot did
 * not choose.
 * @param {VehicleMotion[]} current Motions reversed today
 * @returns {VehicleMotion[]} The motions to reverse next
 */
export const nextMotionsToReverse = (current: VehicleMotion[]): VehicleMotion[] => {
  const same = (a: VehicleMotion[], b: VehicleMotion[]): boolean =>
    a.length === b.length && a.every((motion) => b.includes(motion))
  const choices = [defaultReversedMotions, ...allReversibleMotions.map((motion) => [motion]), []]
  const index = choices.findIndex((choice) => same(choice, current))
  return choices[(index + 1) % choices.length]
}

/**
 * Inverts the axes that command a motion the pilot selected to reverse, leaving every other axis untouched.
 *
 * The motion each axis commands depends on the vehicle type (on a Rover the y axis steers and z drives), so the
 * caller passes the motion for each axis from the same table the rest of the joystick code uses, instead of this
 * reading the axis name. An unknown motion is left alone, which is what makes an unrecognised vehicle fly normally.
 * @param {number[]} axes Axis readings, each -1 to 1
 * @param {(VehicleMotion | undefined)[]} motions The motion each axis commands, by axis index
 * @param {VehicleMotion[]} reversed The motions to reverse
 * @returns {number[]} The readings, with the reversed motions flipped
 */
export const invertReversedAxes = (
  axes: number[],
  motions: (VehicleMotion | undefined)[],
  reversed: VehicleMotion[] = defaultReversedMotions
): number[] =>
  axes.map((value, index) => {
    const motion = motions[index]
    // `0 + -0` and `-0` compare equal to `0` in every reading a consumer does, but `-0` leaks into JSON and
    // equality checks, so a neutral axis stays a plain 0.
    return motion !== undefined && reversed.includes(motion) && value !== 0 ? -value : value
  })
