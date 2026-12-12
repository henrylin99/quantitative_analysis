import { useEffect, useMemo, useState } from 'react'
import EChart from '../charts/EChart'
import { useTheme } from '../theme/ThemeContext'
import {
  calculateIndicators,
  calculateMultiPeriod,
  compareIndicators,
  fetchIndicatorStats,
  fetchSupportedIndicators,
  type IndicatorStats,
  type SupportedIndicator,
} from '../api/realtime'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { formatIndicatorValue, formatNumber } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { PieChart, TrendingDown } from 'lucide-react'

const TABS = [
  { key: 'calc', label: '指标计算' },
  { key: 'multi', label: '多周期分析' },
  { key: 'compare', label: '指标对比' },
  { key: 'stats', label: '统计信息' },
] as const

type TabKey = (typeof TABS)[number]['key']
const PERIODS = ['5min', '15min', '30min', '60min']

export default function RtIndicatorsPage() {
  const { palette } = useTheme()
  const [tab, setTab] = useState<TabKey>('calc')
  const [indicators, setIndicators] = useState<SupportedIndicator[]>([])
  const [stats, setStats] = useState<IndicatorStats | null>(null)

  // 指标计算
  const [code, setCode] = useState('000001.SZ')
  const [period, setPeriod] = useState('5min')
  const [lookback, setLookback] = useState(5)
  const [selInds, setSelInds] = useState<Set<string>>(new Set())
  const [calcBusy, setCalcBusy] = useState(false)
  const [calcError, setCalcError] = useState<string | null>(null)
  const [calcResult, setCalcResult] = useState<Awaited<ReturnType<typeof calculateIndicators>> | null>(null)

  // 多周期
  const [mpPeriods, setMpPeriods] = useState<Set<string>>(new Set(['5min', '15min']))
  const [mpBusy, setMpBusy] = useState(false)
  const [mpError, setMpError] = useState<string | null>(null)
  const [mpResult, setMpResult] = useState<Awaited<ReturnType<typeof calculateMultiPeriod>> | null>(null)

  // 对比
  const [cmpCodes, setCmpCodes] = useState('000001.SZ,600000.SH')
  const [cmpPeriod, setCmpPeriod] = useState('5min')
  const [cmpIndicator, setCmpIndicator] = useState('')
  const [cmpBusy, setCmpBusy] = useState(false)
  const [cmpError, setCmpError] = useState<string | null>(null)
  const [cmpResult, setCmpResult] = useState<Awaited<ReturnType<typeof compareIndicators>> | null>(null)

  useEffect(() => {
    fetchSupportedIndicators()
      .then((list) => {
        setIndicators(list)
        setSelInds(new Set(list.slice(0, 3).map((i) => i.code)))
        setCmpIndicator(list[0]?.code ?? '')
      })
      .catch(() => setIndicators([]))
    fetchIndicatorStats().then(setStats)
  }, [])

  const toggle = (set: Set<string>, apply: (s: Set<string>) => void, key: string) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    apply(next)
  }

  const runCalc = async () => {
    setCalcBusy(true)
    setCalcError(null)
    setCalcResult(null)
    try {
      setCalcResult(await calculateIndicators({ ts_code: code, period_type: period, indicators: [...selInds], lookback_days: lookback }))
    } catch (e) {
      setCalcError(e instanceof Error ? e.message : '计算失败')
    } finally {
      setCalcBusy(false)
    }
  }

  const runMulti = async () => {
    setMpBusy(true)
    setMpError(null)
    setMpResult(null)
    try {
      setMpResult(await calculateMultiPeriod({ ts_code: code, periods: [...mpPeriods], indicators: [...selInds] }))
    } catch (e) {
      setMpError(e instanceof Error ? e.message : '分析失败')
    } finally {
      setMpBusy(false)
    }
  }

  const runCompare = async () => {
    setCmpBusy(true)
    setCmpError(null)
    setCmpResult(null)
    try {
      const codes = cmpCodes.split(/[,，\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean)
      setCmpResult(await compareIndicators({ stock_codes: codes, period_type: cmpPeriod, indicator_name: cmpIndicator, limit: 50 }))
    } catch (e) {
      setCmpError(e instanceof Error ? e.message : '对比失败')
    } finally {
      setCmpBusy(false)
    }
  }

  const cmpOption = useMemo(() => {
    if (!cmpResult?.data) return null
    const entries = Object.entries(cmpResult.data)
    if (entries.length === 0) return null
    const seriesColors = [palette.accent, palette.up, palette.teal, palette.amber, palette.violet]
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 56, right: 20, top: 34, bottom: 52 },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', start: 0, end: 100, height: 16, bottom: 6 },
      ],
      xAxis: { type: 'category', data: entries[0][1].map((p) => p.datetime.slice(5, 16)) },
      yAxis: { type: 'value', scale: true },
      series: entries.map(([tsCode, points], i) => ({
        name: tsCode,
        type: 'line' as const,
        showSymbol: false,
        connectNulls: false,
        itemStyle: { color: seriesColors[i % seriesColors.length] },
        data: points.map((p) => (p.value1 ?? null) as number | null),
      })),
    }
  }, [cmpResult, palette])

  const statsPieOption = useMemo(() => {
    if (!stats?.indicator_stats) return null
    const entries = Object.entries(stats.indicator_stats)
    if (entries.length === 0) return null
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} 条 ({d}%)' },
      legend: { type: 'scroll', bottom: 0 },
      series: [{ type: 'pie', radius: ['34%', '62%'], data: entries.map(([name, value]) => ({ name, value })) }],
    }
  }, [stats])

  return (
    <PageShell
      title="实时技术指标（数据来源--通达信）"
      subtitle="基于分钟数据的多周期指标计算、对比与统计"
      actions={<>
<div className="qt-seg" role="group" style={{ flexWrap: 'wrap' }}>
          {TABS.map((t) => (
            <button key={t.key} type="button" className={`qt-seg-item ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
</>}
    >
      <div className="qt-alert-note" style={{ marginBottom: 16 }}>
        ⚠️ 通达信分钟线接口已停止服务，分钟数据暂无法更新，本页结果基于历史存量数据。后续如有好用的免费接口会给大家接入。
      </div>

      {tab === 'calc' && (
        <>
          <div className="qt-panel">
            <div className="qt-panel-head">
              <h6 className="qt-panel-title">
                <span className="kicker" />
                计算配置
                <span className="qt-chip">已选 {selInds.size} / {indicators.length} 个指标</span>
              </h6>
              <div className="qt-flex gap-2">
                <button type="button" className="qt-btn qt-btn-sm" onClick={() => setSelInds(new Set(indicators.map((i) => i.code)))}>
                  全选
                </button>
                <button type="button" className="qt-btn qt-btn-sm" onClick={() => setSelInds(new Set())}>
                  清空
                </button>
              </div>
            </div>
            <div className="qt-panel-body">
              <div className="qt-grid qt-gap qt-items-end mb-2">
                <div className="qt-col-lg-3 qt-col-md-4 qt-col-6">
                  <label className="qt-label">股票代码</label>
                  <input type="text" className="qt-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                </div>
                <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
                  <label className="qt-label">周期</label>
                  <select className="qt-select" value={period} onChange={(e) => setPeriod(e.target.value)}>
                    {PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
                  <label className="qt-label">回看天数（1-90）</label>
                  <input type="number" className="qt-input" min={1} max={90} value={lookback} onChange={(e) => setLookback(Number(e.target.value))} />
                </div>
                <div className="qt-col-12 qt-col-lg-3 qt-col-md-4">
                  <button type="button" className="qt-btn primary qt-w-full" disabled={calcBusy || selInds.size === 0} onClick={runCalc}>
                    {calcBusy ? '计算中…' : '计算指标'}
                  </button>
                </div>
              </div>
              <div className="qt-flex gap-2 flex-wrap">
                {indicators.map((ind) => (
                  <label key={ind.code} className="qt-inline-flex qt-items-center gap-1" style={{ fontSize: 13, cursor: 'pointer' }} title={ind.description}>
                    <input type="checkbox" className="qt-check mt-0" checked={selInds.has(ind.code)} onChange={() => toggle(selInds, setSelInds, ind.code)} />
                    {ind.name}
                  </label>
                ))}
              </div>
            </div>
          </div>
          {calcBusy && <Loading text="计算并入库指标..." />}
          {calcError && <ErrorState message={calcError} onRetry={runCalc} />}
          {calcResult && !calcBusy && (
            <div className="qt-panel">
              <div className="qt-panel-head">
                <h6 className="qt-panel-title">
                  <span className="kicker" />
                  计算结果
                  <span className="qt-chip">{calcResult.total_indicators} 指标 · {calcResult.data_points} 点 · 入库 {calcResult.stored_records} 条</span>
                </h6>
              </div>
              <div className="qt-panel-body tight qt-table-wrap" style={{ maxHeight: 400 }}>
                <table className="qt-table">
                  <thead>
                    <tr>
                      <th>指标</th>
                      <th className="num">最新值</th>
                      <th className="num">入库条数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(calcResult.latest_values ?? {}).map(([name, v]) => (
                      <tr key={name}>
                        <td>
                          <code>{name}</code>
                        </td>
                        <td className="num">{formatIndicatorValue(v)}</td>
                        <td className="num">{calcResult.indicator_summary?.[name]?.stored_records ?? '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'multi' && (
        <>
          <div className="qt-panel">
            <div className="qt-panel-body">
              <div className="qt-grid qt-gap qt-items-end">
                <div className="qt-col-lg-3 qt-col-md-4 qt-col-6">
                  <label className="qt-label">股票代码</label>
                  <input type="text" className="qt-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                </div>
                <div className="qt-col-12 qt-col-lg-5 qt-col-md-6">
                  <label className="qt-label">周期</label>
                  <div className="qt-flex gap-3">
                    {PERIODS.map((p) => (
                      <label key={p} className="qt-inline-flex qt-items-center gap-1" style={{ fontSize: 13, cursor: 'pointer' }}>
                        <input type="checkbox" className="qt-check mt-0" checked={mpPeriods.has(p)} onChange={() => toggle(mpPeriods, setMpPeriods, p)} />
                        {p}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="qt-col-12 qt-col-lg-3 qt-col-md-4">
                  <button type="button" className="qt-btn primary qt-w-full" disabled={mpBusy || mpPeriods.size === 0} onClick={runMulti}>
                    {mpBusy ? '分析中…' : '多周期分析'}
                  </button>
                </div>
              </div>
            </div>
          </div>
          {mpBusy && <Loading text="逐周期计算..." />}
          {mpError && <ErrorState message={mpError} onRetry={runMulti} />}
          {mpResult && !mpBusy && (
            <div className="qt-grid qt-gap">
              {Object.entries(mpResult.data ?? {}).map(([p, r]) => (
                <div className="qt-col-12 qt-col-lg-6" key={p}>
                  <div className="qt-panel qt-h-full">
                    <div className="qt-panel-head">
                      <h6 className="qt-panel-title">
                        <span className="kicker" />
                        {p}
                        <span className={`qt-chip ${r.success ? 'ok' : ''}`}>{r.success ? `${r.total_indicators} 指标` : '无数据'}</span>
                      </h6>
                    </div>
                    <div className="qt-panel-body tight qt-table-wrap" style={{ maxHeight: 300 }}>
                      <table className="qt-table">
                        <tbody>
                          {Object.entries(r.latest_values ?? {}).map(([name, v]) => (
                            <tr key={name}>
                              <td>
                                <code>{name}</code>
                              </td>
                              <td className="num">{formatIndicatorValue(v)}</td>
                            </tr>
                          ))}
                          {!r.success && (
                            <tr>
                              <td>{r.message ?? '该周期暂无数据'}</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'compare' && (
        <>
          <div className="qt-panel">
            <div className="qt-panel-body">
              <div className="qt-grid qt-gap qt-items-end">
                <div className="qt-col-12 qt-col-lg-4 qt-col-md-6">
                  <label className="qt-label">多股票代码（逗号分隔）</label>
                  <input type="text" className="qt-input" value={cmpCodes} onChange={(e) => setCmpCodes(e.target.value.toUpperCase())} />
                </div>
                <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
                  <label className="qt-label">周期</label>
                  <select className="qt-select" value={cmpPeriod} onChange={(e) => setCmpPeriod(e.target.value)}>
                    {PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="qt-col-lg-3 qt-col-md-3 qt-col-6">
                  <label className="qt-label">指标</label>
                  <select className="qt-select" value={cmpIndicator} onChange={(e) => setCmpIndicator(e.target.value)}>
                    {indicators.map((i) => (
                      <option key={i.code} value={i.code}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="qt-col-12 qt-col-lg-2 qt-col-md-3">
                  <button type="button" className="qt-btn primary qt-w-full" disabled={cmpBusy} onClick={runCompare}>
                    {cmpBusy ? '对比中…' : '开始对比'}
                  </button>
                </div>
              </div>
            </div>
          </div>
          {cmpBusy && <Loading text="生成对比序列..." />}
          {cmpError && <ErrorState message={cmpError} onRetry={runCompare} />}
          {cmpResult && !cmpBusy && (
            <div className="qt-panel">
              <div className="qt-panel-head">
                <h6 className="qt-panel-title">
                  <span className="kicker" />
                  对比结果 · {cmpResult.indicator_name}
                  <span className="qt-chip">{cmpResult.period_type}</span>
                </h6>
              </div>
              <div className="qt-panel-body">
                {cmpOption ? <EChart option={cmpOption} height={420} /> : <EmptyState icon={TrendingDown} title={cmpResult.empty_state?.message ?? '暂无对比数据'} />}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'stats' && (
        <div className="qt-grid qt-gap">
          <div className="qt-col-12 qt-col-lg-4">
            <div className="qt-panel qt-h-full">
              <div className="qt-panel-head">
                <h6 className="qt-panel-title">
                  <span className="kicker" />
                  统计概览
                </h6>
              </div>
              <div className="qt-panel-body qt-flex gap-2 flex-wrap">
                <span className="qt-chip">总记录 {formatNumber(stats?.total_records ?? null, 0)}</span>
                <span className="qt-chip">股票数 {formatNumber(stats?.total_stocks ?? null, 0)}</span>
                <span className="qt-chip">最早 {stats?.earliest_time ?? '--'}</span>
                <span className="qt-chip">最新 {stats?.latest_time ?? '--'}</span>
              </div>
            </div>
          </div>
          <div className="qt-col-12 qt-col-lg-4">
            <div className="qt-panel qt-h-full">
              <div className="qt-panel-head">
                <h6 className="qt-panel-title">
                  <span className="kicker" />
                  支持的指标
                </h6>
              </div>
              <div className="qt-panel-body qt-flex gap-1 flex-wrap">
                {indicators.map((i) => (
                  <span className="qt-chip" key={i.code} title={i.description}>
                    {i.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="qt-col-12 qt-col-lg-4">
            <div className="qt-panel qt-h-full">
              <div className="qt-panel-head">
                <h6 className="qt-panel-title">
                  <span className="kicker" />
                  指标分布
                </h6>
              </div>
              <div className="qt-panel-body">{statsPieOption ? <EChart option={statsPieOption} height={320} /> : <EmptyState icon={PieChart} title="暂无统计" />}</div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  )
}
