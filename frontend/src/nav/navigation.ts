import {
  Activity, AlarmClock, BookOpen, Bot, Brain, Briefcase, ChartCandlestick, Compass, Coins,
  Crosshair, Database, DollarSign, Dna, Factory, FileText, Flag, Flame, FlaskConical, Globe,
  HeartPulse, Home, Layers, LayoutDashboard, LayoutGrid, Lightbulb, List, Medal, MessageSquare,
  Newspaper, PieChart, Plug, Radar, Radio, Search, Shield, Star, Timer, TrendingUp, Trophy,
  Wallet, Zap,
  type LucideIcon,
} from 'lucide-react'

/** 侧栏入口 */
export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** 精确匹配（首页等） */
  end?: boolean
  /** 组内二级分区（如「行情」组下的港股 / 美股） */
  section?: string
}

/** 侧栏分组（6 组） */
export interface NavGroup {
  label: string
  items: NavItem[]
}

/** 指挥台（首页）固定在侧栏顶部 */
export const HOME_ITEM: NavItem = { to: '/', label: '指挥台', icon: Home, end: true }

export const NAV_GROUPS: NavGroup[] = [
  {
    label: '行情',
    items: [
      { to: '/stocks', label: '股票列表', icon: List },
      { to: '/market/dashboard', label: '市场看板', icon: LayoutDashboard },
      { to: '/market/watchlist', label: '自选行情', icon: Star },
      { to: '/market/hot', label: '热股榜单', icon: TrendingUp },
      { to: '/market/limit-up', label: '连板天梯', icon: Flame },
      { to: '/market/dragon-tiger', label: '龙虎榜', icon: Trophy },
      { to: '/market/concepts', label: '概念分析', icon: Lightbulb },
      { to: '/market/industries', label: '行业分析', icon: Factory },
      { to: '/heatmap', label: '板块热力图', icon: LayoutGrid },
      { to: '/moneyflow', label: '资金流统计', icon: Coins },
      { to: '/market-brief', label: '市场简报', icon: Newspaper },
      { to: '/funds', label: '基金列表', icon: Wallet },
      { to: '/research', label: '研报中心', icon: FileText },
      { to: '/hk', label: '港股行情', icon: Globe, section: '港股', end: true },
      { to: '/hk/analytics/market', label: '港股统计', icon: TrendingUp, section: '港股' },
      { to: '/hk/analytics/risk', label: '港股风险', icon: Shield, section: '港股' },
      { to: '/hk/screener', label: '港股扫描', icon: Search, section: '港股' },
      { to: '/us', label: '美股行情', icon: DollarSign, section: '美股', end: true },
      { to: '/us/terminal', label: 'K线终端', icon: ChartCandlestick, section: '美股' },
      { to: '/us/heatmap', label: '美股热力', icon: LayoutGrid, section: '美股' },
      { to: '/us/portfolio', label: '美股组合', icon: PieChart, section: '美股' },
      { to: '/us/analytics/market', label: '美股统计', icon: TrendingUp, section: '美股' },
      { to: '/us/analytics/risk', label: '美股风险', icon: Shield, section: '美股' },
      { to: '/us/analytics/fund', label: '美股基本面', icon: Briefcase, section: '美股' },
      { to: '/us/screener', label: '美股扫描', icon: Search, section: '美股' },
    ],
  },
  {
    label: '个股',
    items: [
      { to: '/analysis', label: '技术分析', icon: Activity },
      { to: '/stock-panorama', label: '个股全景', icon: Layers },
      { to: '/stock-radar', label: '个股雷达', icon: Radar },
      { to: '/insights/peer', label: '同业对比', icon: Layers },
      { to: '/financial-health', label: '财务健康', icon: HeartPulse },
      { to: '/insights/valuation', label: '估值分位', icon: TrendingUp },
      { to: '/insights/intraday', label: '日内统计', icon: Timer },
      { to: '/insights/events', label: '事件复盘', icon: AlarmClock },
    ],
  },
  {
    label: '筛选与策略',
    items: [
      { to: '/screen', label: '选股筛选', icon: Search },
      { to: '/pattern-screen', label: '形态选股', icon: Crosshair },
      { to: '/backtest', label: '回测验证', icon: FlaskConical },
      { to: '/ml-factor/strategies', label: '策略管理', icon: Crosshair },
      { to: '/paper-trading', label: '模拟盘', icon: Bot },
      { to: '/insights/correlation', label: '组合相关性', icon: PieChart },
    ],
  },
  {
    label: '因子与模型',
    items: [
      { to: '/ml-factor', label: '因子管理', icon: Dna, end: true },
      { to: '/ml-factor/factor-lab', label: '因子实验室', icon: FlaskConical },
      { to: '/ml-factor/models', label: '模型管理', icon: Bot },
      { to: '/ml-factor/scoring', label: '股票评分', icon: Medal },
      { to: '/ml-factor/portfolio', label: '投资组合', icon: Briefcase },
      { to: '/ml-factor/backtest', label: '组合回测', icon: Flag },
      { to: '/ml-factor/analysis', label: '分析报告', icon: PieChart },
      { to: '/ml-factor/signal-lab', label: '信号实验室', icon: Radio },
    ],
  },
  {
    label: '实时与风控',
    items: [
      { to: '/realtime-analysis/indicators', label: '技术指标', icon: Timer },
      { to: '/realtime-analysis/signals', label: '交易信号', icon: Zap },
      { to: '/realtime-analysis/monitor', label: '实时监控', icon: Radio },
      { to: '/realtime-analysis/auction', label: '竞价与异动', icon: AlarmClock },
      { to: '/realtime-analysis/risk', label: '风险管理', icon: Shield },
      { to: '/realtime-analysis/reports', label: '报告管理', icon: FileText },
      { to: '/realtime-analysis/websocket', label: '推送管理', icon: Plug },
      { to: '/insights/moneyflow', label: '资金流深历史', icon: Coins },
    ],
  },
  {
    label: '数据与 AI',
    items: [
      { to: '/data-management', label: '数据管理', icon: Database },
      { to: '/datasources', label: '数据源中心', icon: Compass },
      { to: '/ai-workbench', label: 'AI 工作台', icon: Brain },
      { to: '/text2sql', label: '智能查数', icon: MessageSquare },
      { to: '/tutorial', label: '使用教程', icon: BookOpen },
      { to: '/feature-intro', label: '功能介绍', icon: BookOpen },
    ],
  },
]

/** 全部入口（命令面板与收藏共用） */
export const ALL_NAV_ITEMS: NavItem[] = [HOME_ITEM, ...NAV_GROUPS.flatMap((group) => group.items)]

/** 按路径找入口 */
export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)))
}

/** 按路径找所属分组 */
export function findNavGroup(pathname: string): NavGroup | undefined {
  return NAV_GROUPS.find((group) => group.items.some((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to))))
}
