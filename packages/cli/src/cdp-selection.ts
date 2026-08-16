import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

export interface FigmaTargetLike {
  title?: string
  url: string
  type: string
}

export interface SelectedFigmaFile {
  fileKey: string
  title?: string
  url?: string
  selectedAt: string
}

const SELECTION_PATH = join(tmpdir(), 'figma-use-selected-file.json')

export function isFigmaFileUrl(url: string): boolean {
  return /figma\.com\/(design|file|board)\//.test(url)
}

export function isFigmaDesignFileUrl(url: string): boolean {
  return /figma\.com\/(design|file)\//.test(url)
}

export function getFileKeyFromFigmaUrl(url: string): string {
  const match = url.match(/\/(file|design|board)\/([a-zA-Z0-9]+)/)
  if (!match?.[2]) throw new Error('Could not extract file key from URL')
  return match[2]
}

const FIGMA_HOSTS = new Set(['figma.com', 'www.figma.com'])
const BARE_FILE_KEY = /^[a-zA-Z0-9]{8,128}$/

export type FigmaOpenKind = 'design' | 'file'

export interface ResolvedFigmaOpenInput {
  fileKey: string
  /** URL to dispatch to Figma Desktop (preserves path/query when given a full URL). */
  openUrl: string
  /** Route kind from the input; bare keys and /file/ normalize to design for matching preference. */
  kind: FigmaOpenKind
}

function isAllowedFigmaHost(hostname: string): boolean {
  return FIGMA_HOSTS.has(hostname.toLowerCase())
}

/**
 * Parse a Figma design/file URL or bare file key for `file open`.
 * FigJam `/board/` URLs are rejected in v1.
 */
export function resolveFigmaOpenInput(input: string): ResolvedFigmaOpenInput {
  const raw = input.trim()
  if (!raw) throw new Error('File URL or key is required')

  if (BARE_FILE_KEY.test(raw) && !raw.includes('/') && !raw.includes(':')) {
    return {
      fileKey: raw,
      openUrl: `https://www.figma.com/design/${raw}`,
      kind: 'design'
    }
  }

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(
      `Invalid Figma file input "${input}". Pass a file key or https://www.figma.com/design/<key> URL.`
    )
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Figma file URLs must use https://')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Figma file URLs must not include credentials')
  }
  if (!isAllowedFigmaHost(parsed.hostname)) {
    throw new Error(`Unsupported host "${parsed.hostname}". Expected figma.com.`)
  }

  const parts = parsed.pathname.split('/').filter(Boolean)
  const route = parts[0]
  const fileKey = parts[1]

  if (route === 'board') {
    throw new Error('FigJam boards are not supported by `file open` yet.')
  }
  if (route !== 'design' && route !== 'file') {
    throw new Error(
      `Unsupported Figma URL path "/${route || ''}". Expected /design/<key> or /file/<key>.`
    )
  }
  if (!fileKey || !BARE_FILE_KEY.test(fileKey)) {
    throw new Error('Could not extract a valid file key from URL')
  }

  // Preserve path (name slug) and query (e.g. node-id) for desktop navigation intent.
  const openUrl = `https://www.figma.com${parsed.pathname}${parsed.search}`
  return {
    fileKey,
    openUrl,
    kind: route === 'file' ? 'file' : 'design'
  }
}

/** Prefer /design/ over legacy /file/ when multiple tabs share a key. */
export function preferDesignFileTarget<T extends { url: string }>(targets: T[]): T | null {
  if (targets.length === 0) return null
  return (
    targets.find((t) => t.url.includes('figma.com/design/')) ||
    targets.find((t) => t.url.includes('figma.com/file/')) ||
    targets[0] ||
    null
  )
}

export function targetHasFileKey(target: FigmaTargetLike, fileKey: string): boolean {
  try {
    return getFileKeyFromFigmaUrl(target.url) === fileKey
  } catch {
    return false
  }
}

export function getFileNameFromTarget(target: FigmaTargetLike): string {
  const title = target.title?.replace(/\s+[–-]\s+Figma$/, '').trim()
  if (title) return title

  try {
    const url = new URL(target.url)
    const parts = url.pathname.split('/').filter(Boolean)
    return decodeURIComponent(parts[2] || parts[1] || target.url)
  } catch {
    return target.url
  }
}

export function readSelectedFigmaFile(): SelectedFigmaFile | null {
  if (!existsSync(SELECTION_PATH)) return null

  try {
    const selected = JSON.parse(readFileSync(SELECTION_PATH, 'utf-8')) as SelectedFigmaFile
    return selected.fileKey ? selected : null
  } catch {
    return null
  }
}

export function writeSelectedFigmaFile(target: FigmaTargetLike): SelectedFigmaFile {
  const selected: SelectedFigmaFile = {
    fileKey: getFileKeyFromFigmaUrl(target.url),
    title: getFileNameFromTarget(target),
    url: target.url,
    selectedAt: new Date().toISOString()
  }
  writeFileSync(SELECTION_PATH, JSON.stringify(selected, null, 2))
  return selected
}

export function clearSelectedFigmaFile(): void {
  if (existsSync(SELECTION_PATH)) unlinkSync(SELECTION_PATH)
}

export function targetMatchesSelection(target: FigmaTargetLike, selected: SelectedFigmaFile): boolean {
  try {
    return getFileKeyFromFigmaUrl(target.url) === selected.fileKey
  } catch {
    return false
  }
}

export function targetMatchesQuery(target: FigmaTargetLike, query: string): boolean {
  const q = query.toLowerCase()
  const name = getFileNameFromTarget(target).toLowerCase()
  const key = (() => {
    try {
      return getFileKeyFromFigmaUrl(target.url).toLowerCase()
    } catch {
      return ''
    }
  })()

  return name.includes(q) || key === q || target.url.toLowerCase().includes(q)
}
