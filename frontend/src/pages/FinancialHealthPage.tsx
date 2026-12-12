import { Fragment, useEffect, useMemo, useState } from 'react'
import EChart from '../charts/EChart'
import { useTheme } from '../theme/ThemeContext'
import {
  fetchAnomalyForward,
  fetchFinancialAnomalies,
  fetchFinancialHealth,
  PIT_FACTOR_LABELS,
  type AnomalyForwardData,
  type FinancialAnomalyData,
} from '../api/trial'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { formatNumber, pctClass } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { CircleCheck, Heart, PieChart } from 'lucide-react'

/** 总分 badge 六档配色（0 灰 → 5 红） */
const SCORE_COLORS = ['#94a3b8', '#38bdf8', '#34d399', '#fbbf24', '#fb923c', '#ef4444']

export default function FinancialHealthPage() {
  const { palette } = useTheme()
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchFinancialHealth>> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    setError(null)
    fetchFinancialHealth()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : '数据加载失败'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const pieOption = useMemo(() => {
    if (!data) return null
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} 只 ({d}%)' },
      legend: { bottom: 0 },
      series: [
        {
          type: 'pie' as const,
          radius: ['38%', '68%'],
          itemStyle: { borderRadius: 8 },
          label: { formatter: '{b}\n{d}%' },
          data: data.score_distribution.map((d) => ({
            name: d.label,
            value: d.count,
            itemStyle: { color: SCORE_COLORS[d.score] ?? palette.accent },
          })),
        },
      ],
    }
  }, [data, palette])

  const rules = [
    ['毛利率', '> 30%', 'fin_gross_margin'],
    ['净利率', '> 10%', 'fin_net_margin'],
    ['经营现金流', '> 0', 'fin_n_cashflow_act'],
    ['资产负债率', '< 60%', 'fin_debt_ratio'],
    ['ROE', '> 10%', 'fin_n_income_attr_p / fin_total_hldr_eqy'],
  ]

  return (
    <PageShell
      title="财务健康"
      subtitle={
        <>
          五条财务规则 0-5 分 · 交易日 <code>{data?.summary.trade_date ?? '--'}</code>
        </>
      }
    >
      {loading && <Loading text="全市场财务体检中..." />}
      {error && <ErrorState message={error} onRetry={load} />}

      {data && !loading && !error && (
        <>
          <div className="qt-kpistrip wrap">
            <div className="qt-kpi">
              <div className="qt-value">{formatNumber(data.summary.stock_count, 0)}</div>
              <div className="qt-label">覆盖股票</div>
            </div>
            <div className="qt-kpi">
              <div className="qt-value">{formatNumber(data.summary.avg_score, 2)}</div>
              <div className="qt-label">平均得分</div>
              <div className="sub">
                最高 {data.summary.max_score} · 最低 {data.summary.min_score}
              </div>
            </div>
            <div className="qt-kpi">
              <div className="qt-value">{data.summary.full_score_count}</div>
              <div className="qt-label">满分股票</div>
            </div>
            <div className="qt-kpi">
              <div className="qt-value">{data.summary.qualified_count}</div>
              <div className="qt-label">3 分及以上</div>
            </div>
          </div>

          <div className="qt-grid qt-gap">
            <div className="qt-col-12 qt-col-lg-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    评分分布
                  </h6>
                </div>
                <div className="qt-panel-body">{pieOption ? <EChart option={pieOption} height={400} /> : <EmptyState icon={PieChart} title="暂无数据" />}</div>
              </div>
            </div>
            <div className="qt-col-12 qt-col-lg-6">
              <div className="qt-panel qt-h-full">
                <div className="qt-panel-head">
                  <h6 className="qt-panel-title">
                    <span className="kicker" />
                    评分规则
                  </h6>
                </div>
                <div className="qt-panel-body tight qt-table-wrap">
                  <table className="qt-table">
                    <thead>
                      <tr>
                        <th>项目</th>
                        <th>条件</th>
                        <th>字段</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rules.map(([item, cond, field]) => (
                        <tr key={item}>
                          <td style={{ fontWeight: 600 }}>{item}</td>
                          <td style={{ color: palette.up }}>{cond}</td>
                          <td>
                            <code style={{ fontSize: 11.5 }}>{field}</code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          <div className="qt-panel">
            <div className="qt-panel-head">
              <h6 className="qt-panel-title">
                <span className="kicker" />
                全市场财务健康度排名
                <span className="qt-chip">TOP {data.scored_rows.length}</span>
              </h6>
            </div>
            <div className="qt-panel-body tight qt-table-wrap" style={{ maxHeight: 560 }}>
              <table className="qt-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th>代码</th>
                    <th>名称</th>
                    <th>行业</th>
                    <th className="num">总分</th>
                    <th className="num">毛利率</th>
                    <th className="num">净利率</th>
                    <th className="num">经营现金流</th>
                    <th className="num">资产负债率</th>
                    <th className="num">ROE</th>
                  </tr>
                </thead>
                <tbody>
                  {data.scored_rows.map((r, i) => (
                    <tr key={r.ts_code}>
                      <td>{i + 1}</td>
                      <td>
                        <code>{r.ts_code}</code>
                      </td>
                      <td style={{ fontWeight: 600 }}>{r.name}</td>
                      <td>{r.industry}</td>
                      <td className="num">
                        <span
                          className="qt-chip"
                          style={{ background: SCORE_COLORS[r.health_score] ?? '#94a3b8', color: '#fff' }}
                        >
                          {r.health_score}
                        </span>
                      </td>
                      <td className={`num ${r.fin_gross_margin != null && r.fin_gross_margin > 30 ? 'text-up' : ''}`}>
                        {formatNumber(r.fin_gross_margin, 2)}%
                      </td>
                      <td className={`num ${r.fin_net_margin != null && r.fin_net_margin > 10 ? 'text-up' : ''}`}>
                        {formatNumber(r.fin_net_margin, 2)}%
                      </td>
                      <td className={`num ${r.fin_n_cashflow_act != null && r.fin_n_cashflow_act > 0 ? 'text-up' : 'text-down'}`}>
                        {formatNumber(r.fin_n_cashflow_act, 2)}
                      </td>
                      <td className={`num ${r.fin_debt_ratio != null && r.fin_debt_ratio < 0.6 ? 'text-up' : 'text-down'}`}>
                        {formatNumber(r.fin_debt_ratio != null ? r.fin_debt_ratio * 100 : null, 2)}%
                      </td>
                      <td className={`num ${r.roe_ratio != null && r.roe_ratio > 0.1 ? 'text-up' : ''}`}>
                        {formatNumber(r.roe_ratio != null ? r.roe_ratio * 100 : null, 2)}%
                      </td>
                    </tr>
                  ))}
                  {data.scored_rows.length === 0 && (
                    <tr>
                      <td colSpan={10}>
                        <EmptyState icon={Heart} title="暂无评分数据" />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <AnomalyPanel />
        </>
      )}
    </PageShell>
  )
}

// ================= 财务异动扫描 =================

function AnomalyPanel() {
  const [anomalies, setAnomalies] = useState<FinancialAnomalyData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchFinancialAnomalies()
      .then(setAnomalies)
      .catch((e) => setError(e instanceof Error ? e.message : '财务异动加载失败'))
  }, [])

  if (error) return null
  if (!anomalies) return null

  const pitZ = anomalies.pit_z ?? {}
  const pitZActive = Object.keys(pitZ).length > 0
  const pitZof = (code: string) => pitZ[code]

  return (
    <div className="qt-panel mt-3">
      <div className="qt-panel-head qt-flex qt-justify-between qt-items-center flex-wrap gap-2">
        <h6 className="qt-panel-title">
          <span className="kicker" />
          财务异动名单（{anomalies.report_year} 年报）
        </h6>
        <span className="qt-text-faint" style={{ fontSize: 12 }}>
          覆盖 {anomalies.universe} 只 · 命中 {anomalies.total_flagged} 只
          {Object.entries(anomalies.counts).map(([k, v]) => (
            <span key={k} className="ms-2">{anomalies.flag_labels[k] ?? k} {v}</span>
          ))}
        </span>
      </div>
      <div className="qt-panel-body tight qt-table-wrap" style={{ maxHeight: 480 }}>
        <table className="qt-table">
          <thead>
            <tr>
              <th>股票</th>
              <th className="num">命中</th>
              <th>异动项</th>
              <th className="num">营收YoY</th>
              <th className="num">应收YoY</th>
              <th className="num">存货YoY</th>
              <th className="num">毛利率</th>
              <th className="num">现金流/净利</th>
              {pitZActive && <th>PIT 因子 z（{anomalies.pit_z_date}）</th>}
            </tr>
          </thead>
          <tbody>
            {anomalies.rows.map((r) => (
              <tr key={r.ts_code}>
                <td>
                  <code>{r.ts_code}</code>
                  <span className="ms-1" style={{ fontWeight: 600 }}>{r.name ?? ''}</span>
                </td>
                <td className="num">
                  <span className={`qt-chip ${r.n_flags >= 3 ? 'err' : r.n_flags === 2 ? 'warn' : ''}`}>
                    {r.n_flags}
                  </span>
                </td>
                <td style={{ fontSize: 11.5 }}>{r.flags.join('、')}</td>
                <td className={`num ${pctClass(r.revenue_yoy ?? 0)}`}>{r.revenue_yoy != null ? `${r.revenue_yoy}%` : '--'}</td>
                <td className={`num ${pctClass(r.receiv_yoy ?? 0)}`}>{r.receiv_yoy != null ? `${r.receiv_yoy}%` : '--'}</td>
                <td className={`num ${pctClass(r.inventory_yoy ?? 0)}`}>{r.inventory_yoy != null ? `${r.inventory_yoy}%` : '--'}</td>
                <td className="num">{r.gross_margin != null ? `${r.gross_margin}%` : '--'}</td>
                <td className="num">{r.cash_to_profit != null ? formatNumber(r.cash_to_profit, 2) : '--'}</td>
                {pitZActive && (
                  <td style={{ fontSize: 11 }}>
                    {pitZof(r.ts_code)
                      ? Object.entries(pitZof(r.ts_code)!).map(([fid, z]) => (
                          <span key={fid} className="me-2" title={PIT_FACTOR_LABELS[fid] ?? fid}>
                            {PIT_FACTOR_LABELS[fid] ?? fid}
                            <span className={z >= 0 ? 'text-danger' : 'text-success'}>{z >= 0 ? `+${z}` : z}</span>
                          </span>
                        ))
                      : '--'}
                  </td>
                )}
              </tr>
            ))}
            {anomalies.rows.length === 0 && (
              <tr><td colSpan={pitZActive ? 9 : 8}><EmptyState icon={CircleCheck} title="无异动" /></td></tr>
            )}
          </tbody>
        </table>
      </div>
      <AnomalyForwardBlock />
    </div>
  )
}

const FWD_HORIZONS = [5, 10, 20, 60] as const

function AnomalyForwardBlock() {
  const [data, setData] = useState<AnomalyForwardData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = () => {
    setLoading(true)
    fetchAnomalyForward()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : '前向收益计算失败'))
      .finally(() => setLoading(false))
  }

  if (!data && !loading && !error) {
    return (
      <div className="qt-panel-body qt-flex qt-items-center qt-justify-between gap-2" style={{ borderTop: '1px solid rgba(128,128,128,0.15)' }}>
        <span className="qt-text-faint" style={{ fontSize: 12 }}>
          异动名单披露后表现：按实际披露日（f_ann_date）次一交易日开盘入场，统计 5/10/20/60 日持有收益 vs 全市场等权（首次计算约 30s，服务端缓存 1 小时）
        </span>
        <button type="button" className="qt-btn qt-btn-sm" onClick={run}>
          计算披露后收益
        </button>
      </div>
    )
  }

  return (
    <div className="qt-panel-body" style={{ borderTop: '1px solid rgba(128,128,128,0.15)' }}>
      {loading && <Loading text="披露后前向收益计算中（约 30s）..." />}
      {error && (
        <div className="qt-flex qt-items-center gap-2">
          <span className="qt-text-danger" style={{ fontSize: 12 }}>{error}</span>
          <button type="button" className="qt-btn qt-btn-sm" onClick={run}>重试</button>
        </div>
      )}
      {data && (
        <table className="qt-table">
          <thead>
            <tr>
              <th>组别</th>
              <th className="num">股票数</th>
              {FWD_HORIZONS.map((h) => (
                <th key={h} className="num" colSpan={2}>{h}日超额 / t值</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.groups).map(([key, g]) => (
              <tr key={key}>
                <td style={{ fontWeight: 600 }}>{g.label}</td>
                <td className="num">{g.n_stocks}</td>
                {FWD_HORIZONS.map((h) => {
                  const st = g[`h${h}`] as { excess_bp: number | null; excess_t: number | null } | undefined
                  const bp = st?.excess_bp
                  const t = st?.excess_t
                  return (
                    <Fragment key={h}>
                      <td className={`num ${bp == null ? '' : bp > 0 ? 'text-success' : 'text-danger'}`}>
                        {bp == null ? '--' : `${(bp / 100).toFixed(2)}%`}
                      </td>
                      <td className={`num ${t != null && Math.abs(t) >= 2 ? 'fw-bold' : ''}`}>
                        {t == null ? '--' : t.toFixed(2)}
                      </td>
                    </Fragment>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && <div className="qt-text-faint mt-2" style={{ fontSize: 11.5 }}>{data.note}</div>}
    </div>
  )
}
