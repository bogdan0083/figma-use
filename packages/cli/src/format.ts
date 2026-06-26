import { ok, fail, dim, bold, green, cyan, box as fmtBox } from 'agentfmt'

import type { FigmaNode, FigmaPaint } from './types.ts'

// Re-export from agentfmt
export { ok, fail, dim, bold }
export const success = green
export const accent = cyan

// Figma type labels
export const TYPE_LABELS: Record<string, string> = {
  FRAME: 'frame',
  RECTANGLE: 'rect',
  ELLIPSE: 'ellipse',
  TEXT: 'text',
  COMPONENT: 'component',
  INSTANCE: 'instance',
  GROUP: 'group',
  VECTOR: 'vector',
  LINE: 'line',
  POLYGON: 'polygon',
  STAR: 'star',
  BOOLEAN_OPERATION: 'boolean',
  SECTION: 'section',
  SLICE: 'slice',
  PAGE: 'page'
}

export function formatType(type: string): string {
  return TYPE_LABELS[type] || type.toLowerCase()
}

// Figma color/paint formatting
export function formatColor(paint: FigmaPaint): string {
  if (paint.type === 'SOLID' && paint.color) {
    const alpha =
      paint.opacity !== undefined && paint.opacity < 1
        ? Math.round(paint.opacity * 255)
            .toString(16)
            .padStart(2, '0')
            .toUpperCase()
        : ''
    return paint.color + alpha
  }
  return paint.type.toLowerCase()
}

export function formatFill(fills?: FigmaPaint[]): string | null {
  if (!fills || fills.length === 0) return null
  const solid = fills.find((f) => f.type === 'SOLID')
  return solid ? formatColor(solid) : null
}

export function formatStroke(strokes?: FigmaPaint[], weight?: number): string | null {
  if (!strokes || strokes.length === 0) return null
  const solid = strokes.find((f) => f.type === 'SOLID')
  if (!solid?.color) return null
  const color = formatColor(solid)
  return weight ? `${color} ${weight}px` : color
}

// Box formatting (delegates to agentfmt)
export function formatBox(node: {
  width?: number
  height?: number
  x?: number
  y?: number
}): string | null {
  if (node.width === undefined || node.height === undefined) return null
  return fmtBox(node.width, node.height, node.x, node.y)
}

// Auto-layout alignment words (MIN is the default = start, so it renders blank)
const ALIGN_WORDS: Record<string, string> = {
  MIN: '',
  CENTER: 'center',
  MAX: 'end',
  SPACE_BETWEEN: 'space-between',
  BASELINE: 'baseline'
}
export function alignWord(v?: string): string {
  return v ? (ALIGN_WORDS[v] ?? '') : ''
}

// CSS-style padding shorthand: "10" | "10 20" | "1 2 3 4"
export function formatPadding(p?: {
  top: number
  right: number
  bottom: number
  left: number
}): string | null {
  if (!p) return null
  const { top, right, bottom, left } = p
  if (!top && !right && !bottom && !left) return null
  if (top === right && right === bottom && bottom === left) return `${top}`
  if (top === bottom && left === right) return `${top} ${right}`
  return `${top} ${right} ${bottom} ${left}`
}

// FILL/HUG sizing (FIXED is default and omitted)
export function formatSizing(h?: string, v?: string): string | null {
  const parts: string[] = []
  if (h && h !== 'FIXED') parts.push(`w:${h.toLowerCase()}`)
  if (v && v !== 'FIXED') parts.push(`h:${v.toLowerCase()}`)
  return parts.length ? parts.join(' ') : null
}

export function formatCellContext(node: Pick<FigmaNode, 'context'>): string[] {
  const ctx = node.context
  if (!ctx) return []

  const { cell, inset, backing } = ctx
  const insets =
    inset.top === inset.bottom
      ? `${inset.left} ${inset.right}`
      : `${inset.top} ${inset.right} ${inset.bottom} ${inset.left}`
  const fill = backing.fill ? ` ${backing.fill}` : ''
  return [
    `cell: ${Math.round(cell.width)}×${Math.round(cell.height)}  inset: ${insets}`,
    `behind: ${formatType(backing.type)}${fill} (${backing.id})`
  ]
}

// Suffix of extra text styling: alignment, line-height, tracking, case,
// decoration, and per-run mixed segments.
export function formatTextExtras(node: FigmaNode): string {
  const parts: string[] = []
  if (node.textAlignHorizontal) parts.push(`align=${node.textAlignHorizontal.toLowerCase()}`)
  if (node.textAlignVertical) parts.push(`valign=${node.textAlignVertical.toLowerCase()}`)
  if (node.lineHeight) {
    parts.push(`lh=${node.lineHeight.value}${node.lineHeight.unit === 'PERCENT' ? '%' : 'px'}`)
  }
  if (node.letterSpacing) {
    const u = node.letterSpacing.unit === 'PERCENT' ? '%' : 'px'
    parts.push(`tracking=${node.letterSpacing.value}${u}`)
  }
  if (node.textCase) parts.push(node.textCase.toLowerCase().replace(/_/g, '-'))
  if (node.textDecoration) parts.push(node.textDecoration.toLowerCase())
  let s = parts.length ? ' ' + parts.join(' ') : ''
  if (node.segments && node.segments.length > 0) {
    const runs = node.segments.map((seg) => {
      const t = seg.text.length > 12 ? seg.text.slice(0, 12) + '…' : seg.text
      return `${seg.fontStyle} ${seg.fontSize}px "${t}"`
    })
    s += ` [mixed: ${runs.join(' / ')}]`
  }
  return s
}

// Figma-specific formatters
export function formatLayout(node: FigmaNode): string | null {
  if (!node.layoutMode || node.layoutMode === 'NONE') return null
  const dir = node.layoutMode === 'HORIZONTAL' ? 'row' : 'col'
  let s = `layout: ${dir}`
  if (node.itemSpacing) s += ` gap=${node.itemSpacing}`
  const justify = alignWord(node.primaryAxisAlignItems)
  if (justify) s += ` justify=${justify}`
  const align = alignWord(node.counterAxisAlignItems)
  if (align) s += ` align=${align}`
  const pad = formatPadding(node.padding)
  if (pad) s += ` pad=${pad}`
  return s
}

export function formatText(characters?: string, maxLen = 40): string | null {
  if (!characters) return null
  const text = characters.length > maxLen ? characters.slice(0, maxLen) + '…' : characters
  return `"${text.replace(/\n/g, '↵')}"`
}

export function formatFont(node: FigmaNode): string | null {
  const hasSegments = Boolean(node.segments && node.segments.length > 0)
  if (!node.fontSize && !hasSegments) return null
  const family = node.fontFamily || ''
  const style = node.fontStyle && node.fontStyle !== 'Regular' ? ` ${node.fontStyle}` : ''
  const size = node.fontSize ? `${node.fontSize}px` : 'mixed'
  return `font: ${size}${family ? ` ${family}${style}` : ''}${formatTextExtras(node)}`
}

export function installHint(pkg: string): string {
  const ua = process.env.npm_config_user_agent
  if (ua?.startsWith('bun')) return `bun add -d ${pkg}`
  if (ua?.startsWith('pnpm')) return `pnpm add -D ${pkg}`
  if (ua?.startsWith('yarn')) return `yarn add -D ${pkg}`
  return `npm install -D ${pkg}`
}

export function figmaLaunchHint(port = 9222): string {
  if (process.platform === 'win32')
    return `"%LOCALAPPDATA%\\Figma\\Figma.exe" --remote-debugging-port=${port}`
  if (process.platform === 'linux') return `figma --remote-debugging-port=${port}`
  return `open -a Figma --args --remote-debugging-port=${port}`
}

export function figmaBinaryPath(): string | null {
  if (process.platform === 'darwin') return '/Applications/Figma.app/Contents/MacOS/Figma'
  if (process.platform === 'win32') return `${process.env.LOCALAPPDATA}\\Figma\\Figma.exe`
  if (process.platform === 'linux') return '/usr/bin/figma'
  return null
}
