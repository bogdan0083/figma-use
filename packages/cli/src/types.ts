export interface FigmaNode {
  id: string
  name: string
  type: string
  x?: number
  y?: number
  width?: number
  height?: number
  absoluteBox?: { x: number; y: number; width: number; height: number }
  context?: FigmaNodeContext
  fills?: FigmaPaint[]
  strokes?: FigmaPaint[]
  strokeWeight?: number
  strokeAlign?: 'INSIDE' | 'OUTSIDE' | 'CENTER'
  strokeTopWeight?: number
  strokeBottomWeight?: number
  strokeLeftWeight?: number
  strokeRightWeight?: number
  cornerRadius?: number
  cornerSmoothing?: number
  topLeftRadius?: number
  topRightRadius?: number
  bottomLeftRadius?: number
  bottomRightRadius?: number
  opacity?: number
  blendMode?: string
  visible?: boolean
  locked?: boolean
  rotation?: number
  layoutMode?: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'
  layoutWrap?: 'NO_WRAP' | 'WRAP'
  layoutPositioning?: 'AUTO' | 'ABSOLUTE'
  layoutGrow?: number
  layoutAlign?: 'STRETCH' | 'INHERIT'
  primaryAxisSizingMode?: 'FIXED' | 'AUTO'
  counterAxisSizingMode?: 'FIXED' | 'AUTO'
  layoutSizingHorizontal?: 'FIXED' | 'HUG' | 'FILL'
  layoutSizingVertical?: 'FIXED' | 'HUG' | 'FILL'
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  itemSpacing?: number
  padding?: { top: number; right: number; bottom: number; left: number }
  primaryAxisAlignItems?: 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN'
  counterAxisAlignItems?: 'MIN' | 'CENTER' | 'MAX' | 'BASELINE'
  clipsContent?: boolean
  effects?: FigmaEffect[]
  children?: FigmaNode[]
  characters?: string
  fontSize?: number
  fontFamily?: string
  fontStyle?: string
  fontWeight?: number
  textAlignHorizontal?: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textAlignVertical?: 'TOP' | 'CENTER' | 'BOTTOM'
  textCase?: string
  textDecoration?: string
  lineHeight?: { unit: 'PIXELS' | 'PERCENT'; value: number }
  letterSpacing?: { unit: 'PIXELS' | 'PERCENT'; value: number }
  mixed?: string[]
  segments?: Array<{
    text: string
    start: number
    end: number
    fontFamily: string
    fontStyle: string
    fontSize: number
    fontWeight: number
  }>
  textAutoResize?: 'WIDTH_AND_HEIGHT' | 'HEIGHT' | 'NONE' | 'TRUNCATE'
  textPropertyRef?: string
  childCount?: number
  svgData?: string
  matchedIcon?: string
  matchedIconSimilarity?: number
}

export interface FigmaEffect {
  type: 'DROP_SHADOW' | 'INNER_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR'
  visible?: boolean
  radius?: number
  color?: string
  offset?: { x: number; y: number }
  spread?: number
  blendMode?: string
}

export interface FigmaNodeContext {
  cell: { width: number; height: number }
  inset: { top: number; right: number; bottom: number; left: number }
  backing: { id: string; type: string; fill?: string }
  stack?: Array<{ id: string; type: string; width: number; height: number; fill?: string }>
}

export interface FigmaPaint {
  type: string
  color?: string
  opacity?: number
}

export interface FigmaViewport {
  center: { x: number; y: number }
  zoom: number
  bounds: { x: number; y: number; width: number; height: number }
}

export interface FigmaPage {
  id: string
  name: string
}

export type { NodeRef } from '../../shared/types.ts'

export interface CreatedNode {
  id: string
  name: string
  type: string
}

export interface ChromeDevToolsTarget {
  id: string
  title: string
  type: string
  url: string
  webSocketDebuggerUrl?: string
}

export interface ExportResult {
  data: string
  filename?: string
}

export interface CommandResult {
  result?: unknown
  error?: string
}

export interface DeletedResult {
  deleted: boolean
}

export interface StatusResult {
  pluginConnected: boolean
}

export type { FormatOptions } from 'oxfmt'
