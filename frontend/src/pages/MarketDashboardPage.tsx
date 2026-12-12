import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { fetchDashboard, fetchIndices, type BoardRow } from '../api/market'
import { DataTable, PageShell, Panel, type DataTableColumn } from '../components/qt'

function yi(amountYuan: number | null | undefined): string {
  if (amountYuan === null || amountYuan === undefined) return '--'
  const value = amountYuan / 1e8
  return value >= 100 ? `${value.toFixed(0)}亿` : `${value.toFixed(2)}亿`
}

const INDEX_NAMES: Record<string, string> = {
  '000001.SH': '上证指数',
  '399001.SZ': '深证成指',
  '399006.SZ': '创业板指',
  '000300.SH': '沪深300',
}

function tone(value: number | null | undefined): 'up' | 'down' | 'neutral' {
  if (value == null || value === 0) return 'neutral'
  return value > 0 ? 'up' : 'down'
}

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
      const t = tone(value)
      return (
        <span className={'qt-delta' + t}>
          {t === 'up' ? '▲' : t === 'down' ? '▼' : ''}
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

/** 市场看板：宽度条 + 涨跌分布 + 三榜 */
export default function MarketDashboardPage() {
  const dashboardQuery = useQuery({
    queryKey: ['market', 'dashboard'],
    queryFn: fetchDashboard,
    refetchInterval: 30_000,
  })
  const indexQuery = useQuery({
    queryKey: ['market', 'indices'],
    queryFn: () => fetchIndices(),
    refetchInterval: 30_000,
  })

  const data = dashboardQuery.data
  const indices = indexQuery.data?.indices ?? []
  const breadth = data?.breadth
  const maxDist = Math.max(1, ...(data?.distribution ?? []).map((item) => item.count))

  return (
    <PageShell
      title="市场看板"
      subtitle={
        data?.source === 'local_parquet'
          ? `实时源不可用 · 展示本地数据 ${data.as_of ?? ''}`
          : data?.server_ts
            ? `扶摇实时快照 · ${new Date(data.server_ts).toLocaleTimeString('zh-CN', { hour12: false })}`
            : '扶摇实时快照 · 30s 自动刷新'
      }
      actions={
        <>
          {data?.degraded ? (
            <span className="qt-chip warn">
              <AlertTriangle size={11} /> 降级模式
            </span>
          ) : null}
          <button
            type="button"
            className="qt-btn"
            onClick={() => {
              dashboardQuery.refetch()
              indexQuery.refetch()
            }}
          >
            <RefreshCw size={12} className={dashboardQuery.isFetching ? 'animate-spin' : ''} /> 刷新
          </button>
        </>
      }
      kpis={[
        { label: '上涨', value: breadth?.up ?? '--', tone: 'up' },
        { label: '下跌', value: breadth?.down ?? '--', tone: 'down' },
        { label: '平盘', value: breadth?.flat ?? '--' },
        { label: '涨停', value: breadth?.limit_up ?? '--', tone: 'up' },
        { label: '跌停', value: breadth?.limit_down ?? '--', tone: 'down' },
        { label: '总成交', value: yi(data?.total_amount_yuan) },
      ]}
      status={
        <>
          <span>
            指数 <b>{indices.length}</b> 条
          </span>
          <span>
            覆盖 <b>{breadth?.total ?? '--'}</b> 只
          </span>
          <span>数据源 {data?.source === 'fuyao' ? '扶摇实时' : data?.source === 'local_parquet' ? '本地 Parquet' : '待就绪'}</span>
        </>
      }
    >
      {dashboardQuery.isError ? (
        <div className="qt-chip warn" style={{ alignSelf: 'flex-start' }}>
          <AlertTriangle size={11} /> 看板加载失败：{(dashboardQuery.error as Error)?.message ?? '未知错误'}
          <button type="button" className="qt-btn" style={{ height: 20 }} onClick={() => dashboardQuery.refetch()}>
            重试
          </button>
        </div>
      ) : null}

      <div className="qt-grid">
        <Panel title="指数" className="col-span-12 xl:col-span-4" tight>
          <div style={{ padding: '4px 0' }}>
            {(indices.length ? indices : [null, null, null, null]).map((quote, index) => (
              <div
                key={quote?.ts_code ?? `idx-${index}`}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  padding: '5px 10px',
                  borderBottom: '1px solid hsl(var(--qt-line) / .4)',
                }}
              >
                <span style={{ fontSize: 12, color: 'hsl(var(--qt-fg-2))' }}>
                  {quote ? INDEX_NAMES[quote.ts_code] ?? quote.ts_code : '—'}
                </span>
                {quote ? (
                  <>
                    <span className="num" style={{ marginLeft: 'auto', fontSize: 13 }}>
                      {quote.last_price?.toFixed(2) ?? '--'}
                    </span>
                    <span className={'qt-delta' + tone(quote.pct_chg)}>
                      {quote.pct_chg == null
                        ? '--'
                        : `${quote.pct_chg > 0 ? '▲' : quote.pct_chg < 0 ? '▼' : ''}${Math.abs(quote.pct_chg).toFixed(2)}%`}
                    </span>
                  </>
                ) : (
                  <span className="num" style={{ marginLeft: 'auto' }}>
                    --
                  </span>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="涨跌分布" hint="涨幅区间 · 家数" className="col-span-12 xl:col-span-8">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '2px 16px' }}>
            {(data?.distribution ?? []).map((bucket) => {
              const negative = bucket.bucket.startsWith('<') || bucket.bucket.startsWith('-')
              return (
                <div key={bucket.bucket} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="num" style={{ width: 64, fontSize: 11, color: 'hsl(var(--qt-fg-3))' }}>
                    {bucket.bucket}
                  </span>
                  <div style={{ height: 10, flex: 1, background: 'hsl(var(--qt-raised))', borderRadius: 2, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${(bucket.count / maxDist) * 100}%`,
                        background: negative ? 'hsl(var(--qt-down) / .8)' : 'hsl(var(--qt-up) / .8)',
                      }}
                    />
                  </div>
                  <span className="num" style={{ width: 34, textAlign: 'right', fontSize: 11 }}>
                    {bucket.count}
                  </span>
                </div>
              )
            })}
          </div>
        </Panel>

        <Panel title="涨幅榜" className="col-span-12 lg:col-span-4" tight>
          <DataTable columns={boardColumns} rows={data?.top_gainers ?? []} rowKey={(row) => row.ts_code} empty="暂无数据" />
        </Panel>
        <Panel title="跌幅榜" className="col-span-12 lg:col-span-4" tight>
          <DataTable columns={boardColumns} rows={data?.top_losers ?? []} rowKey={(row) => row.ts_code} empty="暂无数据" />
        </Panel>
        <Panel title="成交额榜" className="col-span-12 lg:col-span-4" tight>
          <DataTable columns={boardColumns} rows={data?.top_amount ?? []} rowKey={(row) => row.ts_code} empty="暂无数据" />
        </Panel>

        <Panel title="龙虎榜" className="col-span-12 lg:col-span-4">
          <p style={{ fontSize: 12, color: 'hsl(var(--qt-fg-2))', margin: '0 0 6px' }}>
            机构 / 游资席位龙虎榜与盘前竞价风向标。
          </p>
          <Link to="/market/dragon-tiger" style={{ fontSize: 11.5, color: 'hsl(var(--qt-accent))' }}>
            → 前往龙虎榜页
          </Link>
        </Panel>
        <Panel title="数据源状态" className="col-span-12 lg:col-span-4">
          <p style={{ fontSize: 12, color: 'hsl(var(--qt-fg-2))', margin: '0 0 6px' }}>
            tushare / 扶摇 / TickFlow 的配置与健康探测。
          </p>
          <Link to="/datasources" style={{ fontSize: 11.5, color: 'hsl(var(--qt-accent))' }}>
            → 数据源中心
          </Link>
        </Panel>
        <Panel title="板块热力" className="col-span-12 lg:col-span-4">
          <p style={{ fontSize: 12, color: 'hsl(var(--qt-fg-2))', margin: '0 0 6px' }}>
            行业 / 概念市值与涨跌分布，点击可下钻个股。
          </p>
          <Link to="/market/concepts" style={{ fontSize: 11.5, color: 'hsl(var(--qt-accent))' }}>
            → 概念分析
          </Link>
        </Panel>
      </div>
    </PageShell>
  )
}
