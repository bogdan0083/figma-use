import { defineCommand } from 'citty'

import { handleError } from '../../client.ts'
import {
  toCompactNode,
  stringifyCompact,
  autoDepth,
  countCompactNodes,
  hasCollapsed
} from '../../describe-json.ts'
import { dim } from '../../format.ts'
import { getTreeResult, formatDescribeNode } from './tree.ts'

const NODE_BUDGET = 500

export default defineCommand({
  meta: { description: 'Describe a node as compact JSON (styles, text, children)' },
  args: {
    id: { type: 'positional', description: 'Node ID (default: current page)', required: false },
    depth: {
      type: 'string',
      description: `Max depth: number, -1 for unlimited, auto = fit ~${NODE_BUDGET} nodes (default)`,
      default: 'auto'
    },
    hidden: { type: 'boolean', description: 'Include hidden nodes' },
    ids: { type: 'boolean', description: 'Show node IDs in the Markdown description (--md)' },
    context: {
      type: 'boolean',
      description: 'Resolve backing cell context (use --no-context to disable)',
      default: true
    },
    md: { type: 'boolean', description: 'Output Markdown layout handoff summary instead of JSON' },
    raw: { type: 'boolean', description: 'Output the full raw tree JSON (large)' },
    json: { type: 'boolean', description: 'Alias for --raw' }
  },
  async run({ args }) {
    try {
      const result = await getTreeResult(args.id as string | undefined, args.context !== false)

      if (args.raw || args.json) {
        console.log(JSON.stringify(result, null, 2))
        return
      }
      if (args.md) {
        console.log(formatDescribeNode(result, { ids: Boolean(args.ids) }))
        return
      }

      const showHidden = Boolean(args.hidden)
      const depthArg = String(args.depth || 'auto').toLowerCase()
      const maxDepth =
        depthArg === 'auto' ? autoDepth(result, NODE_BUDGET, showHidden) : Number(depthArg)

      const compact = toCompactNode(result, { maxDepth, showHidden })
      console.log(stringifyCompact(compact))

      if (hasCollapsed(compact)) {
        const notes: string[] = []
        if (depthArg === 'auto' && maxDepth !== -1) {
          notes.push(`depth auto-limited to ${maxDepth} (${countCompactNodes(compact)} nodes shown)`)
        }
        notes.push('numeric "children" = collapsed subtree; drill down: figma-use node describe <id>')
        console.error(dim(notes.join(' · ')))
      }
    } catch (e) {
      handleError(e)
    }
  }
})
