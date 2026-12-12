import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  render: (row: T, index: number) => ReactNode
  /** 数值列右对齐 + 等宽数字 */
  numeric?: boolean
  width?: number | string
  /** 冻结列（代码 / 名称） */
  sticky?: boolean
  sortable?: boolean
  sortValue?: (row: T) => number | string | null
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey: (row: T, index: number) => string
  onRowClick?: (row: T) => void
  empty?: ReactNode
  className?: string
  /** 表格上方的工具条 */
  toolbar?: ReactNode
  maxHeight?: string
}

/**
 * 表格 v2：粘性表头 + 冻结首列 + 三态排序 + 键盘上下移动 + 密度随全局 token。
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  className,
  toolbar,
  maxHeight,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null)
  const [focusIndex, setFocusIndex] = useState(-1)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const column = columns.find((item) => item.key === sort.key)
    if (!column?.sortValue) return rows
    const direction = sort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const left = column.sortValue!(a)
      const right = column.sortValue!(b)
      if (left === null || left === undefined) return 1
      if (right === null || right === undefined) return -1
      if (typeof left === 'number' && typeof right === 'number') return (left - right) * direction
      return String(left).localeCompare(String(right), 'zh-CN') * direction
    })
  }, [rows, sort, columns])

  const toggleSort = (column: DataTableColumn<T>) => {
    if (!column.sortable) return
    setSort((current) => {
      if (!current || current.key !== column.key) return { key: column.key, dir: 'desc' }
      if (current.dir === 'desc') return { key: column.key, dir: 'asc' }
      return null
    })
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setFocusIndex((index) => Math.min(index + 1, sorted.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setFocusIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter' && focusIndex >= 0) {
      const row = sorted[focusIndex]
      if (row) onRowClick?.(row)
    }
  }

  return (
    <div className={className}>
      {toolbar ? <div className="qt-panel-head" style={{ borderBottom: '1px solid hsl(var(--qt-line) / 0.6)' }}>{toolbar}</div> : null}
      <div
        className="qt-table-wrap"
        style={maxHeight ? { maxHeight } : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        role="region"
        aria-label="数据表格"
      >
        <table className="qt-table">
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key
                return (
                  <th
                    key={column.key}
                    className={cn(column.sticky && 'sticky-col', column.sortable && 'sortable')}
                    style={column.width ? { width: column.width, minWidth: column.width } : undefined}
                    onClick={() => toggleSort(column)}
                    aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    <span className="inline-flex items-center gap-1">
                      {column.header}
                      {active ? (sort!.dir === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />) : null}
                    </span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, index) => (
              <tr
                key={rowKey(row, index)}
                className={cn(index === focusIndex && 'focused')}
                onClick={() => {
                  setFocusIndex(index)
                  onRowClick?.(row)
                }}
                style={onRowClick ? { cursor: 'pointer' } : undefined}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(column.sticky && 'sticky-col', column.numeric && 'num')}
                    style={column.width ? { width: column.width, minWidth: column.width } : undefined}
                  >
                    {column.render(row, index)}
                  </td>
                ))}
              </tr>
            ))}
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={columns.length} style={{ height: 'auto', padding: 0 }}>
                  <div className="empty-state">
                    <span className="icon">
                      <ChevronRight size={22} />
                    </span>
                    <div className="hint">{empty ?? '暂无数据'}</div>
                  </div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
