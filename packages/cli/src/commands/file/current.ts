import { defineCommand } from 'citty'

import { getCurrentFigmaFile } from '../../cdp.ts'
import { handleError } from '../../client.ts'

export default defineCommand({
  meta: { description: 'Show active Figma file target' },
  args: {
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const file = await getCurrentFigmaFile()
      if (args.json) {
        console.log(JSON.stringify(file, null, 2))
      } else {
        console.log(`${file.name} (${file.fileKey})`)
      }
    } catch (e) {
      handleError(e)
    }
  }
})
