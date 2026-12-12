import { useEffect, useMemo, useState } from 'react'
import {
  calculateFactors,
  createCustomFactor,
  fetchFactorCapabilities,
  fetchFactors,
  type FactorCapabilities,
  type FactorDef,
} from '../api/mlFactor'
import { EmptyState, ErrorState, Loading } from '../components/qt/States'
import { toLocalDate } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { Dna } from 'lucide-react'

const TYPE_BADGE: Record<string, string> = {
  alpha: '',
  technical: 'accent',
  fundamental: 'ok',
  money_flow: 'warn',
  chip: 'accent',
  volatility: 'err',
  volume: '',
  other: '',
}

export default function MlFactorIndexPage() {
  const [factors, setFactors] = useState<FactorDef[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [fType, setFType] = useState('')
  const [fSource, setFSource] = useState('')
  const [fStatus, setFStatus] = useState('')
  const [search, setSearch] = useState('')

  const [showCreate, setShowCreate] = useState(false)
  const [capabilities, setCapabilities] = useState<FactorCapabilities | null>(null)
  const [form, setForm] = useState({ factor_id: '', factor_name: '', factor_type: 'technical', factor_formula: '', description: '' })
  const [createMsg, setCreateMsg] = useState<string | null>(null)
  const [calcBusy, setCalcBusy] = useState(false)

  const load = () => {
    setLoading(true)
    setError(null)
    fetchFactors()
      .then((r) => setFactors(r.factors ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : '因子列表加载失败'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const openCreate = () => {
    setShowCreate(true)
    setCreateMsg(null)
    if (!capabilities) {
      fetchFactorCapabilities()
        .then((r) => setCapabilities(r.capabilities))
        .catch(() => setCapabilities(null))
    }
  }

  const handleCreate = async () => {
    setCreateMsg(null)
    try {
      const r = await createCustomFactor(form)
      setCreateMsg(r.success ? `创建成功：${r.message ?? form.factor_id}` : (r.error ?? '创建失败'))
      if (r.success) load()
    } catch (e) {
      setCreateMsg(e instanceof Error ? e.message : '创建失败')
    }
  }

  const handleCalculate = async () => {
    if (!window.confirm('将计算全部因子 × 全部股票（当日），耗时可能较长，继续？')) return
    setCalcBusy(true)
    try {
      const r = await calculateFactors(toLocalDate(new Date()))
      window.alert(`计算完成（${r.trade_date}）\n${JSON.stringify(r.results).slice(0, 800)}`)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '计算失败')
    } finally {
      setCalcBusy(false)
    }
  }

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return factors.filter((f) => {
      if (fType && f.factor_type !== fType) return false
      if (fSource === 'builtin' && !f.is_builtin) return false
      if (fSource === 'custom' && f.is_builtin) return false
      if (fStatus === 'active' && !f.is_active) return false
      if (fStatus === 'inactive' && f.is_active) return false
      if (kw && !(f.factor_id.toLowerCase().includes(kw) || (f.factor_name ?? '').toLowerCase().includes(kw))) return false
      return true
    })
  }, [factors, fType, fSource, fStatus, search])

  const builtinCount = factors.filter((f) => f.is_builtin).length
  const activeCount = factors.filter((f) => f.is_active).length

  return (
    <PageShell
      title="因子管理"
      subtitle="内置与自定义因子清单、表达式白名单与一键计算"
      actions={<>
<div className="qt-flex gap-2">
          <button type="button" className="qt-btn accent qt-btn-sm" disabled={calcBusy} onClick={handleCalculate}>
            {calcBusy ? '计算中…' : '⚡ 计算因子'}
          </button>
          <button type="button" className="qt-btn primary qt-btn-sm" onClick={openCreate}>
            + 创建自定义因子
          </button>
        </div>
</>}
    >
      <div className="qt-kpistrip wrap">
        <div className="qt-kpi">
          <div className="qt-value">{factors.length}</div>
          <div className="qt-label">总因子数</div>
        </div>
        <div className="qt-kpi">
          <div className="qt-value">{builtinCount}</div>
          <div className="qt-label">内置因子</div>
        </div>
        <div className="qt-kpi">
          <div className="qt-value">{factors.length - builtinCount}</div>
          <div className="qt-label">自定义因子</div>
        </div>
        <div className="qt-kpi">
          <div className="qt-value">{activeCount}</div>
          <div className="qt-label">活跃因子</div>
        </div>
      </div>

      <div className="qt-panel">
        <div className="qt-panel-head">
          <h6 className="qt-panel-title">
            <span className="kicker" />
            因子列表
            <span className="qt-chip">{filtered.length} / {factors.length}</span>
          </h6>
        </div>
        <div className="qt-panel-body">
          <div className="qt-grid qt-gap-sm mb-3">
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <select className="qt-select" value={fType} onChange={(e) => setFType(e.target.value)}>
                <option value="">全部类型</option>
                {['alpha', 'technical', 'fundamental', 'money_flow', 'chip', 'volatility', 'volume', 'other'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <select className="qt-select" value={fSource} onChange={(e) => setFSource(e.target.value)}>
                <option value="">全部来源</option>
                <option value="builtin">内置</option>
                <option value="custom">自定义</option>
              </select>
            </div>
            <div className="qt-col-lg-2 qt-col-md-3 qt-col-6">
              <select className="qt-select" value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
                <option value="">全部状态</option>
                <option value="active">活跃</option>
                <option value="inactive">停用</option>
              </select>
            </div>
            <div className="qt-col-lg-3 qt-col-md-4 qt-col-6">
              <input type="text" className="qt-input" placeholder="搜索因子 ID / 名称" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>

          {loading && <Loading text="加载因子..." />}
          {error && <ErrorState message={error} onRetry={load} />}
          {!loading && !error && (
            <div className="qt-table-wrap" style={{ maxHeight: 560 }}>
              <table className="qt-table">
                <thead>
                  <tr>
                    <th>因子 ID</th>
                    <th>名称</th>
                    <th>类型</th>
                    <th>来源</th>
                    <th>状态</th>
                    <th>描述</th>
                    <th>公式</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((f) => (
                    <tr key={f.factor_id}>
                      <td>
                        <code>{f.factor_id}</code>
                      </td>
                      <td style={{ fontWeight: 600 }}>{f.factor_name}</td>
                      <td>
                        <span className={`qt-chip ${TYPE_BADGE[f.factor_type] ?? ''}`}>{f.factor_type}</span>
                      </td>
                      <td>{f.is_builtin ? '内置' : '自定义'}</td>
                      <td>{f.is_active ? '✓ 活跃' : '停用'}</td>
                      <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.description ?? '--'}</td>
                      <td>
                        <code style={{ fontSize: 11.5 }}>{f.formula ?? '--'}</code>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState icon={Dna} title="没有匹配的因子" />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 创建自定义因子 */}
      {showCreate && (
        <div className="qt-modal" style={{ background: 'rgba(0,0,0,0.45)' }} onClick={() => setShowCreate(false)}>
          <div className="qt-modal-dialog qt-modal-dialog-wide qt-modal-dialog-scrollable" onClick={(e) => e.stopPropagation()}>
            <div className="qt-modal-content" style={{ background: 'var(--surface)', color: 'var(--text)' }}>
              <div className="qt-modal-header">
                <h5 className="qt-modal-title">创建自定义因子</h5>
                <button type="button" className="qt-btn close" onClick={() => setShowCreate(false)} />
              </div>
              <div className="qt-modal-body">
                <div className="qt-grid qt-gap">
                  <div className="qt-col-12 qt-col-md-6">
                    <label className="qt-label">因子 ID（仅字母数字下划线）</label>
                    <input type="text" className="qt-input" value={form.factor_id} onChange={(e) => setForm({ ...form, factor_id: e.target.value })} />
                  </div>
                  <div className="qt-col-12 qt-col-md-6">
                    <label className="qt-label">因子名称</label>
                    <input type="text" className="qt-input" value={form.factor_name} onChange={(e) => setForm({ ...form, factor_name: e.target.value })} />
                  </div>
                  <div className="qt-col-12 qt-col-md-6">
                    <label className="qt-label">因子类型</label>
                    <select className="qt-select" value={form.factor_type} onChange={(e) => setForm({ ...form, factor_type: e.target.value })}>
                      {['technical', 'fundamental', 'money_flow', 'chip', 'other'].map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="qt-col-12 qt-col-md-6">
                    <label className="qt-label">描述</label>
                    <input type="text" className="qt-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <div className="qt-col-12">
                    <label className="qt-label">公式（示例：(close - ma20) / ma20）</label>
                    <textarea
                      className="qt-input"
                      rows={2}
                      value={form.factor_formula}
                      onChange={(e) => setForm({ ...form, factor_formula: e.target.value })}
                    />
                  </div>
                </div>
                {capabilities && (
                  <div className="mt-3 p-3 rounded" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', fontSize: 12.5 }}>
                    <div className="qt-side-group-label">表达式白名单</div>
                    <div className="mb-1">
                      <b>可用列：</b>
                      <span style={{ color: 'var(--text-dim)' }}>{capabilities.allowed_columns.join('、')}</span>
                    </div>
                    <div className="mb-1">
                      <b>序列方法：</b>
                      <span style={{ color: 'var(--text-dim)' }}>{capabilities.allowed_series_methods.join('、')}</span>
                    </div>
                    <div className="mb-1">
                      <b>窗口方法：</b>
                      <span style={{ color: 'var(--text-dim)' }}>{capabilities.allowed_window_methods.join('、')}</span>
                    </div>
                    <div>
                      <b>函数：</b>
                      <span style={{ color: 'var(--text-dim)' }}>{capabilities.allowed_functions.join('、')}</span>
                    </div>
                  </div>
                )}
                {createMsg && <div className="qt-alert-note mt-3">{createMsg}</div>}
              </div>
              <div className="qt-modal-footer">
                <button type="button" className="qt-btn" onClick={() => setShowCreate(false)}>
                  关闭
                </button>
                <button type="button" className="qt-btn primary" onClick={handleCreate}>
                  创建
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  )
}
