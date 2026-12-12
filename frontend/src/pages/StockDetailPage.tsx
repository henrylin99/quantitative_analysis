import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import EChart from '../charts/EChart'
import { useLatestEffect } from '../hooks/useLatestEffect'
import { useTheme } from '../theme/ThemeContext'
import {
  fetchStockCompany,
  fetchStockFinancials,
  fetchStockFinancialQuality,
  fetchStockMoneyflow,
  type FinancialQualityResult,
  type FinancialQualityYear,
  type FinancialStatements,
  type MoneyflowRow,
} from '../api/stockExtra'
import { fetchStockHistory, fetchStockInfo } from '../api/stocks'
import type { DailyBar, StockBasic } from '../api/types'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { DataTable, KpiStrip, PageShell, Panel, Toolbar, type DataTableColumn } from '../components/qt'
import { formatNumber, formatPercent } from '../utils/format'
import { Banknote, Building2, Inbox, Landmark, TrendingDown } from 'lucide-react'

const TABS = [
  { key: 'history', label: '历史数据' },
  { key: 'moneyflow', label: '资金流向' },
  { key: 'financials', label: '财务数据' },
  { key: 'company', label: '公司信息' },
] as const

type TabKey = (typeof TABS)[number]['key']

type StatementKey = 'balance_sheet' | 'income_statement' | 'cash_flow'

const FINANCIAL_FIELD_META: Record<StatementKey, [string, string, 'monetary' | 'eps'][]> = {
  balance_sheet: [
    ['total_assets', '总资产', 'monetary'],
    ['total_cur_assets', '流动资产合计', 'monetary'],
    ['money_cap', '货币资金', 'monetary'],
    ['accounts_receiv', '应收账款', 'monetary'],
    ['inventories', '存货', 'monetary'],
    ['fix_assets', '固定资产', 'monetary'],
    ['intan_assets', '无形资产', 'monetary'],
    ['goodwill', '商誉', 'monetary'],
    ['total_liab', '总负债', 'monetary'],
    ['total_cur_liab', '流动负债合计', 'monetary'],
    ['st_borr', '短期借款', 'monetary'],
    ['lt_borr', '长期借款', 'monetary'],
    ['total_hldr_eqy_inc_min_int', '所有者权益合计', 'monetary'],
    ['total_share', '总股本', 'monetary'],
    ['undistr_porfit', '未分配利润', 'monetary'],
    ['surplus_rese', '盈余公积', 'monetary'],
  ],
  income_statement: [
    ['total_revenue', '营业总收入', 'monetary'],
    ['revenue', '营业收入', 'monetary'],
    ['total_cogs', '营业总成本', 'monetary'],
    ['oper_cost', '营业成本', 'monetary'],
    ['sell_exp', '销售费用', 'monetary'],
    ['admin_exp', '管理费用', 'monetary'],
    ['fin_exp', '财务费用', 'monetary'],
    ['rd_exp', '研发费用', 'monetary'],
    ['operate_profit', '营业利润', 'monetary'],
    ['total_profit', '利润总额', 'monetary'],
    ['income_tax', '所得税', 'monetary'],
    ['n_income', '净利润', 'monetary'],
    ['n_income_attr_p', '归属净利润', 'monetary'],
    ['basic_eps', '基本每股收益', 'eps'],
    ['diluted_eps', '稀释每股收益', 'eps'],
  ],
  cash_flow: [
    ['n_cashflow_act', '经营活动现金流净额', 'monetary'],
    ['c_inf_fr_operate_a', '经营活动现金流入小计', 'monetary'],
    ['st_cash_out_act', '经营活动现金流出小计', 'monetary'],
    ['n_cashflow_inv_act', '投资活动现金流净额', 'monetary'],
    ['stot_inflows_inv_act', '投资活动现金流入小计', 'monetary'],
    ['stot_out_inv_act', '投资活动现金流出小计', 'monetary'],
    ['n_cash_flows_fnc_act', '筹资活动现金流净额', 'monetary'],
    ['stot_cash_in_fnc_act', '筹资活动现金流入小计', 'monetary'],
    ['stot_cashout_fnc_act', '筹资活动现金流出小计', 'monetary'],
    ['n_incr_cash_cash_equ', '现金及等价物净增加额', 'monetary'],
    ['c_cash_equ_end_period', '期末现金及等价物余额', 'monetary'],
  ],
}

const STATEMENT_META: [StatementKey, string][] = [
  ['balance_sheet', '资产负债表'],
  ['income_statement', '利润表'],
  ['cash_flow', '现金流量表'],
]

const COMPANY_FIELD_LABELS: Record<string, string> = {
  ts_code: 'TS代码',
  com_name: '公司全称',
  com_id: '统一社会信用代码',
  exchange: '交易所',
  chairman: '法人代表',
  manager: '总经理',
  secretary: '董秘',
  reg_capital: '注册资本',
  setup_date: '注册日期',
  province: '所在省份',
  city: '所在城市',
  introduction: '公司介绍',
  website: '公司主页',
  email: '电子邮件',
  office: '办公室',
  employees: '员工人数',
  main_business: '主要业务及产品',
  business_scope: '经营范围',
}

function sortByDateAsc<T extends { trade_date: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.trade_date.localeCompare(b.trade_date))
}

function fmtMoneyWan(value: unknown): string {
  const n = Number(value)
  if (value === null || value === undefined || Number.isNaN(n)) return '--'
  return `${formatNumber(n / 10000, 2)} 万`
}

/** 涨跌方向（A股口径：涨=红 up，跌=绿 down） */
function toneOf(value: number | null | undefined): 'up' | 'down' | 'neutral' {
  if (value === null || value === undefined || Number.isNaN(value) || value === 0) return 'neutral'
  return value > 0 ? 'up' : 'down'
}

function arrowOf(tone: 'up' | 'down' | 'neutral'): string {
  if (tone === 'up') return '▲'
  if (tone === 'down') return '▼'
  return ''
}

interface FinancialRow {
  field: string
  label: string
  kind: 'monetary' | 'eps'
  value: unknown
}

export default function StockDetailPage() {
  const { tsCode = '' } = useParams()
  const { palette } = useTheme()

  const [info, setInfo] = useState<StockBasic | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>('history')

  // 各 tab 独立的数据/加载/错误状态（切回已加载 tab 会重新拉取，与旧版行为一致）
  const [historyLimit, setHistoryLimit] = useState(60)
  const [history, setHistory] = useState<DailyBar[] | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const [moneyflow, setMoneyflow] = useState<MoneyflowRow[] | null>(null)
  const [mfLoading, setMfLoading] = useState(false)
  const [mfError, setMfError] = useState<string | null>(null)

  const [financials, setFinancials] = useState<FinancialStatements | null>(null)
  const [finQuality, setFinQuality] = useState<FinancialQualityResult | null>(null)
  const [finLoading, setFinLoading] = useState(false)
  const [finError, setFinError] = useState<string | null>(null)

  const [company, setCompany] = useState<Record<string, unknown> | null>(null)
  const [comLoading, setComLoading] = useState(false)
  const [comError, setComError] = useState<string | null>(null)

  useLatestEffect((isCancelled) => {
    setInfo(null)
    fetchStockInfo(tsCode).then((d) => {
      if (!isCancelled()) setInfo(d)
    }).catch(() => {
      if (!isCancelled()) setInfo(null)
    })
  }, [tsCode])

  useLatestEffect((isCancelled) => {
    if (activeTab !== 'history') return
    setHistoryLoading(true)
    setHistoryError(null)
    fetchStockHistory(tsCode, historyLimit)
      .then((d) => { if (!isCancelled()) setHistory(d) })
      .catch((e) => {
        if (!isCancelled()) setHistoryError(e instanceof Error ? e.message : '历史数据加载失败')
      })
      .finally(() => {
        if (!isCancelled()) setHistoryLoading(false)
      })
  }, [activeTab, tsCode, historyLimit])

  useLatestEffect((isCancelled) => {
    if (activeTab !== 'moneyflow') return
    setMfLoading(true)
    setMfError(null)
    fetchStockMoneyflow(tsCode, 20)
      .then((d) => { if (!isCancelled()) setMoneyflow(d) })
      .catch((e) => {
        if (!isCancelled()) setMfError(e instanceof Error ? e.message : '资金流向加载失败')
      })
      .finally(() => {
        if (!isCancelled()) setMfLoading(false)
      })
  }, [activeTab, tsCode])

  useLatestEffect((isCancelled) => {
    if (activeTab !== 'financials') return
    setFinLoading(true)
    setFinError(null)
    fetchStockFinancials(tsCode)
      .then((d) => { if (!isCancelled()) setFinancials(d) })
    fetchStockFinancialQuality(tsCode)
      .then((d) => { if (!isCancelled()) setFinQuality(d.error ? null : d) })
      .catch(() => undefined)
      .catch((e) => {
        if (!isCancelled()) setFinError(e instanceof Error ? e.message : '财务数据加载失败')
      })
      .finally(() => {
        if (!isCancelled()) setFinLoading(false)
      })
  }, [activeTab, tsCode])

  useLatestEffect((isCancelled) => {
    if (activeTab !== 'company') return
    setComLoading(true)
    setComError(null)
    fetchStockCompany(tsCode)
      .then((d) => { if (!isCancelled()) setCompany(d) })
      .catch((e) => {
        if (!isCancelled()) setComError(e instanceof Error ? e.message : '公司信息加载失败')
      })
      .finally(() => {
        if (!isCancelled()) setComLoading(false)
      })
  }, [activeTab, tsCode])

  // —— 行情头：最新交易日（历史行情按日期倒序返回） ——
  const latest = useMemo(() => {
    if (!history || history.length === 0) return null
    return history.reduce<DailyBar | null>((acc, row) => {
      if (!acc) return row
      return row.trade_date > acc.trade_date ? row : acc
    }, null)
  }, [history])

  const quote = useMemo(() => {
    if (!latest) return null
    const close = latest.close
    const preClose = latest.pre_close
    const change = latest.change ?? (close !== null && preClose !== null ? close - preClose : null)
    const pct = latest.pct_chg ?? (change !== null && preClose ? (change / preClose) * 100 : null)
    return {
      close,
      change,
      pct,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      preClose,
      vol: latest.vol,
      amount: latest.amount,
      tradeDate: latest.trade_date,
    }
  }, [latest])

  // —— 资金流：最新一日分单买卖对撞 + 净流入趋势 ——
  const mfAsc = useMemo(() => (moneyflow ? sortByDateAsc(moneyflow) : null), [moneyflow])
  const mfLatest = mfAsc && mfAsc.length > 0 ? mfAsc[mfAsc.length - 1] : null

  const mfBarOption = useMemo(() => {
    if (!mfLatest) return null
    const cats = ['特大单', '大单', '中单', '小单']
    const buy = [mfLatest.buy_elg_amount, mfLatest.buy_lg_amount, mfLatest.buy_md_amount, mfLatest.buy_sm_amount]
    const sell = [mfLatest.sell_elg_amount, mfLatest.sell_lg_amount, mfLatest.sell_md_amount, mfLatest.sell_sm_amount]
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${formatNumber(Math.abs(Number(v)), 2)} 万` },
      legend: { top: 0 },
      grid: { left: 64, right: 16, top: 34, bottom: 26 },
      xAxis: { type: 'category', data: cats },
      yAxis: { type: 'value' },
      series: [
        {
          name: '买入',
          type: 'bar',
          itemStyle: { color: palette.up },
          data: buy.map((v) => (v == null ? null : Math.abs(v))),
        },
        {
          name: '卖出',
          type: 'bar',
          itemStyle: { color: palette.down },
          data: sell.map((v) => (v == null ? null : -Math.abs(v))),
        },
      ],
    }
  }, [mfLatest, palette])

  const netflowOption = useMemo(() => {
    if (!mfAsc || mfAsc.length === 0) return null
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${formatNumber(Number(v), 2)} 万` },
      grid: { left: 64, right: 16, top: 20, bottom: 26 },
      xAxis: { type: 'category', data: mfAsc.map((r) => r.trade_date.slice(0, 10)), boundaryGap: false },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}万' } },
      series: [
        {
          name: '主力净流入',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: palette.accent },
          areaStyle: { color: palette.accent, opacity: 0.18 },
          data: mfAsc.map((r) => r.net_mf_amount),
        },
      ],
    }
  }, [mfAsc, palette])

  // 资金形态指标（口径与旧版一致）
  const mfStats = useMemo(() => {
    if (!mfLatest) return null
    const buys = [mfLatest.buy_elg_amount, mfLatest.buy_lg_amount, mfLatest.buy_md_amount, mfLatest.buy_sm_amount]
    const buySum = buys.reduce<number>((acc, v) => acc + (v ?? 0), 0)
    const lgPct = buySum > 0 && mfLatest.buy_lg_amount != null ? (mfLatest.buy_lg_amount / buySum) * 100 : null
    const elgPct = buySum > 0 && mfLatest.buy_elg_amount != null ? (mfLatest.buy_elg_amount / buySum) * 100 : null
    const mainNet =
      (mfLatest.buy_elg_amount ?? 0) + (mfLatest.buy_lg_amount ?? 0) - (mfLatest.sell_elg_amount ?? 0) - (mfLatest.sell_lg_amount ?? 0)
    return { lgPct, elgPct, mainNet }
  }, [mfLatest])

  // —— 财务质量趋势：ROE 杜邦分解 + 质量分 ——
  const finQualityOption = useMemo(() => {
    if (!finQuality || !finQuality.years || finQuality.years.length < 2) return null
    const years = finQuality.years
    const dates = years.map((y) => y.year)
    const line = (field: keyof FinancialQualityYear, name: string, color: string, dashed = false) => ({
      name,
      type: 'line' as const,
      showSymbol: true,
      connectNulls: false,
      lineStyle: { color, type: dashed ? ('dashed' as const) : ('solid' as const) },
      itemStyle: { color },
      data: years.map((y) => {
        const v = y[field]
        return typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(2)) : null
      }),
    })
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 56, right: 16, top: 34, bottom: 26 },
      xAxis: { type: 'category', data: dates },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: [
        line('roe', 'ROE', palette.accent, false),
        line('net_margin', '净利率', palette.teal),
        line('gross_margin', '毛利率', '#fbbf24'),
        line('revenue_yoy', '营收YoY', '#94a3b8', true),
        line('score', '质量分', '#f472b6', true),
      ],
    }
  }, [finQuality, palette])

  const tabBodyLoading = { history: historyLoading, moneyflow: mfLoading, financials: finLoading, company: comLoading }[activeTab]
  const tabBodyError = { history: historyError, moneyflow: mfError, financials: finError, company: comError }[activeTab]

  const exchangeLabel = info ? (info.ts_code.endsWith('.SH') ? '上海' : '深圳') : '--'

  // —— 历史行情表列 ——
  const historyColumns: DataTableColumn<DailyBar>[] = [
    { key: 'date', header: '日期', sticky: true, width: 104, render: (row) => row.trade_date },
    { key: 'open', header: '开盘', numeric: true, render: (row) => formatNumber(row.open, 2) },
    { key: 'high', header: '最高', numeric: true, render: (row) => formatNumber(row.high, 2) },
    { key: 'low', header: '最低', numeric: true, render: (row) => formatNumber(row.low, 2) },
    {
      key: 'close',
      header: '收盘',
      numeric: true,
      render: (row) => <span style={{ fontWeight: 650 }}>{formatNumber(row.close, 2)}</span>,
    },
    { key: 'vol', header: '成交量(万手)', numeric: true, render: (row) => formatNumber((row.vol ?? 0) / 10000, 1) },
    { key: 'amount', header: '成交额(万)', numeric: true, render: (row) => formatNumber((row.amount ?? 0) / 10, 0) },
    {
      key: 'pct',
      header: '涨跌幅',
      numeric: true,
      render: (row) => {
        const tone = toneOf(row.pct_chg)
        return (
          <span className={`qt-delta ${tone}`}>
            {arrowOf(tone)}
            {formatPercent(row.pct_chg)}
          </span>
        )
      },
    },
  ]

  // —— 资金流明细表列 ——
  const moneyflowColumns: DataTableColumn<MoneyflowRow>[] = [
    { key: 'date', header: '日期', sticky: true, width: 104, render: (row) => row.trade_date },
    {
      key: 'net',
      header: '净流入',
      numeric: true,
      render: (row) => {
        const tone = toneOf(row.net_mf_amount)
        return (
          <span className={`qt-delta ${tone}`}>
            {arrowOf(tone)}
            {formatNumber(row.net_mf_amount, 2)}
          </span>
        )
      },
    },
    { key: 'buy_elg', header: '特大买', numeric: true, render: (row) => formatNumber(row.buy_elg_amount, 2) },
    { key: 'sell_elg', header: '特大卖', numeric: true, render: (row) => formatNumber(row.sell_elg_amount, 2) },
    { key: 'buy_lg', header: '大单买', numeric: true, render: (row) => formatNumber(row.buy_lg_amount, 2) },
    { key: 'sell_lg', header: '大单卖', numeric: true, render: (row) => formatNumber(row.sell_lg_amount, 2) },
    { key: 'buy_md', header: '中单买', numeric: true, render: (row) => formatNumber(row.buy_md_amount, 2) },
    { key: 'sell_md', header: '中单卖', numeric: true, render: (row) => formatNumber(row.sell_md_amount, 2) },
    { key: 'buy_sm', header: '小单买', numeric: true, render: (row) => formatNumber(row.buy_sm_amount, 2) },
    { key: 'sell_sm', header: '小单卖', numeric: true, render: (row) => formatNumber(row.sell_sm_amount, 2) },
  ]

  // —— 财务三表列（首列冻结 + 数值右对齐） ——
  const financialColumns: DataTableColumn<FinancialRow>[] = [
    { key: 'label', header: '项目', sticky: true, width: '52%', render: (row) => row.label },
    {
      key: 'value',
      header: '金额',
      numeric: true,
      render: (row) =>
        row.kind === 'eps' ? `${formatNumber(Number(row.value), 2)} 元` : fmtMoneyWan(row.value),
    },
  ]

  // —— 关键指标条：单行（页面已有的资金形态 / 财务质量指标，无数据则不渲染） ——
  const keyIndicators = useMemo(() => {
    const items: { label: string; value: string; tone?: 'up' | 'down' | 'neutral' }[] = []
    if (mfStats && mfLatest) {
      items.push({ label: '主力净流入(万)', value: formatNumber(mfStats.mainNet, 2), tone: toneOf(mfStats.mainNet) })
      items.push({ label: '大单买入占比', value: formatNumber(mfStats.lgPct, 1) + '%' })
      items.push({ label: '特大单买入占比', value: formatNumber(mfStats.elgPct, 1) + '%' })
      items.push({ label: '当日净流入(万)', value: formatNumber(mfLatest.net_mf_amount, 2), tone: toneOf(mfLatest.net_mf_amount) })
    }
    const latestYear = finQuality?.latest
    if (latestYear) {
      items.push({ label: 'ROE(%)', value: formatNumber(latestYear.roe, 2) })
      items.push({ label: '净利率(%)', value: formatNumber(latestYear.net_margin, 2) })
      items.push({ label: '毛利率(%)', value: formatNumber(latestYear.gross_margin, 2) })
      items.push({ label: '质量分', value: formatNumber(latestYear.score, 2) })
    }
    return items
  }, [mfStats, mfLatest, finQuality])

  return (
    <PageShell
      title={
        info ? (
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
            <span>{info.name}</span>
            <code style={{ fontSize: 12, color: 'hsl(var(--qt-fg-2))' }}>{info.ts_code}</code>
            <span className="qt-chip">{exchangeLabel}</span>
          </span>
        ) : (
          <span>{tsCode}</span>
        )
      }
      subtitle={
        <>
          数据日期 {quote?.tradeDate ?? '--'} · 本地 Parquet 行情 / 资金 / 财务 / 公司资料
        </>
      }
      actions={
        <>
          <button type="button" className="qt-btn" onClick={() => window.alert('已加入自选股（演示功能）')}>
            ☆ 自选
          </button>
          <Link className="qt-btn" style={{ textDecoration: 'none' }} to={`/analysis?stock=${tsCode}`}>
            技术分析
          </Link>
          <Link className="qt-btn" style={{ textDecoration: 'none' }} to={`/insights/peer?stock=${tsCode}`}>
            同业对比
          </Link>
          <Link className="qt-btn" style={{ textDecoration: 'none' }} to={`/backtest?stock=${tsCode}`}>
            策略回测
          </Link>
        </>
      }
      status={
        <>
          <span>
            数据日期 <b className="mono">{quote?.tradeDate ?? '--'}</b>
          </span>
          <span>
            历史行情 <b className="mono">{(history ?? []).length}</b> 条
          </span>
          <span>
            资金流 <b className="mono">{(moneyflow ?? []).length}</b> 条
          </span>
        </>
      }
      statusRight={<span>标的 {tsCode}</span>}
    >
      {/* 行情头：现价（大号等宽数字）+ 涨跌额 / 涨跌幅 */}
      <Panel
        title="行情"
        hint={quote?.tradeDate ? `${quote.tradeDate} 收盘` : '等待行情数据'}
        actions={
          info ? null : <span className="qt-chip warn">基本信息加载失败，可继续查看分 Tab 数据</span>
        }
      >
        {quote ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 26px', alignItems: 'flex-end' }}>
            <div style={{ minWidth: 168 }}>
              <div style={{ fontSize: 10.5, color: 'hsl(var(--qt-fg-3))' }}>现价</div>
              <div
                style={{
                  fontFamily: 'var(--qt-mono)',
                  fontSize: 28,
                  lineHeight: 1.15,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color:
                    toneOf(quote.pct) === 'up'
                      ? 'hsl(var(--qt-up))'
                      : toneOf(quote.pct) === 'down'
                        ? 'hsl(var(--qt-down))'
                        : 'hsl(var(--qt-fg))',
                }}
              >
                {formatNumber(quote.close, 2)}
              </div>
              <div style={{ display: 'flex', gap: 12, fontSize: 12.5, fontWeight: 600 }}>
                <span className={`qt-delta ${toneOf(quote.change)}`}>
                  {arrowOf(toneOf(quote.change))}
                  {formatNumber(quote.change, 2)}
                </span>
                <span className={`qt-delta ${toneOf(quote.pct)}`}>
                  {arrowOf(toneOf(quote.pct))}
                  {formatPercent(quote.pct)}
                </span>
              </div>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))',
                gap: '4px 16px',
                flex: 1,
                minWidth: 320,
              }}
            >
              {[
                { label: '今开', value: formatNumber(quote.open, 2) },
                { label: '最高', value: formatNumber(quote.high, 2) },
                { label: '最低', value: formatNumber(quote.low, 2) },
                { label: '昨收', value: formatNumber(quote.preClose, 2) },
                { label: '成交量(万手)', value: formatNumber((quote.vol ?? 0) / 10000, 1) },
                { label: '成交额(万)', value: formatNumber((quote.amount ?? 0) / 10, 0) },
              ].map((field) => (
                <div key={field.label}>
                  <div style={{ fontSize: 10.5, color: 'hsl(var(--qt-fg-3))' }}>{field.label}</div>
                  <div
                    style={{
                      fontFamily: 'var(--qt-mono)',
                      fontSize: 13.5,
                      fontVariantNumeric: 'tabular-nums',
                      color: 'hsl(var(--qt-fg))',
                    }}
                  >
                    {field.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <EmptyState icon={Inbox} title="暂无行情数据" />
        )}
      </Panel>

      {/* 关键指标条：单行 */}
      {keyIndicators.length > 0 ? <KpiStrip items={keyIndicators} /> : null}

      <div className="qt-grid">
        {/* 主区：Tab 内容 */}
        <div
          className="col-span-12 xl:col-span-9"
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--qt-gap)', minWidth: 0 }}
        >
          <Toolbar>
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`qt-btn ${activeTab === tab.key ? 'primary' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </Toolbar>

          {tabBodyLoading && <Loading text="加载中..." />}
          {tabBodyError && <ErrorState message={tabBodyError} onRetry={() => setActiveTab((t) => t)} />}

          {/* 历史数据 */}
          {activeTab === 'history' && !tabBodyLoading && !tabBodyError && (
            <Panel
              title="历史数据"
              hint={`展示最新 ${historyLimit} 条`}
              tight
              actions={
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  {[30, 60, 120].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`qt-btn ${historyLimit === n ? 'primary' : ''}`}
                      style={{ height: 20, padding: '0 7px', fontSize: 11 }}
                      onClick={() => setHistoryLimit(n)}
                    >
                      {n}天
                    </button>
                  ))}
                </div>
              }
            >
              <DataTable
                columns={historyColumns}
                rows={(history ?? []).slice(0, historyLimit)}
                rowKey={(row) => row.trade_date}
                empty="暂无历史数据"
                maxHeight="520px"
              />
            </Panel>
          )}

          {/* 资金流向 */}
          {activeTab === 'moneyflow' && !tabBodyLoading && !tabBodyError && (
            <>
              <div className="qt-grid">
                <Panel
                  title={`分单资金买卖对比（${mfLatest ? mfLatest.trade_date : '--'}，万元）`}
                  className="col-span-12 lg:col-span-8"
                >
                  {mfBarOption ? <EChart option={mfBarOption} height={320} /> : <EmptyState icon={Banknote} title="暂无资金流数据" />}
                </Panel>
                <Panel title="净流入趋势" className="col-span-12 lg:col-span-4">
                  {netflowOption ? <EChart option={netflowOption} height={320} /> : <EmptyState icon={TrendingDown} title="暂无数据" />}
                </Panel>
              </div>
              <Panel title="资金流明细" hint={`最新 ${(moneyflow ?? []).slice(0, 20).length} 条 · 万元`} tight>
                <DataTable
                  columns={moneyflowColumns}
                  rows={[...(moneyflow ?? [])].slice(0, 20)}
                  rowKey={(row) => row.trade_date}
                  empty="暂无资金流明细"
                  maxHeight="440px"
                />
              </Panel>
            </>
          )}

          {/* 财务数据 */}
          {activeTab === 'financials' && !tabBodyLoading && !tabBodyError && (
            <>
              {financials && (financials.balance_sheet || financials.income_statement || financials.cash_flow) ? (
                <div
                  style={{
                    display: 'flex',
                    gap: 'var(--qt-gap)',
                    overflowX: 'auto',
                    paddingBottom: 2,
                  }}
                >
                  {STATEMENT_META.map(([key, title]) => {
                    const source = financials[key]
                    const meta = FINANCIAL_FIELD_META[key]
                    const rows: FinancialRow[] = meta.map(([field, label, kind]) => ({
                      field,
                      label,
                      kind,
                      value: source?.[field],
                    }))
                    return (
                      <div key={key} style={{ minWidth: 280, flex: '1 0 280px' }}>
                        <Panel
                          title={title}
                          hint={`报告期 ${String(source?.end_date ?? '--')} · ${meta.length} 项`}
                          tight
                        >
                          <DataTable
                            columns={financialColumns}
                            rows={rows}
                            rowKey={(row) => row.field}
                            empty="暂无数据"
                            maxHeight="520px"
                          />
                        </Panel>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <EmptyState icon={Landmark} title="暂无财务数据" />
              )}

              {finQuality && finQuality.years && finQuality.years.length >= 2 && (
                <Panel
                  title="财务质量趋势（年报 · 杜邦分解）"
                  hint={`ROE 趋势 ${finQuality.roe_trend} · 质量分趋势 ${finQuality.score_trend}`}
                >
                  <EChart option={finQualityOption} height={300} />
                </Panel>
              )}
            </>
          )}

          {/* 公司信息 */}
          {activeTab === 'company' && !tabBodyLoading && !tabBodyError && (
            <Panel title="公司信息" tight>
              {company && Object.keys(company).length > 0 ? (
                <table className="qt-table kv-table">
                  <tbody>
                    {Object.entries(company).map(([key, value]) => (
                      <tr key={key}>
                        <td style={{ width: 220 }}>{COMPANY_FIELD_LABELS[key] ?? key}</td>
                        <td style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {value === null || value === undefined || value === '' ? '--' : String(value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState icon={Building2} title="暂无公司信息" />
              )}
            </Panel>
          )}
        </div>

        {/* 右栏：公司信息摘要 + 快捷入口 */}
        <div
          className="col-span-12 xl:col-span-3"
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--qt-gap)', minWidth: 0 }}
        >
          <Panel title="公司摘要" hint={info?.symbol}>
            {info ? (
              <dl style={{ margin: 0, display: 'grid', gap: '3px 10px', fontSize: 12 }}>
                {[
                  ['名称', info.name],
                  ['代码', info.ts_code],
                  ['交易所', exchangeLabel],
                  ['行业', info.industry ?? '--'],
                  ['地域', info.area ?? '--'],
                  ['上市日期', info.list_date ?? '--'],
                ].map(([label, value]) => (
                  <div key={label} style={{ display: 'flex', gap: 8 }}>
                    <dt style={{ color: 'hsl(var(--qt-fg-3))', margin: 0, minWidth: 56 }}>{label}</dt>
                    <dd style={{ margin: 0, color: 'hsl(var(--qt-fg))', wordBreak: 'break-word' }}>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <EmptyState icon={Building2} title="基本信息加载失败" />
            )}
          </Panel>

          <Panel title="快捷入口">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
              <Link style={{ color: 'hsl(var(--qt-accent))', textDecoration: 'none' }} to={`/analysis?stock=${tsCode}`}>
                → 打开技术分析
              </Link>
              <Link style={{ color: 'hsl(var(--qt-accent))', textDecoration: 'none' }} to={`/insights/peer?stock=${tsCode}`}>
                → 同业对比
              </Link>
              <Link style={{ color: 'hsl(var(--qt-accent))', textDecoration: 'none' }} to={`/backtest?stock=${tsCode}`}>
                → 策略回测
              </Link>
              <Link style={{ color: 'hsl(var(--qt-accent))', textDecoration: 'none' }} to={`/insights/valuation?stock=${tsCode}`}>
                → 估值分位
              </Link>
              <button
                type="button"
                className="qt-btn"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => window.alert('已加入自选股（演示功能）')}
              >
                ☆ 加入自选
              </button>
            </div>
          </Panel>
        </div>
      </div>
    </PageShell>
  )
}
