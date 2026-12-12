import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect, Component, type ReactNode } from 'react'
import {
  Activity, AlarmClock, BookOpen, Bot, Brain, Briefcase, ChartCandlestick, Coins, Compass, Crosshair, Database, Dna,
   Factory, FileText, Flag, Flame, FlaskConical, Globe, HeartPulse, Home,
  LayoutDashboard, LayoutGrid, Layers, Lightbulb, List, Medal, MessageSquare, Moon, DollarSign,
  Newspaper, PieChart, Plug, Radar, Radio, Search, Shield, Star, Sun, Timer,
  TrendingUp, Trophy, Wallet, Zap,
  type LucideIcon,
} from 'lucide-react'
import { ThemeProvider, useTheme } from './theme/ThemeContext'
import { markRouteVisited } from './lib/onboarding'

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

interface NavLeaf {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

interface NavGroup {
  label: string
  items: NavLeaf[]
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: '概览',
    items: [
      { to: '/', label: '首页', icon: Home, end: true },
      { to: '/tutorial', label: '使用教程', icon: BookOpen },
    ],
  },
  {
    label: '核心分析',
    items: [
      { to: '/stocks', label: '股票列表', icon: List },
      { to: '/analysis', label: '技术分析', icon: Activity },
      { to: '/screen', label: '选股筛选', icon: Search },
    ],
  },
  {
    label: '多因子模型',
    items: [
      { to: '/ml-factor', label: '因子管理', icon: Dna, end: true },
      { to: '/ml-factor/strategies', label: '策略管理', icon: Crosshair },
      { to: '/ml-factor/models', label: '模型管理', icon: Bot },
      { to: '/ml-factor/scoring', label: '股票评分', icon: Medal },
      { to: '/ml-factor/portfolio', label: '投资组合', icon: Briefcase },
      { to: '/ml-factor/analysis', label: '分析报告', icon: PieChart },
      { to: '/ml-factor/backtest', label: '组合回测', icon: Flag },
      { to: '/ml-factor/factor-lab', label: '因子实验室', icon: FlaskConical },
      { to: '/ml-factor/signal-lab', label: '信号实验室', icon: Radio },
    ],
  },
  {
    label: '实时分析',
    items: [
      { to: '/realtime-analysis/indicators', label: '技术指标', icon: Timer },
      { to: '/realtime-analysis/signals', label: '交易信号', icon: Zap },
      { to: '/realtime-analysis/monitor', label: '实时监控', icon: Radio },
      { to: '/realtime-analysis/auction', label: '竞价与异动', icon: AlarmClock },
      { to: '/realtime-analysis/risk', label: '风险管理', icon: Shield },
      { to: '/realtime-analysis/reports', label: '报告管理', icon: FileText },
      { to: '/realtime-analysis/websocket', label: '推送管理', icon: Plug },
    ],
  },
  {
    label: '市场',
    items: [
      { to: '/market/dashboard', label: '市场看板', icon: LayoutDashboard },
      { to: '/market/watchlist', label: '自选行情', icon: Star },
      { to: '/market/limit-up', label: '连板天梯', icon: Flame },
      { to: '/market/hot', label: '热股榜单', icon: TrendingUp },
      { to: '/market/concepts', label: '概念分析', icon: Lightbulb },
      { to: '/market/industries', label: '行业分析', icon: Factory },
      { to: '/market/dragon-tiger', label: '龙虎榜', icon: Trophy },
      { to: '/funds', label: '基金列表', icon: Wallet },
      { to: '/research', label: '研报中心', icon: Newspaper },
      { to: '/paper-trading', label: '模拟盘', icon: Bot },
    ],
  },
  {
    label: '港股',
    items: [
      { to: '/hk', label: '港股行情', icon: Globe, end: true },
      { to: '/hk/analytics/market', label: '市场统计', icon: TrendingUp },
      { to: '/hk/analytics/risk', label: '个股风险', icon: Shield },
      { to: '/hk/screener', label: '港股扫描器', icon: Search },
    ],
  },
  {
    label: '美股',
    items: [
      { to: '/us', label: '美股行情', icon: DollarSign, end: true },
      { to: '/us/terminal', label: 'K线终端', icon: ChartCandlestick },
      { to: '/us/heatmap', label: '市场热力图', icon: LayoutGrid },
      { to: '/us/portfolio', label: '组合分析', icon: PieChart },
      { to: '/us/analytics/market', label: '市场统计', icon: TrendingUp },
      { to: '/us/analytics/risk', label: '个股风险', icon: Shield },
      { to: '/us/analytics/fund', label: '基本面与事件', icon: Briefcase },
      { to: '/us/screener', label: '美股扫描器', icon: Search },
    ],
  },
  {
    label: '试用工具',
    items: [
      { to: '/heatmap', label: '板块热力图', icon: LayoutGrid },
      { to: '/pattern-screen', label: '形态选股', icon: Crosshair },
      { to: '/moneyflow', label: '资金流统计', icon: Coins },
      { to: '/market-brief', label: '市场简报', icon: Newspaper },
      { to: '/financial-health', label: '财务健康', icon: HeartPulse },
      { to: '/stock-radar', label: '个股雷达', icon: Radar },
      { to: '/stock-panorama', label: '个股全景', icon: Layers },
      { to: '/feature-intro', label: '功能介绍', icon: BookOpen },
    ],
  },
  {
    label: '数据洞察',
    items: [
      { to: '/insights/valuation', label: '估值分位', icon: TrendingUp },
      { to: '/insights/moneyflow', label: '资金流深历史', icon: Coins },
      { to: '/insights/peer', label: '同业对比', icon: Layers },
      { to: '/insights/correlation', label: '组合相关性', icon: PieChart },
      { to: '/insights/intraday', label: '日内统计', icon: Timer },
      { to: '/insights/events', label: '事件复盘', icon: AlarmClock },
    ],
  },
  {
    label: 'AI 助手',
    items: [
      { to: '/ai-workbench', label: 'AI 工作台', icon: Brain },
      { to: '/text2sql', label: '智能查数', icon: MessageSquare },
    ],
  },
  {
    label: '数据',
    items: [
      { to: '/data-management', label: '数据管理', icon: Database },
      { to: '/datasources', label: '数据源中心', icon: Compass },
    ],
  },
]

/** 暂时从侧边栏隐藏的分组：路由仍可直达，恢复入口时把分组标签从这里移除即可 */
const HIDDEN_NAV_GROUPS = new Set(['试用工具'])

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
class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="page-head">
        <div className="panel">
          <div className="panel-body">
            <h5>页面渲染出错</h5>
            <p className="text-muted" style={{ wordBreak: 'break-all' }}>
              {this.state.error.message || '未知错误'}
            </p>
            <div className="d-flex gap-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => this.setState({ error: null })}>
                重试
              </button>
              <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => window.location.reload()}>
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
      <div className="spinner-border spinner-fit" aria-hidden />
      <span className="visually-hidden">加载中...</span>
    </div>
  )
}

function LazyRoute({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>
}

function Shell() {
  const { mode, toggle } = useTheme()
  return (
    <>
      <ScrollToTop />
      <RouteVisitRecorder />
      <aside className="app-sidebar">
        <NavLink className="brand" to="/">
          <span className="brand-mark">Q</span>
          <span className="brand-text">
            量化分析系统
            <small>QUANT TERMINAL</small>
          </span>
        </NavLink>
        <nav className="side-nav">
          {NAV_GROUPS.filter((group) => !HIDDEN_NAV_GROUPS.has(group.label)).map((group) => (
            <div className="side-group" key={group.label}>
              <div className="side-group-label">{group.label}</div>
              {group.items.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className="side-link">
                  <span className="ico">
                    <item.icon size={15} strokeWidth={1.8} aria-hidden />
                  </span>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button type="button" className="theme-toggle" onClick={toggle}>
            <span className="ico">{mode === 'dark' ? <Sun size={15} strokeWidth={1.8} aria-hidden /> : <Moon size={15} strokeWidth={1.8} aria-hidden />}</span>
            {mode === 'dark' ? '浅色模式' : '深色模式'}
          </button>
        </div>
      </aside>
      <div className="app-body">
        <main className="app-main">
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
    </>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <Shell />
    </ThemeProvider>
  )
}
