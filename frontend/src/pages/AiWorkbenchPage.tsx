import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  deleteAiSaved,
  deleteSavedStrategy,
  fetchAiMessages,
  fetchAiSaved,
  fetchAiSessions,
  fetchAiStatus,
  fetchSavedStrategies,
  saveAiBoard,
  saveAiQuery,
  streamAiChat,
  deleteAiSession,
  type AiBoard,
  type AiMessage,
  type AiSavedQuery,
  type AiSession,
  type AiStatus,
  type SavedStrategy,
} from '../api/ai'
import { EmptyState } from '../components/qt/States'
import StrategyCard from '../components/ai/StrategyCard'
import { formatDateTime } from '../utils/format'
import { PageShell } from '../components/qt/PageShell'
import { Brain, Crosshair, FileText, MessageSquare } from 'lucide-react'

interface ToolCallView {
  callId: string
  name: string
  args: Record<string, unknown>
  ok?: boolean
  result?: unknown
  durationMs?: number
  running: boolean
}

interface ChatItem {
  role: 'user' | 'assistant'
  content: string
  tools?: ToolCallView[]
}

const QUICK_QUESTIONS = ['今天市场整体表现如何？', '查看 000001.SZ 最新行情', '帮我算一下近5日涨幅前列的股票', '构建大宽表', '现在有哪些自定义因子？', '创业板今天的成交额']

/** 轻量 markdown 渲染：代码块/行内代码/粗体/表格/换行（与旧版口径一致） */
function renderMarkdown(text: string): React.ReactElement {
  const blocks: React.ReactElement[] = []
  const parts = text.split(/```/)
  parts.forEach((part, idx) => {
    if (idx % 2 === 1) {
      const [maybeLang, ...rest] = part.split('\n')
      const code = rest.join('\n') || maybeLang
      blocks.push(
        <pre key={`code-${idx}`} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', overflowX: 'auto', fontSize: 12.5, margin: '8px 0' }}>
          <code>{code}</code>
        </pre>,
      )
      return
    }
    // 表格（简化：连续 | 行）
    const lines = part.split('\n')
    const tableLines = lines.filter((l) => l.trim().startsWith('|') && l.trim().endsWith('|'))
    if (tableLines.length >= 2) {
      const parse = (l: string) => l.trim().slice(1, -1).split('|').map((c) => c.trim())
      const head = parse(tableLines[0])
      const body = tableLines.slice(1).filter((l) => !/^\|[\s:|-]+\|$/.test(l.trim())).map(parse)
      blocks.push(
        <div key={`tbl-${idx}`} className="qt-table-wrap" style={{ margin: '8px 0', maxHeight: 260 }}>
          <table className="qt-table">
            <thead>
              <tr>
                {head.map((h, i) => (
                  <th key={i}>{inline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, ri) => (
                <tr key={ri}>
                  {row.map((c, ci) => (
                    <td key={ci}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      const rest = lines.filter((l) => !tableLines.includes(l)).join('\n')
      if (rest.trim()) blocks.push(<p key={`txt-${idx}`} style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{inline(rest)}</p>)
      return
    }
    if (part.trim()) blocks.push(<p key={`txt-${idx}`} style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{inline(part)}</p>)
  })
  return <>{blocks}</>
}

function inline(text: string): React.ReactElement {
  const html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--surface-2);padding:1px 5px;border-radius:4px;font-size:0.92em">$1</code>')
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}

export default function AiWorkbenchPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [allowActions, setAllowActions] = useState(() => localStorage.getItem('aiAllowActions') === '1')
  const [sessions, setSessions] = useState<AiSession[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [items, setItems] = useState<ChatItem[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [errorHint, setErrorHint] = useState<string | null>(null)
  const abortRef = useRef<((reason?: string) => void) | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const chatScrollRef = useRef<HTMLDivElement | null>(null)
  // 聊天列高度按「视口底 - 列在文档中的实际起点」动态计算：
  // 固定 calc(100vh-24px) 会忽略页头高度，初始把输入框顶到折叠线以下
  const chatColRef = useRef<HTMLDivElement | null>(null)
  const [chatColH, setChatColH] = useState<number | undefined>(undefined)
  // 吸底跟随：用户在底部附近时才自动滚，上翻回看即停止，不再拽滚动条
  const stickBottomRef = useRef(true)

  useLayoutEffect(() => {
    const el = chatColRef.current
    if (!el) return
    const calc = () => {
      const rect = el.getBoundingClientRect()
      const docTop = rect.top + window.scrollY
      setChatColH(Math.max(420, window.innerHeight - docTop - 12))
    }
    calc()
    window.addEventListener('resize', calc)
    return () => window.removeEventListener('resize', calc)
  }, [])
  // 沉淀：看板 + 常用查询 + 已存策略
  const [boards, setBoards] = useState<AiBoard[]>([])
  const [savedQueries, setSavedQueries] = useState<AiSavedQuery[]>([])
  const [strategies, setStrategies] = useState<SavedStrategy[]>([])

  const refreshSaved = () => {
    fetchAiSaved().then((r) => {
      setBoards(r.boards)
      setSavedQueries(r.queries)
    })
    fetchSavedStrategies().then(setStrategies)
  }

  useEffect(() => {
    localStorage.setItem('aiAllowActions', allowActions ? '1' : '0')
  }, [allowActions])

  const refreshMeta = () => {
    fetchAiStatus().then(setStatus)
    fetchAiSessions().then(setSessions)
    refreshSaved()
  }
  useEffect(refreshMeta, [])

  useEffect(() => {
    // 只在用户处于底部附近时跟随滚动；用容器 scrollTo 只滚聊天区，不带动整个页面
    if (!stickBottomRef.current) return
    const el = chatScrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [items, streamText])

  const onChatScroll = () => {
    const el = chatScrollRef.current
    if (!el) return
    stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  }

  const openSession = async (id: string) => {
    setSessionId(id)
    setErrorHint(null)
    setStreamText('')
    try {
      const msgs: AiMessage[] = await fetchAiMessages(id)
      const chat: ChatItem[] = []
      let current: ChatItem | null = null
      for (const m of msgs) {
        if (m.role === 'user') {
          if (current) chat.push(current)
          current = { role: 'assistant', content: '', tools: [] }
          chat.push({ role: 'user', content: m.content })
        } else if (m.role === 'tool' && current) {
          current.tools = current.tools ?? []
          current.tools.push({
            callId: `h-${current.tools.length}`,
            name: m.tool_name ?? 'tool',
            args: m.tool_args ?? {},
            ok: m.tool_ok,
            result: m.tool_result,
            durationMs: m.duration_ms,
            running: false,
          })
        } else if (m.role === 'assistant') {
          if (!current) current = { role: 'assistant', content: '', tools: [] }
          current.content += (current.content ? '\n' : '') + m.content
        }
      }
      if (current) chat.push(current)
      setItems(chat)
    } catch {
      setItems([])
    }
  }

  const newChat = () => {
    setSessionId(null)
    setItems([])
    setStreamText('')
    setErrorHint(null)
  }

  const removeSession = async (id: string) => {
    try {
      await deleteAiSession(id)
      if (sessionId === id) newChat()
      refreshMeta()
    } catch {
      // 删除失败静默
    }
  }

  const send = (text?: string) => {
    const message = (text ?? input).trim()
    if (!message || streaming) return
    stickBottomRef.current = true // 发送新消息时恢复吸底跟随
    setInput('')
    setErrorHint(null)
    setItems((prev) => [...prev, { role: 'user', content: message }])
    setStreaming(true)
    setStreamText('')
    let assistant = ''
    const tools: ToolCallView[] = []

    const abort = streamAiChat(
      { session_id: sessionId, message, allow_actions: allowActions },
      {
        onSession: (id) => {
          if (!sessionId) setSessionId(id)
        },
        onToken: (content) => {
          assistant += content
          setStreamText(assistant)
        },
        onToolCall: (name, args, callId) => {
          tools.push({ callId, name, args, running: true })
          setStreamText(assistant)
        },
        onToolResult: (callId, ok, result, durationMs) => {
          const tool = tools.find((t) => t.callId === callId)
          if (tool) {
            tool.ok = ok
            tool.result = result
            tool.durationMs = durationMs
            tool.running = false
          }
        },
        onDone: () => {
          setItems((prev) => [...prev, { role: 'assistant', content: assistant, tools: [...tools] }])
          setStreamText('')
          setStreaming(false)
          refreshMeta()
        },
        onError: (msg) => {
          setErrorHint(msg)
          if (assistant.trim() || tools.length > 0) {
            setItems((prev) => [...prev, { role: 'assistant', content: assistant, tools: [...tools] }])
          }
          setStreamText('')
          setStreaming(false)
          refreshMeta()
        },
      },
    )
    abortRef.current = abort
  }

  // 跨页带入的提问（策略管理页「让AI深入分析此结果」等）：到达后自动发送并清掉 state 防重复
  const routedPrompt = (location.state as { prompt?: string } | null)?.prompt
  useEffect(() => {
    if (!routedPrompt) return
    navigate('/ai-workbench', { replace: true, state: null }) as void
    send(routedPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routedPrompt])

  const stop = () => {
    abortRef.current?.('user-stop')
    setStreaming(false)
    if (streamText.trim() || items.length >= 0) {
      setItems((prev) => [...prev, { role: 'assistant', content: streamText + '\n\n（已停止生成）' }])
      setStreamText('')
    }
  }

  const saveCurrentQuery = async () => {
    const prompt = input.trim()
    if (!prompt) return
    try {
      await saveAiQuery(prompt)
      setInput('')
      refreshSaved()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '保存失败')
    }
  }

  const saveBoardFromAnswer = async (content: string) => {
    const title = window.prompt('看板标题：', content.trim().slice(0, 24) || 'AI 分析')
    if (!title) return
    try {
      await saveAiBoard(title, content)
      refreshSaved()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '保存失败')
    }
  }

  const removeSaved = async (kind: 'boards' | 'queries', id: string) => {
    try {
      await deleteAiSaved(kind, id)
      refreshSaved()
    } catch {
      // 静默
    }
  }

  const removeStrategy = async (name: string) => {
    try {
      await deleteSavedStrategy(name)
      refreshSaved()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '删除失败')
    }
  }

  const statusChips = useMemo(
    () => [
      { label: `模型 · ${status?.llm.configured ? (status.llm.model ?? '已配置') : '未配置'}`, ok: status?.llm.configured },
      { label: `Tushare · ${status?.tushare_token_configured ? '已配置' : '未配置'}`, ok: status?.tushare_token_configured },
      { label: `宽表 · ${status?.wide_table.exists ? (status.wide_table.wide_table_date ?? '存在') : '缺失'}`, ok: status?.wide_table.exists },
    ],
    [status],
  )

  return (
    <PageShell
      title="AI 工作台"
    >
      <div className="qt-grid">
      {/* 会话列表 + 看板 */}
      <div className="qt-col-12 qt-col-lg-3">
        <div className="qt-flex qt-flex-col gap-3 qt-h-full">
        <div className="qt-panel">
          <div className="qt-panel-head">
            <h6 className="qt-panel-title">
              <span className="kicker" />
              会话
            </h6>
            <button type="button" className="qt-btn accent qt-btn-sm" onClick={newChat}>
              + 新对话
            </button>
          </div>
          <div className="qt-panel-body qt-flex qt-flex-col gap-2" style={{ maxHeight: 620, overflowY: 'auto' }}>
            {sessions.map((s) => (
              <div
                key={s.id}
                className={`qt-list-item qt-flex qt-items-center gap-2 ${sessionId === s.id ? 'active' : ''}`}
                style={{ background: sessionId === s.id ? undefined : 'var(--surface-2)', border: '1px solid var(--border)', cursor: 'pointer' }}
                onClick={() => openSession(s.id)}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{formatDateTime(s.updated_at)}</div>
                </div>
                <button
                  type="button"
                  className="qt-btn danger qt-btn-sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeSession(s.id)
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            {sessions.length === 0 && <EmptyState icon={MessageSquare} title="暂无历史会话" />}
          </div>
        </div>

        <div className="qt-panel">
          <div className="qt-panel-head">
            <h6 className="qt-panel-title">
              <span className="kicker" />
              看板
              <span className="qt-chip">{boards.length}</span>
            </h6>
          </div>
          <div className="qt-panel-body qt-flex qt-flex-col gap-2" style={{ maxHeight: 320, overflowY: 'auto' }}>
            {boards.length === 0 && (
              <EmptyState icon={FileText} title="点击 AI 回复下方的「存为看板」沉淀分析结论" />
            )}
            {boards.map((b) => (
              <details key={b.id} className="p-2 rounded" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <summary style={{ fontSize: 12.5, cursor: 'pointer' }} className="qt-flex qt-items-center gap-1">
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
                  <button
                    type="button"
                    className="qt-btn p-0 border-0 qt-text-faint"
                    style={{ fontSize: 11 }}
                    onClick={(e) => {
                      e.preventDefault()
                      removeSaved('boards', b.id)
                    }}
                  >
                    ×
                  </button>
                </summary>
                <div style={{ fontSize: 12.5, maxHeight: 300, overflowY: 'auto' }}>{renderMarkdown(b.content)}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>{b.created_at}</div>
              </details>
            ))}
          </div>
        </div>

        <div className="qt-panel">
          <div className="qt-panel-head">
            <h6 className="qt-panel-title">
              <span className="kicker" />
              已存策略
              <span className="qt-chip">{strategies.length}</span>
            </h6>
          </div>
          <div className="qt-panel-body qt-flex qt-flex-col gap-2" style={{ maxHeight: 420, overflowY: 'auto' }}>
            {strategies.length === 0 && (
              <EmptyState icon={Crosshair} title="对话中说「把这个策略保存为 xx」即可沉淀" />
            )}
            {strategies.map((s) => (
              <StrategyCard
                key={`${s.name}-${s.version}`}
                strategy={s}
                onAskAi={(p) => setInput(p)}
                onChanged={refreshSaved}
                onDelete={removeStrategy}
              />
            ))}
          </div>
        </div>
        </div>
      </div>

      {/* 聊天区：sticky 长驻视口并撑满屏高——左栏滚动时输入框不跟随页面滚走，且贴近视口底部 */}
      <div
        ref={chatColRef}
        className="qt-col-12 qt-col-lg-9"
        style={{
          position: 'sticky',
          top: 12,
          alignSelf: 'start',
          height: chatColH,
          display: 'flex',
        }}
      >
        <div className="qt-panel qt-h-full qt-w-full qt-flex qt-flex-col">
          <div className="qt-panel-head flex-wrap">
            <div className="qt-flex gap-2 flex-wrap">
              {statusChips.map((c) => (
                <span key={c.label} className={`qt-chip ${c.ok ? 'ok' : 'warn'}`} style={{ fontSize: 11 }}>
                  {c.label}
                </span>
              ))}
            </div>
            <label className="qt-flex qt-items-center gap-2" style={{ fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" className="qt-check mt-0" checked={allowActions} onChange={(e) => setAllowActions(e.target.checked)} />
              操作模式（允许执行数据任务）
            </label>
          </div>
          <div className="qt-panel-body qt-flex qt-flex-col flex-grow-1" style={{ minHeight: 0 }}>
            {errorHint && <div className="qt-alert-note mb-2">⚠️ {errorHint}</div>}
            <div ref={chatScrollRef} onScroll={onChatScroll} className="flex-grow-1" style={{ overflowY: 'auto', paddingRight: 4 }}>
              {items.length === 0 && !streaming && (
                <>
                  <EmptyState icon={Brain} title="向 AI 助手提问，支持查数据、更新数据、算因子等工具调用" />
                  {savedQueries.length > 0 && (
                    <div className="qt-flex gap-2 flex-wrap qt-justify-center mt-2">
                      {savedQueries.slice(0, 8).map((q) => (
                        <span key={q.id} className="qt-chip qt-flex qt-items-center gap-1" style={{ cursor: 'pointer' }}>
                          <button type="button" className="qt-btn p-0 border-0" style={{ fontSize: 12 }} onClick={() => setInput(q.prompt)}>
                            ⭐ {q.title}
                          </button>
                          <button type="button" className="qt-btn p-0 border-0 qt-text-faint" style={{ fontSize: 11 }} onClick={() => removeSaved('queries', q.id)}>
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="qt-flex gap-2 flex-wrap qt-justify-center mt-2">
                    {QUICK_QUESTIONS.map((q) => (
                      <button key={q} type="button" className="qt-chip" style={{ cursor: 'pointer' }} onClick={() => send(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {items.map((item, i) => (
                <div key={i} className={`qt-flex mb-3 ${item.role === 'user' ? 'qt-justify-end' : 'qt-justify-start'}`}>
                  <div
                    className="p-3 rounded"
                    style={{
                      maxWidth: '86%',
                      background: item.role === 'user' ? 'linear-gradient(135deg, var(--accent), var(--accent-2))' : 'var(--surface-2)',
                      color: item.role === 'user' ? '#fff' : 'var(--text)',
                      border: item.role === 'user' ? 'none' : '1px solid var(--border)',
                      fontSize: 13.5,
                    }}
                  >
                    {item.role === 'assistant' && (item.tools?.length ?? 0) > 0 && (
                      <div className="qt-flex qt-flex-col gap-1 mb-2">
                        {item.tools!.map((t) => (
                          <details key={t.callId} className="p-2 rounded" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                            <summary style={{ fontSize: 12.5, cursor: 'pointer' }}>
                              🛠 {t.name}{' '}
                              {t.running ? <span className="qt-chip accent">执行中…</span> : t.ok ? <span className="qt-chip ok">成功</span> : <span className="qt-chip err">失败</span>}
                              {t.durationMs != null && <span style={{ color: 'var(--text-faint)' }}> · {t.durationMs}ms</span>}
                            </summary>
                            <pre style={{ fontSize: 11, maxHeight: 160, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(t.args, null, 2)}</pre>
                            {t.result !== undefined && <pre style={{ fontSize: 11, maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(t.result, null, 2)}</pre>}
                          </details>
                        ))}
                      </div>
                    )}
                    {renderMarkdown(item.content)}
                    {item.role === 'assistant' && item.content.trim() && (
                      <div className="mt-2">
                        <button
                          type="button"
                          className="qt-btn qt-btn-sm"
                          style={{ fontSize: 11 }}
                          onClick={() => saveBoardFromAnswer(item.content)}
                        >
                          📄 存为看板
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {streaming && (
                <div className="qt-flex qt-justify-start mb-3">
                  <div className="p-3 rounded" style={{ maxWidth: '86%', background: 'var(--surface-2)', border: '1px solid var(--border)', fontSize: 13.5 }}>
                    {(items[items.length - 1]?.role === 'user') && streamText === '' && items[items.length - 1] && null}
                    {streamText ? renderMarkdown(streamText) : <span className="blinking">▍思考中…</span>}
                    {streamText && <span className="blinking">▍</span>}
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="qt-flex gap-2 mt-2">
              <textarea
                className="qt-input"
                rows={2}
                placeholder="输入问题…（Ctrl/Cmd + Enter 发送）"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') send()
                }}
              />
              <div className="qt-flex qt-flex-col gap-1">
                {streaming ? (
                  <button type="button" className="qt-btn danger" onClick={stop}>
                    ⏹ 停止
                  </button>
                ) : (
                  <button type="button" className="qt-btn primary" onClick={() => send()} disabled={!input.trim()}>
                    发送
                  </button>
                )}
                <button
                  type="button"
                  className="qt-btn qt-btn-sm"
                  disabled={!input.trim()}
                  title="保存当前输入为常用查询"
                  onClick={saveCurrentQuery}
                >
                  ⭐ 收藏查询
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    </PageShell>
  )
}
