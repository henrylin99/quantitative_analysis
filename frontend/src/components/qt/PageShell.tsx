import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { KpiStrip, type KpiItem } from './KpiStrip'
import { PageBar } from './PageBar'
import { PageStatus } from './PageStatus'
import { Toolbar } from './Toolbar'

export interface PageShellProps {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  kpis?: KpiItem[]
  status?: ReactNode
  statusRight?: ReactNode
  children?: ReactNode
  className?: string
}

/** 页面骨架 v2：页头 → 工具条 → KPI 条 → 内容 → 状态条 */
export function PageShell({
  title,
  subtitle,
  actions,
  toolbar,
  kpis,
  status,
  statusRight,
  children,
  className,
}: PageShellProps) {
  return (
    <div className={cn('qt-page', className)}>
      <PageBar title={title} subtitle={subtitle} actions={actions} />
      {toolbar ? <Toolbar>{toolbar}</Toolbar> : null}
      {kpis && kpis.length ? <KpiStrip items={kpis} /> : null}
      {children}
      {status || statusRight ? (
        <PageStatus right={statusRight}>{status}</PageStatus>
      ) : null}
    </div>
  )
}
