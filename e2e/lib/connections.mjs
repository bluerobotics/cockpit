// Pointing Cockpit Standalone's main vehicle connection at a TCP, UDP or serial endpoint.

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sleep } from './driver.mjs'
import { openMenuPage } from './mavlink-tools.mjs'

// The main connection form: the one picking a "Connection type".
const formExpr = `(window.__mainConnectionForm ??= [...document.querySelectorAll('form')].find((f) => f.checkVisibility({ visibilityProperty: true })
  && [...f.querySelectorAll('label')].some((l) => l.textContent.trim() === 'Connection type')))`
const fieldExpr = (label) =>
  `[...(${formExpr}).querySelectorAll('.v-field')].find((f) => f.querySelector('label')?.textContent.trim() === ${JSON.stringify(
    label
  )})`

const centre = (page, expr) =>
  page.eval(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)

/**
 * The "Current address" and "Status" lines under the connection panel's title.
 * @param {object} page - Driver page
 * @returns {Promise<{address: string, status: string}>} As shown
 */
export async function connectionSummary(page) {
  // The global-address panel above has a "Current address" line too, but no status.
  const text =
    await page.eval(`(() => { const t = [...document.querySelectorAll('*')].find((el) => el.childElementCount < 3
    && /^Current address:[\\s\\S]*Status:/.test(el.textContent.trim()) && el.checkVisibility({ visibilityProperty: true })); return t?.textContent ?? '' })()`)
  return {
    address: text.match(/Current address:\s*(\S+)/)?.[1] ?? '',
    status: text.match(/Status:\s*([a-z .]+)/i)?.[1]?.trim() ?? '',
  }
}

/**
 * Settings → General → the main connection panel: pick "Custom address", type the URI, Apply.
 * A custom address takes any URI, including a serial path the type list would not offer.
 * @param {object} page - Driver page
 * @param {string} uri - Connection URI, e.g. tcpout://192.168.0.2:5762
 */
export async function setMainConnection(page, uri) {
  if (!(await page.eval(`!!${formExpr}`))) await openMenuPage(page, 'settings-general')
  await page.waitFor(() => page.eval(`!!(${formExpr})`), { label: 'the main connection form' })
  if (!(await page.eval(`!!${fieldExpr('Connection address')}`))) {
    await page.click(await centre(page, fieldExpr('Connection type')), { settle: 800 })
    const custom = `[...document.querySelectorAll('.v-overlay--active .v-list-item')]
      .find((i) => i.checkVisibility({ visibilityProperty: true }) && i.innerText.trim() === 'Custom address')`
    await page.click(await centre(page, custom), { settle: 800 })
  }
  await page.fill(await centre(page, `${fieldExpr('Connection address')}.querySelector('input')`), uri)
  await page.wait(500)
  const apply = `[...(${formExpr}).querySelectorAll('button[type=submit]')].find((b) => b.textContent.trim() === 'Apply')`
  await page.click(await centre(page, apply), { settle: 1500 })
}

/**
 * Whether heartbeats keep arriving: the vehicle store's last heartbeat moves on within `ms`.
 * @param {object} page - Driver page
 * @param {number} [ms] - How long to watch
 * @returns {Promise<{ok: boolean, detail: string}>} Check result
 */
export async function heartbeatsFlowing(page, ms = 3000) {
  const read = () => page.store('main-vehicle', 's.lastHeartbeat?.getTime() ?? 0')
  const first = await read()
  await sleep(ms)
  const later = await read()
  const online = await page.store('main-vehicle', 's.isVehicleOnline')
  return { ok: online && later > first, detail: `online ${online}, ${later - first} ms of new heartbeats` }
}

/**
 * Start a pty that relays a TCP MAVLink stream, standing in for a USB serial adapter.
 * @param {string} host - TCP host
 * @param {number} port - TCP port
 * @returns {Promise<{path: string, stop: Function}>} The serial device and a way to tear it down
 */
export function startSerialBridge(host, port) {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'serial-bridge.py')
  const child = spawn('python3', [script, host, String(port)])
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the serial bridge did not start')), 8000)
    child.once('exit', (code) => reject(new Error(`the serial bridge exited (${code})`)))
    child.stdout.once('data', (data) => {
      clearTimeout(timer)
      resolve({ path: data.toString().trim(), stop: () => child.kill() })
    })
  })
}
