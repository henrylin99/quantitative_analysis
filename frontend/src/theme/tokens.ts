/**
 * 前端色值唯一来源（设计系统 v2）
 *
 * CSS 侧以 HSL 三元组形式定义在 styles/theme.css（--qt-*），
 * 图表库（lightweight-charts / ECharts）需要具体色值，统一从本文件取，
 * 契约测试 tests/ui/test_frontend_design_tokens_contract.py 校验两侧一致。
 */

/** 暗色主题基础色（对应 CSS [data-theme='dark']） */
export const DARK_COLORS = {
  canvas: '#0b0d11',
  surface: '#101318',
  raised: '#161a21',
  overlay: '#1c212b',
  line: '#333945',
  fg: '#e2e6ec',
  fg2: '#9aa3b0',
  fg3: '#6a7382',
  accent: '#6366f1',
  up: '#f87171',
  down: '#4ade80',
  warn: '#fbbf24',
} as const

/** 浅色主题基础色（对应 CSS [data-theme='light']） */
export const LIGHT_COLORS = {
  canvas: '#f2f4f7',
  surface: '#ffffff',
  raised: '#f7f8fa',
  overlay: '#ffffff',
  line: '#d9dde3',
  fg: '#12161c',
  fg2: '#4a5462',
  fg3: '#78808e',
  accent: '#4f46e5',
  up: '#dc2626',
  down: '#12874a',
  warn: '#b45309',
} as const

/** 图表调色板：lightweight-charts 不支持 CSS 变量，需具体色值 */
export interface ChartPalette {
  text: string
  gridVert: string
  gridHorz: string
  border: string
  crosshair: string
  labelBg: string
  up: string
  down: string
  upSoft: string
  downSoft: string
  accent: string
  amber: string
  teal: string
  violet: string
  zeroLine: string
}

export const DARK_CHART: ChartPalette = {
  text: DARK_COLORS.fg2,
  gridVert: 'rgba(255, 255, 255, 0.045)',
  gridHorz: 'rgba(255, 255, 255, 0.085)',
  border: DARK_COLORS.line,
  crosshair: DARK_COLORS.fg3,
  labelBg: DARK_COLORS.overlay,
  up: DARK_COLORS.up,
  down: DARK_COLORS.down,
  upSoft: 'rgba(248, 113, 113, 0.72)',
  downSoft: 'rgba(74, 222, 128, 0.72)',
  accent: DARK_COLORS.accent,
  amber: DARK_COLORS.warn,
  teal: '#34d399',
  violet: '#a78bfa',
  zeroLine: '#39404d',
}

export const LIGHT_CHART: ChartPalette = {
  text: LIGHT_COLORS.fg2,
  gridVert: 'rgba(15, 23, 42, 0.05)',
  gridHorz: 'rgba(15, 23, 42, 0.09)',
  border: LIGHT_COLORS.line,
  crosshair: LIGHT_COLORS.fg3,
  labelBg: LIGHT_COLORS.overlay,
  up: LIGHT_COLORS.up,
  down: LIGHT_COLORS.down,
  upSoft: 'rgba(220, 38, 38, 0.66)',
  downSoft: 'rgba(18, 135, 74, 0.66)',
  accent: LIGHT_COLORS.accent,
  amber: LIGHT_COLORS.warn,
  teal: '#0d9488',
  violet: '#7c3aed',
  zeroLine: '#b6bcc7',
}

/** 指标均线配色（替代 AnalysisPage 中硬编码的 MA_COLORS） */
export const MA_COLORS = ['#fbbf24', '#60a5fa', '#c084fc', '#22d3ee']
