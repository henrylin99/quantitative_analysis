import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchAreas, fetchIndustries, fetchStocks } from '../api/stocks'
import type { StockBasic, StockListData } from '../api/types'
import { DataTable, PageShell, Panel, type DataTableColumn } from '../components/qt'

const PAGE_SIZES = [50, 100, 200]

interface Filters {
  industry: string
  area: string
  search: string
}

const EMPTY_FILTERS: Filters = { industry: '', area: '', search: '' }

/** 股票列表（T1 列表型模板）：工具条筛选 + 表格 v2 + 底部分页 */
export default function StocksPage() {
  const navigate = useNavigate()
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [industries, setIndustries] = useState<string[]>([])
  const [areas, setAreas] = useState<string[]>([])
  const [data, setData] = useState<StockListData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [includeDelisted, setIncludeDelisted] = useState(false)

  useEffect(() => {
    fetchIndustries().then(setIndustries).catch(() => setIndustries([]))
    fetchAreas().then(setAreas).catch(() => setAreas([]))
  }, [])

  const load = useCallback(
    async (targetPage: number, targetFilters: Filters, targetSize: number, targetIncludeDelisted: boolean) => {
      setLoading(true)
      setError(null)
      try {
        const result = await fetchStocks({
          page: targetPage,
          page_size: targetSize,
          industry: targetFilters.industry || undefined,
          area: targetFilters.area || undefined,
          search: targetFilters.search || undefined,
          include_delisted: targetIncludeDelisted || undefined,
        })
        setData(result)
        setPage(targetPage)
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载股票列表失败')
        setData(null)
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    load(1, EMPTY_FILTERS, pageSize, includeDelisted)
  }, [load, includeDelisted, pageSize])

  const handleFilter = (event: React.FormEvent) => {
    event.preventDefault()
    setApplied(filters)
    load(1, filters, pageSize, includeDelisted)
  }

  const handleReset = () => {
    setFilters(EMPTY_FILTERS)
    setApplied(EMPTY_FILTERS)
    load(1, EMPTY_FILTERS, pageSize, includeDelisted)
  }

  const totalPages = data?.total_pages ?? 0

  const pageButtons = () => {
    const windowSize = 2
    const start = Math.max(1, page - windowSize)
    const end = Math.min(totalPages, page + windowSize)
    const buttons: number[] = []
    for (let i = start; i <= end; i += 1) buttons.push(i)
    return buttons
  }

  const columns: DataTableColumn<StockBasic>[] = [
    {
      key: 'symbol',
      header: '股票代码',
      sticky: true,
      render: (row) => (
        <span style={{ color: 'hsl(var(--qt-accent))', fontFamily: 'var(--qt-mono)' }}>{row.symbol}</span>
      ),
    },
    { key: 'name', header: '股票名称', render: (row) => row.name },
    {
      key: 'industry',
      header: '行业',
      render: (row) => (row.industry ? <span className="qt-chip">{row.industry}</span> : '--'),
    },
    { key: 'area', header: '地域', render: (row) => row.area ?? '--' },
    { key: 'list_date', header: '上市日期', numeric: true, render: (row) => row.list_date ?? '--' },
    {
      key: 'action',
      header: '操作',
      numeric: true,
      render: (row) => (
        <button
          type="button"
          className="qt-btn"
          style={{ height: 20 }}
          onClick={(event) => {
            event.stopPropagation()
            navigate(`/stock/${row.ts_code}`)
          }}
        >
          详情
        </button>
      ),
    },
  ]

  return (
    <PageShell
      title="股票列表"
      subtitle={data ? `共 ${data.total} 只 · 第 ${page}/${Math.max(totalPages, 1)} 页` : '全市场股票浏览'}
      toolbar={
        <form onSubmit={handleFilter} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="qt-select"
            value={filters.industry}
            onChange={(event) => setFilters({ ...filters, industry: event.target.value })}
          >
            <option value="">全部行业</option>
            {industries.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            className="qt-select"
            value={filters.area}
            onChange={(event) => setFilters({ ...filters, area: event.target.value })}
          >
            <option value="">全部地域</option>
            {areas.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <input
            className="qt-input"
            style={{ width: 180 }}
            type="text"
            placeholder="股票代码或名称"
            value={filters.search}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
          />
          <button type="submit" className="qt-btn primary">
            筛选
          </button>
          <button type="button" className="qt-btn" onClick={handleReset}>
            重置
          </button>
          <label className="kchk" style={{ marginLeft: 4 }}>
            <input
              type="checkbox"
              checked={includeDelisted}
              onChange={(event) => setIncludeDelisted(event.target.checked)}
            />
            含退市
          </label>
          <select
            className="qt-select"
            style={{ marginLeft: 'auto' }}
            value={pageSize}
            onChange={(event) => setPageSize(Number(event.target.value))}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} 条/页
              </option>
            ))}
          </select>
        </form>
      }
      status={
        <>
          <span>
            已应用：行业 <b>{applied.industry || '全部'}</b> · 地域 <b>{applied.area || '全部'}</b> · 关键字{' '}
            <b>{applied.search || '无'}</b>
          </span>
          <span>
            {loading ? '加载中…' : `本页 ${data?.stocks.length ?? 0} 条`}
          </span>
        </>
      }
      statusRight={
        totalPages > 1 ? (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <button
              type="button"
              className="qt-btn"
              style={{ height: 22 }}
              disabled={page <= 1}
              onClick={() => load(page - 1, applied, pageSize, includeDelisted)}
            >
              上一页
            </button>
            {pageButtons().map((item) => (
              <button
                key={item}
                type="button"
                className={'qt-btn' + (item === page ? 'primary' : '')}
                style={{ height: 22, minWidth: 24 }}
                onClick={() => load(item, applied, pageSize, includeDelisted)}
              >
                {item}
              </button>
            ))}
            <button
              type="button"
              className="qt-btn"
              style={{ height: 22 }}
              disabled={page >= totalPages}
              onClick={() => load(page + 1, applied, pageSize, includeDelisted)}
            >
              下一页
            </button>
          </div>
        ) : null
      }
    >
      <Panel tight>
        {error ? (
          <div style={{ padding: 12 }}>
            <div className="qt-alert-error">
              <span className="qt-alert-error-msg">{error}</span>
              <button type="button" className="qt-btn" onClick={() => load(page, applied, pageSize, includeDelisted)}>
                重试
              </button>
            </div>
          </div>
        ) : null}
        <DataTable
          columns={columns}
          rows={data?.stocks ?? []}
          rowKey={(row) => row.ts_code}
          onRowClick={(row) => navigate(`/stock/${row.ts_code}`)}
          empty={loading ? '加载中…' : '没有符合条件的股票'}
        />
      </Panel>
    </PageShell>
  )
}
