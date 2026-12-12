import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ALL_NAV_ITEMS } from '../../nav/navigation'
import { fetchTickerSearch, type TickerSearchItem } from '../../api/market'

interface PaletteEntry {
  key: string
  label: string
  path: string
  group: string
  icon?: LucideIcon
  stock?: TickerSearchItem
}

/**
 * 命令面板（⌘K）：路由跳转 + 股票搜索 + 动作。
 * 自研实现，不引第三方依赖；复用 nav/navigation 的同一份入口定义。
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [stocks, setStocks] = useState<TickerSearchItem[]>([])
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCursor(0)
    setStocks([])
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    const keyword = query.trim()
    if (!open || keyword.length < 2) {
      setStocks([])
      return
    }
    const timer = window.setTimeout(() => {
      fetchTickerSearch(keyword, 6)
        .then((data) => setStocks(data.items ?? []))
        .catch(() => setStocks([]))
    }, 220)
    return () => window.clearTimeout(timer)
  }, [query, open])

  const entries = useMemo<PaletteEntry[]>(() => {
    const keyword = query.trim().toLowerCase()
    const navEntries: PaletteEntry[] = ALL_NAV_ITEMS.filter(
      (item) =>
        !keyword ||
        item.label.toLowerCase().includes(keyword) ||
        item.to.toLowerCase().includes(keyword),
    ).map((item) => ({
      key: 'nav:' + item.to,
      label: item.label,
      path: item.to,
      group: '页面',
      icon: item.icon,
    }))
    const stockEntries: PaletteEntry[] = stocks.map((stock) => ({
      key: 'stock:' + stock.ts_code,
      label: stock.name || stock.ts_code,
      path: '/stock/' + stock.ts_code,
      group: '股票',
      stock,
    }))
    return [...navEntries, ...stockEntries]
  }, [query, stocks])

  useEffect(() => {
    setCursor(0)
  }, [entries.length])

  const go = (entry: PaletteEntry | undefined) => {
    if (!entry) return
    onClose()
    navigate(entry.path)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setCursor((value) => Math.min(value + 1, entries.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor((value) => Math.max(value - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      go(entries[cursor])
    }
  }

  if (!open) return null

  let lastGroup = ''

  return (
    <div
      className="qt-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="qt-palette" onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-label="命令面板">
        <div className="qt-palette-input">
          <Search size={14} aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索页面或股票（≥2 字搜股票）"
            aria-label="搜索"
          />
          <kbd style={{ fontSize: 10, color: 'hsl(var(--qt-fg-3))' }}>ESC</kbd>
        </div>
        <div className="qt-palette-list">
          {entries.length === 0 ? <div className="qt-palette-empty">无匹配结果</div> : null}
          {entries.map((entry, index) => {
            const showGroup = entry.group !== lastGroup
            lastGroup = entry.group
            const Icon = entry.icon
            return (
              <div key={entry.key}>
                {showGroup ? <div className="qt-palette-group">{entry.group}</div> : null}
                <div
                  className={'qt-palette-item' + (index === cursor ? ' active' : '')}
                  onMouseEnter={() => setCursor(index)}
                  onClick={() => go(entry)}
                  role="option"
                  aria-selected={index === cursor}
                >
                  <span className="ico">{Icon ? <Icon size={13} strokeWidth={1.8} /> : null}</span>
                  <span className="truncate">{entry.label}</span>
                  <span className="path">{entry.stock ? entry.stock.ts_code : entry.path}</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
