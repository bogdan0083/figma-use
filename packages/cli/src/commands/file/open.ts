import { defineCommand } from 'citty'

import { openFigmaFile, getFileKey } from '../../cdp.ts'
import { getStatus, handleError } from '../../client.ts'
import { isDaemonRunning } from '../../daemon/index.ts'
import { sleep } from '../../retry.ts'

async function waitUntilReady(fileKey: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let lastError: string | undefined

  while (Date.now() < deadline) {
    const status = await getStatus()
    if (status.connected) {
      try {
        const activeKey = await getFileKey()
        if (activeKey === fileKey) return
        lastError = `Connected to ${activeKey}, expected ${fileKey}`
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    } else {
      lastError = status.error || 'Not connected'
    }
    await sleep(500)
  }

  throw new Error(
    `File ${fileKey} opened but Plugin API was not ready within ${Math.round(timeoutMs / 1000)}s` +
      (lastError ? ` (${lastError})` : '')
  )
}

export default defineCommand({
  meta: { description: 'Open a Figma file in Desktop (if needed) and select it' },
  args: {
    file: {
      type: 'positional',
      description: 'File key or https://www.figma.com/design/<key> URL',
      required: true
    },
    timeout: {
      type: 'string',
      description: 'Seconds to wait for the file tab to appear (default: 45)',
      default: '45'
    },
    'wait-ready': {
      type: 'boolean',
      description: 'Wait until Plugin API is ready (use --no-wait-ready to skip)',
      default: true
    },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    try {
      const timeoutSec = Number(args.timeout)
      if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
        throw new Error('--timeout must be a positive number of seconds')
      }
      const timeoutMs = Math.round(timeoutSec * 1000)

      const file = await openFigmaFile(args.file, { timeoutMs })

      if (args['wait-ready']) {
        await waitUntilReady(file.fileKey, timeoutMs)
      }

      if (args.json) {
        console.log(JSON.stringify(file, null, 2))
      } else {
        const action = file.opened ? 'Opened' : 'Selected'
        console.log(`${action} ${file.name} (${file.fileKey})`)
        if (isDaemonRunning()) {
          console.log('Daemon is running; restart it for daemon-routed commands to use this file.')
        }
      }
    } catch (e) {
      handleError(e)
    }
  }
})
