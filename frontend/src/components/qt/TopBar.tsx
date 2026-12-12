import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Menu, Moon, Rows3, Search, Settings as SettingsIcon, Sun } from 'lucide-react'
import type { IndexQuote, SourceStatus } from '../../api/market'
import { SettingsDialog } from '../SettingsDialog'
import { useDensity } from '../../theme/DensityContext'
import { useTheme } from '../../theme/ThemeContext'

const INDEX_LABELS: Record<string, string> = {
  '000001.SH': '上证',
  '399001.SZ': '深证',
  '399006.SZ': '创业板',
}

export function TopBar({
  onOpenPalette,
  onToggleSidebar,
  sourceStatus,
  indices,
}: {
  onOpenPalette: () => void
  onToggleSidebar: () => void
  sourceStatus: SourceStatus | null
  indices: IndexQuote[]
}) {
  const { mode, toggle } = useTheme()
  const { mode: density, toggle: toggleDensity } = useDensity()
  const [settingsOpen, setSettingsOpen] = useState(false)

  const health = (() => {
    if (!sourceStatus) return { cls: 'off', label: '数据源未探测' }
    if (sourceStatus.fuyao.configured && sourceStatus.fuyao.ok) return { cls: '', label: '扶摇实时可用' }
    if (sourceStatus.tushare.configured) return { cls: '', label: 'Tushare 已配置' }
    if (sourceStatus.fuyao.configured) return { cls: 'warn', label: '扶摇已配置但探测失败' }
    return { cls: 'off', label: '数据源未配置' }
  })()

  return (
    <header className="qt-topbar">
      <button type="button" className="qt-icon-btn" onClick={onToggleSidebar} title="折叠侧栏（⌘B）" aria-label="折叠侧栏">
        <Menu size={14} />
      </button>
      <Link className="qt-brand" to="/" title="量化分析系统">
        <span className="qt-brand-mark">Q</span>
        <span className="qt-brand-text">
          量化分析系统
          <small>QUANT TERMINAL</small>
        </span>
      </Link>
      <button type="button" className="qt-search-trigger" onClick={onOpenPalette} title="全局搜索（⌘K）">
        <Search size={12} aria-hidden />
        <span>搜索页面 / 股票</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="qt-spacer" />

      {indices.slice(0, 3).map((index) => (
        <span className="qt-signal" key={index.ts_code}>
          <span style={{ color: 'hsl(var(--qt-fg-3))' }}>{INDEX_LABELS[index.ts_code] ?? index.ts_code}</span>
          <span
            className="mono"
            style={{ color: index.pct_chg == null ? 'hsl(var(--qt-fg-3))' : index.pct_chg > 0 ? 'hsl(var(--qt-up))' : index.pct_chg < 0 ? 'hsl(var(--qt-down))' : undefined }}
          >
            {index.pct_chg == null ? '--' : (index.pct_chg > 0 ? '+' : '') + index.pct_chg.toFixed(2) + '%'}
          </span>
        </span>
      ))}

      <span className="qt-signal" title={health.label}>
        <span className={'dot' + (health.cls ? ' ' + health.cls : '')} />
        <span className="hide-sm">{health.label}</span>
      </span>

      <button
        type="button"
        className={'qt-icon-btn' + (density === 'comfortable' ? ' active' : '')}
        onClick={toggleDensity}
        title={density === 'dense' ? '密度：紧凑（点击切换）' : '密度：宽松（点击切换）'}
      >
        <Rows3 size={13} />
      </button>
      <button type="button" className="qt-icon-btn" onClick={toggle} title={mode === 'dark' ? '切换浅色' : '切换深色'}>
        {mode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
      </button>
      <button type="button" className="qt-icon-btn" onClick={() => setSettingsOpen(true)} title="系统配置">
        <SettingsIcon size={13} />
      </button>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </header>
  )
}
