import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** 工具条：筛选 / 搜索 / 操作，单行紧凑 */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('qt-toolbar', className)}>{children}</div>
}
