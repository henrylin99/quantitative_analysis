import { useEffect, useRef, useState } from 'react'
import {
  buildWideTable,
  fetchMinuteMarketSyncStatus,
  runMinuteMarketSync,
  fetchDataJobDefs,
  fetchDataJobRun,
  fetchDataJobRuns,
  fetchFactorValuesAudit,
  fetchInitStatus,
  fetchPipelineStatus,
  fetchStorageOverview,
  fetchWideTableStatus,
  runFactorValuesCleanup,
  runPipeline,
  submitDataJob,
  type DataJobDef,
  type DataJobRun,
  type FactorValuesAudit,
  type FactorValuesCleanupResult,
  type InitStatus,
  type MinuteMarketSyncProgress,
  type PipelineStatus,
  type StorageOverview,
  type WideTableStatus,
} from '../api/dataJobs'
import { extractApiError } from '../api/client'
import { DataInitPanel } from '../components/DataInitPanel'
import { EmptyState, ErrorState } from '../components/StateViews'
import { formatBytes, formatDateTime, toLocalDate } from '../utils/format'

const RUN_BADGE: Record<string, string> = {
  pending: 'text-bg-secondary',
  queued: 'text-bg-info',
  running: 'text-bg-primary',
  success: 'text-bg-success',
  failed: 'text-bg-danger',
  cancelled: 'text-bg-warning',
}

function addDays(base: Date, days: number): string {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  return toLocalDate(d)
}

export default function DataManagementPage() {
  // —— 初始化状态 ——
  const [initStatus, setInitStatus] = useState<InitStatus | null>(null)

  // —— 大宽表 ——
  const [wideTable, setWideTable] = useState<WideTableStatus | null>(null)
  const [wideBusy, setWideBusy] = useState(false)
  const [wideMsg, setWideMsg] = useState<string | null>(null)

  // —— 日频任务 ——
  const [jobDefs, setJobDefs] = useState<DataJobDef[]>([])
  const [runs, setRuns] = useState<DataJobRun[]>([])
  const [jobType, setJobType] = useState('')
  const [jobStart, setJobStart] = useState(addDays(new Date(), -30))
  const [jobEnd, setJobEnd] = useState(toLocalDate(new Date()))
  const [jobBusy, setJobBusy] = useState(false)
  const [jobMsg, setJobMsg] = useState<string | null>(null)
  const [jobError, setJobError] = useState<string | null>(null)
  const [currentRun, setCurrentRun] = useState<DataJobRun | null>(null)
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  // —— 操作日志（多板块共用） ——
  const [logs, setLogs] = useState<string[]>([])

  const appendLog = (line: string) =>
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString('zh-CN')}] ${line}`])

  const refreshAll = () => {
    fetchInitStatus().then((r) => setInitStatus(r.status)).catch(() => setInitStatus(null))
    fetchWideTableStatus().then((r) => setWideTable(r.status)).catch(() => setWideTable(null))
    fetchDataJobDefs().then((r) => {
      setJobDefs(r.jobs)
      setJobType((prev) => prev || (r.jobs[0]?.job_type ?? ''))
    }).catch(() => setJobDefs([]))
    fetchDataJobRuns(20).then((r) => setRuns(r.runs)).catch(() => setRuns([]))
  }

  useEffect(refreshAll, [])

  useEffect(() => () => {
    if (pollTimer.current) clearInterval(pollTimer.current)
  }, [])

  const currentDef = jobDefs.find((j) => j.job_type === jobType)

  const startPolling = (runId: number) => {
    if (pollTimer.current) clearInterval(pollTimer.current)
    pollTimer.current = setInterval(async () => {
      try {
        const r = await fetchDataJobRun(runId)
        setCurrentRun(r.run)
        if (['success', 'failed', 'cancelled'].includes(r.run.status)) {
          if (pollTimer.current) clearInterval(pollTimer.current)
          appendLog(`任务 #${runId} 结束：${r.run.status}`)
          fetchDataJobRuns(20).then((x) => setRuns(x.runs)).catch(() => undefined)
          fetchWideTableStatus().then((x) => setWideTable(x.status)).catch(() => undefined)
        }
      } catch {
        if (pollTimer.current) clearInterval(pollTimer.current)
      }
    }, 3000)
  }

  const submitJob = async (type = jobType) => {
    setJobBusy(true)
    setJobError(null)
    setJobMsg(null)
    try {
      const r = await submitDataJob(type, { start_date: jobStart, end_date: jobEnd })
      setJobMsg(`任务已提交：run #${r.run_id}（${r.status}）`)
      appendLog(`提交任务 ${type} → run #${r.run_id}`)
      setCurrentRun(null)
      startPolling(r.run_id)
      fetchDataJobRuns(20).then((x) => setRuns(x.runs)).catch(() => undefined)
    } catch (e) {
      setJobError(e instanceof Error ? e.message : '提交失败')
    } finally {
      setJobBusy(false)
    }
  }

  const handleWideBuild = async () => {
    setWideBusy(true)
    setWideMsg(null)
    try {
      const r = await buildWideTable()
      setWideMsg(`大宽表构建任务已提交：run #${r.run_id}`)
      appendLog(`提交大宽表构建 → run #${r.run_id}`)
      startPolling(r.run_id)
      setTimeout(() => fetchWideTableStatus().then((x) => setWideTable(x.status)).catch(() => undefined), 5000)
    } catch (e) {
      setWideMsg(e instanceof Error ? e.message : '提交失败')
    } finally {
      setWideBusy(false)
    }
  }

  const initOk = initStatus?.database.ok

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>数据管理</h2>
          <p className="desc">日频任务调度 · 大宽表构建 · 盘后链路</p>
        </div>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={refreshAll}>
          ⟳ 刷新
        </button>
      </div>

      {/* 初始化状态 */}
      <div className="panel">
        <div className="panel-head">
          <h6 className="panel-title">
            <span className="kicker" />
            初始化状态
            <span className={`badge ${initOk ? 'text-bg-success' : 'text-bg-warning'}`}>
              {initStatus ? (initOk ? '基础状态正常' : '需要初始化') : '检查中…'}
            </span>
          </h6>
          <span className="chip">执行模式 · {initStatus?.data_jobs.execution_mode ?? '--'}</span>
        </div>
        <div className="panel-body d-flex gap-2 flex-wrap">
          <span className="chip">Parquet 连接 · {initOk ? '正常' : '异常'}</span>
          <span className="chip">缺失资产 · {initStatus?.database.missing_parquet_assets.length ?? '--'}</span>
          <span className="chip">空资产 · {initStatus?.database.empty_parquet_assets.length ?? '--'}</span>
          {(initStatus?.database.next_actions ?? []).slice(0, 3).map((a) => (
            <span className="chip" key={a}>
              下一步 · {a}
            </span>
          ))}
        </div>
      </div>

      {/* 大宽表 */}
      <div className="panel">
        <div className="panel-head">
          <h6 className="panel-title">
            <span className="kicker" />
            大宽表（stock_business）
            <span
              className={`badge ${
                !wideTable ? 'text-bg-secondary' : wideTable.exists ? (wideTable.should_update ? 'text-bg-warning' : 'text-bg-success') : 'text-bg-danger'
              }`}
            >
              {!wideTable ? '检查中…' : wideTable.exists ? (wideTable.should_update ? '需更新' : '正常') : '缺失'}
            </span>
          </h6>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => fetchWideTableStatus().then((r) => setWideTable(r.status))}>
              刷新状态
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={wideBusy || (wideTable ? !wideTable.past_cutoff : true)}
              title={wideTable && !wideTable.past_cutoff ? '当前时间未过 18:00，数据源可能尚未下载完毕' : '合并日线基本指标、技术因子、资金流向与股票资料（仅保留最新交易日）'}
              onClick={handleWideBuild}
            >
              {wideBusy ? '提交中…' : '构建 / 更新大宽表'}
            </button>
          </div>
        </div>
        <div className="panel-body d-flex gap-2 flex-wrap align-items-center">
          <span className="chip">宽表日期 · {wideTable?.wide_table_date ?? '--'}</span>
          {wideTable &&
            Object.entries(wideTable.source_dates).map(([k, v]) => (
              <span className="chip" key={k}>
                {k} · {v ?? '--'}
              </span>
            ))}
          {wideTable && <span className="chip">原因 · {wideTable.reason}</span>}
          {wideMsg && <span className="alert-note py-1">{wideMsg}</span>}
        </div>
      </div>

      {/* 盘后数据链路 */}
      <PipelinePanel />

      {/* 存储治理 */}
      <GovernancePanel />

      {/* 全市场分钟线同步 */}
      <MarketSyncPanel />

      {/* 一键数据初始化（新项目从零建库，分阶段编排） */}
      <DataInitPanel />

      {/* 当前任务说明 */}
      <div className="panel">
        <div className="panel-head">
          <h6 className="panel-title">
            <span className="kicker" />
            当前任务说明
          </h6>
        </div>
        <div className="panel-body d-flex gap-2 flex-wrap align-items-center">
          <span className="chip">{currentDef?.display_name ?? (jobType || '--')}</span>
          <span className="chip">分组 · {currentDef?.group ?? '--'}</span>
          <span className="chip">数据来源 · {currentDef ? `${currentDef.source_name} / ${currentDef.source_mode}` : '--'}</span>
          {currentDef && <span className="alert-note py-1">{currentDef.description}</span>}
        </div>
      </div>

      {/* 日频数据中心 */}
      <div className="panel">
        <div className="panel-head">
          <h6 className="panel-title">
            <span className="kicker" />
            日频数据中心
          </h6>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={() => fetchDataJobRuns(20).then((r) => setRuns(r.runs)).catch(() => undefined)}
          >
            ⟳ 刷新任务
          </button>
        </div>
        <div className="panel-body">
          <div className="row g-3 align-items-end">
            <div className="col-lg-4 col-md-6">
              <label className="form-label">任务类型</label>
              <select className="form-select" value={jobType} onChange={(e) => setJobType(e.target.value)}>
                {jobDefs.length === 0 && <option value="">加载中…</option>}
                {jobDefs.map((j) => (
                  <option key={j.job_type} value={j.job_type}>
                    {j.recommended_order ? `${j.recommended_order} - ` : ''}
                    {j.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-lg-2 col-md-3 col-6">
              <label className="form-label">开始日期</label>
              <input type="date" className="form-control" value={jobStart} onChange={(e) => setJobStart(e.target.value)} />
            </div>
            <div className="col-lg-2 col-md-3 col-6">
              <label className="form-label">结束日期</label>
              <input type="date" className="form-control" value={jobEnd} onChange={(e) => setJobEnd(e.target.value)} />
            </div>
            <div className="col-lg-2 col-md-4">
              <button type="button" className="btn btn-primary w-100" disabled={jobBusy || !jobType} onClick={() => submitJob()}>
                {jobBusy ? '提交中…' : '启动任务'}
              </button>
            </div>
          </div>
          {jobMsg && <div className="alert-note mt-2">{jobMsg}</div>}
          {jobError && (
            <div className="mt-2">
              <ErrorState message={jobError} />
            </div>
          )}

          {/* 任务进度面板 */}
          {currentRun && (
            <div className="mt-3 p-3 rounded" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="d-flex align-items-center gap-2 flex-wrap mb-2">
                <span className={`badge ${RUN_BADGE[currentRun.status] ?? 'text-bg-secondary'}`}>{currentRun.status}</span>
                <span className="chip">run #{currentRun.id}</span>
                <span className="chip">{currentRun.job_type}</span>
                <span className="chip">{currentRun.progress.toFixed(1)}%</span>
                {currentRun.progress_message && <span className="chip">{currentRun.progress_message}</span>}
                {currentRun.error_message && <span className="delta down">{currentRun.error_message}</span>}
              </div>
              <div className="progress mb-2" style={{ height: 8 }}>
                <div
                  className="progress-bar"
                  style={{ width: `${Math.min(100, Math.max(0, currentRun.progress))}%` }}
                  role="progressbar"
                />
              </div>
              {(currentRun.result_json?.stdout || currentRun.result_json?.stderr) && (
                <pre
                  style={{
                    maxHeight: 180,
                    overflow: 'auto',
                    fontSize: 11.5,
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 10,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {currentRun.result_json?.stdout}
                  {currentRun.result_json?.stderr}
                </pre>
              )}
            </div>
          )}

          {/* 最近任务 */}
          <div className="table-container mt-3" style={{ maxHeight: 320 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Run ID</th>
                  <th>任务</th>
                  <th>状态</th>
                  <th className="num">进度%</th>
                  <th>进度消息</th>
                  <th>开始时间</th>
                  <th>结束时间</th>
                  <th className="num">操作</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setCurrentRun(r)
                      startPolling(r.id)
                    }}
                  >
                    <td>#{r.id}</td>
                    <td>{jobDefs.find((j) => j.job_type === r.job_type)?.display_name ?? r.job_type}</td>
                    <td>
                      <span className={`badge ${RUN_BADGE[r.status] ?? 'text-bg-secondary'}`}>{r.status}</span>
                    </td>
                    <td className="num">{r.progress.toFixed(0)}</td>
                    <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.progress_message ?? '--'}
                    </td>
                    <td>{formatDateTime(r.started_at)}</td>
                    <td>{formatDateTime(r.finished_at)}</td>
                    <td className="num">
                      {r.status === 'failed' && (
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            setJobType(r.job_type)
                            submitJob(r.job_type)
                          }}
                        >
                          重试
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {runs.length === 0 && (
                  <tr>
                    <td colSpan={8}>
                      <EmptyState icon="🗃️" text="暂无任务记录" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 操作日志（多板块共用） */}
      <div className="panel">
        <div className="panel-head">
          <h6 className="panel-title">
            <span className="kicker" />
            操作日志
          </h6>
          {logs.length > 0 && (
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setLogs([])}>
              清空日志
            </button>
          )}
        </div>
        <div className="panel-body">
          {logs.length > 0 ? (
            <pre
              style={{
                maxHeight: 200,
                overflow: 'auto',
                fontSize: 11.5,
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 10,
                whiteSpace: 'pre-wrap',
              }}
            >
              {logs.join('\n')}
            </pre>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>暂无操作记录</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ================= 盘后数据链路 =================

const PIPELINE_STEP_LABELS: Record<string, string> = {
  stock_basic: '股票基础资料',
  stock_company: '公司信息',
  trade_calendar: '交易日历',
  daily_history_by_date: '日线行情',
  daily_basic: '日线指标',
  index_daily: '指数日线',
  moneyflow: '资金流',
  stk_factor: '技术因子（已停更）',
  cyq_perf: '筹码分布（已停更）',
  adj_factor: '复权因子',
  wide_table_builder: '大宽表',
  stock_partition_rebuild: '股票分区',
  financial_fuyao: '财务三表（扶摇）',
  factor_compute: '因子计算',
  fundamental_pit_compute: '基本面 PIT 因子',
}

// ================= 存储治理 =================

// ================= 全市场分钟线同步 =================

function MarketSyncPanel() {
  const [progress, setProgress] = useState<MinuteMarketSyncProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = async () => {
    try {
      const r = await fetchMinuteMarketSyncStatus()
      setProgress(r.data)
    } catch (e) {
      setMsg(`状态查询失败：${extractApiError(e)}`)
    }
  }

  useEffect(() => {
    load()
    const timer = setInterval(load, 15000)
    return () => clearInterval(timer)
  }, [])

  const run = async (mode: 'incremental' | 'backfill') => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await runMinuteMarketSync(mode)
      setMsg(r.message)
      await load()
    } catch (e) {
      setMsg(`启动失败：${extractApiError(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0
  const modeLabel = progress?.mode === 'backfill' ? '回填' : '增量'

  return (
    <div className="panel">
      <div className="panel-head">
        <h6 className="panel-title">
          <span className="kicker" />
          全市场分钟线同步
          <span className={`badge ${progress?.running ? 'text-bg-primary' : progress?.cooldown ? 'text-bg-warning' : 'text-bg-secondary'}`}>
            {progress?.running ? '同步中' : progress?.cooldown ? '冷却待续传' : '空闲'}
          </span>
        </h6>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={load}>
            刷新
          </button>
          <button type="button" className="btn btn-outline-primary btn-sm" disabled={busy || !!progress?.running} onClick={() => run('incremental')}>
            {busy ? '…' : '启动增量'}
          </button>
          <button
            type="button"
            className="btn btn-outline-warning btn-sm"
            disabled={busy || !!progress?.running}
            title="回填约 6 个月（每只 ~8 页），全市场需数小时，支持断点续传"
            onClick={() => run('backfill')}
          >
            启动 6 个月回填
          </button>
        </div>
      </div>
      <div className="panel-body">
        <div className="d-flex gap-2 flex-wrap">
          <span className="chip">数据源 · pytdx（主机自动探测）</span>
          <span className="chip">
            进度 · {progress?.done ?? '--'} / {progress?.total ?? '--'} 只
          </span>
          <span className="chip">失败 · {progress?.failed ?? '--'}</span>
          <span className="chip">模式 · {progress?.mode ? modeLabel : '--'}</span>
          {progress?.updated_at && <span className="chip">心跳 · {formatDateTime(progress.updated_at)}</span>}
        </div>
        {progress && progress.total > 0 && (
          <div className="progress mt-2" style={{ height: 8 }}>
            <div
              className={`progress-bar ${progress.running ? 'progress-bar-striped progress-bar-animated' : ''} ${progress.cooldown ? 'bg-warning' : 'bg-primary'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
        {progress?.last_message && <div className="mt-2 text-body-secondary small">{progress.last_message}</div>}
        {msg && <div className="mt-2 small">{msg}</div>}
        <div className="mt-2 text-body-secondary small">
          每交易日 18:30 盘后链路末尾自动增量同步；手动触发走上方按钮。全市场约 5500 只，增量约 30-60 分钟，回填数小时；中断后重新启动会自动断点续传。
        </div>
      </div>
    </div>
  )
}

function GovernancePanel() {
  const [overview, setOverview] = useState<StorageOverview | null>(null)
  const [audit, setAudit] = useState<FactorValuesAudit | null>(null)
  const [retentionDays, setRetentionDays] = useState(800)
  const [dryRun, setDryRun] = useState<FactorValuesCleanupResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = () => {
    fetchStorageOverview()
      .then((r) => setOverview(r.data))
      .catch(() => setOverview(null))
    fetchFactorValuesAudit()
      .then((r) => setAudit(r.data))
      .catch(() => setAudit(null))
  }

  useEffect(load, [])

  const cleanup = async (confirm: boolean) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await runFactorValuesCleanup(retentionDays, confirm)
      const d = r.data
      setDryRun(confirm ? null : d)
      setMsg(
        confirm
          ? `已删除 ${d.deleted_count ?? 0} 个分区，回收 ${formatBytes(d.reclaim_bytes)}`
          : `预览：${d.cutoff} 前共 ${d.candidate_count} 个分区，可回收 ${formatBytes(d.reclaim_bytes)}（未删除，需点"确认清理"）`,
      )
      if (confirm) load()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '清理失败')
    } finally {
      setBusy(false)
    }
  }

  const fv = overview?.factor_values

  return (
    <div className="panel">
      <div className="panel-head">
        <h6 className="panel-title">
          <span className="kicker" />
          存储治理
          <span className="chip">{formatBytes(overview?.total_bytes)}</span>
        </h6>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={load}>
          ⟳ 刷新
        </button>
      </div>
      <div className="panel-body d-flex flex-column gap-2">
        {/* 体积排行 top5 */}
        <div className="d-flex gap-2 flex-wrap">
          {(overview?.dirs ?? []).slice(0, 5).map((d) => (
            <span className="chip" key={d.name}>
              {d.name} · {formatBytes(d.size_bytes)}
            </span>
          ))}
          {!overview && <span className="text-faint" style={{ fontSize: 12 }}>加载中…</span>}
        </div>

        {/* factor_values 分区统计 */}
        <div className="d-flex gap-2 flex-wrap" style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          <span>
            factor_values：{fv?.partitions ?? 0} 个日分区（{fv?.oldest ?? '--'} → {fv?.latest ?? '--'}），
            合计 {formatBytes(fv?.size_bytes)}，月增约 {formatBytes(fv?.growth_per_month_bytes)}
          </span>
        </div>

        {/* 退化因子 */}
        {audit && audit.degenerate.length > 0 && (
          <div className="alert-note py-1" style={{ fontSize: 12 }}>
            覆盖不足因子（最新分区 &lt; 2000 股）：
            {audit.degenerate.map((d) => ` ${d.factor_id}(${d.rows})`).join('、')}
          </div>
        )}

        {/* 保留窗口清理 */}
        <div className="d-flex gap-2 align-items-center flex-wrap">
          <label style={{ fontSize: 13 }}>
            保留窗口（天）：
            <input
              type="number"
              className="form-control form-control-sm d-inline-block"
              style={{ width: 90, margin: '0 8px' }}
              min={90}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value) || 800)}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={busy}
            onClick={() => cleanup(false)}
          >
            预览可清理分区
          </button>
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            disabled={busy || !dryRun || dryRun.candidate_count === 0}
            onClick={() => cleanup(true)}
          >
            确认清理
          </button>
          {dryRun && (
            <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
              待删 {dryRun.candidate_count} 个分区（{dryRun.cutoff} 前），保留 {dryRun.remaining_partitions} 个
            </span>
          )}
        </div>
        {msg && <div className="alert-note py-1">{msg}</div>}
      </div>
    </div>
  )
}

function PipelinePanel() {
  const [status, setStatus] = useState<PipelineStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = () => {
    fetchPipelineStatus()
      .then((r) => setStatus(r))
      .catch(() => setStatus(null))
  }

  useEffect(() => {
    load()
  }, [])

  // 链路运行中每 10s 轮询，直到结束
  useEffect(() => {
    if (!status?.running) return
    const t = setInterval(load, 10_000)
    return () => clearInterval(t)
  }, [status?.running])

  const start = async () => {
    setStarting(true)
    setMsg(null)
    try {
      const r = await runPipeline()
      setMsg(r.message ?? '链路已启动')
      setTimeout(load, 1500)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '链路启动失败')
    } finally {
      setStarting(false)
    }
  }

  const fr = status?.freshness
  const lastRun = status?.recent_runs?.[status.recent_runs.length - 1]

  return (
    <div className="panel">
      <div className="panel-head">
        <h6 className="panel-title">
          <span className="kicker" />
          盘后数据链路（自动编排 + 完整性巡检）
          <span className={`badge ${status?.running ? 'text-bg-primary' : status?.enabled ? 'text-bg-success' : 'text-bg-secondary'}`}>
            {status?.running ? '运行中' : status?.enabled ? '每日自动' : '已关闭'}
          </span>
        </h6>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={load}>
            刷新
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={starting || status?.running} onClick={start}>
            {status?.running ? '链路运行中…' : starting ? '启动中…' : '立即跑全链路'}
          </button>
        </div>
      </div>
      <div className="panel-body tight">
        {msg && <div className="alert-note py-1 mb-2">{msg}</div>}
        <div className="hint mb-2" style={{ fontSize: 12, color: 'var(--text-faint)' }}>
          每个交易日收盘后（默认 18:30，DAILY_ALERT_TIME 可调）数据链路自动先于预警扫描执行：交易日历 → 日线 → 指标 →
          复权因子 → 指数 → 资金流 → 大宽表 → 股票分区 → 财务三表 → 因子计算 → 基本面 PIT 因子，链路末尾自动全市场分钟线同步
          （非交易日自动跳过；DATA_PIPELINE_ENABLED=0 可关闭；技术因子/筹码已停更，存量数据仅供读取）。
        </div>
        <div className="row g-3">
          <div className="col-lg-7">
            <table className="data-table">
              <thead>
                <tr>
                  <th>数据表</th>
                  <th>最新分区</th>
                  <th>应至</th>
                  <th className="num">滞后（交易日）</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {(fr?.tables ?? []).map((r) => (
                  <tr key={r.table}>
                    <td>{PIPELINE_STEP_LABELS[r.table] ?? r.table}</td>
                    <td>{r.latest_date ?? '--'}</td>
                    <td>{r.expected_date ?? '--'}</td>
                    <td className="num">{r.lag_trading_days ?? '--'}</td>
                    <td>
                      <span className={`badge ${r.ok ? 'text-bg-success' : 'text-bg-danger'}`}>
                        {r.ok ? '新鲜' : '滞后'}
                      </span>
                    </td>
                  </tr>
                ))}
                {!fr && (
                  <tr>
                    <td colSpan={5} className="text-faint">
                      新鲜度加载中…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="col-lg-5">
            {lastRun ? (
              <>
                <div className="d-flex gap-2 flex-wrap align-items-center mb-1" style={{ fontSize: 12 }}>
                  <span className="text-faint">最近一次链路</span>
                  <span className={`badge ${lastRun.ok ? 'text-bg-success' : 'text-bg-danger'}`}>
                    {lastRun.ok ? '完成' : '中断'}
                  </span>
                  <span className="text-faint">
                    {lastRun.started_at} ~ {lastRun.finished_at ?? '进行中'}
                  </span>
                </div>
                <ol className="ps-3" style={{ fontSize: 12, margin: 0 }}>
                  {lastRun.steps.map((s, i) => (
                    <li key={i}>
                      {PIPELINE_STEP_LABELS[s.job_type] ?? s.job_type}
                      {s.status ? ` · ${s.status}` : ''}
                      {s.started_at ? ` (${s.started_at}` : ''}
                      {s.finished_at ? ` → ${s.finished_at})` : ')'}
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <div className="text-faint" style={{ fontSize: 12 }}>
                暂无链路运行记录（每日 18:30 自动生成，或点"立即跑全链路"）
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
