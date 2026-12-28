import { type JoystickProtocolActionsMapping, CockpitModifierKeyOption } from '@/types/joystick'

import { actionDisplayName } from './protocols/cockpit-actions'
import { otherAvailableActions } from './protocols/other'

type ButtonMappingMatch = {
  /** Zero-based button number shown in the mapping table */
  button: number
  /** Layer containing this assignment */
  modifier: CockpitModifierKeyOption
  /** Action name as displayed in the mapping editor */
  name: string
  /** Optional label supplied by the operator */
  label?: string
}

/**
 * Finds assigned buttons across modifier layers without changing the active layer.
 * @param {JoystickProtocolActionsMapping['buttonsCorrespondencies']} mappings - The selected profile's button assignments
 * @param {string} query - Part of an action name or custom label, or blank for all assignments
 * @returns {ButtonMappingMatch[]} Matching buttons in layer and button order
 */
export const findButtonMappings = (
  mappings: JoystickProtocolActionsMapping['buttonsCorrespondencies'],
  query: string
): ButtonMappingMatch[] => {
  const search = query.trim().toLowerCase()
  const matches: ButtonMappingMatch[] = []

  for (const modifier of Object.values(CockpitModifierKeyOption)) {
    for (const [button, mapping] of Object.entries(mappings[modifier] ?? {})) {
      if (!mapping?.action || mapping.action.id === otherAvailableActions.no_function.id) continue

      const name = String(actionDisplayName(mapping.action) ?? mapping.action.id)
      const label = typeof mapping.label === 'string' ? mapping.label.trim() : undefined
      if (name.toLowerCase().includes(search) || label?.toLowerCase().includes(search)) {
        matches.push({ button: Number(button), modifier, name, label })
      }
    }
  }

  return matches
}
