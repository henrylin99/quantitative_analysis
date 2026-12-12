import { useEffect, useMemo, useState } from 'react'
import EChart from '../charts/EChart'
import { fetchSqlHistory, fetchSqlSuggestions, runSqlQuery, type Text2SqlResult, type Text2SqlSuggestion } from '../api/ai'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { downloadCsv, formatNumber } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { Clock, Inbox, MessageSquare, PieChart } from 'lucide-react'

export default function Text2SqlPage() {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Text2SqlSuggestion[]>([])
  const [result, setResult] = useState<Text2SqlResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState<'table' | 'chart'>('table')
  const [history, setHistory] = useState<Record<string, unknown>[]>([])
  const [showHistory, setShowHistory] = useState(false)

  useEffect(() => {
    fetchSqlSuggestions().then(setSuggestions).catch(() => setSuggestions([]))
  }, [])

  const run = async (text?: string) => {
    const q = (text ?? query).trim()
    if (!q) return
    setQuery(q)
    setLoading(true)
    setResult(null)
    try {
      const r = await runSqlQuery(q)
      setResult(r)
      if (r.error) setView('table')
    } catch (e) {
      setResult({ query: q, error: e instanceof Error ? e.message : '查询失败' })
    } finally {
      setLoading(false)
    }
  }

  const openHistory = async () => {
    setShowHistory(true)
    setHistory(await fetchSqlHistory(20).catch(() => []))
  }

  const rows = result?.data ?? []
  const columns = rows.length > 0 ? Object.keys(rows[0]) : []
  const chart = result?.chart_config

  const chartOption = useMemo(() => {
    if (!chart?.data || chart.data.length === 0) return null
    const labels = chart.data.map((d) => String(d[chart.x_field] ?? ''))
    const values = chart.data.map((d) => Number(d[chart.y_field] ?? 0))
    if (chart.type === 'pie') {
      return {
        tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
        legend: { type: 'scroll', bottom: 0 },
        series: [{ type: 'pie', radius: '50%', data: chart.data.map((d) => ({ name: String(d[chart.x_field] ?? ''), value: Number(d[chart.y_field] ?? 0) })) }],
      }
    }
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 64, right: 20, top: 36, bottom: 56 },
      title: { text: chart.title, left: 'center', textStyle: { fontSize: 13 } },
      xAxis: { type: 'category', data: labels, name: chart.x_label, axisLabel: { rotate: Math.min(45, labels.length * 2) } },
      yAxis: { type: 'value', name: chart.y_label },
      series: [
        {
          type: (chart.type === 'line' ? 'line' : 'bar') as 'line' | 'bar',
          data: values,
          itemStyle: { color: '#818cf8' },
          ...(chart.type === 'line' ? { smooth: true, areaStyle: { opacity: 0.12, color: '#818cf8' } } : {}),
        },
      ],
    }
  }, [chart])

  const exportCsv = () => {
    if (rows.length === 0) return
    downloadCsv(`查询结果_${new Date().toISOString().slice(0, 10)}.csv`, columns, rows.map((r) => columns.map((c) => r[c] as string | number | null)))
  }

  return (
    <PageShell
      title="智能查数（Text2SQL）"
      subtitle="自然语言 → 只读 SQL → 表格 / 图表 / CSV"
      actions={<>
<button type="button" className="qt-btn qt-btn-sm" onClick={openHistory}>
          🕘 查询历史
        </button>
</>}
    >
      <div className="qt-panel">
        <div className="qt-panel-body">
          <textarea
            className="qt-input"
            rows={3}
            placeholder="例如：查询市盈率最低的10只银行股（最多 500 字，回车或点击按钮查询）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                run()
              }
            }}
          />
          <div className="qt-flex qt-items-center gap-2 mt-2 flex-wrap">
            <button type="button" className="qt-btn primary" disabled={loading || !query.trim()} onClick={() => run()}>
              {loading ? '查询中…' : '🔍 查询'}
            </button>
            {suggestions.slice(0, 6).map((s) => (
              <button key={s.text} type="button" className="qt-chip" style={{ cursor: 'pointer' }} title={s.description} onClick={() => run(s.text)}>
                {s.text}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && <Loading text="解析意图并执行只读 SQL..." />}

      {result && !loading && (
        <>
          {result.error ? (
            <ErrorState message={result.error} onRetry={() => run(result.query)} />
          ) : (
            <div className="qt-grid qt-gap">
              <div className="qt-col-12 qt-col-lg-4">
                <div className="qt-panel qt-h-full">
                  <div className="qt-panel-head">
                    <h6 className="qt-panel-title">
                      <span className="kicker" />
                      查询解析
                    </h6>
                  </div>
                  <div className="qt-panel-body qt-flex qt-flex-col gap-2">
                    <div>
                      <span className="qt-chip accent">{result.intent?.name ?? '--'}</span>
                      <span className="qt-chip ms-2">置信 {formatNumber((result.intent?.confidence ?? 0) * 100, 0)}%</span>
                    </div>
                    <div>
                      <div className="qt-side-group-label">实体</div>
                      <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{JSON.stringify(result.entities ?? {})}</code>
                    </div>
                    <div>
                      <div className="qt-side-group-label">SQL</div>
                      <pre style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, fontSize: 11.5, whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
                        {result.sql}
                      </pre>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>
                      {result.result_count ?? 0} 行 · 耗时 {formatNumber(result.execution_time, 1)} ms
                    </div>
                    {result.explanation && <div className="qt-alert-note">{result.explanation}</div>}
                  </div>
                </div>
              </div>
              <div className="qt-col-12 qt-col-lg-8">
                <div className="qt-panel qt-h-full">
                  <div className="qt-panel-head">
                    <h6 className="qt-panel-title">
                      <span className="kicker" />
                      查询结果
                      <span className="qt-chip">{rows.length} 行</span>
                    </h6>
                    <div className="qt-flex gap-2 qt-items-center">
                      <div className="qt-seg" role="group">
                        <button type="button" className={`qt-seg-item ${view === 'table' ? 'active' : ''}`} onClick={() => setView('table')}>
                          表格
                        </button>
                        <button type="button" className={`qt-seg-item ${view === 'chart' ? 'active' : ''}`} onClick={() => setView('chart')} disabled={!chartOption}>
                          图表
                        </button>
                      </div>
                      <button type="button" className="qt-btn accent qt-btn-sm" onClick={exportCsv} disabled={rows.length === 0}>
                        导出 CSV ↓
                      </button>
                    </div>
                  </div>
                  <div className="qt-panel-body">
                    {result.formatted_data?.summary && <div className="qt-alert-note mb-2">{result.formatted_data.summary}</div>}
                    {view === 'table' ? (
                      <div className="qt-table-wrap" style={{ maxHeight: 460 }}>
                        <table className="qt-table">
                          <thead>
                            <tr>
                              {columns.map((c) => (
                                <th key={c}>{c}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.slice(0, 200).map((row, i) => (
                              <tr key={i}>
                                {columns.map((c) => (
                                  <td key={c}>{row[c] === null || row[c] === undefined ? '--' : typeof row[c] === 'number' ? formatNumber(row[c] as number, 2) : String(row[c])}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {rows.length === 0 && <EmptyState icon={Inbox} title="查询结果为空" />}
                      </div>
                    ) : chartOption ? (
                      <EChart option={chartOption} height={440} />
                    ) : (
                      <EmptyState icon={PieChart} title="无图表配置" />
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {!result && !loading && <EmptyState icon={MessageSquare} title="输入自然语言问题或点击示例开始查询" />}

      {showHistory && (
        <div className="qt-modal" style={{ background: 'rgba(0,0,0,0.45)' }} onClick={() => setShowHistory(false)}>
          <div className="qt-modal-dialog qt-modal-dialog-wide qt-modal-dialog-scrollable" onClick={(e) => e.stopPropagation()}>
            <div className="qt-modal-content" style={{ background: 'var(--surface)', color: 'var(--text)' }}>
              <div className="qt-modal-header">
                <h5 className="qt-modal-title">查询历史</h5>
                <button type="button" className="qt-btn close" onClick={() => setShowHistory(false)} />
              </div>
              <div className="qt-modal-body">
                <table className="qt-table">
                  <thead>
                    <tr>
                      <th>查询</th>
                      <th>时间</th>
                      <th className="num">耗时(ms)</th>
                      <th className="num">行数</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={i}>
                        <td>{String(h.user_query ?? '')}</td>
                        <td>{String(h.created_at ?? '--')}</td>
                        <td className="num">{formatNumber(Number(h.execution_time ?? 0), 0)}</td>
                        <td className="num">{String(h.result_count ?? '--')}</td>
                        <td>{h.is_successful ? '✅' : '❌'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {history.length === 0 && <EmptyState icon={Clock} title="暂无查询历史" />}
              </div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  )
}
