import { describe, test, expect } from 'bun:test'

import { run } from '../helpers.ts'

describe('status', () => {
  test('returns connected status', async () => {
    const result = (await run('status --json')) as {
      connected: boolean
      fileName: string
      activeFile: { fileKey: string } | null
      files: { fileKey: string }[]
      error: string | null
    }
    expect(result.connected).toBe(true)
    expect(typeof result.fileName).toBe('string')
    expect(Array.isArray(result.files)).toBe(true)
    expect(result.activeFile?.fileKey || result.files[0]?.fileKey).toBeDefined()
    expect(result.error).toBeNull()
  })
})
