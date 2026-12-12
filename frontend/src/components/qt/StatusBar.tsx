import { useMemo } from 'react'
import type { SourceStatus } from '../../api/market'
import type { DataJobRun } from '../../api/dataJobs'
import { readOnboardingState } from '../../lib/onboarding'

const ONBOARDING_TASKS = 7

const JOB_STATUS_LABEL: Record<string, string> = {
  pending: '待执行',
  queued: '排队中',
  running: '执行中',
  success: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

/** 底部状态栏：数据源探测 + 请求延迟 + 数据任务 + 引导进度 + 快捷键提示 */
export function StatusBar({
  sourceStatus,
  routePath,
  latency,
  jobRun,
}: {
  sourceStatus: SourceStatus | null
  routePath: string
  latency: number | null
  jobRun: DataJobRun | null
}) {
  const visited = useMemo(() => Object.keys(readOnboardingState().visits).length, [routePath])
  const progress = Math.min(visited, ONBOARDING_TASKS)

  return (
    <footer className="qt-statusbar">
      <span>
        数据源 <b>{sourceStatus ? '已探测' : '未连接'}</b>
      </span>
      {sourceStatus ? (
        <span className="mono">
          探测于 {new Date(sourceStatus.checked_at).toLocaleTimeString('zh-CN', { hour12: false })}
        </span>
      ) : null}
      {jobRun ? (
        <span className="hide-sm">
          任务 <b>{jobRun.job_type}</b> · {JOB_STATUS_LABEL[jobRun.status] ?? jobRun.status}
          {jobRun.status === 'running' ? ' ' + Math.round(jobRun.progress * 100) + '%' : ''}
        </span>
      ) : null}
      <span className="hide-sm">
        引导 <b>{progress}</b>/{ONBOARDING_TASKS}
      </span>
      {latency != null ? <span className="mono">探测 {latency}ms</span> : null}
      <span className="qt-spacer" />
      <span className="hide-sm">⌘K 搜索 · ⌘B 侧栏 · ↑↓ 移动 · Enter 打开</span>
      <span className="mono">{' ' + routePath}</span>
    </footer>
  )
}
