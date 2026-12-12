import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity, BookOpen, Brain, Check, ChevronRight, CircleDot, Database, RotateCcw, Search,
  Settings, Star, X, type LucideIcon,
} from 'lucide-react'
import { fetchInitStatus } from '../api/dataJobs'
import { fetchAiSessions } from '../api/ai'
import { fetchWatchlist } from '../api/market'
import type { SystemSettings } from '../api/settings'
import { readOnboardingState, resetOnboarding, setOnboardingDismissed } from '../lib/onboarding'
import { Panel } from './qt'

interface ChecklistTask {
  key: string
  icon: LucideIcon
  title: string
  desc: string
  /** true=已完成；false/null=未完成（null 含 API 失败的未知态，与首页横幅静默口径一致） */
  done: boolean | null
  /** 去完成的目标路由；onOpenSettings 场景为 null */
  to: string | null
}

const DONE_COLOR = 'hsl(var(--qt-down))'

export function OnboardingChecklist({
  settings,
  onOpenSettings,
}: {
  settings: SystemSettings | null
  onOpenSettings: () => void
}) {
  const [dismissed, setDismissed] = useState(() => readOnboardingState().dismissed)
  const [confirmReset, setConfirmReset] = useState(false)
  const [, setResetTick] = useState(0)
  const [initOk, setInitOk] = useState<boolean | null>(null)
  const [watchlistOk, setWatchlistOk] = useState<boolean | null>(null)
  const [aiOk, setAiOk] = useState<boolean | null>(null)

  useEffect(() => {
    // 数据初始化：parquet 资产健康检查
    fetchInitStatus()
      .then((d) => setInitOk(Boolean(d.status?.database?.ok)))
      .catch(() => setInitOk(null))
    // 自选股与 AI 会话有服务端痕迹即视为完成
    fetchWatchlist()
      .then((d) => setWatchlistOk((d.items?.length ?? 0) > 0))
      .catch(() => setWatchlistOk(null))
    fetchAiSessions()
      .then((sessions) => setAiOk(sessions.length > 0))
      .catch(() => setAiOk(null))
  }, [])

  // 确认态几秒后自动还原，避免一直停在「确认重置」
  useEffect(() => {
    if (!confirmReset) return
    const timer = window.setTimeout(() => setConfirmReset(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmReset])

  const state = readOnboardingState()
  const tasks: ChecklistTask[] = [
    { key: 'tutorial', icon: BookOpen, title: '阅读使用教程', desc: '图文快速了解每个页面能做什么', done: Boolean(state.visits['/tutorial']), to: '/tutorial' },
    { key: 'settings', icon: Settings, title: '配置数据源', desc: 'Tushare / 扶摇 / 大模型密钥，配置一次即可', done: settings ? settings.all_configured : null, to: null },
    { key: 'init', icon: Database, title: '完成数据初始化', desc: '一键建库下载行情、财务与因子数据', done: initOk, to: '/data-management' },
    { key: 'browse', icon: Activity, title: '浏览股票行情', desc: '股票列表与专业 K 线分析页', done: Boolean(state.visits['/stocks'] || state.visits['/analysis']), to: '/stocks' },
    { key: 'screen', icon: Search, title: '试一次选股筛选', desc: '多条件组合筛出目标股票', done: Boolean(state.visits['/screen']), to: '/screen' },
    { key: 'watchlist', icon: Star, title: '添加自选股', desc: '关注的股票加入自选，每日预警盯盘', done: watchlistOk, to: '/market/watchlist' },
    { key: 'ai', icon: Brain, title: '体验 AI 工作台', desc: '自然语言查数、选股与策略研究', done: aiOk, to: '/ai-workbench' },
  ]

  const doneCount = tasks.filter((task) => task.done === true).length
  const allDone = doneCount === tasks.length
  const percent = Math.round((doneCount / tasks.length) * 100)

  const collapse = () => {
    setOnboardingDismissed(true)
    setDismissed(true)
    setConfirmReset(false)
  }
  const expand = () => {
    setOnboardingDismissed(false)
    setDismissed(false)
    setConfirmReset(false)
  }
  // visits 存在 localStorage，重置后用 tick 触发重渲染以重算任务状态
  const resetGuide = () => {
    resetOnboarding()
    setConfirmReset(false)
    setDismissed(false)
    setResetTick((tick) => tick + 1)
  }

  // 收起后只在首页留一个小入口，不打扰
  if (dismissed) {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className="qt-btn" onClick={expand} title="重新展开新手引导">
          新手引导 {doneCount}/{tasks.length}
        </button>
      </div>
    )
  }

  return (
    <Panel
      title={allDone ? '新手引导 · 已完成' : '新手引导'}
      hint={`${doneCount}/${tasks.length}`}
      actions={
        <>
          <button type="button" className="qt-btn" style={{ height: 22 }} onClick={collapse} title="收起，之后可从首页重新展开">
            <X size={12} /> 收起
          </button>
          {confirmReset ? (
            <>
              <span style={{ fontSize: 11, color: 'hsl(var(--qt-fg-2))' }}>清空打勾重来？</span>
              <button type="button" className="qt-btn" style={{ height: 22 }} onClick={() => setConfirmReset(false)}>
                取消
              </button>
              <button type="button" className="qt-btn danger" style={{ height: 22 }} onClick={resetGuide}>
                确认重置
              </button>
            </>
          ) : (
            <button
              type="button"
              className="qt-btn"
              style={{ height: 22 }}
              onClick={() => setConfirmReset(true)}
              title="清空到访打勾，从第一步重新走一遍（数据源配置、已下载数据不受影响）"
            >
              <RotateCcw size={12} /> 重置引导
            </button>
          )}
        </>
      }
    >
      <div
        style={{
          height: 3,
          borderRadius: 2,
          background: 'hsl(var(--qt-accent) / .16)',
          overflow: 'hidden',
          marginBottom: 8,
        }}
      >
        <div style={{ height: '100%', width: `${percent}%`, background: 'hsl(var(--qt-accent))' }} />
      </div>

      {allDone ? (
        <div className="qt-alert-note">
          基本功能都已上手。更进阶的能力（因子研究、数据洞察、模拟盘）随时在左侧菜单探索，或到{' '}
          <Link to="/tutorial">使用教程</Link> 查阅各页面说明。想再练一遍？点「重置引导」从头开始。
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0 18px' }}>
          {tasks.map((task) => {
            const done = task.done === true
            return (
              <li
                key={task.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '6px 0',
                  opacity: done ? 0.55 : 1,
                  borderBottom: '1px solid hsl(var(--qt-line) / .45)',
                }}
              >
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    background: done ? 'hsl(var(--qt-down) / .14)' : 'hsl(var(--qt-accent) / .14)',
                    color: done ? DONE_COLOR : 'hsl(var(--qt-accent))',
                  }}
                  aria-hidden
                >
                  {done ? <Check size={14} strokeWidth={2.4} /> : <task.icon size={13} strokeWidth={1.9} />}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                    {task.title}
                    {task.done === false ? (
                      <span style={{ marginLeft: 6, fontWeight: 400, fontSize: 11, color: 'hsl(var(--qt-fg-3))' }}>
                        <CircleDot size={10} style={{ verticalAlign: -1 }} /> 待完成
                      </span>
                    ) : null}
                  </div>
                  <div style={{ fontSize: 11, color: 'hsl(var(--qt-fg-3))', marginTop: 1 }}>{task.desc}</div>
                </div>
                {!done && task.to ? (
                  <Link className="qt-btn" to={task.to} style={{ flexShrink: 0, height: 22 }}>
                    去完成 <ChevronRight size={12} />
                  </Link>
                ) : null}
                {!done && !task.to ? (
                  <button type="button" className="qt-btn" onClick={onOpenSettings} style={{ flexShrink: 0, height: 22 }}>
                    立即配置 <ChevronRight size={12} />
                  </button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
