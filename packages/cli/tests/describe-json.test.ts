import { describe, test, expect } from 'bun:test'

import {
  toCompactNode,
  stringifyCompact,
  autoDepth,
  hasCollapsed,
  countCompactNodes
} from '../src/describe-json.ts'

import type { FigmaNode } from '../src/types.ts'

const textNode: FigmaNode = {
  id: '1:2',
  name: 'Hello world',
  type: 'TEXT',
  x: 10,
  y: 20,
  width: 100.4,
  height: 16.6,
  characters: 'Hello world',
  fontSize: 14,
  fontFamily: 'Roboto',
  fontStyle: 'Medium',
  lineHeight: { unit: 'PERCENT', value: 110 },
  fills: [{ type: 'SOLID', color: '#2E2F31' }]
}

const frame: FigmaNode = {
  id: '1:1',
  name: 'Card',
  type: 'FRAME',
  x: 0,
  y: 0,
  width: 343,
  height: 120,
  layoutMode: 'VERTICAL',
  itemSpacing: 12,
  padding: { top: 16, right: 16, bottom: 16, left: 16 },
  counterAxisAlignItems: 'CENTER',
  layoutSizingHorizontal: 'FILL',
  cornerRadius: 8,
  fills: [{ type: 'SOLID', color: '#FFFFFF' }],
  strokes: [{ type: 'SOLID', color: '#E0E0E0' }],
  strokeWeight: 1,
  effects: [{ type: 'DROP_SHADOW', radius: 8, color: '#00000026', offset: { x: 0, y: 2 } }],
  children: [textNode, { id: '1:3', name: 'hidden layer', type: 'RECTANGLE', visible: false }]
}

describe('toCompactNode', () => {
  test('folds styles into compact strings and omits empty props', () => {
    const out = toCompactNode(frame, { maxDepth: -1, showHidden: false })
    expect(out.id).toBe('1:1')
    expect(out.type).toBe('frame')
    expect(out.size).toBe('343×120 @ 0,0')
    expect(out.layout).toBe('col gap=12 align=center pad=16 w:fill')
    expect(out.fill).toBe('#FFFFFF')
    expect(out.stroke).toBe('#E0E0E0 1px')
    expect(out.radius).toBe(8)
    expect(out.effects).toBe('shadow 0,2 8px #00000026')
    expect(out.opacity).toBeUndefined()
    expect(out.text).toBeUndefined()
  })

  test('text nodes get text/font/color, auto-name is dropped', () => {
    const out = toCompactNode(textNode, { maxDepth: -1, showHidden: false })
    expect(out.name).toBeUndefined()
    expect(out.text).toBe('Hello world')
    expect(out.font).toBe('14px Roboto Medium lh=110%')
    expect(out.color).toBe('#2E2F31')
    expect(out.size).toBe('100×17 @ 10,20')
  })

  test('keeps text node name when it differs from content', () => {
    const named = { ...textNode, name: 'title' }
    const out = toCompactNode(named, { maxDepth: -1, showHidden: false })
    expect(out.name).toBe('title')
  })

  test('hidden children are skipped and counted', () => {
    const out = toCompactNode(frame, { maxDepth: -1, showHidden: false })
    expect(out.hiddenChildren).toBe(1)
    expect((out.children as unknown[]).length).toBe(1)

    const withHidden = toCompactNode(frame, { maxDepth: -1, showHidden: true })
    expect(withHidden.hiddenChildren).toBeUndefined()
    expect((withHidden.children as unknown[]).length).toBe(2)
  })

  test('depth limit collapses children into a count', () => {
    const out = toCompactNode(frame, { maxDepth: 0, showHidden: false })
    expect(out.children).toBe(1)
    expect(hasCollapsed(out)).toBe(true)
    expect(hasCollapsed(toCompactNode(frame, { maxDepth: -1, showHidden: false }))).toBe(false)
  })

  test('mixed corner radii render as a shorthand string', () => {
    const node: FigmaNode = {
      id: '2:1',
      name: 'r',
      type: 'RECTANGLE',
      topLeftRadius: 4,
      topRightRadius: 0,
      bottomRightRadius: 0,
      bottomLeftRadius: 4
    }
    const out = toCompactNode(node, { maxDepth: -1, showHidden: false })
    expect(out.radius).toBe('4 0 0 4')
  })

  test('long text is truncated with a remainder marker', () => {
    const node: FigmaNode = {
      id: '3:1',
      name: 'long',
      type: 'TEXT',
      characters: 'x'.repeat(250)
    }
    const out = toCompactNode(node, { maxDepth: -1, showHidden: false })
    expect(out.text).toBe(`${'x'.repeat(200)}… (+50 chars)`)
  })
})

describe('stringifyCompact', () => {
  test('produces valid JSON with one line per node', () => {
    const out = toCompactNode(frame, { maxDepth: -1, showHidden: false })
    const s = stringifyCompact(out)
    expect(JSON.parse(s)).toEqual(JSON.parse(JSON.stringify(out)))
    // one node per line: root + text child, plus the closing bracket line
    expect(s.split('\n').length).toBe(3)
  })

  test('collapsed subtree serializes as a numeric children value', () => {
    const out = toCompactNode(frame, { maxDepth: 0, showHidden: false })
    const parsed = JSON.parse(stringifyCompact(out))
    expect(parsed.children).toBe(1)
  })
})

describe('autoDepth', () => {
  const deep = (depth: number, fanout: number): FigmaNode => ({
    id: `d${depth}`,
    name: `d${depth}`,
    type: 'FRAME',
    children:
      depth === 0
        ? []
        : Array.from({ length: fanout }, (_, i) => ({
            ...deep(depth - 1, fanout),
            id: `d${depth}c${i}`
          }))
  })

  test('returns -1 when the whole tree fits', () => {
    expect(autoDepth(deep(3, 2), 500, false)).toBe(-1)
  })

  test('limits depth to stay within budget', () => {
    const tree = deep(4, 5) // 1 + 5 + 25 + 125 + 625 nodes per level
    const d = autoDepth(tree, 200, false)
    expect(d).toBe(3)
    const compact = toCompactNode(tree, { maxDepth: d, showHidden: false })
    expect(countCompactNodes(compact)).toBeLessThanOrEqual(200)
  })
})
