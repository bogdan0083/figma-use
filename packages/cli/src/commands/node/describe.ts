import { defineCommand } from 'citty'

import { handleError } from '../../client.ts'
import { getTreeResult, formatDescribeNode } from './tree.ts'

export default defineCommand({
  meta: { description: 'Describe a node with a concise layout handoff summary' },
  args: {
    id: { type: 'positional', description: 'Node ID (default: current page)', required: false },
    ids: { type: 'boolean', description: 'Show node IDs in the description' },
    context: {
      type: 'boolean',
      description: 'Resolve backing cell context (use --no-context to disable)',
      default: true
    },
    json: { type: 'boolean', description: 'Output raw tree JSON instead of Markdown' }
  },
  async run({ args }) {
    try {
      const result = await getTreeResult(args.id as string | undefined, args.context !== false)
      if (args.json) {
        console.log(JSON.stringify(result, null, 2))
        return
      }
      console.log(formatDescribeNode(result, { ids: Boolean(args.ids) }))
    } catch (e) {
      handleError(e)
    }
  }
})
