import type { ReactNode } from 'react'

/** 页头：标题 + 副标题 + 右侧操作 */
export function PageBar({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="qt-pagebar">
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle ? <p className="desc">{subtitle}</p> : null}
      </div>
      {actions ? <div className="qt-pagebar-actions">{actions}</div> : null}
    </div>
  )
}
