import { defineCommand } from 'citty'

import { sendCommand, handleError } from '../../client.ts'
import {
  formatFill,
  formatStroke,
  formatLayout,
  formatText,
  formatFont,
  formatCellContext,
  fail,
  formatType
} from '../../format.ts'

import type { FigmaNode } from '../../types.ts'

type TreeOptions = {
  showHidden: boolean
  maxDepth: number
  interactive: boolean
  ids: boolean
  raw?: boolean
}

function label(node: FigmaNode): string {
  const text = node.characters?.replace(/\n/g, '↵')
  if (text) return text.length > 80 ? text.slice(0, 80) + '…' : text
  return node.name || node.type.toLowerCase()
}

function nodeRef(node: FigmaNode, options: Pick<TreeOptions, 'ids'>): string {
  const id = options.ids ? ` (${node.id})` : ''
  return `${formatType(node.type)} "${label(node)}"${id}`
}

function box(node: FigmaNode, coords = true): string | null {
  if (node.width === undefined || node.height === undefined) return null
  const size = `${Math.round(node.width)}×${Math.round(node.height)}`
  if (!coords) return size
  const x = node.x !== undefined ? Math.round(node.x) : 0
  const y = node.y !== undefined ? Math.round(node.y) : 0
  return `${size} @ (${x}, ${y})`
}

function rawFormatTreeNode(
  node: FigmaNode,
  depth: number,
  index: number,
  options: TreeOptions
): string[] {
  const lines: string[] = []

  if (!options.showHidden && node.visible === false) return lines
  if (options.maxDepth !== -1 && depth > options.maxDepth) return lines

  const indent = '  '.repeat(depth)
  const type = node.type.toLowerCase()

  const isInteractive = [
    'frame',
    'component',
    'instance',
    'text',
    'rectangle',
    'ellipse',
    'vector',
    'group',
    'booleanoperation'
  ].includes(node.type.toLowerCase().replace('_', ''))

  if (options.interactive && !isInteractive && depth > 0) {
    if (node.children) {
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i]
        if (child) lines.push(...rawFormatTreeNode(child, depth, i, options))
      }
    }
    return lines
  }

  let line = `${indent}[${index}] ${type} "${node.name}" (${node.id})`

  const props: string[] = []

  if (node.width !== undefined && node.height !== undefined) {
    const x = node.x !== undefined ? Math.round(node.x) : 0
    const y = node.y !== undefined ? Math.round(node.y) : 0
    props.push(`${Math.round(node.width)}×${Math.round(node.height)} at (${x}, ${y})`)
  }

  const fill = formatFill(node.fills)
  if (fill) props.push(`fill: ${fill}`)

  const stroke = formatStroke(node.strokes, node.strokeWeight)
  if (stroke) props.push(`stroke: ${stroke}`)

  if (node.cornerRadius) props.push(`radius: ${node.cornerRadius}`)

  const layout = formatLayout(node)
  if (layout) props.push(layout)

  const text = formatText(node.characters)
  if (text) props.push(text)

  const font = formatFont(node)
  if (font) props.push(font)

  props.push(...formatCellContext(node))

  if (node.opacity !== undefined && node.opacity < 1) props.push(`opacity: ${Math.round(node.opacity * 100)}%`)
  if (node.visible === false) props.push('hidden')
  if (node.locked) props.push('locked')

  if (props.length) line += '\n' + indent + '    ' + props.join(' | ')
  lines.push(line)

  if (node.children && (options.maxDepth === -1 || depth < options.maxDepth)) {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]
      if (child) lines.push(...rawFormatTreeNode(child, depth + 1, i, options))
    }
  }

  return lines
}

function visibleChildren(node: FigmaNode, options: Pick<TreeOptions, 'showHidden'>): FigmaNode[] {
  return (node.children || []).filter((child) => options.showHidden || child.visible !== false)
}

function textChildren(node: FigmaNode): FigmaNode[] {
  return (node.children || []).filter((child) => child.type === 'TEXT')
}

function rowFrames(node: FigmaNode): FigmaNode[] {
  return (node.children || []).filter(
    (child) => child.type === 'FRAME' && textChildren(child).length >= 2
  )
}

function findTable(node: FigmaNode): FigmaNode | null {
  if (isTableLike(node)) return node
  for (const child of node.children || []) {
    const found = findTable(child)
    if (found) return found
  }
  return null
}

function isTableLike(node: FigmaNode): boolean {
  const rows = rowFrames(node)
  if (rows.length < 3) return false
  const maxTextCols = Math.max(...rows.map((row) => textChildren(row).length))
  return maxTextCols >= 3 || /table|табл/i.test(node.name)
}

function commonStyleKey(node: FigmaNode): string | null {
  if (node.type !== 'TEXT') return null
  const fill = formatFill(node.fills) || ''
  const weight = node.fontWeight || (node.fontStyle === 'Bold' ? 700 : 400)
  const family = node.fontFamily || ''
  const size = node.fontSize || ''
  const lh = node.lineHeight ? `${node.lineHeight.value}${node.lineHeight.unit === 'PERCENT' ? '%' : 'px'}` : ''
  if (!family && !size && !fill) return null
  return `${size}px ${family}${weight !== 400 ? ` ${weight}` : ''}${lh ? ` lh=${lh}` : ''}${fill ? ` ${fill}` : ''}`.trim()
}

function collectTextStyles(node: FigmaNode, counts = new Map<string, number>()): Map<string, number> {
  const key = commonStyleKey(node)
  if (key) counts.set(key, (counts.get(key) || 0) + 1)
  for (const child of node.children || []) collectTextStyles(child, counts)
  return counts
}

function styleLegend(node: FigmaNode): string[] {
  const entries = [...collectTextStyles(node).entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
  if (entries.length === 0) return []
  return entries.map(([style, count], i) => `T${i + 1}: ${style} (${count}×)`)
}

function summarizeColumns(rows: FigmaNode[]): string[] {
  const row = rows.find((r) => textChildren(r).length >= 4) || rows[0]
  if (!row) return []
  const cols = textChildren(row)
  return cols.map((col, i) => {
    const own = `${Math.round(col.width || 0)}px`
    const ctx = col.context?.cell
    const width = ctx ? `${Math.round(ctx.width)}px track, text ${own}` : own
    const x = col.x !== undefined ? `x=${Math.round(col.x)}` : ''
    return `  ${i + 1}. ${width}${x ? `, ${x}` : ''}`
  })
}

function summarizeCategory(rows: FigmaNode[]): string[] {
  const items = rows
    .map((row) => textChildren(row).find((child) => child.context))
    .filter((node): node is FigmaNode => Boolean(node))
  if (items.length === 0) return []

  const first = items[0]!
  const inset = first.context!.inset
  const insetX = inset.left === inset.right ? `${inset.left}px` : `${inset.left}/${inset.right}px`
  const colors = new Map<string, string>()
  for (const item of items) {
    const code = label(item)
    const fill = item.context?.backing.fill
    if (fill && !colors.has(code)) colors.set(code, fill)
  }

  return [
    `category: track ${Math.round(first.context!.cell.width)}px, text ${Math.round(first.width || 0)}px, inset-x ${insetX}`,
    `  colors: ${[...colors.entries()].map(([code, fill]) => `${code} ${fill}`).join(', ')}`
  ]
}

function summarizeRow(row: FigmaNode, rowNumber: number): string {
  const cells = textChildren(row)
  const category = cells.find((cell) => cell.context)
  const rowHeight = category?.context?.cell.height || row.height || 0
  const parts = cells.map((cell) => {
    const text = label(cell)
    if (!cell.context) return text
    const fill = cell.context.backing.fill ? ` ${cell.context.backing.fill}` : ''
    return `${text}${fill}`
  })
  return `  ${rowNumber}. h=${Math.round(rowHeight)}  ${parts.join(' | ')}`
}

function formatTableSummary(node: FigmaNode, options: TreeOptions, depth: number): string[] {
  const indent = '  '.repeat(depth)
  const rows = rowFrames(node)
  const header = rows[0] && textChildren(rows[0]).length < 4 ? rows[0] : null
  const dataRows = header ? rows.slice(1) : rows
  const skipped = dataRows.filter((row) => textChildren(row).length < 4).length
  const lines: string[] = []
  const b = box(node, false)
  lines.push(`${indent}${nodeRef(node, options)}${b ? ` ${b}` : ''}`)

  const layout = formatLayout(node)
  if (layout) lines.push(`${indent}  ${layout}`)

  const columns = summarizeColumns(rows)
  if (columns.length) lines.push(`${indent}  columns:\n${columns.map((l) => indent + l).join('\n')}`)

  const category = summarizeCategory(rows)
  if (category.length) lines.push(...category.map((l) => `${indent}  ${l}`))

  if (header) {
    const headers = textChildren(header).map(label)
    if (headers.length) lines.push(`${indent}  headers: ${headers.join(' | ')}`)
  }

  const divider = (node.children || []).find((child) => child.type === 'RECTANGLE' && formatFill(child.fills))
  if (divider) lines.push(`${indent}  dividers: ${formatFill(divider.fills)}, ${Math.round(divider.height || 0)}px`)

  lines.push(`${indent}  rows: ${dataRows.length}${skipped ? ` (${skipped} skipped/partial)` : ''}`)
  for (let i = 0; i < Math.min(dataRows.length, 12); i++) lines.push(indent + summarizeRow(dataRows[i]!, i + 1))
  if (dataRows.length > 12) lines.push(`${indent}  … ${dataRows.length - 12} more rows`)

  return lines
}

function formatCompactTreeNode(
  node: FigmaNode,
  depth: number,
  index: number,
  options: TreeOptions
): string[] {
  const lines: string[] = []
  if (!options.showHidden && node.visible === false) return lines
  if (options.maxDepth !== -1 && depth > options.maxDepth) return lines

  const indent = '  '.repeat(depth)
  if (isTableLike(node)) return formatTableSummary(node, options, depth)

  const parts: string[] = []
  const b = box(node, depth <= 1)
  if (b) parts.push(b)
  const layout = formatLayout(node)
  if (layout) parts.push(layout)
  const fill = node.type !== 'TEXT' ? formatFill(node.fills) : null
  if (fill) parts.push(`fill ${fill}`)
  const context = formatCellContext(node)
  if (context.length) parts.push(context.join(', '))
  if (node.visible === false) parts.push('hidden')
  if (node.locked) parts.push('locked')

  const prefix = depth === 0 ? '' : `[${index}] `
  lines.push(`${indent}${prefix}${nodeRef(node, options)}${parts.length ? ` — ${parts.join('; ')}` : ''}`)

  if (node.type === 'TEXT') return lines
  if (options.maxDepth !== -1 && depth >= options.maxDepth) return lines

  for (let i = 0; i < visibleChildren(node, options).length; i++) {
    const child = visibleChildren(node, options)[i]!
    // In compact mode, omit divider rectangles and backing-only rect stacks unless they are the target.
    if (child.type === 'RECTANGLE' && formatFill(child.fills) && depth > 0) continue
    if (['INSTANCE', 'COMPONENT'].includes(child.type) && child.children && depth > 0) {
      lines.push(...formatCompactTreeNode({ ...child, children: [] }, depth + 1, i, options))
      continue
    }
    lines.push(...formatCompactTreeNode(child, depth + 1, i, options))
  }
  return lines
}

export function formatDescribeNode(node: FigmaNode, options: { ids?: boolean } = {}): string {
  const ids = options.ids ?? false
  const lines: string[] = []
  const b = box(node, false)
  lines.push(`# ${nodeRef(node, { ids })}${b ? ` ${b}` : ''}`)

  const rootLayout = formatLayout(node)
  const table = findTable(node)
  lines.push('')
  lines.push('## Summary')
  lines.push(rootLayout ? `- Root ${rootLayout.replace(/^layout: /, 'layout: ')}` : '- Root has no auto-layout metadata')
  if (table) {
    lines.push(`- Contains table-like frame ${ids ? `(${table.id}) ` : ''}${box(table, false) || ''}`.trim())
    const rows = rowFrames(table)
    const hasHeader = rows[0] && textChildren(rows[0]).length < 4
    lines.push(`- Rows: ${hasHeader ? rows.length - 1 : rows.length}; columns: ${Math.max(...rows.map((row) => textChildren(row).length))}`)
  }

  const legend = styleLegend(node)
  if (legend.length) {
    lines.push('')
    lines.push('## Style Legend')
    lines.push(...legend.map((line) => `- ${line}`))
  }

  lines.push('')
  lines.push('## Layout')
  if (table) {
    lines.push(...formatTableSummary(table, { showHidden: false, maxDepth: -1, interactive: false, ids }, 0))
  } else {
    lines.push(...formatCompactTreeNode(node, 0, 0, { showHidden: false, maxDepth: 3, interactive: false, ids }))
  }

  return lines.join('\n')
}

function formatContentInventory(node: FigmaNode): string {
  const lines: string[] = []
  const visit = (n: FigmaNode) => {
    if (n.visible === false) return
    if (n.characters) lines.push(n.characters.replace(/\n/g, '↵'))
    for (const child of n.children || []) visit(child)
  }
  visit(node)
  return [...new Set(lines)].join('\n')
}

const MAX_NODES = 500

export async function getTreeResult(id: string | undefined, context: boolean): Promise<FigmaNode> {
  const resolvedId = id || ((await sendCommand('get-current-page', {})) as { id: string }).id
  return (await sendCommand('get-node-tree', { id: resolvedId, context })) as FigmaNode
}

export default defineCommand({
  meta: { description: 'Get node tree with compact layout summary by default' },
  args: {
    id: { type: 'positional', description: 'Node ID (default: current page)', required: false },
    depth: { type: 'string', description: 'Max depth (-1 for unlimited)', default: '-1' },
    interactive: { type: 'boolean', description: 'Only show interactive elements', alias: 'i' },
    hidden: { type: 'boolean', description: 'Include hidden nodes' },
    ids: { type: 'boolean', description: 'Show node IDs in compact output' },
    'no-ids': { type: 'boolean', description: 'Hide node IDs in compact output (default)' },
    raw: { type: 'boolean', description: 'Use the previous exhaustive tree formatter' },
    verbose: { type: 'boolean', description: 'Alias for --raw' },
    profile: {
      type: 'string',
      description: 'Output profile: inspect (compact), handoff (Markdown), content, raw'
    },
    context: {
      type: 'boolean',
      description: 'Resolve backing cell context (use --no-context to disable)',
      default: true
    },
    json: { type: 'boolean', description: 'Output as JSON' },
    force: { type: 'boolean', description: 'Skip node count limit', alias: 'f' }
  },
  async run({ args }) {
    try {
      const result = await getTreeResult(args.id as string | undefined, args.context !== false)
      const maxDepth = Number(args.depth)

      const countNodes = (n: FigmaNode, depth: number): number => {
        if (maxDepth !== -1 && depth > maxDepth) return 0
        return 1 + (n.children?.reduce((sum, c) => sum + countNodes(c, depth + 1), 0) || 0)
      }
      const total = countNodes(result, 0)

      if (!args.force && total > MAX_NODES) {
        console.error(
          fail(
            `Tree has ${total} nodes (limit: ${MAX_NODES}). Use --depth to limit or --force to override.`
          )
        )
        process.exit(1)
      }

      if (args.json) {
        console.log(JSON.stringify(result, null, 2))
        return
      }

      const profile = String(args.profile || 'inspect').toLowerCase()
      if (profile === 'content') {
        console.log(formatContentInventory(result))
        return
      }
      if (profile === 'handoff') {
        console.log(formatDescribeNode(result, { ids: Boolean(args.ids) }))
        return
      }

      const options: TreeOptions = {
        showHidden: Boolean(args.hidden),
        maxDepth,
        interactive: Boolean(args.interactive),
        ids: Boolean(args.ids) && !args['no-ids'],
        raw: Boolean(args.raw || args.verbose || profile === 'raw')
      }

      const lines = options.raw
        ? rawFormatTreeNode(result, 0, 0, options)
        : formatCompactTreeNode(result, 0, 0, options)
      console.log(lines.join('\n'))
      console.log(`\n${total} nodes`)
    } catch (e) {
      handleError(e)
    }
  }
})
