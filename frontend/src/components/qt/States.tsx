import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RefreshCw, type LucideIcon } from 'lucide-react'

/** 统一状态组件 v2：图标直接传 LucideIcon（不再走 emoji 映射表） */

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={'qt-empty' + (className ? ' ' + className : '')}>
      <Icon size={26} strokeWidth={1.4} aria-hidden />
      <div className="hint">{title}</div>
      {description ? <div className="hint">{description}</div> : null}
      {action ? <div>{action}</div> : null}
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: ReactNode
  onRetry?: () => void
  className?: string
}) {
  return (
    <div className={'qt-error' + (className ? ' ' + className : '')} role="alert">
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle size={13} strokeWidth={1.8} aria-hidden />
        {message}
      </span>
      {onRetry ? (
        <button type="button" className="qt-btn" onClick={onRetry}>
          <RefreshCw size={11} aria-hidden />
          重试
        </button>
      ) : null}
    </div>
  )
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="qt-skeleton-row" style={{ width: `${94 - (index % 4) * 7}%` }} />
      ))}
    </div>
  )
}

export function Loading({ text = '加载中...' }: { text?: ReactNode }) {
  return (
    <div className="qt-empty" role="status">
      <span className="qt-spinner" aria-hidden />
      <span className="qt-sr-only">{text}</span>
      <div className="hint">{text}</div>
    </div>
  )
}

/** 降级提示：数据源不可用 / 走了兜底逻辑时显示 */
export function DegradedBanner({
  reason,
  action,
}: {
  reason: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="qt-chip warn" role="status">
      <AlertTriangle size={11} aria-hidden />
      <span>{reason}</span>
      {action}
    </div>
  )
}
