import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface KpiItem {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  /** 数值着色（涨跌语义只应落在真正表示涨跌的数字上） */
  tone?: 'up' | 'down' | 'accent' | 'neutral'
  /** 副标着色：用于「价格中性 + 涨跌幅带色」的场景 */
  subTone?: 'up' | 'down' | 'accent' | 'neutral'
}

const TONE_COLOR: Record<string, string | undefined> = {
  up: 'hsl(var(--qt-up))',
  down: 'hsl(var(--qt-down))',
  accent: 'hsl(var(--qt-accent))',
  neutral: undefined,
}

/** KPI 条：单行指标格，label 10.5px / value 20px 等宽数字 */
export function KpiStrip({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div className={cn('qt-kpistrip', className)}>
      {items.map((item, index) => (
        <div className="qt-kpi" key={index}>
          <div className="label">{item.label}</div>
          <div className="value" style={{ color: TONE_COLOR[item.tone ?? 'neutral'] }}>
            {item.value}
          </div>
          {item.sub ? (
            <div className="sub" style={{ color: TONE_COLOR[item.subTone ?? 'neutral'] }}>
              {item.sub}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
