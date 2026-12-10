import { z } from 'zod'

import { bytesPerTexel, earthRadius, meshPageSide, paletteBytes } from '@/libs/map/external-map-mesh-layout'

/**
 * The id that external software gives a map mesh, so that it can replace or remove the mesh later. Every sender shares
 * the same ids, so prefix it with the sender's name (e.g. `my-extension-scan`) to keep two extensions from replacing
 * each other's meshes.
 */
const externalMapMeshIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single dashes.')

/**
 * Version of the map mesh commands. It is bumped only when a change would break senders written for an older version;
 * new optional fields do not bump it, since unknown fields are ignored.
 */
const externalMapMeshApiVersion = 1

/**
 * Texel formats a mesh's strips can have
 */
const externalMapMeshTexelFormats = ['r8', 'rgba8'] as const

// What a write carries for each quad besides its strip and its optional tint: 8 float64 corners and, unless omitted,
// 8 float32 uv.
const quadCornerAndUvBytes = 8 * 8 + 8 * 4

/**
 * Limits on what a sender can ask of the map meshes
 */
export const externalMapMeshLimits = {
  /**
   * Maximum number of quads a mesh can hold
   */
  maxCapacity: 1 << 20,
  /**
   * Maximum number of quads one `cockpit:setMapMeshQuads` can write
   */
  maxQuadsPerMessage: 4096,
  /**
   * Maximum bytes of array data in one message, before base64 encoding. Larger messages make decoding and validating
   * them a long task on the main thread.
   */
  maxMessageBytes: 2 * 1024 * 1024,
  /**
   * Maximum width and height of a quad's texel strip: WebGL2's guaranteed MAX_TEXTURE_SIZE, so every strip fits a
   * texture page on every device
   */
  maxTexelSide: meshPageSide,
  /**
   * Maximum texel bytes of a quad's strip (width × height × bytes per texel), so that one untinted quad with its
   * corners and uv fits in a message. A tint takes 4 bytes more, and a batch of quads is held to `maxMessageBytes`.
   */
  maxStripBytes: 2 * 1024 * 1024 - quadCornerAndUvBytes,
} as const

const {
  maxCapacity: maxMeshCapacity,
  maxQuadsPerMessage: maxMeshWriteQuads,
  maxMessageBytes: maxMeshMessageBytes,
  maxTexelSide: maxStripSide,
  maxStripBytes,
} = externalMapMeshLimits
// Guards the GPU: a million quads spanning the screen at high zoom would be a million full-screen fills.
const maxQuadDiagonalMetres = 20_000
const maxMeshLatitude = 85.05
const metresPerDegree = (Math.PI / 180) * earthRadius

type TypedArrayConstructor = Float64ArrayConstructor | Float32ArrayConstructor | Uint8ArrayConstructor

// Not yet in TypeScript's lib, nor in the older browsers the Lite build may run in.
const uint8ArrayWithBase64 = Uint8Array as Uint8ArrayConstructor &
  Partial<Record<'fromBase64', (base64: string) => Uint8Array>>

// Takes what zod's z.base64() took: whole groups of 4 characters that atob accepts. fromBase64 skips the same
// whitespace and refuses the same strings once the length is checked.
const decodeBase64 = (base64: string): Uint8Array | undefined => {
  if (base64.length % 4 !== 0) return undefined
  try {
    if (uint8ArrayWithBase64.fromBase64) return uint8ArrayWithBase64.fromBase64(base64)
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return undefined
  }
}

// Typed arrays arrive as-is through postMessage, and as base64 of their little-endian bytes through WebSocket JSON,
// since validating a JSON array of a million numbers element by element takes hundreds of milliseconds.
const base64Of = <T extends TypedArrayConstructor>(TypedArray: T): z.ZodType<InstanceType<T>, string> =>
  z
    .string()
    .max(Math.ceil(maxMeshMessageBytes / 3) * 4)
    .transform((base64, context) => {
      // Validated here rather than by z.base64(), which decodes the whole string just to check it.
      const bytes = decodeBase64(base64)
      if (!bytes) {
        context.addIssue({ code: 'invalid_format', format: 'base64' })
        return z.NEVER
      }
      if (bytes.length % TypedArray.BYTES_PER_ELEMENT !== 0) {
        context.addIssue({ code: 'custom', message: `Needs a multiple of ${TypedArray.BYTES_PER_ELEMENT} bytes.` })
        return z.NEVER
      }
      return new TypedArray(bytes.buffer) as InstanceType<T>
    })

// A string can only be base64, so it is told why the last branch, base64, refused it; other values get the types.
const expected =
  (message: string) =>
  (issue: z.core.$ZodRawIssue): string | undefined =>
    issue.code === 'invalid_union' && typeof issue.input === 'string' ? issue.errors.at(-1)?.[0]?.message : message

const typedArrayOrBase64 = <T extends TypedArrayConstructor>(
  TypedArray: T
): z.ZodType<InstanceType<T>, InstanceType<T> | string> =>
  z.union([z.instanceof(TypedArray), base64Of(TypedArray)], {
    error: expected(`Expected a ${TypedArray.name} or base64 of its bytes.`),
  })

// Also takes the Uint8ClampedArray of a canvas's getImageData, as a Uint8Array over the same bytes.
const bytesOrBase64: z.ZodType<Uint8Array, Uint8Array | Uint8ClampedArray | string> = z.union(
  [
    z.instanceof(Uint8Array),
    z.instanceof(Uint8ClampedArray).transform((bytes) => new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length)),
    base64Of(Uint8Array),
  ],
  { error: expected('Expected a Uint8Array or Uint8ClampedArray, or base64 of its bytes.') }
)

const paletteSchema = bytesOrBase64.refine((palette) => palette.length === paletteBytes, {
  message: `A palette has 256 RGBA entries, ${paletteBytes} bytes.`,
})

/**
 * A mesh of textured quads that external software draws on Cockpit's maps, for imagery sent many times a second. It has
 * `capacity` slots the sender writes quads into, each quad carrying its own `width` x `height` strip of texels. A mesh
 * is kept in memory only: the sender re-sends it to a Cockpit that connects later.
 */
const externalMapMeshSchema = z
  .object({
    id: externalMapMeshIdSchema,
    name: z.string().min(1),
    capacity: z.number().int().min(1).max(maxMeshCapacity),
    texels: z.object({
      format: z.enum(externalMapMeshTexelFormats),
      width: z.number().int().min(1).max(maxStripSide),
      height: z.number().int().min(1).max(maxStripSide),
    }),
    // Left unset when omitted, so a mesh set again can keep the filter and opacity it has.
    filter: z.enum(['nearest', 'linear']).optional(),
    // 256 RGBA entries, straight alpha, that r8 texels index into. Left unset when omitted, like the filter, so a mesh
    // set again keeps its palette, while a new mesh defaults to an opaque gray ramp.
    palette: paletteSchema.optional(),
    opacity: z.number().min(0).max(1).optional(),
  })
  .refine((mesh) => mesh.palette === undefined || mesh.texels.format === 'r8', {
    message: 'Only r8 meshes have a palette.',
    path: ['palette'],
  })
  .refine(({ texels }) => texels.width * texels.height * bytesPerTexel[texels.format] <= maxStripBytes, {
    message: `A strip, with its quad's corners and uv, must fit in a message of ${maxMeshMessageBytes} bytes.`,
    path: ['texels'],
  })

const meshQuadsShape = {
  id: externalMapMeshIdSchema,
  // Omitted to write after the previous write, wrapping around at the mesh's capacity.
  first: z.number().int().min(0).optional(),
  // Longitude and latitude of each quad's four corners, in ring order: 8 per quad.
  corners: typedArrayOrBase64(Float64Array),
  // Texel coordinates of each corner inside the quad's own strip, texel centers at +0.5: 8 per quad. Omitted to draw
  // every quad upright over its strip, its corners at (0, 0), (width, 0), (width, height) and (0, height).
  uv: typedArrayOrBase64(Float32Array).optional(),
  // Each quad's strip, row by row: width * height * bytes per texel per quad.
  texels: bytesOrBase64,
  // RGBA, straight alpha, multiplied into each quad's color: 4 per quad.
  tint: bytesOrBase64.optional(),
}

type MeshQuads = z.output<z.ZodObject<typeof meshQuadsShape>>

const quadDiagonals = [
  [0, 2],
  [1, 3],
] as const

const cornerProblem = (corners: Float64Array, quad: number): string | undefined => {
  const at = quad * 8
  for (let corner = 0; corner < 4; corner++) {
    const lon = corners[at + corner * 2]
    const lat = corners[at + corner * 2 + 1]
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return 'has a corner that is not a finite number'
    if (Math.abs(lon) > 180) return 'has a longitude outside [-180, 180]'
    if (Math.abs(lat) > maxMeshLatitude) return `has a latitude beyond ±${maxMeshLatitude}`
  }
  const latitudeScale = Math.cos(((corners[at + 1] + corners[at + 5]) / 2) * (Math.PI / 180))
  for (const [a, b] of quadDiagonals) {
    const east = (corners[at + b * 2] - corners[at + a * 2]) * latitudeScale
    const north = corners[at + b * 2 + 1] - corners[at + a * 2 + 1]
    if (Math.hypot(east, north) * metresPerDegree > maxQuadDiagonalMetres) {
      return `is more than ${maxQuadDiagonalMetres / 1000} km across`
    }
  }
  return undefined
}

// One pass over every quad, reporting only the first problem, so a malformed write costs no more than a valid one.
const validateMeshQuads = (quads: MeshQuads, context: z.core.$RefinementCtx<MeshQuads>): void => {
  const count = quads.corners.length / 8
  const issue = (path: string, message: string): void => context.addIssue({ code: 'custom', path: [path], message })
  if (!Number.isInteger(count) || count < 1) return issue('corners', 'Needs 8 numbers, 4 lon/lat pairs, per quad.')
  if (count > maxMeshWriteQuads) return issue('corners', `A message writes at most ${maxMeshWriteQuads} quads.`)
  if (quads.uv && quads.uv.length !== count * 8)
    return issue('uv', `Needs 8 numbers per quad, ${count * 8} for ${count} quads.`)
  if (quads.tint && quads.tint.length !== count * 4)
    return issue('tint', `Needs 4 bytes per quad (${count * 4} for ${count} quads).`)
  const bytes =
    quads.corners.byteLength + (quads.uv?.byteLength ?? 0) + quads.texels.byteLength + (quads.tint?.byteLength ?? 0)
  if (bytes > maxMeshMessageBytes) return issue('texels', `A message carries at most ${maxMeshMessageBytes} bytes.`)
  for (let quad = 0; quad < count; quad++) {
    const problem = cornerProblem(quads.corners, quad)
    if (problem) return issue('corners', `Quad ${quad} ${problem}.`)
    if (!quads.uv) continue
    for (let i = quad * 8; i < quad * 8 + 8; i++) {
      if (!Number.isFinite(quads.uv[i])) return issue('uv', `Quad ${quad} has a uv that is not a finite number.`)
    }
  }
}

/**
 * Id a sender attaches to a map mesh command so that Cockpit answers it: a string of 1 to 256 characters or an integer,
 * echoed back in the answer as it was sent
 */
export const externalMapRequestIdSchema = z.union([z.string().min(1).max(256), z.number().int()])

/**
 * A valid `requestId`
 */
export type ExternalMapRequestId = z.output<typeof externalMapRequestIdSchema>

const requestId = externalMapRequestIdSchema.optional()

/**
 * Commands external software (embedded iframes, WebSocket servers) can send to manage map meshes.
 */
export const externalMapMeshCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('cockpit:setMapMesh'), requestId, mesh: externalMapMeshSchema }),
  z.object({ type: z.literal('cockpit:setMapMeshQuads'), requestId, ...meshQuadsShape }).superRefine(validateMeshQuads),
  z.object({
    type: z.literal('cockpit:removeMapMeshQuads'),
    requestId,
    id: externalMapMeshIdSchema,
    first: z.number().int().min(0),
    count: z.number().int().min(1).max(maxMeshCapacity),
  }),
  z.object({ type: z.literal('cockpit:clearMapMesh'), requestId, id: externalMapMeshIdSchema }),
  z.object({ type: z.literal('cockpit:removeMapMesh'), requestId, id: externalMapMeshIdSchema }),
  z.object({ type: z.literal('cockpit:getMapCapabilities'), requestId: externalMapRequestIdSchema }),
])

/**
 * A validated map mesh command from external software
 */
export type ExternalMapMeshCommand = z.output<typeof externalMapMeshCommandSchema>

/**
 * Map mesh as external software sends it
 */
export type ExternalMapMesh = z.input<typeof externalMapMeshSchema>

/**
 * A validated map mesh from external software
 */
export type ValidatedMapMesh = z.output<typeof externalMapMeshSchema>

/**
 * Quads external software writes into a map mesh, as it sends them
 */
export type ExternalMapMeshQuads = Omit<z.input<z.ZodObject<typeof meshQuadsShape>>, 'id'>

/**
 * Validated quads written into a map mesh
 */
export type ValidatedMapMeshQuads = Omit<MeshQuads, 'id'>

/**
 * Cockpit's answer to a map mesh command that carried a `requestId`. Commands without one are never answered.
 */
export interface ExternalMapMeshResult {
  /**
   * Kind of message
   */
  type: 'cockpit:mapMeshResult'
  /**
   * The command's `requestId`
   */
  requestId: ExternalMapRequestId
  /**
   * Id of the mesh the command was for, or an empty string if it had none
   */
  id: string
  /**
   * Whether the command was applied. Meshes are kept even where they cannot be drawn.
   */
  ok: boolean
  /**
   * Why the command was rejected
   */
  error?: string
  /**
   * Machine-readable reason for the rejection: `owner` when the mesh belongs to another sender, `budget` when a
   * `cockpit:setMapMesh` would push the total reserved by all meshes past `budgetBytes`
   */
  code?: 'owner' | 'budget'
  /**
   * On a budget refusal, the bytes all meshes reserve now, the refused mesh's current definition included (the
   * capabilities' `usedBytes`). The mesh can reserve at most the larger of `previousBytes` and
   * `budgetBytes - usedBytes + previousBytes`.
   */
  usedBytes?: number
  /**
   * Bytes the refused mesh's current definition reserves, 0 for a new id
   */
  previousBytes?: number
  /**
   * Bytes the refused mesh would reserve for its full capacity, replacing `previousBytes`
   */
  requestedBytes?: number
  /**
   * Most bytes all meshes together can reserve; sent with budget refusals
   */
  budgetBytes?: number
  /**
   * First slot a `cockpit:setMapMeshQuads` wrote
   */
  first?: number
  /**
   * How many slots it wrote, from `first` on, wrapping around at the capacity
   */
  count?: number
  /**
   * Slot the next `cockpit:setMapMeshQuads` without `first` writes at, while the mesh exists
   */
  head?: number
  /**
   * Slots the mesh holds, while it exists
   */
  capacity?: number
}

/**
 * What this Cockpit offers external software drawing map meshes, answering `cockpit:getMapCapabilities`
 */
export interface ExternalMapCapabilities {
  /**
   * Kind of message
   */
  type: 'cockpit:mapCapabilities'
  /**
   * The query's `requestId`
   */
  requestId: ExternalMapRequestId
  /**
   * Map meshes
   */
  meshes: typeof externalMapMeshLimits & {
    /**
     * Version of the mesh commands, {@link externalMapMeshApiVersion}
     */
    version: number
    /**
     * Whether this computer draws meshes. Without WebGL2, meshes are still kept and their commands answered, but
     * nothing is shown.
     */
    drawn: boolean
    /**
     * Most bytes all meshes together can reserve for their full capacity, past which `cockpit:setMapMesh` is refused
     */
    budgetBytes: number
    /**
     * Bytes all meshes together reserve for their full capacity now, however much of it is written. A snapshot: other
     * senders can reserve more before your next `cockpit:setMapMesh`.
     */
    usedBytes: number
    /**
     * Texel formats a mesh's strips can have
     */
    formats: (typeof externalMapMeshTexelFormats)[number][]
  }
}

/**
 * Sends a message back to the software a map command came from, through the same iframe or WebSocket
 */
export type ExternalMapReply = (message: ExternalMapMeshResult | ExternalMapCapabilities) => void

/**
 * Answers a `cockpit:getMapCapabilities`
 * @param {ExternalMapRequestId} queryId - The query's `requestId`
 * @param {boolean} drawn - Whether this computer draws meshes
 * @param {Pick<ExternalMapCapabilities['meshes'], 'budgetBytes' | 'usedBytes'>} budget - What all meshes together
 * can reserve, and reserve now
 * @returns {ExternalMapCapabilities} The answer
 */
export const externalMapCapabilities = (
  queryId: ExternalMapRequestId,
  drawn: boolean,
  budget: Pick<ExternalMapCapabilities['meshes'], 'budgetBytes' | 'usedBytes'>
): ExternalMapCapabilities => ({
  type: 'cockpit:mapCapabilities',
  requestId: queryId,
  meshes: {
    version: externalMapMeshApiVersion,
    drawn,
    ...externalMapMeshLimits,
    ...budget,
    formats: [...externalMapMeshTexelFormats],
  },
})

/**
 * Tells whether a message is meant as a map mesh command, before validating it.
 * @param {unknown} message - Message received from external software
 * @returns {boolean} Whether the message carries one of the map mesh command types
 */
export const isExternalMapMeshCommand = (message: unknown): boolean => {
  if (typeof message !== 'object' || message === null || !('type' in message)) return false
  return externalMapMeshCommandSchema.options.some((option) => option.shape.type.value === message.type)
}
