import { describe, expect, test } from 'bun:test'

import {
  preferDesignFileTarget,
  resolveFigmaOpenInput,
  targetHasFileKey
} from '../src/cdp-selection.ts'

describe('resolveFigmaOpenInput', () => {
  test('accepts bare file keys', () => {
    const resolved = resolveFigmaOpenInput('AbCdEfGhIjKlMnOpQrStUv')
    expect(resolved).toEqual({
      fileKey: 'AbCdEfGhIjKlMnOpQrStUv',
      openUrl: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv',
      kind: 'design'
    })
  })

  test('preserves design path slug and node-id query', () => {
    const resolved = resolveFigmaOpenInput(
      'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/My-File?node-id=1-2&t=abc'
    )
    expect(resolved.fileKey).toBe('AbCdEfGhIjKlMnOpQrStUv')
    expect(resolved.kind).toBe('design')
    expect(resolved.openUrl).toBe(
      'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/My-File?node-id=1-2&t=abc'
    )
  })

  test('accepts legacy /file/ URLs', () => {
    const resolved = resolveFigmaOpenInput('https://www.figma.com/file/AbCdEfGhIjKlMnOpQrStUv/Legacy')
    expect(resolved.fileKey).toBe('AbCdEfGhIjKlMnOpQrStUv')
    expect(resolved.kind).toBe('file')
    expect(resolved.openUrl).toBe('https://www.figma.com/file/AbCdEfGhIjKlMnOpQrStUv/Legacy')
  })

  test('accepts figma.com without www', () => {
    const resolved = resolveFigmaOpenInput('https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv')
    expect(resolved.fileKey).toBe('AbCdEfGhIjKlMnOpQrStUv')
    expect(resolved.openUrl).toBe('https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv')
  })

  test('rejects FigJam board URLs', () => {
    expect(() =>
      resolveFigmaOpenInput('https://www.figma.com/board/AbCdEfGhIjKlMnOpQrStUv/Board')
    ).toThrow(/FigJam boards/)
  })

  test('rejects non-https, credentials, and unknown hosts', () => {
    expect(() => resolveFigmaOpenInput('http://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv')).toThrow(
      /https/
    )
    expect(() =>
      resolveFigmaOpenInput('https://user:pass@www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv')
    ).toThrow(/credentials/)
    expect(() => resolveFigmaOpenInput('https://evil.com/design/AbCdEfGhIjKlMnOpQrStUv')).toThrow(
      /Unsupported host/
    )
  })

  test('rejects empty and malformed input', () => {
    expect(() => resolveFigmaOpenInput('')).toThrow(/required/)
    expect(() => resolveFigmaOpenInput('not a url')).toThrow(/Invalid Figma file input/)
    expect(() => resolveFigmaOpenInput('https://www.figma.com/files/recent')).toThrow(
      /Unsupported Figma URL path/
    )
  })
})

describe('preferDesignFileTarget / targetHasFileKey', () => {
  test('prefers design over legacy file URL', () => {
    const preferred = preferDesignFileTarget([
      { url: 'https://www.figma.com/file/AbCdEfGhIjKlMnOpQrStUv/Legacy' },
      { url: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Current' }
    ])
    expect(preferred?.url).toContain('/design/')
  })

  test('matches exact file keys only', () => {
    expect(
      targetHasFileKey(
        { url: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/X', type: 'page' },
        'AbCdEfGhIjKlMnOpQrStUv'
      )
    ).toBe(true)
    expect(
      targetHasFileKey(
        { url: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/X', type: 'page' },
        'OtherKey000000000000'
      )
    ).toBe(false)
  })
})
