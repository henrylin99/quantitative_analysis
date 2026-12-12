import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'

export interface PanelProps {
  title?: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  bodyClass?: string
  /** 标题栏可折叠 */
  collapsible?: boolean
  defaultCollapsed?: boolean
  /** 内容区不加内边距（表格类） */
  tight?: boolean
}

/** 面板 v2：1px 描边 + 6px 圆角，无阴影、无渐变 */
export function Panel({
  title,
  hint,
  icon,
  actions,
  children,
  className,
  bodyClass,
  collapsible,
  defaultCollapsed = false,
  tight = false,
}: PanelProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)

  return (
    <section className={cn('qt-panel', className)}>
      {title !== undefined || actions ? (
        <header className="qt-panel-head">
          <h3 className="qt-panel-title">
            {collapsible ? (
              <button
                type="button"
                className="qt-icon-btn"
                style={{ height: 18, minWidth: 18, padding: 0 }}
                onClick={() => setCollapsed((value) => !value)}
                aria-label={collapsed ? '展开面板' : '折叠面板'}
                aria-expanded={!collapsed}
              >
                {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
            ) : (
              <span className="kicker" />
            )}
            {icon}
            <span className="truncate">{title}</span>
            {hint ? <span className="hint">{hint}</span> : null}
          </h3>
          {actions ? <div className="qt-panel-actions">{actions}</div> : null}
        </header>
      ) : null}
      {!collapsed ? <div className={cn('qt-panel-body', tight && 'tight', bodyClass)}>{children}</div> : null}
    </section>
  )
}
