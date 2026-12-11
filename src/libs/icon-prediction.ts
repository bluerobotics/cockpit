import type { Predictor } from 'gpu-icons-search'

let predictorPromise: Promise<Predictor | undefined> | undefined

const getPredictor = (): Promise<Predictor | undefined> => {
  predictorPromise ??= import('gpu-icons-search')
    // A browser can expose WebGPU without a usable GPU, so fall back to the CPU backend
    .then(({ createPredictor }) => createPredictor({ backend: 'webgpu' }).catch(() => createPredictor()))
    .catch((error) => {
      console.error('Icon prediction unavailable, falling back to text search only.', error)
      return undefined
    })
  return predictorPromise
}

const MAX_ICON_RESULTS = 50

let aliasesPromise: Promise<Record<string, string[]>> | undefined

// Loaded on first search so the 195 KB alias table stays out of the main bundle
const getAliases = (): Promise<Record<string, string[]>> => {
  aliasesPromise ??= import('@/assets/mdi-icon-aliases.json')
    .then((module) => module.default)
    .catch((error) => {
      console.error('Icon aliases unavailable, searching icon names only.', error)
      return {}
    })
  return aliasesPromise
}

const predictRelatedIconWords = async (query: string): Promise<[string, number][]> => {
  const predictor = await getPredictor()
  if (!predictor) return []
  try {
    return (await predictor.predict(query)).map(({ word, score }): [string, number] => [word.toLowerCase(), score])
  } catch (error) {
    console.error('Icon prediction failed, falling back to text search only.', error)
    return []
  }
}

/**
 * Finds the icons for a search query, best first, using the typed text, the MDI aliases of each icon and the
 * words the experimental gpu-icons-search model relates to the query.
 * @param {string} query What the user typed
 * @param {T[]} icons The icons to search
 * @param {(icon: T) => string} getName The MDI name of an icon
 * @param {(icon: T) => string} getExtra Extra text an icon should also match, like its label
 * @returns {Promise<T[]>} At most 50 icons, best match first
 */
export const findIcons = async <T>(
  query: string,
  icons: T[],
  getName: (icon: T) => string,
  getExtra: (icon: T) => string = () => ''
): Promise<T[]> => {
  const text = query.trim().toLowerCase()
  const [related, aliases] = await Promise.all([predictRelatedIconWords(text), getAliases()])
  const entries = icons.map((icon) => {
    const id = getName(icon).toLowerCase()
    const short = id.replace(/^mdi-/, '')
    const alias = [...(aliases[short] ?? []), getExtra(icon).toLowerCase()].join(' ')
    return { icon, id, tokens: short.split('-'), alias, aliasTokens: new Set(alias.split(/[\s-]+/)) }
  })
  // An exact word of the name beats a part of it, which beats an alias; weights picked by hand on a synthetic benchmark
  const strength = (entry: (typeof entries)[number], word: string): number => {
    if (entry.tokens.includes(word)) return 1
    if (entry.id.includes(word)) return 0.6
    if (entry.aliasTokens.has(word)) return 0.4
    return entry.alias.includes(word) ? 0.25 : 0
  }
  return entries
    .map((entry) => {
      const total = related.reduce((sum, [word, weight]) => sum + weight * strength(entry, word), strength(entry, text))
      return { entry, score: total }
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.length - b.entry.id.length)
    .slice(0, MAX_ICON_RESULTS)
    .map(({ entry }) => entry.icon)
}
