import { defineCommand } from 'citty'

import { sendCommand, printResult, handleError } from '../../client.ts'

export default defineCommand({
  meta: { description: 'Get node properties' },
  args: {
    id: { type: 'positional', description: 'Node ID', required: true },
    props: { type: 'boolean', description: 'Show component variants/properties' },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const result = await sendCommand('get-node-info', { id: args.id })
      printResult(result, args.json, undefined, args.props)
    } catch (e) {
      handleError(e)
    }
  }
})
