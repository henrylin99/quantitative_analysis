import { useEffect, useMemo, useRef, useState } from 'react'
import EChart from '../charts/EChart'
import { useTheme } from '../theme/ThemeContext'
import {
  fetchBacktestRunResult,
  fetchBacktestRunStatus,
  fetchFactors,
  fetchIndexRegime,
  fetchModels,
  runMlBacktest,
  type IndexRegimeRow,
  type MlBacktestResult,
} from '../api/mlFactor'
import { ErrorState, Loading } from '../components/qt/States'
import { addDaysLocal, formatNumber, formatPercent, pctClass, toLocalDate } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'

const BENCHMARKS = [
  ['000300.SH', '沪深300'],
  ['000905.SH', '中证500'],
  ['000852.SH', '中证1000'],
  ['399006.SZ', '创业板指'],
] as const

const FREQS = [
  ['daily', '每日'],
  ['weekly', '每周'],
  ['monthly', '每月'],
  ['quarterly', '每季'],
] as const

type Status = 'idle' | 'running' | 'done' | 'failed'

export default function MlBacktestPage() {
  const { palette } = useTheme()
  const [models, setModels] = useState<{ model_id: string; model_name: string; model_type: string }[]>([])
  const [factors, setFactors] = useState<{ factor_id: string; factor_name: string; factor_type: string }[]>([])
  const [modelId, setModelId] = useState('')
  const [modelWeight, setModelWeight] = useState(70)
  const [selFactors, setSelFactors] = useState<Set<string>>(new Set())

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [capital, setCapital] = useState('1000000')
  const [freq, setFreq] = useState('monthly')
  const [topN, setTopN] = useState(20)
  const [commission, setCommission] = useState('0.1')
  const [slippage, setSlippage] = useState('0.05')
  const [benchmark, setBenchmark] = useState('000300.SH')

  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<MlBacktestResult | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    const end = new Date()
    setEndDate(toLocalDate(end))
    setStartDate(addDaysLocal(end, -90))
    Promise.all([fetchModels(), fetchFactors()])
      .then(([m, f]) => {
        setModels(m.models ?? [])
        setFactors(f.factors ?? [])
        if ((m.models ?? []).length > 0) setModelId(m.models[0].model_id)
      })
      .catch(() => undefined)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  const factorWeight = 100 - modelWeight

  const toggleFactor = (id: string) => {
    setSelFactors((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const quickRange = (days: number) => {
    const end = new Date()
    setEndDate(toLocalDate(end))
    setStartDate(addDaysLocal(end, -days))
  }

  const submit = async () => {
    setError(null)
    if (!startDate || !endDate || startDate >= endDate) {
      setError('请设置有效的起止日期（开始 < 结束）')
      return
    }
    if (Number(capital) < 10000) {
      setError('初始资金不可低于 1 万')
      return
    }
    if (selFactors.size === 0 && !modelId) {
      setError('请选择模型或至少一个因子')
      return
    }
    setStatus('running')
    setResult(null)
    setRunId(null)
    const factorList = [...selFactors]
    const strategyConfig: Record<string, unknown> = {
      selection_method: factorList.length > 0 ? 'factor_based' : 'ml_based',
      model_ids: modelId && factorList.length === 0 ? [modelId] : modelId ? [modelId] : [],
      factor_list: factorList,
      factor_weights: Object.fromEntries(factorList.map((f) => [f, 1 / factorList.length])),
      model_weight: modelWeight / 100,
      factor_weight: factorWeight / 100,
      top_n: topN,
      optimization: { method: 'equal_weight', constraints: { max_weight: 0.1, min_weight: 0.01 } },
      commission_rate: (Number(commission) || 0) / 100,
      slippage_rate: (Number(slippage) || 0) / 100,
      benchmark_index: benchmark,
      min_trade_weight: 0.01,
      suspend_policy: 'skip',
      limit_up_down_policy: 'skip',
    }
    try {
      // 与旧版一致使用同步模式：单机场景没有 Celery worker，async 任务会永久 queued
      const r = await runMlBacktest({
        strategy_config: strategyConfig,
        start_date: startDate,
        end_date: endDate,
        initial_capital: Number(capital),
        rebalance_frequency: freq,
        mode: 'sync',
      })
      if (r.queued && r.run_id) {
        // 后端在无 Celery 环境下降级为 queued 记录 + 本地执行；此时轮询结果
        setRunId(r.run_id)
        pollRef.current = setInterval(async () => {
          try {
            const st = await fetchBacktestRunStatus(r.run_id!)
            if (['succeeded', 'success'].includes(st.status ?? '')) {
              if (pollRef.current) clearInterval(pollRef.current)
              const full = await fetchBacktestRunResult(r.run_id!)
              setResult(full)
              setStatus('done')
            } else if (st.status === 'failed') {
              if (pollRef.current) clearInterval(pollRef.current)
              setError(st.message ?? '回测失败')
              setStatus('failed')
            }
          } catch {
            if (pollRef.current) clearInterval(pollRef.current)
            setError('回测状态查询失败')
            setStatus('failed')
          }
        }, 3000)
      } else {
        setResult(r as MlBacktestResult)
        setStatus('done')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '回测提交失败')
      setStatus('failed')
    }
  }

  const pm = result?.performance_metrics

  const [regimes, setRegimes] = useState<IndexRegimeRow[]>([])

  useEffect(() => {
    fetchIndexRegime()
      .then((r) => setRegimes(r.indexes ?? []))
      .catch(() => undefined)
  }, [])

  const regimeTint: Record<string, string> = { 多头: '#22c55e', 空头: '#e8684a', 震荡: '#f59e0b' }

  const regimeOption = useMemo(() => {
    if (regimes.length === 0) return null
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${((v - 1) * 100).toFixed(1)}%` },
      grid: { left: 48, right: 12, top: 12, bottom: 22 },
      xAxis: { type: 'category', data: regimes[0].series.map((p) => p.date), boundaryGap: false, axisLabel: { show: false } },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${((v - 1) * 100).toFixed(0)}%` } },
      series: regimes.map((r) => ({
        name: r.name,
        type: 'line' as const,
        showSymbol: false,
        data: r.series.map((p) => p.close),
        lineStyle: { color: regimeTint[r.regime] ?? palette.text, width: 1.6 },
        itemStyle: { color: regimeTint[r.regime] ?? palette.text },
      })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regimes, palette])

  const returnsOption = useMemo(() => {
    if (!result?.equity_curve?.length) return null
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${((v - 1) * 100).toFixed(2)}%` },
      legend: { top: 0 },
      grid: { left: 60, right: 20, top: 34, bottom: 30 },
      xAxis: { type: 'category', data: result.equity_curve.map((p) => p.date), boundaryGap: false },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${((v - 1) * 100).toFixed(0)}%` } },
      series: [
        { name: '策略净值', type: 'line', showSymbol: false, data: result.equity_curve.map((p) => p.portfolio), itemStyle: { color: palette.accent }, areaStyle: { color: palette.accent, opacity: 0.1 } },
        { name: '基准净值', type: 'line', showSymbol: false, data: result.equity_curve.map((p) => p.benchmark), itemStyle: { color: palette.text } },
        { name: '超额净值', type: 'line', showSymbol: false, connectNulls: false, data: result.equity_curve.map((p) => (p.excess != null ? 1 + p.excess : null)), lineStyle: { type: 'dashed', width: 1.5 }, itemStyle: { color: palette.violet ?? '#a78bfa' } },
      ],
    }
  }, [result, palette])

  const drawdownOption = useMemo(() => {
    if (!result?.drawdown_series?.length) return null
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${(v * 100).toFixed(2)}%` },
      grid: { left: 60, right: 20, top: 16, bottom: 30 },
      xAxis: { type: 'category', data: result.drawdown_series.map((p) => p.date), boundaryGap: false },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` } },
      series: [
        {
          name: '回撤',
          type: 'line',
          showSymbol: false,
          data: result.drawdown_series.map((p) => p.drawdown * 100),
          lineStyle: { color: palette.up },
          areaStyle: { color: palette.up, opacity: 0.18 },
        },
      ],
    }
  }, [result, palette])

  const monthlyOption = useMemo(() => {
    if (!result?.monthly_returns?.length) return null
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${(v * 100).toFixed(2)}%` },
      legend: { top: 0 },
      grid: { left: 60, right: 20, top: 34, bottom: 30 },
      xAxis: { type: 'category', data: result.monthly_returns.map((p) => p.date) },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: [
        { name: '策略月收益', type: 'bar', data: result.monthly_returns.map((p) => p.portfolio * 100), itemStyle: { color: (d: { value: number }) => (d.value >= 0 ? palette.up : palette.down) } },
        { name: '基准月收益', type: 'bar', data: result.monthly_returns.map((p) => (p.benchmark != null ? p.benchmark * 100 : null)), itemStyle: { color: palette.text } },
      ],
    }
  }, [result, palette])

  const industryOption = useMemo(() => {
    if (!result?.industry_distribution?.length) return null
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { type: 'scroll', bottom: 0 },
      series: [{ type: 'pie', radius: '52%', data: result.industry_distribution.map((d) => ({ name: d.name, value: d.value })) }],
    }
  }, [result])

  const distOption = useMemo(() => {
    if (!result?.returns_distribution?.length) return null
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 56, right: 20, top: 16, bottom: 30 },
      xAxis: { type: 'category', data: result.returns_distribution.map((d) => `${(d.returns * 100).toFixed(1)}%`), axisLabel: { rotate: 45, fontSize: 10 } },
      yAxis: { type: 'value' },
      series: [{ type: 'bar', barMaxWidth: 14, data: result.returns_distribution.map((d) => d.frequency), itemStyle: { color: palette.violet } }],
    }
  }, [result, palette])

  const rm = result?.risk_metrics

  return (
    <PageShell
      title="组合回测验证"
      subtitle="多因子 / 模型混合策略 · 异步执行 · 绩效与风险全指标"
      actions={<>
<span className="qt-chip">{status === 'running' ? '回测中…' : status === 'done' ? '回测完成' : status === 'failed' ? '回测失败' : '等待回测'}</span>
</>}
    >
      {regimes.length > 0 && (
        <div className="qt-panel mb-3">
          <div className="qt-panel-head">
            <h6 className="qt-panel-title">
              <span className="kicker" />
              指数市场状态（20日动量 × 均线排列）
            </h6>
            <span className="qt-text-faint" style={{ fontSize: 12 }}>
              回测为恒仓口径；实际执行时可按当前 regime 调节仓位
            </span>
          </div>
          <div className="qt-panel-body">
            <div className="qt-grid qt-gap-sm">
              {regimes.map((r) => (
                <div key={r.code} className="qt-col-lg-3 qt-col-md-6 qt-col-6">
                  <div className="p-2 rounded qt-h-full" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                    <div className="qt-flex qt-justify-between qt-items-center">
                      <span style={{ fontSize: 13 }}>{r.name}</span>
                      <span className={`qt-chip ${r.regime === '多头' ? 'ok' : r.regime === '空头' ? 'err' : 'warn'}`}>{r.regime}</span>
                    </div>
                    <div className="qt-text-faint" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {formatNumber(r.close, 2)} · 20d{' '}
                      <span className={pctClass(r.ret_20d ?? 0)}>{r.ret_20d != null ? `${r.ret_20d}%` : '--'}</span>
                      {' · 60d '}
                      <span className={pctClass(r.ret_60d ?? 0)}>{r.ret_60d != null ? `${r.ret_60d}%` : '--'}</span>
                      {r.vol_20d_ann != null ? ` · 波动 ${r.vol_20d_ann}%` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {regimeOption && <EChart option={regimeOption} height={180} />}
          </div>
        </div>
      )}

      <div className="qt-panel">
        <div className="qt-panel-body">
          <div className="qt-grid qt-gap">
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <label className="qt-label">开始日期</label>
              <input type="date" className="qt-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <label className="qt-label">结束日期</label>
              <input type="date" className="qt-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
            <div className="qt-col-lg-2 qt-col-md-4 qt-col-6">
              <label className="qt-label">快捷区间</label>
              <div className="qt-seg" role="group">
                <button type="button" className="qt-seg-item" onClick={() => quickRange(90)}>
                  近3月
                </button>
                <button type="button" className="qt-seg-item" onClick={() => quickRange(180)}>
                  近6月
                </button>
                <button type="button" className="qt-seg-item" onClick={() => quickRange(365)}>
                  近1年
                </button>
              </div>
            </div>
            <div className="qt-col-lg-2 qt-col-md-4 qt-col-6">
              <label className="qt-label">初始资金</label>
              <input type="number" className="qt-input" value={capital} min={10000} onChange={(e) => setCapital(e.target.value)} />
            </div>
            <div className="qt-col-lg-2 qt-col-md-4 qt-col-6">
              <label className="qt-label">调仓频率</label>
              <select className="qt-select" value={freq} onChange={(e) => setFreq(e.target.value)}>
                {FREQS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="qt-col-lg-2 qt-col-md-4 qt-col-6">
              <label className="qt-label">持股数量（5-100）</label>
              <input type="number" className="qt-input" value={topN} min={5} max={100} onChange={(e) => setTopN(Number(e.target.value))} />
            </div>
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <label className="qt-label">手续费率%</label>
              <input type="number" className="qt-input" value={commission} step={0.01} onChange={(e) => setCommission(e.target.value)} />
            </div>
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <label className="qt-label">滑点率%</label>
              <input type="number" className="qt-input" value={slippage} step={0.01} onChange={(e) => setSlippage(e.target.value)} />
            </div>
            <div className="qt-col-lg-3 qt-col-md-3 qt-col-6">
              <label className="qt-label">基准指数</label>
              <select className="qt-select" value={benchmark} onChange={(e) => setBenchmark(e.target.value)}>
                {BENCHMARKS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="qt-grid qt-gap mt-1">
            <div className="qt-col-12 qt-col-lg-6">
              <div className="p-3 rounded qt-h-full" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="qt-side-group-label">模型策略（权重 {modelWeight}%）</div>
                <select className="qt-select mb-2" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                  <option value="">不使用模型</option>
                  {models.map((m) => (
                    <option key={m.model_id} value={m.model_id}>
                      {m.model_name}（{m.model_type}）
                    </option>
                  ))}
                </select>
                <input
                  type="range"
                  className="qt-range"
                  min={0}
                  max={100}
                  value={modelWeight}
                  onChange={(e) => setModelWeight(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="qt-col-12 qt-col-lg-6">
              <div className="p-3 rounded qt-h-full" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="qt-side-group-label">因子策略（权重 {factorWeight}% · 已选 {selFactors.size}）</div>
                <div style={{ maxHeight: 108, overflowY: 'auto' }}>
                  {factors.slice(0, 40).map((f) => (
                    <label key={f.factor_id} className="qt-inline-flex qt-items-center gap-1 me-3" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        className="qt-check mt-0"
                        checked={selFactors.has(f.factor_id)}
                        onChange={() => toggleFactor(f.factor_id)}
                      />
                      {f.factor_id}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="mt-3">
              <ErrorState message={error} onRetry={submit} />
            </div>
          )}

          <div className="mt-3">
            <button type="button" className="qt-btn primary" disabled={status === 'running'} onClick={submit}>
              {status === 'running' ? '回测中…' : '🏁 开始回测'}
            </button>
          </div>
        </div>
      </div>

      {status === 'running' && (
        <Loading text={runId ? `回测执行中（run ${runId}），每 3 秒轮询状态...` : '提交回测任务...'} />
      )}

      {result && pm && status === 'done' && (
        <>
          <div className="qt-kpistrip wrap">
            <div className="qt-kpi">
              <div className="qt-label">总收益率</div>
              <div className={`qt-value ${pctClass(result.total_return * 100)}`}>{formatPercent(result.total_return * 100)}</div>
              <div className="sub">年化 {formatPercent(pm.annual_return * 100)}</div>
            </div>
            <div className="qt-kpi">
              <div className="qt-label">最大回撤</div>
              <div className="qt-value qt-text-down">{formatPercent(pm.max_drawdown * 100)}</div>
              <div className="sub">波动率 {formatPercent(pm.volatility * 100)}</div>
            </div>
            <div className="qt-kpi">
              <div className="qt-label">夏普比率</div>
              <div className="qt-value">{formatNumber(pm.sharpe_ratio, 2)}</div>
              <div className="sub">胜率 {formatPercent(pm.win_rate * 100)}</div>
            </div>
            <div className="qt-kpi">
              <div className="qt-label">回测运行</div>
              <div className="qt-value" style={{ fontSize: 16 }}>{result.run_id ?? runId ?? '--'}</div>
              <div className="sub">
                手续费 {((result.execution_assumptions?.commission_rate ?? 0) * 100).toFixed(2)}% · 滑点{' '}
                {((result.execution_assumptions?.slippage_rate ?? 0) * 100).toFixed(2)}%
              </div>
            </div>
          </div>

          <div className="qt-panel">
            <div className="qt-panel-head">
              <h6 className="qt-panel-title">
                <span className="kicker" />
                净值曲线（策略 vs 基准）
              </h6>
            </div>
            <div className="qt-panel-body">{returnsOption ? <EChart option={returnsOption} height={340} /> : <Loading text="暂无净值数据" />}</div>
          </div>

          <div className="qt-grid qt-gap">
            <div className="qt-col-12 qt-col-xl-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    回撤曲线
                  </h6>
                </div>
                <div className="qt-panel-body">{drawdownOption ? <EChart option={drawdownOption} height={280} /> : <div className="empty-state">暂无数据</div>}</div>
              </div>
            </div>
            <div className="qt-col-12 qt-col-xl-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    月度收益
                  </h6>
                </div>
                <div className="qt-panel-body">{monthlyOption ? <EChart option={monthlyOption} height={280} /> : <div className="empty-state">暂无数据</div>}</div>
              </div>
            </div>
            <div className="qt-col-12 qt-col-xl-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    行业分布
                  </h6>
                </div>
                <div className="qt-panel-body">{industryOption ? <EChart option={industryOption} height={300} /> : <div className="empty-state">暂无数据</div>}</div>
              </div>
            </div>
            <div className="qt-col-12 qt-col-xl-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    收益分布
                  </h6>
                </div>
                <div className="qt-panel-body">{distOption ? <EChart option={distOption} height={300} /> : <div className="empty-state">暂无数据</div>}</div>
              </div>
            </div>
          </div>

          <div className="qt-grid qt-gap">
            <div className="qt-col-12 qt-col-xl-7">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    持仓明细
                    <span className="qt-chip">{result.positions.length} 只</span>
                  </h6>
                </div>
                <div className="qt-panel-body tight qt-table-wrap" style={{ maxHeight: 360 }}>
                  <table className="qt-table">
                    <thead>
                      <tr>
                        <th>代码</th>
                        <th>名称</th>
                        <th className="num">权重</th>
                        <th>持有期间</th>
                        <th className="num">收益率</th>
                        <th className="num">贡献度</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.positions.map((p) => (
                        <tr key={p.code}>
                          <td>
                            <code>{p.code}</code>
                          </td>
                          <td>{p.name ?? '--'}</td>
                          <td className="num">{formatPercent(p.weight * 100)}</td>
                          <td>{p.period ?? '--'}</td>
                          <td className="num">{p.return != null ? formatPercent(p.return * 100) : '--'}</td>
                          <td className="num">{p.contribution != null ? formatPercent(p.contribution * 100) : '--'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <div className="qt-col-12 qt-col-xl-5">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    风险指标
                  </h6>
                </div>
                <div className="qt-panel-body tight qt-table-wrap">
                  <table className="qt-table kv-table">
                    <tbody>
                      {(
                        [
                          ['VaR 95%', rm?.var_95],
                          ['CVaR 95%', rm?.cvar_95],
                          ['Beta', rm?.beta],
                          ['Alpha', rm?.alpha],
                          ['信息比率', rm?.information_ratio],
                          ['卡尔马比率', rm?.calmar_ratio],
                        ] as const
                      ).map(([label, v]) => (
                        <tr key={label}>
                          <td>{label}</td>
                          <td className="num">
                            {v == null ? '--' : label.includes('%') || label === 'VaR 95%' || label === 'CVaR 95%' || label === 'Alpha' ? formatPercent(v * 100) : formatNumber(v, 2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </PageShell>
  )
}
