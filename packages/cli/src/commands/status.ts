import { defineCommand } from 'citty'

import { listFigmaFiles, type FigmaFileTarget } from '../cdp.ts'
import { getStatus, getFileKey } from '../client.ts'
import { figmaLaunchHint } from '../format.ts'

function formatFile(file: FigmaFileTarget): string {
  return `${file.name} (${file.fileKey})`
}

function printOpenFiles(files: FigmaFileTarget[]): void {
  if (files.length > 0) {
    console.log('')
    console.log('Open files:')
    for (const file of files) {
      const marker = file.active ? '*' : ' '
      console.log(`  ${marker} ${formatFile(file)}`)
    }
  }

  console.log('')
  console.log('Switch files:')
  console.log('  figma-use file list')
  console.log('  figma-use file open <key-or-url>')
  console.log('  figma-use file select <name-or-key>')
}

export default defineCommand({
  meta: { description: 'Check connection status' },
  args: { json: { type: 'boolean', description: 'Output as JSON' } },
  async run({ args }) {
    const result = {
      connected: false,
      fileName: null as string | null,
      fileKey: null as string | null,
      activeFile: null as FigmaFileTarget | null,
      files: [] as FigmaFileTarget[],
      error: null as string | null
    }

    // Target list comes over plain HTTP, so it works even when tab eval fails
    result.files = await listFigmaFiles().catch(() => [])

    const status = await getStatus()
    result.connected = status.connected
    result.fileName = status.fileName || null
    result.error = status.error || null

    if (result.connected) {
      result.fileKey = await getFileKey().catch(() => null)
      result.activeFile =
        result.files.find((file) => file.active) ||
        result.files.find((file) => file.fileKey === result.fileKey) ||
        null
    }

    if (args.json) {
      console.log(JSON.stringify(result, null, 2))
      return
    }

    if (result.connected) {
      console.log('✓ Connected to Figma')
      if (result.activeFile) {
        console.log(`  Active file: ${formatFile(result.activeFile)}`)
      } else {
        if (result.fileName) console.log(`  File: ${result.fileName}`)
        if (result.fileKey) console.log(`  Key: ${result.fileKey}`)
      }

      printOpenFiles(result.files)
    } else if (result.files.length > 0) {
      console.log('✗ Figma is running, but commands cannot reach the file tab')
      if (result.error) {
        for (const line of result.error.split('\n')) {
          console.log(`  ${line}`)
        }
      }

      printOpenFiles(result.files)
      process.exit(1)
    } else {
      console.log('✗ Not connected to Figma')
      console.log(`  Start Figma with: ${figmaLaunchHint()}`)
      process.exit(1)
    }
  }
})
