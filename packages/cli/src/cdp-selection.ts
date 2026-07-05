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
