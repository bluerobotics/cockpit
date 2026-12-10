import { describe, expect, it } from 'vitest'

import { findIcons } from '@/libs/icon-prediction'

describe('findIcons', () => {
  const icons = ['mdi-delete-sweep-outline', 'mdi-trash-can', 'mdi-trash-can-outline', 'mdi-home']

  it('ranks an exact word of the name above a longer match', async () => {
    expect((await findIcons('trash', icons, (name) => name)).slice(0, 2)).toEqual([
      'mdi-trash-can',
      'mdi-trash-can-outline',
    ])
  })

  it('finds icons through their MDI aliases', async () => {
    expect(await findIcons('garbage', icons, (name) => name)).toContain('mdi-trash-can')
  })

  it('returns at most 50 icons', async () => {
    const many = Array.from({ length: 80 }, (_, i) => `mdi-star-${i}`)
    expect(await findIcons('star', many, (name) => name)).toHaveLength(50)
  })
})
