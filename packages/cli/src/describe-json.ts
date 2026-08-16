import {
  formatType,
  formatColor,
  formatFill,
  formatStroke,
  formatSizing,
  formatPadding,
  formatFont,
  alignWord
} from './format.ts'

import type { FigmaNode, FigmaEffect, FigmaPaint } from './types.ts'

// Compact JSON node description: one object per node, style values folded into
// short CSS-like strings, empty/default properties omitted entirely.

export type CompactNode = {
  [key: string]: unknown
  children?: CompactNode[] | number
}

export type CompactOptions = {
  maxDepth: number
  showHidden: boolean
}

const MAX_TEXT = 200

function paints(list?: FigmaPaint[]): string | null {
  if (!list || list.length === 0) return null
  return list.map(formatColor).join(' + ')
}

function radius(node: FigmaNode): number | string | null {
  if (node.cornerRadius) return node.cornerRadius
  const corners = [
    node.topLeftRadius,
    node.topRightRadius,
    node.bottomRightRadius,
    node.bottomLeftRadius
  ]
  if (corners.some((r) => r)) return corners.map((r) => r ?? 0).join(' ')
  return null
}

const EFFECT_NAMES: Record<string, string> = {
  DROP_SHADOW: 'shadow',
  INNER_SHADOW: 'inner-shadow',
  LAYER_BLUR: 'blur',
  BACKGROUND_BLUR: 'bg-blur'
}

function effects(list?: FigmaEffect[]): string | null {
  if (!list || list.length === 0) return null
  const parts = list
    .filter((e) => e.visible !== false)
    .map((e) => {
      const bits = [EFFECT_NAMES[e.type] || e.type.toLowerCase()]
      if (e.offset && (e.offset.x || e.offset.y)) bits.push(`${e.offset.x},${e.offset.y}`)
      if (e.radius) bits.push(`${e.radius}px`)
      if (e.spread) bits.push(`spread=${e.spread}`)
      if (e.color) bits.push(e.color)
      return bits.join(' ')
    })
  return parts.length ? parts.join('; ') : null
}

function layout(node: FigmaNode): string | null {
  const parts: string[] = []
  if (node.layoutMode && node.layoutMode !== 'NONE') {
    parts.push(
      node.layoutMode === 'HORIZONTAL' ? 'row' : node.layoutMode === 'GRID' ? 'grid' : 'col'
    )
    if (node.layoutWrap === 'WRAP') parts.push('wrap')
    if (node.itemSpacing) parts.push(`gap=${node.itemSpacing}`)
    const justify = alignWord(node.primaryAxisAlignItems)
    if (justify) parts.push(`justify=${justify}`)
    const align = alignWord(node.counterAxisAlignItems)
    if (align) parts.push(`align=${align}`)
    const pad = formatPadding(node.padding)
    if (pad) parts.push(`pad=${pad}`)
  }
  const sizing = formatSizing(node.layoutSizingHorizontal, node.layoutSizingVertical)
  if (sizing) parts.push(sizing)
  if (node.layoutPositioning === 'ABSOLUTE') parts.push('absolute')
  if (node.layoutGrow) parts.push('grow')
  return parts.length ? parts.join(' ') : null
}

function size(node: FigmaNode): string | null {
  if (node.width === undefined || node.height === undefined) return null
  const dims = `${Math.round(node.width)}×${Math.round(node.height)}`
  if (node.x === undefined && node.y === undefined) return dims
  return `${dims} @ ${Math.round(node.x ?? 0)},${Math.round(node.y ?? 0)}`
}

// Figma auto-names text layers after their content; repeating both wastes space.
function isAutoName(node: FigmaNode): boolean {
  if (!node.characters) return false
  const flat = node.characters.replace(/\s+/g, ' ').trim()
  return node.name === flat || flat.startsWith(node.name)
}

function text(node: FigmaNode): string | null {
  if (!node.characters) return null
  const flat = node.characters.replace(/\n/g, '↵')
  if (flat.length <= MAX_TEXT) return flat
  return `${flat.slice(0, MAX_TEXT)}… (+${flat.length - MAX_TEXT} chars)`
}

function cell(node: FigmaNode): string | null {
  const ctx = node.context
  if (!ctx) return null
  const { top, right, bottom, left } = ctx.inset
  const inset = top === bottom && left === right ? `${top} ${right}` : `${top} ${right} ${bottom} ${left}`
  const fill = ctx.backing.fill ? ` ${ctx.backing.fill}` : ''
  return `${Math.round(ctx.cell.width)}×${Math.round(ctx.cell.height)} inset=${inset} behind=${formatType(ctx.backing.type)}${fill} (${ctx.backing.id})`
}

export function toCompactNode(node: FigmaNode, options: CompactOptions, depth = 0): CompactNode {
  const out: CompactNode = { id: node.id, type: formatType(node.type) }

  const isText = node.type === 'TEXT'
  if (!(isText && isAutoName(node))) out.name = node.name

  const t = text(node)
  if (t !== null) out.text = t
  const font = formatFont(node)
  if (font) out.font = font.replace(/^font: /, '')
  if (isText) {
    const color = formatFill(node.fills)
    if (color) out.color = color
  }

  const s = size(node)
  if (s) out.size = s

  const l = layout(node)
  if (l) out.layout = l

  if (!isText) {
    const fill = paints(node.fills)
    if (fill) out.fill = fill
  }
  const stroke = formatStroke(node.strokes, node.strokeWeight)
  if (stroke) out.stroke = stroke
  const r = radius(node)
  if (r !== null) out.radius = r
  const fx = effects(node.effects)
  if (fx) out.effects = fx

  if (node.opacity !== undefined && node.opacity < 1) {
    out.opacity = `${Math.round(node.opacity * 100)}%`
  }
  if (node.rotation) out.rotation = Math.round(node.rotation * 100) / 100
  if (node.visible === false) out.hidden = true
  if (node.locked) out.locked = true

  const c = cell(node)
  if (c) out.cell = c

  if (node.matchedIcon) {
    const sim = node.matchedIconSimilarity
    out.icon = sim ? `${node.matchedIcon} (${Math.round(sim * 100)}%)` : node.matchedIcon
  }

  const all = node.children || []
  const kids = all.filter((child) => options.showHidden || child.visible !== false)
  const hiddenCount = all.length - kids.length
  if (hiddenCount > 0) out.hiddenChildren = hiddenCount

  if (kids.length) {
    if (options.maxDepth !== -1 && depth >= options.maxDepth) {
      out.children = kids.length
    } else {
      out.children = kids.map((child) => toCompactNode(child, options, depth + 1))
    }
  }

  return out
}

// Pretty printer: one line per node (scalars inline), children indented one
// level. A numeric "children" value means the subtree was collapsed by depth.
export function stringifyCompact(node: CompactNode, depth = 0): string {
  const pad = '  '.repeat(depth)
  const { children, ...rest } = node
  const scalars = Object.entries(rest)
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`)
    .join(', ')
  if (children === undefined) return `${pad}{ ${scalars} }`
  if (typeof children === 'number') return `${pad}{ ${scalars}, "children": ${children} }`
  const kids = children.map((child) => stringifyCompact(child, depth + 1)).join(',\n')
  return `${pad}{ ${scalars}, "children": [\n${kids}\n${pad}] }`
}

// Deepest depth whose cumulative visible-node count stays within budget
// (-1 = the whole tree fits).
export function autoDepth(node: FigmaNode, budget: number, showHidden: boolean): number {
  const levelCounts: number[] = []
  const visit = (n: FigmaNode, depth: number) => {
    if (!showHidden && n.visible === false) return
    levelCounts[depth] = (levelCounts[depth] || 0) + 1
    for (const child of n.children || []) visit(child, depth + 1)
  }
  visit(node, 0)

  let total = 0
  for (let depth = 0; depth < levelCounts.length; depth++) {
    total += levelCounts[depth]!
    if (total > budget) return Math.max(depth - 1, 1)
  }
  return -1
}

export function hasCollapsed(node: CompactNode): boolean {
  if (typeof node.children === 'number') return true
  if (!Array.isArray(node.children)) return false
  return node.children.some(hasCollapsed)
}

export function countCompactNodes(node: CompactNode): number {
  if (!Array.isArray(node.children)) return 1
  return 1 + node.children.reduce((sum, child) => sum + countCompactNodes(child), 0)
}
