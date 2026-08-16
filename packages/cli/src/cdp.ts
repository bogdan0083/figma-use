import { figmaLaunchHint } from './format.ts'
import {
  pipeEval,
  getPipeFileKey,
  closePipe,
  ensurePipeConnected
} from './cdp-pipe.ts'
import { isFigmaPatched } from './patch-figma.ts'
import {
  clearSelectedFigmaFile,
  getFileKeyFromFigmaUrl,
  getFileNameFromTarget,
  isFigmaDesignFileUrl,
  isFigmaFileUrl,
  preferDesignFileTarget,
  readSelectedFigmaFile,
  resolveFigmaOpenInput,
  targetHasFileKey,
  targetMatchesQuery,
  targetMatchesSelection,
  writeSelectedFigmaFile
} from './cdp-selection.ts'
import { openUrlInFigmaDesktop } from './figma-opener.ts'
import { sleep } from './retry.ts'

let pipeMode: boolean | null = null

export function usePipeTransport(): void {
  pipeMode = true
}

function isPipeMode(): boolean {
  if (pipeMode !== null) return pipeMode
  if (process.env.FIGMA_PIPE === '1') {
    pipeMode = true
    return true
  }
  pipeMode = false
  return false
}

interface CDPTarget {
  webSocketDebuggerUrl: string
  url: string
  type: string
  id?: string
  title?: string
}

export interface FigmaFileTarget {
  id?: string
  name: string
  fileKey: string
  url: string
  active: boolean
  selected: boolean
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

let cachedWs: WebSocket | null = null
let cachedTarget: CDPTarget | null = null
let messageId = 0
let idleTimer: ReturnType<typeof setTimeout> | null = null
const IDLE_TIMEOUT = 100

const pendingRequests = new Map<number, PendingRequest>()

async function getCDPTarget(): Promise<CDPTarget> {
  const selected = readSelectedFigmaFile()
  if (cachedTarget && (!selected || targetMatchesSelection(cachedTarget, selected))) {
    return cachedTarget
  }

  const targets = await getCDPTargets()
  const selectedTarget = selected
    ? targets.find((t) => t.type === 'page' && isFigmaFileUrl(t.url) && targetMatchesSelection(t, selected))
    : null
  const staleSelection = selected && !selectedTarget ? selected : null
  if (staleSelection) clearSelectedFigmaFile()

  const figmaTarget =
    selectedTarget ||
    targets.find((t) => t.type === 'page' && t.url.includes('figma.com/design')) ||
    targets.find((t) => t.type === 'page' && t.url.includes('figma.com/file')) ||
    targets.find((t) => t.type === 'page' && t.url.includes('figma.com/board'))

  if (!figmaTarget) {
    throw new Error(
      'No Figma file open in browser.\n' + `Start Figma with: ${figmaLaunchHint()}`
    )
  }

  if (staleSelection) {
    console.error(
      `Selected Figma file is no longer open: ${staleSelection.title || staleSelection.fileKey}\n` +
        `Selection cleared — now targeting: ${getFileNameFromTarget(figmaTarget)}. ` +
        'Use `figma-use file select <name-or-key>` to pick another file.'
    )
  }

  cachedTarget = figmaTarget
  return figmaTarget
}

function handleMessage(event: MessageEvent): void {
  const msg = JSON.parse(event.data)
  if (typeof msg.id !== 'number') return

  const pending = pendingRequests.get(msg.id)
  if (!pending) return

  pendingRequests.delete(msg.id)
  clearTimeout(pending.timer)
  scheduleClose()

  if (msg.result?.exceptionDetails) {
    const err = msg.result.exceptionDetails
    pending.reject(new Error(err.exception?.description || err.text || 'CDP error'))
  } else {
    pending.resolve(msg.result?.result?.value)
  }
}

async function getWebSocket(): Promise<WebSocket> {
  if (cachedWs?.readyState === WebSocket.OPEN) return cachedWs

  const target = await getCDPTarget()

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl)

    ws.addEventListener('open', () => {
      cachedWs = ws
      ws.addEventListener('message', handleMessage)
      resolve(ws)
    })

    ws.addEventListener('error', () => reject(new Error('WebSocket connection failed')))

    ws.addEventListener('close', () => {
      for (const [id, pending] of pendingRequests) {
        clearTimeout(pending.timer)
        pending.reject(new Error('WebSocket closed'))
        pendingRequests.delete(id)
      }
      if (cachedWs === ws) {
        cachedWs = null
      }
    })
  })
}

function scheduleClose(): void {
  if (pendingRequests.size > 0) return
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    closeCDP()
  }, IDLE_TIMEOUT)
}

export async function cdpEval<T>(code: string, timeout = 30000): Promise<T> {
  if (isPipeMode()) return pipeEval<T>(code, timeout)

  if (idleTimer) {
    clearTimeout(idleTimer)
    idleTimer = null
  }

  const ws = await getWebSocket()
  const id = ++messageId

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id)
      scheduleClose()
      reject(new Error('CDP timeout'))
    }, timeout)

    pendingRequests.set(id, {
      resolve: resolve as (value: unknown) => void,
      reject,
      timer
    })

    ws.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: {
          expression: code,
          awaitPromise: true,
          returnByValue: true
        }
      })
    )
  })
}

export function getFileKeyFromUrl(url: string): string {
  return getFileKeyFromFigmaUrl(url)
}

export async function getFileKey(): Promise<string> {
  if (isPipeMode()) {
    await ensurePipeConnected()
    const key = getPipeFileKey()
    if (!key) throw new Error('Could not extract file key from Figma')
    return key
  }
  const target = await getCDPTarget()
  return getFileKeyFromUrl(target.url)
}

async function getCDPTargets(): Promise<CDPTarget[]> {
  let resp: Response
  try {
    resp = await fetch('http://localhost:9222/json')
  } catch {
    const patched = isFigmaPatched()
    if (patched === false) {
      throw new Error(
        'Figma blocks remote debugging in this version.\n' +
          'Run `figma-use patch` to fix, then restart Figma.'
      )
    }
    throw new Error(
      'Cannot connect to Figma on port 9222.\n' +
        `Start Figma with: ${figmaLaunchHint()}`
    )
  }

  if (!resp.ok) {
    throw new Error(
      `Figma debug port returned HTTP ${resp.status}.\n` +
        `Start Figma with: ${figmaLaunchHint()}`
    )
  }

  const targets = (await resp.json()) as unknown
  if (!Array.isArray(targets)) {
    throw new Error(
      'Unexpected response from Figma debug port (expected a target list).\n' +
        `Start Figma with: ${figmaLaunchHint()}`
    )
  }

  return targets as CDPTarget[]
}

function getOpenFigmaFileTargets(targets: CDPTarget[]): CDPTarget[] {
  return targets.filter((t) => t.type === 'page' && isFigmaDesignFileUrl(t.url))
}

export async function listFigmaFiles(): Promise<FigmaFileTarget[]> {
  if (isPipeMode()) {
    throw new Error('File listing is not available in pipe mode yet.')
  }

  const targets = getOpenFigmaFileTargets(await getCDPTargets())
  const activeTarget = await getCDPTarget().catch(() => null)
  const selected = readSelectedFigmaFile()

  return targets.map((target) => ({
    id: target.id,
    name: getFileNameFromTarget(target),
    fileKey: getFileKeyFromUrl(target.url),
    url: target.url,
    active: activeTarget?.url === target.url,
    selected: selected ? targetMatchesSelection(target, selected) : false
  }))
}

export async function getCurrentFigmaFile(): Promise<FigmaFileTarget> {
  if (isPipeMode()) {
    throw new Error('File selection is not available in pipe mode yet.')
  }

  const target = await getCDPTarget()
  const selected = readSelectedFigmaFile()
  return {
    id: target.id,
    name: getFileNameFromTarget(target),
    fileKey: getFileKeyFromUrl(target.url),
    url: target.url,
    active: true,
    selected: selected ? targetMatchesSelection(target, selected) : false
  }
}

async function bringTargetToFront(target: CDPTarget): Promise<void> {
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', () => reject(new Error('WebSocket connection failed')))
  })

  await new Promise<void>((resolve, reject) => {
    const id = ++messageId
    const timer = setTimeout(() => {
      ws.close()
      reject(new Error('CDP timeout'))
    }, 5000)

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id !== id) return
      clearTimeout(timer)
      ws.close()
      if (msg.error) reject(new Error(msg.error.message || 'CDP error'))
      else resolve()
    })

    ws.send(JSON.stringify({ id, method: 'Page.bringToFront' }))
  })
}

function invalidateCachedConnection(): void {
  if (idleTimer) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
  if (cachedWs) {
    cachedWs.close()
    cachedWs = null
  }
  cachedTarget = null
}

async function activateFigmaTarget(target: CDPTarget): Promise<FigmaFileTarget> {
  invalidateCachedConnection()
  const selected = writeSelectedFigmaFile(target)
  cachedTarget = target
  await bringTargetToFront(target)

  return {
    id: target.id,
    name: getFileNameFromTarget(target),
    fileKey: selected.fileKey,
    url: target.url,
    active: true,
    selected: true
  }
}

function findOpenTargetByFileKey(targets: CDPTarget[], fileKey: string): CDPTarget | null {
  const matches = targets.filter(
    (target) => target.type === 'page' && isFigmaDesignFileUrl(target.url) && targetHasFileKey(target, fileKey)
  )
  return preferDesignFileTarget(matches)
}

export async function selectFigmaFile(query: string): Promise<FigmaFileTarget> {
  if (isPipeMode()) {
    throw new Error('File selection is not available in pipe mode yet.')
  }

  const targets = getOpenFigmaFileTargets(await getCDPTargets())
  const matches = targets.filter((target) => targetMatchesQuery(target, query))

  if (matches.length === 0) {
    throw new Error(`No open Figma file matches "${query}"`)
  }
  if (matches.length > 1) {
    // Exact file-key matches are ambiguous only when keys differ; same-key tabs pick design over file.
    const exactKeyMatches = matches.filter((target) => targetHasFileKey(target, query))
    if (exactKeyMatches.length === matches.length && exactKeyMatches.length > 0) {
      const preferred = preferDesignFileTarget(exactKeyMatches)
      if (preferred) return activateFigmaTarget(preferred)
    }
    throw new Error(
      `Multiple open Figma files match "${query}": ` +
        matches.map((target) => getFileNameFromTarget(target)).join(', ')
    )
  }

  return activateFigmaTarget(matches[0]!)
}

export interface OpenFigmaFileOptions {
  timeoutMs?: number
  pollIntervalMs?: number
  /** Injected for tests; defaults to OS Figma Desktop opener. */
  openUrl?: (url: string) => Promise<void>
}

const DEFAULT_OPEN_TIMEOUT_MS = 45_000
const DEFAULT_OPEN_POLL_MS = 500

async function waitForOpenFileTarget(
  fileKey: string,
  timeoutMs: number,
  pollIntervalMs: number
): Promise<CDPTarget> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const targets = getOpenFigmaFileTargets(await getCDPTargets())
    const match = findOpenTargetByFileKey(targets, fileKey)
    if (match) return match
    await sleep(pollIntervalMs)
  }

  throw new Error(
    `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for Figma file ${fileKey} to appear as a CDP target.\n` +
      'OS open may have succeeded, but no matching design/file tab showed up.\n' +
      'Check that Figma Desktop is running with remote debugging, you are signed in, and the file is accessible.'
  )
}

export interface OpenedFigmaFile extends FigmaFileTarget {
  /** True when Figma Desktop was asked to open the file (false if it was already open). */
  opened: boolean
}

/**
 * Open a Figma design file in Figma Desktop if needed, then select it as the CDP target.
 * If the file is already open, behaves like an exact-key select.
 */
export async function openFigmaFile(
  input: string,
  options: OpenFigmaFileOptions = {}
): Promise<OpenedFigmaFile> {
  if (isPipeMode()) {
    throw new Error('Opening files is not available in pipe mode yet.')
  }

  const resolved = resolveFigmaOpenInput(input)
  const timeoutMs = options.timeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_OPEN_POLL_MS
  const openUrl = options.openUrl ?? openUrlInFigmaDesktop

  // Ensure debugging is reachable before dispatching (do not become an implicit Figma launcher).
  const existing = findOpenTargetByFileKey(getOpenFigmaFileTargets(await getCDPTargets()), resolved.fileKey)
  if (existing) {
    const file = await activateFigmaTarget(existing)
    return { ...file, opened: false }
  }

  await openUrl(resolved.openUrl)
  const target = await waitForOpenFileTarget(resolved.fileKey, timeoutMs, pollIntervalMs)
  const file = await activateFigmaTarget(target)
  return { ...file, opened: true }
}

export function clearFigmaFileSelection(): void {
  clearSelectedFigmaFile()
  invalidateCachedConnection()
}

export function closeCDP(): void {
  if (isPipeMode()) {
    closePipe()
    return
  }
  if (cachedWs) {
    cachedWs.close()
    cachedWs = null
  }
  cachedTarget = null
}

// --- Figma browser API (comments, versions, user, plugins) ---

export interface User {
  id: string
  handle: string
  img_url: string
}

export interface Comment {
  id: string
  file_key: string
  parent_id: string | null
  user: User
  created_at: string
  resolved_at: string | null
  message: string
  order_id: string | null
  reactions: { user: User; emoji: string; created_at: string }[]
  client_meta: { node_id?: string; x?: number; y?: number } | null
}

interface InternalComment {
  id: string
  key: string
  parent_id: string | null
  user: User
  created_at: string
  resolved_at: string | null
  message: string
  order_id: string | null
  reactions: { user: User; emoji: string; created_at: string }[]
  client_meta: { node_id?: string; x?: number; y?: number } | null
}

function mapComment(c: InternalComment): Comment {
  return {
    id: c.id,
    file_key: c.key,
    parent_id: c.parent_id,
    user: c.user,
    created_at: c.created_at,
    resolved_at: c.resolved_at,
    message: c.message,
    order_id: c.order_id,
    reactions: c.reactions || [],
    client_meta: c.client_meta
  }
}

export async function getCurrentUser(): Promise<{
  id: string
  name: string
  email: string
  handle: string
}> {
  return cdpEval(`window.INITIAL_OPTIONS?.user_data`)
}

export interface FileInfo {
  key: string
  name: string
  lastModified?: string
}

export async function getFileInfo(): Promise<FileInfo> {
  const key = await getFileKey()
  const name = await cdpEval<string>(
    `document.title.replace(' – Figma', '').replace(' - Figma', '')`
  )
  return { key, name: name || 'Untitled' }
}

export async function getComments(fileKey?: string): Promise<Comment[]> {
  const key = fileKey || (await getFileKey())

  const result = await cdpEval<{ meta: InternalComment[]; error?: boolean }>(`
    (async () => {
      const resp = await fetch('https://www.figma.com/api/file/${key}/comments', {
        credentials: 'include'
      });
      return await resp.json();
    })()
  `)

  if (result.error) throw new Error('Failed to fetch comments')
  return (result.meta || []).map(mapComment)
}

export async function postComment(
  message: string,
  options?: {
    fileKey?: string
    nodeId?: string
    x?: number
    y?: number
    replyTo?: string
  }
): Promise<Comment> {
  const key = options?.fileKey || (await getFileKey())
  const x = options?.x ?? 100
  const y = options?.y ?? 100
  const nodeId = options?.nodeId || '0:1'

  const body = {
    file_key: key,
    message_meta: [{ t: message }],
    attachments: [],
    client_meta: {
      x,
      y,
      node_id: nodeId,
      node_offset: { x, y },
      page_id: nodeId.includes(':') ? nodeId : '0:1'
    },
    ...(options?.replyTo && { parent_id: options.replyTo })
  }

  const result = await cdpEval<{ meta: InternalComment; error?: boolean }>(`
    (async () => {
      const resp = await fetch('https://www.figma.com/api/file/${key}/comments', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(${JSON.stringify(body)})
      });
      return await resp.json();
    })()
  `)

  if (result.error) throw new Error('Failed to post comment')
  return mapComment(result.meta)
}

export async function deleteComment(commentId: string, fileKey?: string): Promise<void> {
  const key = fileKey || (await getFileKey())

  const result = await cdpEval<{ error?: boolean }>(`
    (async () => {
      const resp = await fetch('https://www.figma.com/api/file/${key}/comments/${commentId}', {
        method: 'DELETE',
        credentials: 'include'
      });
      return await resp.json();
    })()
  `)

  if (result.error) throw new Error('Failed to delete comment')
}

export async function resolveComment(commentId: string, fileKey?: string): Promise<void> {
  const key = fileKey || (await getFileKey())

  const result = await cdpEval<{ error?: boolean }>(`
    (async () => {
      const resp = await fetch('https://www.figma.com/api/file/${key}/comments/${commentId}', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolved_at: new Date().toISOString() })
      });
      return await resp.json();
    })()
  `)

  if (result.error) throw new Error('Failed to resolve comment')
}

export interface Version {
  id: string
  created_at: string
  label: string | null
  description: string | null
  user: User
}

export async function getVersions(fileKey?: string, limit = 20): Promise<Version[]> {
  const key = fileKey || (await getFileKey())

  const result = await cdpEval<{ meta?: { versions: Version[] }; error?: boolean }>(`
    (async () => {
      const resp = await fetch('https://www.figma.com/api/versions/${key}?page_size=${limit}', {
        credentials: 'include'
      });
      return await resp.json();
    })()
  `)

  if (result.error) throw new Error('Failed to fetch versions')
  return result.meta?.versions || []
}

const WEBPACK_INIT = `
if (!window.__figmaUseRequire__ || !window.__figmaUseRequire__.m) {
  const chunk = window.webpackChunk_figma_web_bundler || window.rspackChunk_figma_web_bundler;
  if (!chunk || typeof chunk.push !== 'function') {
    throw new Error('Could not find Figma module chunk runtime');
  }

  let capturedRequire;
  chunk.push([
    ['__figma_use_' + Date.now()], {},
    r => capturedRequire = r
  ]);

  if (!capturedRequire || !capturedRequire.m) {
    throw new Error('Could not capture Figma module runtime');
  }

  window.__figmaUseRequire__ = capturedRequire;
}
window.__webpackRequire__ = window.__figmaUseRequire__;
`

const WEBPACK_FIND = `
window.__findExport = (signature, predicate) => {
  const r = window.__figmaUseRequire__;
  for (const id in r.m) {
    if (r.m[id].toString().includes(signature)) {
      const hit = Object.values(r(id)).find(predicate);
      if (hit) return hit;
    }
  }
};
`

export async function initWebpackAccess(): Promise<void> {
  await cdpEval(WEBPACK_INIT + WEBPACK_FIND)
}

export interface LocalPlugin {
  name: string
  plugin_id: string
  localFileId: number
  localFilePath: string
  manifest: {
    id: string
    name: string
    main: string
    ui?: string
  }
}

export async function getLocalPlugins(): Promise<LocalPlugin[]> {
  await initWebpackAccess()

  const result = await cdpEval<{ plugins: LocalPlugin[] } | { error: string }>(`
    (() => {
      const store = window.__findExport(
        'intended only for debugging',
        v => v?.getState?.()?.localPlugins
      );
      if (!store) return { error: 'Store not found' };

      const state = store.getState();
      const plugins = Object.values(state.localPlugins || {});
      return { plugins };
    })()
  `)

  if ('error' in result) throw new Error(result.error)
  return result.plugins
}

export async function runLocalPlugin(pluginName: string): Promise<void> {
  await initWebpackAccess()

  const result = await cdpEval<{ ok: true; name: string } | { error: string }>(`
    (() => {
      const store = window.__findExport(
        'intended only for debugging',
        v => v?.getState?.()?.localPlugins
      );
      const run = window.__findExport(
        'Plugin Start Initiated',
        v => typeof v === 'function' && v.toString().includes('Plugin Start')
      );

      if (!store || !run) return { error: 'Figma internals not found' };

      const state = store.getState();
      const plugin = Object.values(state.localPlugins || {}).find(p => p.name === '${pluginName}');

      if (!plugin) return { error: 'Plugin not found: ${pluginName}' };

      run({
        plugin,
        openFileKey: state.openFile?.key,
        isWidget: false,
        triggeredFrom: 'quick-actions'
      });

      return { ok: true, name: plugin.name };
    })()
  `)

  if ('error' in result) throw new Error(result.error)
}
