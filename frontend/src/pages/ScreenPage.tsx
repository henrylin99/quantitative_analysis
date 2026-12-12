import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { fetchAreas, fetchIndustries } from '../api/stocks'
import { runScreen } from '../api/analysis'
import { addWatchlistItem } from '../api/market'
import type { DynamicCondition, ScreenCriteria, ScreenResultData, ScreenRow } from '../api/types'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { DataTable, type DataTableColumn } from '../components/qt/DataTable'
import { Panel } from '../components/qt/Panel'
import { formatNumber, formatPercent, toLocalDate } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { Puzzle, Search } from 'lucide-react'

const OPERATORS = ['>', '>=', '<', '<=', '=', '!='] as const
const VALUE_SENTINEL = '__value__'
const TEMPLATE_KEY = 'screenTemplates'

const NUMERIC_FIELDS: { group: string; fields: { key: string; label: string }[] }[] = [
  {
    group: '基本信息',
    fields: [
      { key: 'daily_close', label: '收盘价' },
      { key: 'factor_change', label: '涨跌额' },
      { key: 'factor_pct_change', label: '涨跌幅' },
    ],
  },
  {
    group: '估值指标',
    fields: [
      { key: 'pe', label: 'PE' },
      { key: 'pe_ttm', label: 'PE(TTM)' },
      { key: 'pb', label: 'PB' },
      { key: 'ps', label: 'PS' },
      { key: 'ps_ttm', label: 'PS(TTM)' },
      { key: 'dv_ratio', label: '股息率' },
      { key: 'dv_ttm', label: '股息率(TTM)' },
    ],
  },
  {
    group: '市值交易',
    fields: [
      { key: 'total_mv', label: '总市值(万)' },
      { key: 'circ_mv', label: '流通市值(万)' },
      { key: 'turnover_rate', label: '换手率' },
      { key: 'turnover_rate_f', label: '换手率(自由流通)' },
      { key: 'volume_ratio', label: '量比' },
      { key: 'factor_vol', label: '成交量' },
      { key: 'factor_amount', label: '成交额' },
    ],
  },
  {
    group: '技术指标',
    fields: [
      { key: 'factor_macd_dif', label: 'MACD DIF' },
      { key: 'factor_macd_dea', label: 'MACD DEA' },
      { key: 'factor_macd', label: 'MACD' },
      { key: 'factor_kdj_k', label: 'KDJ K' },
      { key: 'factor_kdj_d', label: 'KDJ D' },
      { key: 'factor_kdj_j', label: 'KDJ J' },
      { key: 'factor_rsi_6', label: 'RSI6' },
      { key: 'factor_rsi_12', label: 'RSI12' },
      { key: 'factor_rsi_24', label: 'RSI24' },
      { key: 'factor_boll_upper', label: 'BOLL上轨' },
      { key: 'factor_boll_mid', label: 'BOLL中轨' },
      { key: 'factor_boll_lower', label: 'BOLL下轨' },
      { key: 'factor_cci', label: 'CCI' },
    ],
  },
  {
    group: '均线指标',
    fields: [
      { key: 'ma5', label: 'MA5' },
      { key: 'ma10', label: 'MA10' },
      { key: 'ma20', label: 'MA20' },
      { key: 'ma30', label: 'MA30' },
      { key: 'ma60', label: 'MA60' },
      { key: 'ma120', label: 'MA120' },
    ],
  },
  {
    group: '资金流向',
    fields: [
      { key: 'moneyflow_net_amount', label: '净流入额(万)' },
      { key: 'moneyflow_buy_lg_amount', label: '特大单买入(万)' },
      { key: 'moneyflow_buy_md_amount', label: '大单买入(万)' },
      { key: 'moneyflow_buy_md_amount_rate', label: '大单买入占比' },
      { key: 'moneyflow_buy_sm_amount', label: '小单买入(万)' },
      { key: 'moneyflow_buy_sm_amount_rate', label: '小单买入占比' },
    ],
  },
]

const FIELD_LABELS = new Map(NUMERIC_FIELDS.flatMap((g) => g.fields).map((f) => [f.key, f.label]))

/** 数值区间字段：label + 上下界（提交时以字符串送后端，与旧版一致） */
const RANGE_FIELDS: { label: string; min: keyof FormState; max: keyof FormState }[] = [
  { label: 'PE', min: 'pe_min', max: 'pe_max' },
  { label: 'PB', min: 'pb_min', max: 'pb_max' },
  { label: 'PS', min: 'ps_min', max: 'ps_max' },
  { label: '股息率(%)', min: 'dv_min', max: 'dv_max' },
  { label: '总市值(万)', min: 'mv_min', max: 'mv_max' },
  { label: '流通市值(万)', min: 'circ_mv_min', max: 'circ_mv_max' },
  { label: '换手率(%)', min: 'turnover_min', max: 'turnover_max' },
  { label: '量比', min: 'volume_ratio_min', max: 'volume_ratio_max' },
  { label: 'RSI(6日)', min: 'rsi6_min', max: 'rsi6_max' },
  { label: 'KDJ-K', min: 'kdj_k_min', max: 'kdj_k_max' },
  { label: 'MACD', min: 'macd_min', max: 'macd_max' },
  { label: 'CCI', min: 'cci_min', max: 'cci_max' },
  { label: '净流入额(万)', min: 'net_amount_min', max: 'net_amount_max' },
]

interface FormState {
  industry: string
  area: string
  market: '' | 'SZ' | 'SH'
  trade_date: string
  pe_min: string
  pe_max: string
  pb_min: string
  pb_max: string
  ps_min: string
  ps_max: string
  dv_min: string
  dv_max: string
  mv_min: string
  mv_max: string
  circ_mv_min: string
  circ_mv_max: string
  turnover_min: string
  turnover_max: string
  volume_ratio_min: string
  volume_ratio_max: string
  rsi6_min: string
  rsi6_max: string
  kdj_k_min: string
  kdj_k_max: string
  macd_min: string
  macd_max: string
  cci_min: string
  cci_max: string
  net_amount_min: string
  net_amount_max: string
}

const EMPTY_FORM: FormState = {
  industry: '', area: '', market: '', trade_date: '',
  pe_min: '', pe_max: '', pb_min: '', pb_max: '', ps_min: '', ps_max: '', dv_min: '', dv_max: '',
  mv_min: '', mv_max: '', circ_mv_min: '', circ_mv_max: '', turnover_min: '', turnover_max: '',
  volume_ratio_min: '', volume_ratio_max: '',
  rsi6_min: '', rsi6_max: '', kdj_k_min: '', kdj_k_max: '', macd_min: '', macd_max: '', cci_min: '', cci_max: '',
  net_amount_min: '', net_amount_max: '',
}

interface TemplateEntry {
  name: string
  conditions: FormState & { dynamic_conditions?: DynamicCondition[] }
  created_at: string
}

function loadTemplates(): TemplateEntry[] {
  try {
    return JSON.parse(localStorage.getItem(TEMPLATE_KEY) ?? '[]') as TemplateEntry[]
  } catch {
    return []
  }
}

/** 只把有值的字段拼进请求体（数字以字符串提交，与旧版一致） */
function buildCriteria(form: FormState, dynamics: DynamicCondition[]): ScreenCriteria {
  const criteria: Record<string, string> = {}
  for (const [key, value] of Object.entries(form)) {
    if (value !== '') criteria[key] = value
  }
  const result = criteria as unknown as ScreenCriteria
  if (dynamics.length > 0) result.dynamic_conditions = dynamics
  return result
}

function formatCriteria(form: FormState, dynamics: DynamicCondition[]): string {
  const parts: string[] = []
  if (form.industry) parts.push(`行业=${form.industry}`)
  if (form.area) parts.push(`地域=${form.area}`)
  if (form.market) parts.push(`市场=${form.market === 'SZ' ? '深圳' : '上海'}`)
  if (form.trade_date) parts.push(`日期=${form.trade_date}`)
  const ranges: [string, string, string][] = [
    ['PE', 'pe_min', 'pe_max'],
    ['PB', 'pb_min', 'pb_max'],
    ['PS', 'ps_min', 'ps_max'],
    ['股息率', 'dv_min', 'dv_max'],
    ['总市值(万)', 'mv_min', 'mv_max'],
    ['流通市值(万)', 'circ_mv_min', 'circ_mv_max'],
    ['换手率%', 'turnover_min', 'turnover_max'],
    ['量比', 'volume_ratio_min', 'volume_ratio_max'],
    ['RSI6', 'rsi6_min', 'rsi6_max'],
    ['KDJ-K', 'kdj_k_min', 'kdj_k_max'],
    ['MACD', 'macd_min', 'macd_max'],
    ['CCI', 'cci_min', 'cci_max'],
    ['净流入(万)', 'net_amount_min', 'net_amount_max'],
  ]
  for (const [label, minKey, maxKey] of ranges) {
    const min = form[minKey as keyof FormState]
    const max = form[maxKey as keyof FormState]
    if (min !== '' || max !== '') {
      parts.push(`${label} ${min || '-∞'} ~ ${max || '+∞'}`)
    }
  }
  for (const cond of dynamics) {
    const label = FIELD_LABELS.get(cond.field_a) ?? cond.field_a
    if (cond.field_b === null || cond.field_b === undefined) {
      parts.push(`${label} ${cond.operator} ${cond.value ?? ''}`)
    } else {
      parts.push(`${label} ${cond.operator} ${FIELD_LABELS.get(cond.field_b) ?? cond.field_b}`)
    }
  }
  return parts.length > 0 ? parts.join('；') : '未设置条件'
}

/** 单个可移除的条件 chip */
interface ConditionChip {
  key: string
  label: string
}

function exportCsv(data: ScreenResultData) {
  const headers = ['股票代码', '股票名称', '行业', '地域', '收盘价', '涨跌幅%', 'PE', 'PB', '总市值(万)', '换手率%', '净流入(万)', '数据日期']
  const lines = data.stocks.map((row) =>
    [
      row.ts_code,
      row.name,
      row.industry ?? '',
      row.area ?? '',
      row.daily_close ?? row.close ?? '',
      row.factor_pct_change ?? '',
      row.pe ?? '',
      row.pb ?? '',
      row.total_mv ?? '',
      row.turnover_rate ?? '',
      row.moneyflow_net_amount ?? '',
      row.trade_date ?? '',
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(','),
  )
  const csv = '\uFEFF' + headers.join(',') + '\n' + lines.join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `股票筛选结果_${toLocalDate(new Date())}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

/** 后端可能返回数字或字符串，统一转成可排序/可格式化的数字 */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isNaN(parsed) ? null : parsed
}

/** 涨跌配色（A 股口径：红涨绿跌），走 qt token */
function deltaClass(value: number | null): string {
  if (value === null || value === 0) return 'qt-delta flat'
  return value > 0 ? 'qt-delta up' : 'qt-delta down'
}

const FIELD_LABEL_STYLE: CSSProperties = {
  display: 'block',
  fontSize: 10.5,
  lineHeight: '14px',
  color: 'hsl(var(--qt-fg-3))',
  marginBottom: 2,
}

const SECTION_STYLE: CSSProperties = {
  fontSize: 11,
  fontWeight: 650,
  color: 'hsl(var(--qt-fg-2))',
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  paddingBottom: 3,
  marginBottom: 6,
  borderBottom: '1px solid hsl(var(--qt-line) / 0.6)',
}

export default function ScreenPage() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [dynamics, setDynamics] = useState<DynamicCondition[]>([])
  const [industries, setIndustries] = useState<string[]>([])
  const [areas, setAreas] = useState<string[]>([])
  const [templates, setTemplates] = useState<TemplateEntry[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [result, setResult] = useState<ScreenResultData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)
  const [watchStatus, setWatchStatus] = useState<Record<string, 'pending' | 'ok' | 'err'>>({})

  useEffect(() => {
    fetchIndustries().then(setIndustries).catch(() => setIndustries([]))
    fetchAreas().then(setAreas).catch(() => setAreas([]))
    setTemplates(loadTemplates())
  }, [])

  const setField = (key: keyof FormState, value: string) => setForm((prev) => ({ ...prev, [key]: value }))

  const handleScreen = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    const startedAt = Date.now()
    try {
      const data = await runScreen(buildCriteria(form, dynamics))
      setResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : '筛选请求失败')
      setResult(null)
    } finally {
      setElapsedMs(Date.now() - startedAt)
      setLoading(false)
    }
  }

  const handleReset = () => {
    setForm(EMPTY_FORM)
    setDynamics([])
    setResult(null)
    setError(null)
    setElapsedMs(null)
  }

  const handleSaveTemplate = () => {
    const name = window.prompt('请输入模板名称：')
    if (!name) return
    const entry: TemplateEntry = {
      name,
      conditions: { ...form, dynamic_conditions: dynamics },
      created_at: new Date().toISOString(),
    }
    const next = [...loadTemplates().filter((t) => t.name !== name), entry]
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next))
    setTemplates(next)
    setSelectedTemplate(name)
  }

  const handleLoadTemplate = () => {
    const entry = templates.find((t) => t.name === selectedTemplate)
    if (!entry) return
    const { dynamic_conditions, ...rest } = entry.conditions
    setForm({ ...EMPTY_FORM, ...rest })
    setDynamics(dynamic_conditions ?? [])
  }

  const handleDeleteTemplate = () => {
    if (!selectedTemplate) return
    const next = loadTemplates().filter((t) => t.name !== selectedTemplate)
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next))
    setTemplates(next)
    setSelectedTemplate('')
  }

  const updateDynamic = (index: number, patch: Partial<DynamicCondition>) => {
    setDynamics((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const addDynamic = (fieldKey = 'daily_close') => {
    setDynamics((prev) => [...prev, { field_a: fieldKey, operator: '>', field_b: null, value: '' }])
  }

  const handleAddWatch = async (tsCode: string) => {
    setWatchStatus((prev) => ({ ...prev, [tsCode]: 'pending' }))
    try {
      await addWatchlistItem(tsCode)
      setWatchStatus((prev) => ({ ...prev, [tsCode]: 'ok' }))
    } catch {
      setWatchStatus((prev) => ({ ...prev, [tsCode]: 'err' }))
    }
  }

  const summary = useMemo(() => formatCriteria(form, dynamics), [form, dynamics])

  /** 工具条 chip：当前已生效的条件，逐条可移除 */
  const chips = useMemo<ConditionChip[]>(() => {
    const list: ConditionChip[] = []
    if (form.industry) list.push({ key: 'industry', label: `行业=${form.industry}` })
    if (form.area) list.push({ key: 'area', label: `地域=${form.area}` })
    if (form.market) list.push({ key: 'market', label: `市场=${form.market === 'SZ' ? '深圳' : '上海'}` })
    if (form.trade_date) list.push({ key: 'trade_date', label: `日期=${form.trade_date}` })
    for (const range of RANGE_FIELDS) {
      const min = form[range.min]
      const max = form[range.max]
      if (min !== '' || max !== '') {
        list.push({ key: `range:${range.min}`, label: `${range.label} ${min || '-∞'} ~ ${max || '+∞'}` })
      }
    }
    dynamics.forEach((cond, index) => {
      const label = FIELD_LABELS.get(cond.field_a) ?? cond.field_a
      const right =
        cond.field_b === null || cond.field_b === undefined
          ? (cond.value ?? '')
          : (FIELD_LABELS.get(cond.field_b) ?? cond.field_b)
      list.push({ key: `dynamic:${index}`, label: `${label} ${cond.operator} ${right}` })
    })
    return list
  }, [form, dynamics])

  /** 移除单个 chip 对应的条件（数值区间整体清除） */
  const removeChip = (key: string) => {
    if (key.startsWith('range:')) {
      const minKey = key.slice('range:'.length) as keyof FormState
      const range = RANGE_FIELDS.find((item) => item.min === minKey)
      if (range) setForm((prev) => ({ ...prev, [range.min]: '', [range.max]: '' }))
      return
    }
    if (key.startsWith('dynamic:')) {
      const index = Number(key.slice('dynamic:'.length))
      setDynamics((prev) => prev.filter((_, i) => i !== index))
      return
    }
    setField(key as keyof FormState, '')
  }

  /** 结果数据日期：优先取结果行，回退到筛选指定日期 */
  const resultDate = useMemo(() => {
    const first = result?.stocks?.find((row) => row.trade_date)
    if (first?.trade_date) return String(first.trade_date)
    return form.trade_date || '最新'
  }, [result, form.trade_date])

  const columns = useMemo<DataTableColumn<ScreenRow>[]>(
    () => [
      {
        key: 'code',
        header: '代码 / 名称',
        sticky: true,
        width: 168,
        render: (row) => (
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
            <code style={{ fontFamily: 'var(--qt-mono)', fontSize: 11, color: 'hsl(var(--qt-accent))' }}>{row.ts_code}</code>
            <span style={{ fontWeight: 600 }}>{row.name}</span>
          </span>
        ),
      },
      { key: 'industry', header: '行业', width: 96, render: (row) => row.industry ?? '--' },
      { key: 'area', header: '地域', width: 72, render: (row) => row.area ?? '--' },
      {
        key: 'close',
        header: '收盘价',
        numeric: true,
        width: 84,
        sortable: true,
        sortValue: (row) => toNumber(row.daily_close ?? row.close),
        render: (row) => formatNumber(toNumber(row.daily_close ?? row.close), 2),
      },
      {
        key: 'pct',
        header: '涨跌幅%',
        numeric: true,
        width: 88,
        sortable: true,
        sortValue: (row) => toNumber(row.factor_pct_change),
        render: (row) => {
          const value = toNumber(row.factor_pct_change)
          return <span className={deltaClass(value)}>{formatPercent(value)}</span>
        },
      },
      {
        key: 'pe',
        header: 'PE',
        numeric: true,
        width: 72,
        sortable: true,
        sortValue: (row) => toNumber(row.pe),
        render: (row) => formatNumber(toNumber(row.pe), 2),
      },
      {
        key: 'pb',
        header: 'PB',
        numeric: true,
        width: 64,
        sortable: true,
        sortValue: (row) => toNumber(row.pb),
        render: (row) => formatNumber(toNumber(row.pb), 2),
      },
      {
        key: 'total_mv',
        header: '总市值(万)',
        numeric: true,
        width: 104,
        sortable: true,
        sortValue: (row) => toNumber(row.total_mv),
        render: (row) => formatNumber(toNumber(row.total_mv), 0),
      },
      {
        key: 'turnover',
        header: '换手率%',
        numeric: true,
        width: 88,
        sortable: true,
        sortValue: (row) => toNumber(row.turnover_rate),
        render: (row) => formatNumber(toNumber(row.turnover_rate), 2),
      },
      {
        key: 'net_amount',
        header: '净流入(万)',
        numeric: true,
        width: 104,
        sortable: true,
        sortValue: (row) => toNumber(row.moneyflow_net_amount),
        render: (row) => formatNumber(toNumber(row.moneyflow_net_amount), 0),
      },
      { key: 'trade_date', header: '数据日期', width: 96, render: (row) => (row.trade_date ? String(row.trade_date) : '--') },
      {
        key: 'actions',
        header: '操作',
        width: 188,
        render: (row) => {
          const status = watchStatus[row.ts_code]
          return (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Link className="qt-btn" style={{ height: 22, padding: '0 6px' }} to={`/stock/${row.ts_code}`}>
                详情
              </Link>
              <Link className="qt-btn" style={{ height: 22, padding: '0 6px' }} to={`/analysis?stock=${row.ts_code}`}>
                分析
              </Link>
              <Link className="qt-btn" style={{ height: 22, padding: '0 6px' }} to={`/backtest?stock=${row.ts_code}`}>
                回测
              </Link>
              <button
                type="button"
                className="qt-btn"
                style={{ height: 22, padding: '0 6px' }}
                disabled={status === 'pending' || status === 'ok'}
                onClick={() => handleAddWatch(row.ts_code)}
              >
                {status === 'pending' ? '加入中' : status === 'ok' ? '已自选' : status === 'err' ? '失败' : '自选'}
              </button>
            </span>
          )
        },
      },
    ],
    [watchStatus],
  )

  const fieldGroupSelect = (
    value: string,
    onChange: (v: string) => void,
    withConstant = false,
  ) => (
    <select className="qt-select" style={{ width: '100%' }} value={value} onChange={(e) => onChange(e.target.value)}>
      {withConstant && <option value={VALUE_SENTINEL}>（常量）</option>}
      {NUMERIC_FIELDS.map((group) => (
        <optgroup key={group.group} label={group.group}>
          {group.fields.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )

  const rangeInput = (label: string, minKey: keyof FormState, maxKey: keyof FormState) => (
    <div key={minKey}>
      <label style={FIELD_LABEL_STYLE}>{label}</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4 }}>
        <input
          type="number"
          className="qt-input"
          style={{ width: '100%' }}
          placeholder="最小"
          value={form[minKey]}
          onChange={(e) => setField(minKey, e.target.value)}
        />
        <input
          type="number"
          className="qt-input"
          style={{ width: '100%' }}
          placeholder="最大"
          value={form[maxKey]}
          onChange={(e) => setField(maxKey, e.target.value)}
        />
      </div>
    </div>
  )

  const rows = result?.stocks ?? []

  return (
    <PageShell
      title="选股筛选"
      subtitle={`${chips.length} 项筛选条件 · 数据日期 ${resultDate}`}
      actions={
        <button type="submit" form="screen-form" className="qt-btn primary" disabled={loading}>
          {loading ? '筛选中…' : '开始筛选'}
        </button>
      }
      toolbar={
        <>
          {chips.length === 0 ? (
            <span className="qt-chip">未设置条件</span>
          ) : (
            chips.map((chip) => (
              <span className="qt-chip accent" key={chip.key} style={{ paddingRight: 2 }}>
                {chip.label}
                <button
                  type="button"
                  className="qt-icon-btn"
                  style={{ height: 14, minWidth: 14, padding: 0, border: 'none', background: 'transparent' }}
                  onClick={() => removeChip(chip.key)}
                  aria-label={`移除条件 ${chip.label}`}
                >
                  ×
                </button>
              </span>
            ))
          )}
          <span style={{ flex: '1 1 auto' }} />
          <select
            className="qt-select"
            style={{ width: 132 }}
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value)}
          >
            <option value="">选择模板…</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
          <button type="button" className="qt-btn" onClick={handleSaveTemplate}>
            保存模板
          </button>
          <button
            type="button"
            className="qt-btn"
            disabled={!selectedTemplate}
            onClick={handleLoadTemplate}
          >
            加载模板
          </button>
          <button type="button" className="qt-btn" onClick={handleReset}>
            重置
          </button>
        </>
      }
      kpis={[
        {
          label: '命中数',
          value: result ? result.total : '—',
          sub: result ? `展示 ${rows.length} 行` : '未执行',
          tone: result && result.total > 0 ? 'accent' : 'neutral',
        },
        {
          label: '耗时',
          value: elapsedMs === null ? '—' : `${elapsedMs} ms`,
          sub: '本次请求',
        },
        {
          label: '数据日期',
          value: resultDate,
          sub: form.trade_date ? '指定日期' : '最新交易日',
        },
      ]}
      status={
        result ? (
          <>
            <span>
              结果 <span className="mono">{rows.length}</span> / <span className="mono">{result.total}</span> 条
            </span>
            {result.has_more && <span className="qt-chip warn">仅展示前 200 条，请缩小范围</span>}
            {result.error && <span className="qt-chip warn">{result.error}</span>}
          </>
        ) : (
          <span>尚未执行筛选</span>
        )
      }
      statusRight={<span className="mono">条件：{summary}</span>}
    >
      <div style={{ display: 'flex', gap: 'var(--qt-gap)', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* 左侧：条件构建器 */}
        <form
          id="screen-form"
          onSubmit={handleScreen}
          style={{ flex: '0 0 320px', minWidth: 300, display: 'flex', flexDirection: 'column', gap: 'var(--qt-gap)' }}
        >
          <Panel title="条件构建器" hint={`${chips.length} 项`}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <section>
                <div style={SECTION_STYLE}>基础条件</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                  <div>
                    <label style={FIELD_LABEL_STYLE}>行业</label>
                    <select
                      className="qt-select"
                      style={{ width: '100%' }}
                      value={form.industry}
                      onChange={(e) => setField('industry', e.target.value)}
                    >
                      <option value="">全部行业</option>
                      {industries.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={FIELD_LABEL_STYLE}>地域</label>
                    <select
                      className="qt-select"
                      style={{ width: '100%' }}
                      value={form.area}
                      onChange={(e) => setField('area', e.target.value)}
                    >
                      <option value="">全部地域</option>
                      {areas.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={FIELD_LABEL_STYLE}>市场</label>
                    <select
                      className="qt-select"
                      style={{ width: '100%' }}
                      value={form.market}
                      onChange={(e) => setField('market', e.target.value)}
                    >
                      <option value="">全部市场</option>
                      <option value="SZ">深圳</option>
                      <option value="SH">上海</option>
                    </select>
                  </div>
                  <div>
                    <label style={FIELD_LABEL_STYLE}>数据日期</label>
                    <input
                      type="date"
                      className="qt-input"
                      style={{ width: '100%' }}
                      value={form.trade_date}
                      onChange={(e) => setField('trade_date', e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ fontSize: 10.5, color: 'hsl(var(--qt-fg-3))', marginTop: 4 }}>留空取最新交易日</div>
              </section>

              <section>
                <div style={SECTION_STYLE}>数值区间</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                  {RANGE_FIELDS.map((range) => rangeInput(range.label, range.min, range.max))}
                </div>
              </section>

              <section>
                <div style={{ ...SECTION_STYLE, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>动态条件</span>
                  <button type="button" className="qt-btn" style={{ height: 22, padding: '0 8px' }} onClick={() => addDynamic()}>
                    + 添加条件
                  </button>
                </div>
                {dynamics.length === 0 && <EmptyState icon={Puzzle} title="未添加动态条件" />}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {dynamics.map((row, index) => (
                    <div
                      key={index}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1.5fr) 56px minmax(0, 1.5fr) 74px 26px',
                        gap: 4,
                        alignItems: 'center',
                      }}
                    >
                      {fieldGroupSelect(row.field_a, (v) => updateDynamic(index, { field_a: v }))}
                      <select
                        className="qt-select"
                        style={{ width: '100%' }}
                        value={row.operator}
                        onChange={(e) => updateDynamic(index, { operator: e.target.value as DynamicCondition['operator'] })}
                      >
                        {OPERATORS.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>
                      {fieldGroupSelect(
                        row.field_b ?? VALUE_SENTINEL,
                        (v) => {
                          updateDynamic(index, v === VALUE_SENTINEL ? { field_b: null, value: row.value ?? '' } : { field_b: v, value: null })
                        },
                        true,
                      )}
                      {row.field_b === null || row.field_b === undefined ? (
                        <input
                          type="number"
                          className="qt-input"
                          style={{ width: '100%' }}
                          placeholder="数值"
                          value={row.value ?? ''}
                          onChange={(e) => updateDynamic(index, { value: e.target.value })}
                        />
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        className="qt-btn danger"
                        style={{ height: 24, padding: 0 }}
                        onClick={() => setDynamics(dynamics.filter((_, i) => i !== index))}
                        aria-label="删除条件"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <section>
                <div style={SECTION_STYLE}>字段分组</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {NUMERIC_FIELDS.map((group) => (
                    <details key={group.group}>
                      <summary
                        style={{
                          cursor: 'pointer',
                          fontSize: 11.5,
                          color: 'hsl(var(--qt-fg-2))',
                          padding: '2px 0',
                          listStyle: 'none',
                        }}
                      >
                        {group.group}
                        <span className="mono" style={{ color: 'hsl(var(--qt-fg-3))', marginLeft: 6 }}>
                          {group.fields.length}
                        </span>
                      </summary>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, padding: '3px 0 5px' }}>
                        {group.fields.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            className="qt-btn ghost"
                            style={{ height: 20, padding: '0 6px', fontSize: 11 }}
                            onClick={() => addDynamic(f.key)}
                            title={`添加 ${f.label} 动态条件`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              </section>

              <section>
                <div style={SECTION_STYLE}>模板</div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <select
                    className="qt-select"
                    style={{ flex: '1 1 auto', minWidth: 0 }}
                    value={selectedTemplate}
                    onChange={(e) => setSelectedTemplate(e.target.value)}
                  >
                    <option value="">选择模板…</option>
                    {templates.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="qt-btn danger"
                    style={{ height: 26, padding: '0 8px' }}
                    disabled={!selectedTemplate}
                    onClick={handleDeleteTemplate}
                  >
                    删除
                  </button>
                </div>
              </section>
            </div>
          </Panel>
        </form>

        {/* 右侧：筛选结果 */}
        <div style={{ flex: '1 1 520px', minWidth: 0 }}>
          <Panel
            title="筛选结果"
            hint={result ? `共 ${result.total} 只` : undefined}
            actions={
              result && rows.length > 0 ? (
                <button type="button" className="qt-btn" style={{ height: 22, padding: '0 8px' }} onClick={() => exportCsv(result)}>
                  导出 CSV ↓
                </button>
              ) : null
            }
            tight
          >
            {error && (
              <div style={{ padding: 8 }}>
                <ErrorState message={error} onRetry={() => handleScreen()} />
              </div>
            )}
            {loading && <Loading text="筛选中..." />}
            {!loading && !error && result && (
              <DataTable
                columns={columns}
                rows={rows}
                rowKey={(row) => row.ts_code}
                maxHeight="calc(100vh - 320px)"
                empty="没有符合条件的股票，试试放宽条件"
              />
            )}
            {!loading && !error && !result && (
              <div style={{ padding: 12 }}>
                <EmptyState icon={Search} title="设置条件后点击「开始筛选」" />
              </div>
            )}
          </Panel>
        </div>
      </div>
    </PageShell>
  )
}
