import { t } from 'ttag'
import { type Ref, ref } from 'vue'

import { openSnackbar } from '@/composables/snackbar'
import { type SeedUserOutcome, settingsManager } from '@/libs/settings-management'
import { usernameLabel } from '@/libs/username'

/**
 * Seeds a new user's settings, telling the operator when the source had nothing to copy
 * @returns {{ isSeeding: Ref<boolean>, seedNewUser: (username: string, source: string | null) => Promise<SeedUserOutcome> }}
 * The busy state, and the seeding call, which resolves to its outcome; an existing user is left to the caller
 */
export const useNewUserSeeding = (): {
  /**
   * Whether a seeding is in progress
   */
  isSeeding: Ref<boolean>
  /**
   * Seeds the user from the source user, or from the defaults when the source is null
   */
  seedNewUser: (username: string, source: string | null) => Promise<SeedUserOutcome>
} => {
  const isSeeding = ref(false)

  const seedNewUser = async (username: string, source: string | null): Promise<SeedUserOutcome> => {
    isSeeding.value = true
    try {
      const outcome = await settingsManager.seedNewUserSettings(username, source)
      if (outcome === 'no-source') {
        const sourceName = usernameLabel(source)
        const message = t`No settings of '${sourceName}' were found to copy. Pick another user or start from Cockpit's defaults.`
        openSnackbar({ message, variant: 'error', duration: 5000 })
      }
      if (outcome === 'vehicle-unreachable') {
        const sourceName = usernameLabel(source)
        const message = t`Could not reach the vehicle to copy the settings of '${sourceName}'. Check the connection and try again.`
        openSnackbar({ message, variant: 'error', duration: 5000 })
      }
      return outcome
    } finally {
      isSeeding.value = false
    }
  }

  return { isSeeding, seedNewUser }
}
