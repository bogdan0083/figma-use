import { defineCommand } from 'citty'

import { listFigmaFiles } from '../../cdp.ts'
import { handleError } from '../../client.ts'

function formatFiles(files: Awaited<ReturnType<typeof listFigmaFiles>>): string {
  if (files.length === 0) return '(no open Figma files)'
  return files
    .map((file) => {
      const marker = file.selected ? '*' : ' '
      return `${marker} ${file.name} (${file.fileKey})`
    })
    .join('\n')
}

export default defineCommand({
  meta: { description: 'List open Figma files' },
  args: {
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const files = await listFigmaFiles()
      if (args.json) {
        console.log(JSON.stringify(files, null, 2))
      } else {
        console.log(formatFiles(files))
      }
    } catch (e) {
      handleError(e)
    }
  }
})
