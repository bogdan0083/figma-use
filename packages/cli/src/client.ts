import { createHash } from 'crypto'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

import { cdpEval } from './cdp.ts'
import { isDaemonAvailable, callDaemon } from './daemon/index.ts'
import { injectRpcBundleWithFallback, type RpcInjectionStrategy } from './rpc-bootstrap.ts'

export { printResult, printError, formatResult } from './output.ts'
export { getFileKey } from './cdp.ts'

let rpcInjected = false
let currentRpcHash: string | null = null
let useDaemon: boolean | null = null
let esbuildModule: typeof import('esbuild') | null = null
let figmaApiBootstrapped = false
let rpcInjectionStrategy: RpcInjectionStrategy | null = null

function getPluginDir(): string {
  // Works both in dev (src/) and bundled (dist/)
  const currentFile = fileURLToPath(import.meta.url)
  const cliDir = dirname(currentFile)

  // From packages/cli/src/
  if (cliDir.includes('packages/cli/src')) {
    return join(cliDir, '../../plugin/src')
  }
  // From packages/cli/ (without src)
  if (cliDir.includes('packages/cli')) {
    return join(cliDir, '../plugin/src')
  }
  // Bundled dist/cli/ - go up to repo root
  return join(cliDir, '../../packages/plugin/src')
}

import { existsSync, readFileSync, writeFileSync, statSync } from 'fs'
import { tmpdir } from 'os'

const RPC_CACHE_PATH = join(tmpdir(), 'figma-use-fork-rpc-cache.json')
const FIGMA_API_READY_CHECK =
  '(() => { const api = window.__figmaPluginApi; return !!api && typeof api.getNodeByIdAsync === "function" && typeof api.loadFontAsync === "function"; })()'

async function buildRpcBundle(): Promise<{ code: string; hash: string }> {
  const pluginDir = getPluginDir()
  const entryPoint = join(pluginDir, 'rpc.ts')

  // Check cache - if rpc.ts hasn't changed, use cached bundle
  const rpcStat = statSync(entryPoint)
  const rpcMtime = rpcStat.mtimeMs

  if (existsSync(RPC_CACHE_PATH)) {
    try {
      const cache = JSON.parse(readFileSync(RPC_CACHE_PATH, 'utf-8'))
      if (cache.mtime === rpcMtime && cache.code && cache.hash) {
        return { code: cache.code, hash: cache.hash }
      }
    } catch {
      // Cache corrupted, rebuild
    }
  }

  // Lazy load esbuild only when needed
  if (!esbuildModule) {
    esbuildModule = await import('esbuild')
  }

  const result = await esbuildModule.build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2020',
    minifySyntax: true,
    minifyWhitespace: true
  })

  const code = result.outputFiles![0]!.text
  const hash = createHash('sha256').update(code).digest('hex').slice(0, 16)

  // Save to cache
  try {
    writeFileSync(RPC_CACHE_PATH, JSON.stringify({ mtime: rpcMtime, code, hash }))
  } catch {
    // Ignore cache write errors
  }

  return { code, hash }
}

const FIGMA_API_BOOTSTRAP = `
(function() {
  const isPluginApi = api => !!api && typeof api.getNodeByIdAsync === 'function' && typeof api.loadFontAsync === 'function';
  const getPluginApi = result => (result && result.vm && result.vm.scope) ? result.vm.scope.figma : result;
  const tryFactory = (factory, options) => {
    try {
      const api = getPluginApi(factory(options));
      return isPluginApi(api) ? api : null;
    } catch {
      return null;
    }
  };

  if (isPluginApi(window.__figmaPluginApi)) return 'already available';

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

  // Keep the historical name as an alias for other debug helpers.
  window.__webpackRequire__ = window.__figmaUseRequire__;

  const r = window.__figmaUseRequire__;

  for (const id in r.m) {
    const source = r.m[id].toString();
    if (!source.includes('vm.scope.figma') || !source.includes('disableWebpageSync')) continue;

    const exports = r(id);
    for (const value of Object.values(exports)) {
      if (typeof value !== 'function') continue;
      const api = tryFactory(value, { enableNativeJsx: false, sceneGraph: null });
      if (api) {
        window.__figmaPluginApi = api;
        return 'bootstrapped';
      }
    }
  }

  const vmOptions = [
    {
      apiMode: { type: 'PLUGIN', noOpUI: true },
      pluginID: '',
      enableNativeJsx: false,
      disableWebpageSync: true,
      sceneGraph: null
    },
    {
      apiMode: 'PLUGIN',
      pluginID: 'figma-use-bridge',
      enableNativeJsx: false,
      disableWebpageSync: false,
      sceneGraph: null
    }
  ];

  for (const id in r.m) {
    const source = r.m[id].toString();
    if (!source.includes('apiMode') || !source.includes('pluginID') || !source.includes('sceneGraph')) continue;

    const exports = r(id);
    for (const value of Object.values(exports)) {
      if (typeof value !== 'function') continue;
      const fnSource = value.toString();
      if (!fnSource.includes('apiMode') || !fnSource.includes('sceneGraph')) continue;

      for (const options of vmOptions) {
        const api = tryFactory(value, options);
        if (api) {
          window.__figmaPluginApi = api;
          return 'bootstrapped';
        }
      }
    }
  }

  throw new Error('Could not find Figma plugin API bootstrap in Figma internals');
})()
`

async function ensureFigmaApi(): Promise<void> {
  if (figmaApiBootstrapped) {
    // Verify it's still there (page may have reloaded)
    const check = await cdpEval<boolean>(FIGMA_API_READY_CHECK)
    if (check) return
  }

  const result = await cdpEval<string>(FIGMA_API_BOOTSTRAP)
  if (result !== 'bootstrapped' && result !== 'already available') {
    throw new Error('Failed to bootstrap Figma plugin API: ' + result)
  }
  figmaApiBootstrapped = true
}

async function ensureRpcInjected(): Promise<void> {
  const { code, hash } = await buildRpcBundle()

  // Check if RPC is already injected with same version
  if (rpcInjected && currentRpcHash === hash) {
    const remoteHash = await cdpEval<string | undefined>('window.__figmaRpcHash')
    if (remoteHash === hash) return
  }

  rpcInjectionStrategy = await injectRpcBundleWithFallback({
    code,
    hash,
    preferredStrategy: rpcInjectionStrategy,
    evaluate: cdpEval,
    ensureFigmaApi
  })
  rpcInjected = true
  currentRpcHash = hash
}

// Direct command - used by daemon, no daemon check to avoid loops
export async function sendCommandDirect<T = unknown>(
  command: string,
  args?: unknown,
  options?: { timeout?: number }
): Promise<T> {
  await ensureRpcInjected()

  const code = `window.__figmaRpc(${JSON.stringify(command)}, ${JSON.stringify(args)})`

  const result = await cdpEval<T | { __error: string }>(code, options?.timeout || 30000)

  if (result && typeof result === 'object' && '__error' in result) {
    throw new Error((result as { __error: string }).__error)
  }

  return result as T
}

export async function sendCommand<T = unknown>(
  command: string,
  args?: unknown,
  options?: { timeout?: number }
): Promise<T> {
  // Try daemon first (much faster for sequential commands)
  if (useDaemon === null) {
    useDaemon = isDaemonAvailable()
  }

  if (useDaemon) {
    try {
      return await callDaemon<T>(command, args)
    } catch {
      // Daemon failed, fall back to direct connection
      useDaemon = false
    }
  }

  return sendCommandDirect<T>(command, args, options)
}

export async function getStatus(): Promise<{
  connected: boolean
  fileName?: string
  error?: string
}> {
  try {
    await ensureRpcInjected()
    const fileName = await cdpEval<string | null>(`
      (() => {
        const api = window.__figmaPluginApi || (typeof figma !== 'undefined' ? figma : undefined);
        return api && api.root ? api.root.name : null;
      })()
    `)
    return { connected: true, fileName }
  } catch (error) {
    return {
      connected: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export function handleError(error: unknown): never {
  const { printError } = require('./output.ts')
  printError(error)
  process.exit(1)
}

export async function getParentGUID(): Promise<{ sessionID: number; localID: number }> {
  await ensureRpcInjected()
  const id = await cdpEval<string>('figma.currentPage.id')
  const parts = id.split(':').map(Number)
  return { sessionID: parts[0] ?? 0, localID: parts[1] ?? 0 }
}
