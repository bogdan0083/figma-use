import { defineCommand } from 'citty'

import { sendCommand, printResult, handleError } from '../../client.ts'

export default defineCommand({
  meta: { description: 'Get node properties' },
  args: {
    id: { type: 'positional', description: 'Node ID', required: true },
    props: { type: 'boolean', description: 'Show component variants/properties' },
    context: {
      type: 'boolean',
      description: 'Resolve backing cell context (use --no-context to disable)',
      default: true
    },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const result = await sendCommand('get-node-info', {
        id: args.id,
        context: args.context !== false
      })
      printResult(result, args.json, undefined, args.props)
    } catch (e) {
      handleError(e)
    }
  }
})
