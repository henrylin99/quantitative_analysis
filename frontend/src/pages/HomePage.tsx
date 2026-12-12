import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Database, RefreshCw, Settings as SettingsIcon } from 'lucide-react'
import {
  fetchAnomalyAnalysis,
  fetchDashboard,
  fetchIndices,
  fetchQuotes,
  fetchWatchlist,
  type AnomalyItem,
  type BoardRow,
  type IndexQuote,
  type MarketDashboard,
  type QuoteRow,
  type WatchlistItem,
} from '../api/market'
import { fetchInitStatus, type InitStatus } from '../api/dataJobs'
import { fetchSystemSettings, type SystemSettings } from '../api/settings'
import { OnboardingChecklist } from '../components/OnboardingChecklist'
import { SettingsDialog } from '../components/SettingsDialog'
import { DataTable, PageShell, Panel, type DataTableColumn } from '../components/qt'

const INDEX_NAMES: Record<string, string> = {
  '000001.SH': '上证指数',
  '399001.SZ': '深证成指',
  '399006.SZ': '创业板指',
  '000300.SH': '沪深300',
}

function yi(amountYuan: number | null | undefined): string {
  if (amountYuan === null || amountYuan === undefined) return '--'
  const value = amountYuan / 1e8
  return value >= 100 ? `${value.toFixed(0)}亿` : `${value.toFixed(2)}亿`
}

function pctTone(value: number | null | undefined): 'up' | 'down' | 'neutral' {
  if (value == null || value === 0) return 'neutral'
  return value > 0 ? 'up' : 'down'
}

const BOARD_TABS: { key: string; label: string; rows: (data: MarketDashboard | null) => BoardRow[] }[] = [
  { key: 'gainers', label: '涨幅榜', rows: (data) => data?.top_gainers ?? [] },
  { key: 'losers', label: '跌幅榜', rows: (data) => data?.top_losers ?? [] },
  { key: 'amount', label: '成交额榜', rows: (data) => data?.top_amount ?? [] },
]

/**
 * 指挥台（首页）：一屏市场速览——指数条 / 市场宽度 / 自选股 / 异动 / 数据健康 / 三榜。
 * 不再承担「导航页」职责，页面跳转统一走侧栏与 ⌘K 命令面板。
 */
export default function HomePage() {
  const [indices, setIndices] = useState<IndexQuote[]>([])
  const [dashboard, setDashboard] = useState<MarketDashboard | null>(null)
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [quotes, setQuotes] = useState<Record<string, QuoteRow>>({})
  const [init, setInit] = useState<InitStatus | null>(null)
  const [settings, setSettings] = useState<SystemSettings | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetchIndices()
      .then((data) => setIndices(data.indices ?? []))
      .catch(() => {})
    fetchDashboard()
      .then(setDashboard)
      .catch(() => setError('市场看板数据暂不可用'))
    fetchAnomalyAnalysis()
      .then((data) => setAnomalies(data.items ?? []))
      .catch(() => setAnomalies([]))
    fetchWatchlist()
      .then((data) => {
        const items = data.items ?? []
        setWatchlist(items)
        if (items.length) {
          fetchQuotes(items.map((item) => item.ts_code))
            .then((res) => setQuotes(res.quotes ?? {}))
            .catch(() => {})
        } else {
          setQuotes({})
        }
      })
      .catch(() => setWatchlist([]))
    fetchInitStatus()
      .then((res) => {
        const payload = res as unknown as { status?: InitStatus | null }
        setInit(payload.status ?? null)
      })
      .catch(() => setInit(null))
    fetchSystemSettings()
      .then(setSettings)
      .catch(() => setSettings(null))
  }, [])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, 30_000)
    return () => window.clearInterval(timer)
  }, [load])

  const breadth = dashboard?.breadth
  const watchColumns: DataTableColumn<WatchlistItem>[] = [
    {
      key: 'code',
      header: '代码',
      sticky: true,
      render: (row) => (
        <Link to={`/stock/${row.ts_code}`} style={{ color: 'hsl(var(--qt-accent))' }}>
          {row.ts_code}
        </Link>
      ),
    },
    { key: 'name', header: '名称', render: (row) => quotes[row.ts_code]?.name ?? row.ts_code },
    {
      key: 'price',
      header: '现价',
      numeric: true,
      render: (row) => {
        const quote = quotes[row.ts_code]
        return quote?.last_price == null ? '--' : quote.last_price.toFixed(2)
      },
    },
    {
      key: 'pct',
      header: '涨跌幅',
      numeric: true,
      render: (row) => {
        const value = quotes[row.ts_code]?.pct_chg
        if (value == null) return '--'
        const tone = pctTone(value)
        return (
          <span className={'qt-delta' + tone}>
            {tone === 'up' ? '▲' : tone === 'down' ? '▼' : ''}
            {Math.abs(value).toFixed(2)}%
          </span>
        )
      },
    },
  ]

  const boardColumns: DataTableColumn<BoardRow>[] = [
    {
      key: 'code',
      header: '代码',
      sticky: true,
      render: (row) => (
        <Link to={`/stock/${row.ts_code}`} style={{ color: 'hsl(var(--qt-accent))' }}>
          {row.ts_code}
        </Link>
      ),
    },
    { key: 'name', header: '名称', render: (row) => row.name ?? '--' },
    {
      key: 'price',
      header: '现价',
      numeric: true,
      render: (row) => (row.price == null ? '--' : row.price.toFixed(2)),
    },
    {
      key: 'pct',
      header: '涨跌幅',
      numeric: true,
      render: (row) => {
        const value = row.pct_chg
        if (value == null) return '--'
        const tone = pctTone(value)
        return (
          <span className={'qt-delta' + tone}>
            {tone === 'up' ? '▲' : tone === 'down' ? '▼' : ''}
            {Math.abs(value).toFixed(2)}%
          </span>
        )
      },
    },
    {
      key: 'amount',
      header: '成交额',
      numeric: true,
      render: (row) => yi(row.amount_yuan),
    },
  ]

  return (
    <PageShell
      title="指挥台"
      subtitle={`${dashboard?.source === 'fuyao' ? '扶摇实时快照 · 30s 刷新' : '本地数据 · 30s 刷新'} · ${dashboard?.as_of ?? '数据待就绪'}`}
      actions={
        <>
          {dashboard?.degraded ? (
            <span className="qt-chip warn">
              <AlertTriangle size={11} /> 降级模式
            </span>
          ) : null}
          <button type="button" className="qt-btn" onClick={load}>
            <RefreshCw size={12} /> 刷新
          </button>
          <button type="button" className="qt-btn" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon size={12} /> 系统配置
          </button>
        </>
      }
      kpis={[
        ...indices.slice(0, 4).map((index) => ({
          label: INDEX_NAMES[index.ts_code] ?? index.ts_code,
          value: index.last_price == null ? '--' : index.last_price.toFixed(2),
          sub: index.pct_chg == null ? '--' : `${index.pct_chg > 0 ? '+' : ''}${index.pct_chg.toFixed(2)}%`,
          subTone: pctTone(index.pct_chg),
        })),
        {
          label: '市场宽度',
          value: breadth ? `${breadth.up}/${breadth.down}` : '--',
          sub: breadth ? `共 ${breadth.total} 只` : '数据待就绪',
        },
      ]}
      status={
        <>
          <span>自选 <b>{watchlist.length}</b> 只</span>
          <span>异动 <b>{anomalies.length}</b> 条</span>
          <span>
            数据源 <b>{settings?.all_configured ? '已配置' : '未配置完成'}</b>
          </span>
        </>
      }
    >
      {error ? (
        <div className="qt-chip warn" style={{ alignSelf: 'flex-start' }}>
          <AlertTriangle size={11} /> {error}
        </div>
      ) : null}

      <div className="qt-grid">
        <Panel
          title="自选股"
          hint={watchlist.length ? `${watchlist.length} 只` : undefined}
          className="col-span-12 xl:col-span-5"
          tight
        >
          <DataTable
            columns={watchColumns}
            rows={watchlist.slice(0, 12)}
            rowKey={(row) => row.ts_code}
            empty="还没有自选股，去「自选行情」添加"
          />
        </Panel>

        <Panel title="实时异动" hint="市场异动标签" className="col-span-12 xl:col-span-4" bodyClass="tight">
          {anomalies.length === 0 ? (
            <div className="empty-state">
              <div className="hint">暂无异动数据</div>
            </div>
          ) : (
            <div style={{ maxHeight: 268, overflowY: 'auto' }}>
              {anomalies.slice(0, 20).map((item, index) => (
                <div
                  key={`${item.ts_code}-${index}`}
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'baseline',
                    padding: '5px 10px',
                    borderBottom: '1px solid hsl(var(--qt-line) / .4)',
                  }}
                >
                  <Link to={`/stock/${item.ts_code}`} style={{ color: 'hsl(var(--qt-fg))', fontSize: 12 }}>
                    {item.name ?? item.ts_code}
                  </Link>
                  <span className="qt-chip up">{item.tag ?? '异动'}</span>
                  <span
                    style={{
                      color: 'hsl(var(--qt-fg-3))',
                      fontSize: 11,
                      marginLeft: 'auto',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: '55%',
                    }}
                  >
                    {item.content ?? ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="数据与健康" className="col-span-12 xl:col-span-3" bodyClass="tight">
          <div style={{ fontSize: 12, lineHeight: 1.9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'hsl(var(--qt-fg-2))' }}>数据库</span>
              <span className={init?.database?.ok ? 'qt-chip' : 'qt-chip warn'}>
                <Database size={10} /> {init?.database?.ok ? '就绪' : '待初始化'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'hsl(var(--qt-fg-2))' }}>缺失 Parquet 资产</span>
              <span className="num">{init?.database?.missing_parquet_assets?.length ?? '--'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'hsl(var(--qt-fg-2))' }}>Tushare</span>
              <span className={settings?.tushare?.configured ? 'qt-chip' : 'qt-chip warn'}>
                {settings?.tushare?.configured ? '已配置' : '未配置'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'hsl(var(--qt-fg-2))' }}>扶摇实时</span>
              <span className={settings?.fuyao?.configured ? 'qt-chip' : 'qt-chip warn'}>
                {settings?.fuyao?.configured ? '已配置' : '未配置'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'hsl(var(--qt-fg-2))' }}>大模型</span>
              <span className={settings?.llm?.configured ? 'qt-chip' : 'qt-chip warn'}>
                {settings?.llm?.configured ? '已配置' : '未配置'}
              </span>
            </div>
            <div style={{ marginTop: 6 }}>
              <Link to="/data-management" style={{ fontSize: 11.5, color: 'hsl(var(--qt-accent))' }}>
                → 数据管理
              </Link>
            </div>
          </div>
        </Panel>

        {BOARD_TABS.map((tab) => (
          <Panel key={tab.key} title={tab.label} hint="同花顺 / 本地快照" className="col-span-12 md:col-span-4" tight>
            <DataTable
              columns={boardColumns}
              rows={tab.rows(dashboard)}
              rowKey={(row) => row.ts_code}
              empty="暂无榜单数据"
            />
          </Panel>
        ))}
      </div>

      <OnboardingChecklist settings={settings} onOpenSettings={() => setSettingsOpen(true)} />

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={(s) => setSettings(s)} />
    </PageShell>
  )
}
