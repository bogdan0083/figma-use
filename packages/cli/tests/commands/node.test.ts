import { describe, test, expect, beforeAll, afterAll } from 'bun:test'

import { run, trackNode, setupTestPage, teardownTestPage } from '../helpers.ts'

describe('node id normalization', () => {
  let frameId: string

  beforeAll(async () => {
    await setupTestPage('node-id-format')
    const frame = (await run(
      'create frame --x 0 --y 0 --width 400 --height 300 --name "ID Format Frame" --json'
    )) as any
    frameId = frame.id
    trackNode(frameId)

    const rect = (await run(
      `create rect --x 10 --y 10 --width 100 --height 50 --name "ChildRect" --parent "${frameId}" --json`
    )) as any
    trackNode(rect.id)
  })

  afterAll(async () => {
    await teardownTestPage()
  })

  // Figma URLs and clipboard ids use the dash form (11411-632) while the
  // plugin API expects colons (11411:632). All node commands must accept both.
  const dashId = () => frameId.replace(':', '-')
  const urlId = () =>
    `https://www.figma.com/design/FAKEKEY/name?node-id=${dashId()}&m=dev`

  test('children works with dash id format', async () => {
    const result = (await run(`node children ${dashId()} --json`)) as any[]
    expect(result.some((c) => c.name === 'ChildRect')).toBe(true)
  })

  test('children works with URL node-id format', async () => {
    const result = (await run(`node children "${urlId()}" --json`)) as any[]
    expect(result.some((c) => c.name === 'ChildRect')).toBe(true)
  })

  test('children still works with colon id format', async () => {
    const result = (await run(`node children ${frameId} --json`)) as any[]
    expect(result.some((c) => c.name === 'ChildRect')).toBe(true)
  })

  test('get/ancestors accept dash id', async () => {
    const info = (await run(`node get ${dashId()} --json`)) as any
    expect(info.id).toBe(frameId)

    const ancestors = (await run(`node ancestors ${dashId()} --json`)) as any[]
    expect(ancestors.some((a) => a.id === frameId)).toBe(true)
  })
})
