import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, Component, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Star } from 'lucide-react'
import { ThemeProvider } from './theme/ThemeContext'
import { DensityProvider } from './theme/DensityContext'
import { CommandPalette, StatusBar, TopBar } from './components/qt'
import { HOME_ITEM, NAV_GROUPS, findNavGroup, findNavItem, type NavItem } from './nav/navigation'
import { markRouteVisited } from './lib/onboarding'
import {
  pushRecent,
  readFavorites,
  readRecent,
  readSidebarCollapsed,
  toggleFavorite,
  writeSidebarCollapsed,
} from './lib/shell'
import { fetchIndices, fetchSourceStatus, type IndexQuote, type SourceStatus } from './api/market'
import { fetchDataJobRuns, type DataJobRun } from './api/dataJobs'

// 全部页面按路由 lazy 分割：echarts / lightweight-charts 等重组件随页面 chunk 加载，首屏只拉入口
const HomePage = lazy(() => import('./pages/HomePage'))
const StocksPage = lazy(() => import('./pages/StocksPage'))
const AnalysisPage = lazy(() => import('./pages/AnalysisPage'))
const ScreenPage = lazy(() => import('./pages/ScreenPage'))
const BacktestPage = lazy(() => import('./pages/BacktestPage'))
const StockDetailPage = lazy(() => import('./pages/StockDetailPage'))
const FeatureIntroPage = lazy(() => import('./pages/FeatureIntroPage'))
const HeatmapPage = lazy(() => import('./pages/HeatmapPage'))
const PatternScreenPage = lazy(() => import('./pages/PatternScreenPage'))
const MoneyflowPage = lazy(() => import('./pages/MoneyflowPage'))
const MarketBriefPage = lazy(() => import('./pages/MarketBriefPage'))
const FinancialHealthPage = lazy(() => import('./pages/FinancialHealthPage'))
const StockRadarPage = lazy(() => import('./pages/StockRadarPage'))
const StockPanoramaPage = lazy(() => import('./pages/StockPanoramaPage'))
const DataManagementPage = lazy(() => import('./pages/DataManagementPage'))
const MlFactorIndexPage = lazy(() => import('./pages/MlFactorIndexPage'))
const StrategiesPage = lazy(() => import('./pages/StrategiesPage'))
const MlModelsPage = lazy(() => import('./pages/MlModelsPage'))
const MlScoringPage = lazy(() => import('./pages/MlScoringPage'))
const MlPortfolioPage = lazy(() => import('./pages/MlPortfolioPage'))
const MlAnalysisPage = lazy(() => import('./pages/MlAnalysisPage'))
const MlBacktestPage = lazy(() => import('./pages/MlBacktestPage'))
const MlFactorLabPage = lazy(() => import('./pages/MlFactorLabPage'))
const MlSignalLabPage = lazy(() => import('./pages/MlSignalLabPage'))
const RtIndicatorsPage = lazy(() => import('./pages/RtIndicatorsPage'))
const RtSignalsPage = lazy(() => import('./pages/RtSignalsPage'))
const RtMonitorPage = lazy(() => import('./pages/RtMonitorPage'))
const RtRiskPage = lazy(() => import('./pages/RtRiskPage'))
const RtReportsPage = lazy(() => import('./pages/RtReportsPage'))
const RtWebsocketPage = lazy(() => import('./pages/RtWebsocketPage'))
const RtAuctionPage = lazy(() => import('./pages/RtAuctionPage'))
const AiWorkbenchPage = lazy(() => import('./pages/AiWorkbenchPage'))
const Text2SqlPage = lazy(() => import('./pages/Text2SqlPage'))

const MarketDashboardPage = lazy(() => import('./pages/MarketDashboardPage'))
const WatchlistPage = lazy(() => import('./pages/WatchlistPage'))
const DragonTigerPage = lazy(() => import('./pages/DragonTigerPage'))
const LimitUpLadderPage = lazy(() => import('./pages/LimitUpLadderPage'))
const HotStocksPage = lazy(() => import('./pages/HotStocksPage'))
const ConceptAnalysisPage = lazy(() => import('./pages/ConceptAnalysisPage'))
const IndustryAnalysisPage = lazy(() => import('./pages/IndustryAnalysisPage'))
const ResearchReportsPage = lazy(() => import('./pages/ResearchReportsPage'))
const DataSourceCenterPage = lazy(() => import('./pages/DataSourceCenterPage'))
const FundCenterPage = lazy(() => import('./pages/FundCenterPage'))
const FundsListPage = lazy(() => import('./pages/FundsListPage'))
const PaperTradingPage = lazy(() => import('./pages/PaperTradingPage'))
const HkStocksPage = lazy(() => import('./pages/HkStocksPage'))
const ValuationPage = lazy(() => import('./pages/ValuationPage'))
const MoneyflowInsightsPage = lazy(() => import('./pages/MoneyflowInsightsPage'))
const PeerComparePage = lazy(() => import('./pages/PeerComparePage'))
const CorrelationPage = lazy(() => import('./pages/CorrelationPage'))
const IntradayStatsPage = lazy(() => import('./pages/IntradayStatsPage'))
const EventReplayPage = lazy(() => import('./pages/EventReplayPage'))
const HkStockDetailPage = lazy(() => import('./pages/HkStockDetailPage'))
const UsStocksPage = lazy(() => import('./pages/UsStocksPage'))
const UsStockDetailPage = lazy(() => import('./pages/UsStockDetailPage'))
const UsTerminalPage = lazy(() => import('./pages/us/UsTerminalPage'))
const UsHeatmapPage = lazy(() => import('./pages/us/UsHeatmapPage'))
const UsPortfolioPage = lazy(() => import('./pages/us/UsPortfolioPage'))
const UsMarketAnalyticsPage = lazy(() => import('./pages/us/UsMarketAnalyticsPage'))
const UsRiskAnalyticsPage = lazy(() => import('./pages/us/UsRiskAnalyticsPage'))
const UsFundAnalyticsPage = lazy(() => import('./pages/us/UsFundAnalyticsPage'))
const UsScreenerPage = lazy(() => import('./pages/us/UsScreenerPage'))
const HkMarketAnalyticsPage = lazy(() => import('./pages/hk/HkMarketAnalyticsPage'))
const HkRiskAnalyticsPage = lazy(() => import('./pages/hk/HkRiskAnalyticsPage'))
const HkScreenerPage = lazy(() => import('./pages/hk/HkScreenerPage'))
const TutorialPage = lazy(() => import('./pages/TutorialPage'))

/** 旧版 Flask 前端地址：开发态 Vite 与 Flask 不同端口，直接指向 5000；构建产物由 Flask 同源托管时为空串 */
export const OLD_SITE_BASE = import.meta.env.DEV ? 'http://127.0.0.1:5000' : ''

/** 路由切换后回到页首，避免长列表页跳转后停留在旧滚动位置 */
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

/** 全局记录页面到访轨迹，供首页新手引导判断「阅读教程/浏览行情/选股」等到达类任务 */
function RouteVisitRecorder() {
  const { pathname } = useLocation()
  useEffect(() => {
    markRouteVisited(pathname)
  }, [pathname])
  return null
}

/** 路由级渲染崩溃兜底：单页异常显示错误卡片，而不是整个应用白屏 */
class RouteErrorBoundary extends Component<{ children: ReactNode }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="qt-page">
        <div className="qt-panel">
          <div className="qt-panel-body">
            <h5 style={{ fontSize: 14, margin: '0 0 6px' }}>页面渲染出错</h5>
            <p style={{ color: 'hsl(var(--qt-fg-2))', wordBreak: 'break-all', fontSize: 12, margin: '0 0 10px' }}>
              {this.state.error.message || '未知错误'}
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="qt-btn primary" onClick={() => this.setState({ error: null })}>
                重试
              </button>
              <button type="button" className="qt-btn" onClick={() => window.location.reload()}>
                刷新页面
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }
}

/** lazy 路由 chunk 加载期间的占位，避免整片空白 */
function RouteFallback() {
  return (
    <div className="route-fallback" role="status">
      <div className="qt-spinner" aria-hidden />
      <span className="qt-sr-only">加载中...</span>
    </div>
  )
}

function LazyRoute({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>
}

/** 侧栏单条入口（带收藏星标） */
function NavRow({
  item,
  favorite,
  onToggleFavorite,
}: {
  item: NavItem
  favorite: boolean
  onToggleFavorite: () => void
}) {
  return (
    <div className="qt-nav-row">
      <NavLink
        to={item.to}
        end={item.end}
        title={item.label}
        className={({ isActive }) => 'qt-nav-link' + (isActive ? ' active' : '')}
      >
        <span className="ico">
          <item.icon size={13} strokeWidth={1.8} aria-hidden />
        </span>
        <span className="truncate">{item.label}</span>
      </NavLink>
      <button
        type="button"
        className={'qt-nav-fav' + (favorite ? ' on' : '')}
        onClick={onToggleFavorite}
        title={favorite ? '取消收藏' : '收藏到侧栏顶部'}
        aria-label={favorite ? '取消收藏' : '收藏'}
      >
        <Star size={11} fill={favorite ? 'currentColor' : 'none'} />
      </button>
    </div>
  )
}

function Shell() {
  const location = useLocation()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => readSidebarCollapsed())
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites())
  const [recent, setRecent] = useState<string[]>(() => readRecent())
  const [sourceStatus, setSourceStatus] = useState<SourceStatus | null>(null)
  const [indices, setIndices] = useState<IndexQuote[]>([])
  const [latency, setLatency] = useState<number | null>(null)
  const [jobRun, setJobRun] = useState<DataJobRun | null>(null)

  const currentGroup = useMemo(() => findNavGroup(location.pathname), [location.pathname])
  const [openGroups, setOpenGroups] = useState<string[]>(() =>
    currentGroup ? [currentGroup.label] : ['行情'],
  )

  // 只在路由变化时展开所在分组：若监听 openGroups 自身，用户手动折叠后会被立刻复原
  const lastPathRef = useRef(location.pathname)
  useEffect(() => {
    if (location.pathname === lastPathRef.current) return
    lastPathRef.current = location.pathname
    if (!currentGroup) return
    setOpenGroups((groups) =>
      groups.includes(currentGroup.label) ? groups : [...groups, currentGroup.label],
    )
  }, [currentGroup, location.pathname])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && key === 'k') {
        event.preventDefault()
        setPaletteOpen(true)
      } else if ((event.metaKey || event.ctrlKey) && key === 'b') {
        event.preventDefault()
        setCollapsed((value) => {
          writeSidebarCollapsed(!value)
          return !value
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    setRecent(pushRecent(location.pathname))
  }, [location.pathname])

  useEffect(() => {
    setMobileNavOpen(false)
  }, [location.pathname])

  useEffect(() => {
    let alive = true
    const load = () => {
      const started = performance.now()
      fetchSourceStatus()
        .then((data) => {
          if (alive) setSourceStatus(data)
        })
        .catch(() => {})
        .finally(() => {
          if (alive) setLatency(Math.round(performance.now() - started))
        })
      fetchIndices()
        .then((data) => {
          if (alive) setIndices(data.indices ?? [])
        })
        .catch(() => {})
      fetchDataJobRuns(3)
        .then((data) => {
          if (alive) setJobRun(data.runs?.[0] ?? null)
        })
        .catch(() => {})
    }
    load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  const toggleGroup = (label: string) => {
    setOpenGroups((groups) =>
      groups.includes(label) ? groups.filter((item) => item !== label) : [...groups, label],
    )
  }

  const onToggleFavorite = (path: string) => {
    setFavorites(toggleFavorite(path))
  }

  const groups = collapsed
    ? NAV_GROUPS.filter((group) => group.label === currentGroup?.label)
    : NAV_GROUPS

  return (
    <div className="qt-shell">
      <ScrollToTop />
      <RouteVisitRecorder />
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        onToggleSidebar={() => {
          if (window.matchMedia('(max-width: 860px)').matches) {
            setMobileNavOpen(true)
            return
          }
          setCollapsed((value) => {
            writeSidebarCollapsed(!value)
            return !value
          })
        }}
        sourceStatus={sourceStatus}
        indices={indices}
      />

      <div className="qt-body">
        <nav
          className={'qt-sidebar' + (collapsed ? ' collapsed' : '') + (mobileNavOpen ? ' drawer' : '')}
          aria-label="主导航"
        >
        <div className="qt-nav-section">
          <NavRow
            item={HOME_ITEM}
            favorite={favorites.includes(HOME_ITEM.to)}
            onToggleFavorite={() => onToggleFavorite(HOME_ITEM.to)}
          />
        </div>

        {favorites.length > 0 ? (
          <div className="qt-nav-section">
            {!collapsed ? (
              <div className="qt-nav-head">
                <span>收藏</span>
                <span className="count">{favorites.length}</span>
              </div>
            ) : null}
            {favorites.map((path) => {
              const item = findNavItem(path)
              if (!item) return null
              return (
                <NavRow
                  key={path}
                  item={item}
                  favorite
                  onToggleFavorite={() => onToggleFavorite(path)}
                />
              )
            })}
          </div>
        ) : null}

        {!collapsed && recent.length > 0 ? (
          <div className="qt-nav-section">
            <div className="qt-nav-head">
              <span>最近访问</span>
              <span className="count">{recent.length}</span>
            </div>
            {recent.slice(0, 4).map((path) => {
              const item = findNavItem(path)
              if (!item) return null
              return (
                <NavRow
                  key={path}
                  item={item}
                  favorite={favorites.includes(path)}
                  onToggleFavorite={() => onToggleFavorite(path)}
                />
              )
            })}
          </div>
        ) : null}

        {groups.map((group) => {
          // 收起为图标栏时始终展示当前分组入口，避免折叠后侧栏空白
          const open = collapsed || openGroups.includes(group.label)
          let lastSection = ''
          return (
            <div className="qt-nav-section" key={group.label}>
              {!collapsed ? (
                <button
                  type="button"
                  className="qt-nav-head"
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={open}
                >
                  <span>{group.label}</span>
                  <span className="count">
                    {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  </span>
                </button>
              ) : null}
              {open
                ? group.items.map((item) => {
                    const showSection = Boolean(item.section) && item.section !== lastSection
                    if (item.section) lastSection = item.section
                    return (
                      <div key={item.to}>
                        {showSection ? <div className="qt-nav-sub">{item.section}</div> : null}
                        <NavRow
                          item={item}
                          favorite={favorites.includes(item.to)}
                          onToggleFavorite={() => onToggleFavorite(item.to)}
                        />
                      </div>
                    )
                  })
                : null}
            </div>
          )
        })}
        </nav>

        <main className="qt-main">
          <RouteErrorBoundary>
            <Routes>
            <Route path="/" element={<LazyRoute><HomePage /></LazyRoute>} />
            <Route path="/tutorial" element={<LazyRoute><TutorialPage /></LazyRoute>} />
            <Route path="/stocks" element={<LazyRoute><StocksPage /></LazyRoute>} />
            <Route path="/stock/:tsCode" element={<LazyRoute><StockDetailPage /></LazyRoute>} />
            <Route path="/analysis" element={<LazyRoute><AnalysisPage /></LazyRoute>} />
            <Route path="/screen" element={<LazyRoute><ScreenPage /></LazyRoute>} />
            <Route path="/backtest" element={<LazyRoute><BacktestPage /></LazyRoute>} />
            <Route path="/heatmap" element={<LazyRoute><HeatmapPage /></LazyRoute>} />
            <Route path="/pattern-screen" element={<LazyRoute><PatternScreenPage /></LazyRoute>} />
            <Route path="/moneyflow" element={<LazyRoute><MoneyflowPage /></LazyRoute>} />
            <Route path="/insights/valuation" element={<LazyRoute><ValuationPage /></LazyRoute>} />
            <Route path="/insights/moneyflow" element={<LazyRoute><MoneyflowInsightsPage /></LazyRoute>} />
            <Route path="/insights/peer" element={<LazyRoute><PeerComparePage /></LazyRoute>} />
            <Route path="/insights/correlation" element={<LazyRoute><CorrelationPage /></LazyRoute>} />
            <Route path="/insights/intraday" element={<LazyRoute><IntradayStatsPage /></LazyRoute>} />
            <Route path="/insights/events" element={<LazyRoute><EventReplayPage /></LazyRoute>} />
            <Route path="/market-brief" element={<LazyRoute><MarketBriefPage /></LazyRoute>} />
            <Route path="/financial-health" element={<LazyRoute><FinancialHealthPage /></LazyRoute>} />
            <Route path="/stock-radar" element={<LazyRoute><StockRadarPage /></LazyRoute>} />
            <Route path="/stock-panorama" element={<LazyRoute><StockPanoramaPage /></LazyRoute>} />
            <Route path="/feature-intro" element={<LazyRoute><FeatureIntroPage /></LazyRoute>} />
            <Route path="/data-management" element={<LazyRoute><DataManagementPage /></LazyRoute>} />
            <Route
              path="/market/dashboard"
              element={
                <LazyRoute>
                  <MarketDashboardPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/watchlist"
              element={
                <LazyRoute>
                  <WatchlistPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/dragon-tiger"
              element={
                <LazyRoute>
                  <DragonTigerPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/limit-up"
              element={
                <LazyRoute>
                  <LimitUpLadderPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/hot"
              element={
                <LazyRoute>
                  <HotStocksPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/concepts"
              element={
                <LazyRoute>
                  <ConceptAnalysisPage />
                </LazyRoute>
              }
            />
            <Route
              path="/market/industries"
              element={
                <LazyRoute>
                  <IndustryAnalysisPage />
                </LazyRoute>
              }
            />
            <Route
              path="/research"
              element={
                <Suspense fallback={null}>
                  <ResearchReportsPage />
                </Suspense>
              }
            />
            <Route
              path="/funds"
              element={
                <LazyRoute>
                  <FundsListPage />
                </LazyRoute>
              }
            />
            <Route
              path="/paper-trading"
              element={
                <LazyRoute>
                  <PaperTradingPage />
                </LazyRoute>
              }
            />
            <Route
              path="/hk"
              element={
                <LazyRoute>
                  <HkStocksPage />
                </LazyRoute>
              }
            />
            <Route
              path="/hk/:symbol"
              element={
                <LazyRoute>
                  <HkStockDetailPage />
                </LazyRoute>
              }
            />
            <Route path="/hk/analytics/market" element={<LazyRoute><HkMarketAnalyticsPage /></LazyRoute>} />
            <Route path="/hk/analytics/risk" element={<LazyRoute><HkRiskAnalyticsPage /></LazyRoute>} />
            <Route path="/hk/screener" element={<LazyRoute><HkScreenerPage /></LazyRoute>} />
            <Route
              path="/us"
              element={
                <LazyRoute>
                  <UsStocksPage />
                </LazyRoute>
              }
            />
            <Route path="/us/terminal" element={<LazyRoute><UsTerminalPage /></LazyRoute>} />
            <Route path="/us/heatmap" element={<LazyRoute><UsHeatmapPage /></LazyRoute>} />
            <Route path="/us/portfolio" element={<LazyRoute><UsPortfolioPage /></LazyRoute>} />
            <Route path="/us/analytics/market" element={<LazyRoute><UsMarketAnalyticsPage /></LazyRoute>} />
            <Route path="/us/analytics/risk" element={<LazyRoute><UsRiskAnalyticsPage /></LazyRoute>} />
            <Route path="/us/analytics/fund" element={<LazyRoute><UsFundAnalyticsPage /></LazyRoute>} />
            <Route path="/us/screener" element={<LazyRoute><UsScreenerPage /></LazyRoute>} />
            <Route
              path="/us/:symbol"
              element={
                <LazyRoute>
                  <UsStockDetailPage />
                </LazyRoute>
              }
            />
            <Route
              path="/fund/:thscode"
              element={
                <LazyRoute>
                  <FundCenterPage />
                </LazyRoute>
              }
            />
            <Route
              path="/datasources"
              element={
                <LazyRoute>
                  <DataSourceCenterPage />
                </LazyRoute>
              }
            />
            <Route path="/ml-factor" element={<LazyRoute><MlFactorIndexPage /></LazyRoute>} />
            <Route path="/ml-factor/strategies" element={<LazyRoute><StrategiesPage /></LazyRoute>} />
            <Route path="/ml-factor/models" element={<LazyRoute><MlModelsPage /></LazyRoute>} />
            <Route path="/ml-factor/scoring" element={<LazyRoute><MlScoringPage /></LazyRoute>} />
            <Route path="/ml-factor/portfolio" element={<LazyRoute><MlPortfolioPage /></LazyRoute>} />
            <Route path="/ml-factor/analysis" element={<LazyRoute><MlAnalysisPage /></LazyRoute>} />
            <Route path="/ml-factor/backtest" element={<LazyRoute><MlBacktestPage /></LazyRoute>} />
            <Route path="/ml-factor/factor-lab" element={<LazyRoute><MlFactorLabPage /></LazyRoute>} />
            <Route path="/ml-factor/signal-lab" element={<LazyRoute><MlSignalLabPage /></LazyRoute>} />
            <Route path="/realtime-analysis/indicators" element={<LazyRoute><RtIndicatorsPage /></LazyRoute>} />
            <Route path="/realtime-analysis/signals" element={<LazyRoute><RtSignalsPage /></LazyRoute>} />
            <Route path="/realtime-analysis/monitor" element={<LazyRoute><RtMonitorPage /></LazyRoute>} />
            <Route path="/realtime-analysis/auction" element={<LazyRoute><RtAuctionPage /></LazyRoute>} />
            <Route path="/realtime-analysis/risk" element={<LazyRoute><RtRiskPage /></LazyRoute>} />
            <Route path="/realtime-analysis/reports" element={<LazyRoute><RtReportsPage /></LazyRoute>} />
            <Route path="/realtime-analysis/websocket" element={<LazyRoute><RtWebsocketPage /></LazyRoute>} />
            <Route path="/ai-workbench" element={<LazyRoute><AiWorkbenchPage /></LazyRoute>} />
            <Route path="/text2sql" element={<LazyRoute><Text2SqlPage /></LazyRoute>} />
            <Route path="*" element={<LazyRoute><HomePage /></LazyRoute>} />
            </Routes>
          </RouteErrorBoundary>
        </main>
      </div>

      {mobileNavOpen ? (
        <div className="qt-drawer-backdrop" onClick={() => setMobileNavOpen(false)} />
      ) : null}

      <StatusBar sourceStatus={sourceStatus} routePath={location.pathname} latency={latency} jobRun={jobRun} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <DensityProvider>
        <Shell />
      </DensityProvider>
    </ThemeProvider>
  )
}
