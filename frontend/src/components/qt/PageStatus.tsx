import type { ReactNode } from 'react'

/** 页脚状态条：数据时间 / 行数 / 提示 */
export function PageStatus({
  children,
  right,
}: {
  children?: ReactNode
  right?: ReactNode
}) {
  return (
    <div className="qt-status">
      <div className="flex flex-wrap items-center gap-3">{children}</div>
      {right ? <div>{right}</div> : null}
    </div>
  )
}
