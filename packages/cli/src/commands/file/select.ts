import { defineCommand } from 'citty'

import { selectFigmaFile } from '../../cdp.ts'
import { handleError } from '../../client.ts'
import { isDaemonRunning } from '../../daemon/index.ts'

export default defineCommand({
  meta: { description: 'Select an open Figma file by name, key, or URL' },
  args: {
    file: { type: 'positional', description: 'File name, key, or URL substring', required: true },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const file = await selectFigmaFile(args.file)
      if (args.json) {
        console.log(JSON.stringify(file, null, 2))
      } else {
        console.log(`Selected ${file.name} (${file.fileKey})`)
        if (isDaemonRunning()) {
          console.log('Daemon is running; restart it for daemon-routed commands to use this file.')
        }
      }
    } catch (e) {
      handleError(e)
    }
  }
})
