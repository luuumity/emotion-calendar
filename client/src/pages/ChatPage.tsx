import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type ChatSession, type ChatMessage, type ChatProposal, type ChatShare } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { Markdown } from '../components/Markdown'

function formatTime(iso: string) {
  const d = new Date(iso)
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const URL_RE = /https?:\/\/[^\s<>"'，。；：！？、（）【】《》「」『』“”‘’]+/gi
const TRAILING_PUNCT = '.,;:!?，。；：！？、\'"”’】》」』'

type LinkChip = { url: string; domain: string; path: string }

/** 去掉误粘进来的句末标点，同时保留配对括号内的合法 URL */
function trimUrlTail(raw: string) {
  let s = raw
  for (;;) {
    const ch = s.slice(-1)
    if (!ch) break
    if (TRAILING_PUNCT.includes(ch)) {
      s = s.slice(0, -1)
      continue
    }
    if (ch === ')' && !s.includes('(')) {
      s = s.slice(0, -1)
      continue
    }
    if (ch === ']' && !s.includes('[')) {
      s = s.slice(0, -1)
      continue
    }
    break
  }
  return s
}

/** 纯本地解析，不联网、不经过模型；只用于输入框下方的可视化 */
function extractLinks(text: string): LinkChip[] {
  const seen = new Set<string>()
  const out: LinkChip[] = []
  for (const raw of text.match(URL_RE) || []) {
    let url: URL
    try {
      url = new URL(trimUrlTail(raw))
    } catch {
      continue
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
    if (seen.has(url.href)) continue
    seen.add(url.href)
    const pathname = url.pathname === '/' ? '' : url.pathname
    let path = pathname + url.search
    try {
      path = decodeURI(path)
    } catch {
      // 非法百分号编码时保留原样
    }
    out.push({ url: url.href, domain: url.hostname.replace(/^www\./, ''), path })
  }
  return out
}

export function ChatPage() {
  const { config } = useAuth()
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sending, setSending] = useState(false)
  const [input, setInput] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null)
  const [menuFor, setMenuFor] = useState<{ id: number; x: number; y: number } | null>(null)
  const [shareFor, setShareFor] = useState<ChatSession | null>(null)
  const [shareInfo, setShareInfo] = useState<ChatShare | null>(null)
  const [shareLoading, setShareLoading] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState('')
  const [copied, setCopied] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [shareIds, setShareIds] = useState<number[]>([])
  const [shareConflict, setShareConflict] = useState(false)

  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const hintTimer = useRef<number | null>(null)
  const longPressTimer = useRef<number | null>(null)
  const longPressStart = useRef<{ x: number; y: number } | null>(null)
  const longPressFired = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressItemClick = useRef(false)

  const links = useMemo(() => extractLinks(input), [input])

  function flashHint(message: string) {
    setHint(message)
    if (hintTimer.current) window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHint(null), 1600)
  }

  useEffect(() => {
    return () => {
      if (hintTimer.current) window.clearTimeout(hintTimer.current)
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current)
    }
  }, [])

  async function loadSessions() {
    try {
      const res = await api.chatSessions()
      setSessions(res.sessions)
      return res.sessions
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
      return [] as ChatSession[]
    }
  }

  async function selectSession(id: number | null) {
    setActiveId(id)
    setMessages([])
    setError(null)
    setSelecting(false)
    setSelectedIds(new Set())
    if (!id) return
    try {
      const res = await api.chatMessages(id)
      setMessages(res.messages)
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载消息失败')
    }
  }

  async function createAndSelect() {
    // 如果已经有一个还没发过消息的空会话，直接切过去，不重复建
    const existingEmpty = sessions.find((s) => s.messageCount === 0)
    if (existingEmpty) {
      if (existingEmpty.id !== activeId) {
        await selectSession(existingEmpty.id)
      }
      flashHint('已在新会话中')
      setSidebarOpen(false)
      return
    }
    try {
      const res = await api.createChatSession('新对话')
      setSessions((prev) => [res.session, ...prev])
      setActiveId(res.session.id)
      setMessages([])
      setError(null)
      setSelecting(false)
      setSelectedIds(new Set())
      setSidebarOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败')
    }
  }

  async function deleteSession(id: number) {
    setPendingDeleteId(null)
    try {
      await api.deleteChatSession(id)
      const next = sessions.filter((s) => s.id !== id)
      setSessions(next)
      if (activeId === id) {
        const fallback = next[0]?.id ?? null
        if (fallback) {
          await selectSession(fallback)
        } else {
          setActiveId(null)
          setMessages([])
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    }
  }

  function clearLongPress() {
    if (longPressTimer.current) window.clearTimeout(longPressTimer.current)
    longPressTimer.current = null
    longPressStart.current = null
    longPressFired.current = null
  }

  function openSessionMenu(id: number, x: number, y: number) {
    const MENU_W = 160
    const MENU_H = 48
    setMenuFor({
      id,
      x: Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - MENU_H - 8))
    })
  }

  function startSelecting() {
    if (!activeSession) return
    if (!selectableMessages.length) {
      flashHint('当前会话还没有可分享的内容')
      return
    }
    setSelecting(true)
    setSelectedIds(new Set())
    setSidebarOpen(false)
  }

  function exitSelecting() {
    setSelecting(false)
    setSelectedIds(new Set())
  }

  function toggleSelected(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    setSelectedIds(allSelected ? new Set() : new Set(selectableMessages.map((m) => m.id)))
  }

  function shareSelected() {
    if (!activeSession || selectedIds.size === 0) return
    const ids = selectableMessages.filter((m) => selectedIds.has(m.id)).map((m) => m.id)
    setSelecting(false)
    setSelectedIds(new Set())
    openShare(activeSession.id, ids)
  }

  async function openShare(sessionId: number, ids: number[]) {
    const target = sessions.find((s) => s.id === sessionId) || null
    setShareFor(target)
    setShareIds(ids)
    setShareInfo(null)
    setShareConflict(false)
    setShareError('')
    setCopied(false)
    setShareLoading(true)
    try {
      const res = await api.chatSessionShare(sessionId)
      const share = res.share
      setShareInfo(share)
      if (share && !share.revoked) {
        const existing = [...share.messageIds].sort((a, b) => a - b)
        const wanted = [...ids].sort((a, b) => a - b)
        setShareConflict(existing.length !== wanted.length || existing.some((id, i) => id !== wanted[i]))
      }
    } catch (e) {
      setShareError(e instanceof Error ? e.message : '读取分享失败')
    } finally {
      setShareLoading(false)
    }
  }

  async function createShare() {
    if (!shareFor) return
    setShareBusy(true)
    setShareError('')
    try {
      // 已有快照且选择不同：确认后先撤销旧链接，再按当前选择生成
      if (shareInfo && !shareInfo.revoked) {
        await api.revokeChatShare(shareInfo.id)
        setShareInfo(null)
        setShareConflict(false)
      }
      const res = await api.createChatSessionShare(shareFor.id, shareIds)
      setShareInfo(res.share)
      setSelecting(false)
      setSelectedIds(new Set())
    } catch (e) {
      setShareError(e instanceof Error ? e.message : '生成分享失败')
    } finally {
      setShareBusy(false)
    }
  }

  async function revokeShare() {
    if (!shareInfo) return
    setShareBusy(true)
    setShareError('')
    try {
      await api.revokeChatShare(shareInfo.id)
      setShareInfo(null)
      setCopied(false)
    } catch (e) {
      setShareError(e instanceof Error ? e.message : '撤销失败')
    } finally {
      setShareBusy(false)
    }
  }

  async function copyShareLink() {
    if (!shareInfo) return
    const url = `${window.location.origin}/s/${shareInfo.token}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setShareError('复制失败，请长按链接手动复制')
    }
  }

  // 长按 480ms 记为触发；松手后再弹菜单，避免菜单刚好出现在手指下方被误点
  function startLongPress(e: ReactPointerEvent<HTMLDivElement>, id: number) {
    if (e.button !== 0) return
    const x = e.clientX
    const y = e.clientY
    suppressItemClick.current = false
    clearLongPress()
    longPressStart.current = { x, y }
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null
      longPressStart.current = null
      longPressFired.current = { id, x, y }
    }, 480)
  }

  function moveLongPress(e: ReactPointerEvent<HTMLDivElement>) {
    const start = longPressStart.current
    if (!start || !longPressTimer.current) return
    if (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8) clearLongPress()
  }

  function endLongPress() {
    const fired = longPressFired.current
    clearLongPress()
    if (!fired) return
    suppressItemClick.current = true
    openSessionMenu(fired.id, fired.x, fired.y)
  }

  // 初始加载：拉列表，如果没有任何 session 就自动建一个空的新会话
  useEffect(() => {
    ;(async () => {
      const list = await loadSessions()
      if (list.length === 0) {
        const res = await api.createChatSession('新对话')
        setSessions([res.session])
        setActiveId(res.session.id)
      } else {
        // 优先回到最近一个真正有消息的会话，避免落到空的新对话上
        const target = list.find((s) => s.messageCount > 0) ?? list[0]
        await selectSession(target.id)
      }
    })()
  }, [])

  // 消息滚动到底
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, sending])

  // 输入框随内容自动增高（最多 160px）
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [input])

  async function send() {
    if (!activeId || sending) return
    const content = input.trim()
    if (!content) return
    setSending(true)
    setError(null)

    // 乐观插入 user 消息
    const optimisticUser: ChatMessage = {
      id: Date.now(),
      role: 'user',
      content,
      createdAt: new Date().toISOString()
    }
    setMessages((prev) => [...prev, optimisticUser])
    // 未确认的提议会随这条新消息作废，先在本地同步状态
    setMessages((prev) =>
      prev.map((m) =>
        m.proposals?.length
          ? { ...m, proposals: m.proposals.map((p) => (p.status === 'pending' ? { ...p, status: 'expired' } : p)) }
          : m
      )
    )
    setInput('')

    try {
      const res = await api.sendChatMessage(activeId, { content })
      // 用真实的 userMessage 替换乐观版本，追加 assistant
      setMessages((prev) => {
        const replaced = prev.map((m) => (m.id === optimisticUser.id ? res.userMessage : m))
        return [...replaced, res.assistantMessage]
      })
      // 首次发消息后后端会自动生成标题、messageCount 也会变，直接以服务端为准
      const latestList = await api.chatSessions()
      setSessions(latestList.sessions)
    } catch (e) {
      setError(e instanceof Error ? e.message : '发送失败')
      // 移除假的 user 消息
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id))
    } finally {
      setSending(false)
    }
  }

  const activeSession = useMemo(() => sessions.find((s) => s.id === activeId) || null, [sessions, activeId])
  const nonEmptySessions = useMemo(() => sessions.filter((s) => s.messageCount > 0), [sessions])
  const selectableMessages = useMemo(
    () => messages.filter((m) => m.role === 'user' || m.role === 'assistant'),
    [messages]
  )
  const allSelected = selectableMessages.length > 0 && selectedIds.size === selectableMessages.length
  const pendingDelete = useMemo(
    () => sessions.find((s) => s.id === pendingDeleteId) || null,
    [sessions, pendingDeleteId]
  )

  // 纯按钮触发发送。回车/Shift+回车都换行，符合移动端输入法直觉
  // （之前保留了 Shift+Enter=换行，Enter=发送的桌面规则；现在统一：点按钮才发）

  return (
    <div className="page chat-page">
      <div className="page-head chat-head">
        <h1 className="chat-title-inline">聊一聊</h1>
        <div className="chat-toolbar">
          <button
            type="button"
            className="ghost-btn small chat-sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="切换会话列表"
          >
            {sidebarOpen ? '收起' : '会话列表'}
          </button>
          <div className="chat-toolbar-actions">
            {config.allowPublicShare && (
            <button
              type="button"
              className="ghost-btn small chat-icon-btn"
              onClick={startSelecting}
              disabled={!activeSession || selectableMessages.length === 0 || sending || selecting}
              title="选择消息分享"
              aria-label="选择消息分享"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
            </button>
            )}
            <button
              type="button"
              className="ghost-btn small chat-new-btn"
              onClick={createAndSelect}
              title="新建对话"
              aria-label="新建对话"
            >
              ＋ 新对话
            </button>
          </div>
        </div>
      </div>

      {error && <div className="banner error">{error}</div>}
      {hint && <div className="banner info">{hint}</div>}

      <div className="chat-layout">
        {sidebarOpen && (
          <div className="chat-sidebar-overlay" onClick={() => setSidebarOpen(false)} aria-hidden />
        )}
        <aside className={'chat-session-list ' + (sidebarOpen ? 'open' : '')}>
          <div className="chat-session-head">
            <span className="chat-session-title">历史会话</span>
          </div>

          <div className="chat-sessions-scroll">
            {nonEmptySessions.length === 0 ? (
              <p className="list-empty">还没有历史会话。</p>
            ) : (
              nonEmptySessions.map((s) => (
                <div
                  key={s.id}
                  className={'chat-session-item ' + (s.id === activeId ? 'active' : '')}
                  onPointerDown={(e) => startLongPress(e, s.id)}
                  onPointerMove={moveLongPress}
                  onPointerUp={endLongPress}
                  onPointerCancel={clearLongPress}
                  onPointerLeave={clearLongPress}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    clearLongPress()
                    openSessionMenu(s.id, e.clientX, e.clientY)
                  }}
                  onClick={() => {
                    if (suppressItemClick.current) {
                      suppressItemClick.current = false
                      return
                    }
                    selectSession(s.id)
                    setSidebarOpen(false)
                  }}
                >
                  <div className="chat-session-item-main">
                    <strong>{s.title}</strong>
                    <span>{formatTime(s.updatedAt)}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          <button type="button" className="chat-memory-link" onClick={() => navigate('/settings?tab=memory')}>
            <span>长期记忆</span>
            <span aria-hidden>→</span>
          </button>
        </aside>

        <main className="chat-window">
          {!activeSession ? (
            <div className="chat-empty">
              <button type="button" className="primary-btn" onClick={createAndSelect}>
                ＋ 开启新对话
              </button>
              <p>点上面按钮就能和 Persona Agent 聊天了。</p>
            </div>
          ) : (
            <>
              {selecting && config.allowPublicShare && (
                <div className="chat-select-bar">
                  <span className="chat-select-count">已选 {selectedIds.size} 条</span>
                  <div className="chat-select-actions">
                    <button type="button" className="ghost-btn small" onClick={toggleSelectAll}>
                      {allSelected ? '取消全选' : '全选'}
                    </button>
                    <button type="button" className="ghost-btn small" onClick={exitSelecting}>
                      取消
                    </button>
                    <button
                      type="button"
                      className="primary-btn inline"
                      disabled={selectedIds.size === 0 || shareLoading}
                      onClick={shareSelected}
                    >
                      分享
                    </button>
                  </div>
                </div>
              )}

              <div className={'chat-messages' + (selecting ? ' selecting' : '')} ref={listRef}>
                {messages.length === 0 && !sending && (
                  <div className="chat-empty-inline">
                    跟懂你的 Persona Agent 聊一聊，它读过你的情绪日记、标签和过往分析。
                  </div>
                )}

                {messages.map((m) => (
                  <Bubble
                    key={m.id}
                    message={m}
                    selecting={selecting}
                    selected={selectedIds.has(m.id)}
                    onToggle={toggleSelected}
                  />
                ))}

                {sending && (
                  <div className="chat-bubble assistant loading">
                    <span className="chat-dot" />
                    <span className="chat-dot" />
                    <span className="chat-dot" />
                  </div>
                )}
              </div>

              <footer className="chat-input-area">
                {links.length > 0 && (
                  <div className="chat-link-chips" aria-label="已识别的链接">
                    {links.slice(0, 3).map((link) => (
                      <a
                        key={link.url}
                        className="chat-link-chip"
                        href={link.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        title={link.url}
                      >
                        <span className="chat-link-chip-domain">{link.domain}</span>
                        {link.path && <span className="chat-link-chip-path">{link.path}</span>}
                      </a>
                    ))}
                    {links.length > 3 && (
                      <span
                        className="chat-link-chip chat-link-chip-more"
                        title={links
                          .slice(3)
                          .map((link) => link.url)
                          .join('\n')}
                      >
                        +{links.length - 3}
                      </span>
                    )}
                  </div>
                )}
                <div className="chat-input-row">
                  <textarea
                    ref={inputRef}
                    className="chat-input"
                    rows={1}
                    placeholder="说点什么…"
                    value={input}
                    disabled={sending || selecting}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={send}
                    disabled={sending || selecting || !input.trim()}
                  >
                    {sending ? '…' : '发送'}
                  </button>
                </div>
              </footer>
            </>
          )}
        </main>
      </div>

      {menuFor && (
        <>
          <div className="chat-session-menu-backdrop" onClick={() => setMenuFor(null)} aria-hidden />
          <div
            className="chat-session-menu"
            style={{ left: menuFor.x, top: menuFor.y }}
            role="menu"
            aria-label="会话操作"
          >
            <button
              type="button"
              className="chat-session-menu-item"
              role="menuitem"
              onClick={() => {
                const id = menuFor.id
                setMenuFor(null)
                setPendingDeleteId(id)
              }}
            >
              删除该会话
            </button>
          </div>
        </>
      )}

      {pendingDelete && (
        <div className="chat-dialog-backdrop" onClick={() => setPendingDeleteId(null)}>
          <div
            className="chat-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="确认删除会话"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>删除该会话？</h3>
            <p>
              「{pendingDelete.title}」里的所有消息会一起删除，且无法恢复。
            </p>
            <div className="chat-dialog-actions">
              <button type="button" className="ghost-btn small" onClick={() => setPendingDeleteId(null)}>
                取消
              </button>
              <button type="button" className="chat-dialog-danger" onClick={() => deleteSession(pendingDelete.id)}>
                删除
              </button>
            </div>
          </div>
        </div>
      )}

      {shareFor && (
        <div className="chat-dialog-backdrop" onClick={() => setShareFor(null)}>
          <div
            className="chat-dialog share-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="分享这段对话"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>分享这段对话</h3>
            {shareLoading ? (
              <p>正在检查分享状态…</p>
            ) : shareInfo && !shareInfo.revoked && !shareConflict ? (
              <>
                <p>
                  拿到链接的人都能查看，包含已选的 {shareInfo.messageCount} 条消息。内容已冻结，不包含提议卡片和内部记录。
                </p>
                <input
                  className="share-link"
                  readOnly
                  value={`${window.location.origin}/s/${shareInfo.token}`}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div className="chat-dialog-actions">
                  <button
                    type="button"
                    className="ghost-btn small"
                    disabled={shareBusy}
                    onClick={revokeShare}
                  >
                    撤销分享
                  </button>
                  <button type="button" className="primary-btn inline" onClick={copyShareLink}>
                    {copied ? '已复制' : '复制链接'}
                  </button>
                </div>
              </>
            ) : shareConflict && shareInfo ? (
              <>
                <p>
                  这个会话已经有一条分享链接，包含 {shareInfo.messageCount} 条消息，和这次选择的不一样。
                  重新生成会让旧链接立即失效。
                </p>
                <div className="chat-dialog-actions">
                  <button type="button" className="ghost-btn small" onClick={() => setShareFor(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="primary-btn inline"
                    disabled={shareBusy}
                    onClick={createShare}
                  >
                    {shareBusy ? '生成中…' : '作废旧链接并生成'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  「{shareFor.title}」将生成一个公开链接，包含已选的 {shareIds.length} 条消息。
                  生成后内容不会随会话更新。
                </p>
                <div className="chat-dialog-actions">
                  <button type="button" className="ghost-btn small" onClick={() => setShareFor(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="primary-btn inline"
                    disabled={shareBusy}
                    onClick={createShare}
                  >
                    {shareBusy ? '生成中…' : '生成链接'}
                  </button>
                </div>
              </>
            )}
            {shareError && <p className="form-error">{shareError}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

function Bubble({
  message,
  selecting,
  selected,
  onToggle
}: {
  message: ChatMessage
  selecting: boolean
  selected: boolean
  onToggle: (id: number) => void
}) {
  const isUser = message.role === 'user'
  const canSelect = selecting && (message.role === 'user' || message.role === 'assistant')
  const proposals = message.proposals || []
  return (
    <>
      <div
        className={
          'chat-bubble ' +
          (isUser ? 'user' : 'assistant') +
          (canSelect ? ' selectable' : '') +
          (canSelect && selected ? ' selected' : '')
        }
        onClick={canSelect ? () => onToggle(message.id) : undefined}
        role={canSelect ? 'button' : undefined}
        aria-pressed={canSelect ? selected : undefined}
      >
        {canSelect && <span className={'chat-select-box' + (selected ? ' checked' : '')} aria-hidden />}
        {isUser ? (
          message.content.split('\n').map((line, i) => <p key={i}>{line || '\u00A0'}</p>)
        ) : (
          <Markdown className="markdown-chat" content={message.content} />
        )}
        <span className="chat-bubble-time">{formatTime(message.createdAt)}</span>
      </div>
      {proposals.length > 0 && (
        <div className="chat-proposals">
          {proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} />
          ))}
        </div>
      )}
    </>
  )
}

const KIND_LABEL: Record<ChatProposal['kind'], string> = { fact: '记忆', tag: '标签', report: '报告', record: '记录' }
const TAG_TYPE_LABEL: Record<string, string> = {
  insight: '洞察',
  suggestion: '建议',
  pattern: '模式',
  correction: '纠正'
}

function proposalText(item: ChatProposal) {
  const p = item.finalPayload || item.payload
  if (item.kind === 'report') {
    const range = p?.start && p?.end ? `${p.start} ~ ${p.end}` : p?.periodType === 'month' ? '本月' : '本周'
    return `生成一份单人报告（${range}）`
  }
  if (item.kind === 'record') {
    const score = p?.score != null ? `${p.score} 分` : ''
    return `${p?.day || ''} ${score} ${p?.note || ''}`.trim()
  }
  return p?.content || ''
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

function shanghaiToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

function ProposalCard({ proposal }: { proposal: ChatProposal }) {
  const initial = proposal.finalPayload || proposal.payload
  const [item, setItem] = useState(proposal)
  const [visible, setVisible] = useState(proposal.coupleVisible)
  const [draft, setDraft] = useState(initial?.content || '')
  const [day, setDay] = useState(initial?.day || '')
  const [score, setScore] = useState(initial?.score != null ? String(initial.score) : '')
  const [reason, setReason] = useState(initial?.note || '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const navigate = useNavigate()
  const pending = item.status === 'pending'
  const p = item.finalPayload || item.payload
  const editable = pending && (item.kind === 'fact' || item.kind === 'tag' || item.kind === 'record')
  const today = shanghaiToday()

  function validationError(): string | null {
    if (!pending) return null
    if (item.kind === 'fact' || item.kind === 'tag') {
      if (item.kind === 'tag' && p?.recordMissing) return '这颗球已被删除，无法采纳'
      if (item.kind === 'tag' && p?.existingTag?.source === 'user') return '这颗球已有你手动添加的标签，AI 标签无法覆盖'
      if (!draft.trim()) return '内容不能为空'
      if (draft.trim().length > 500) return '内容不能超过 500 字'
      return null
    }
    if (item.kind === 'record') {
      if (!DAY_RE.test(day)) return '请填写有效日期（YYYY-MM-DD）'
      if (day > today) return '日期不能晚于今天'
      if (score.trim() === '') return '请填写分值'
      const n = Number(score)
      if (!Number.isInteger(n) || n < 0 || n > 100) return '分值需为 0–100 的整数'
      if (reason.length > 2000) return '理由不能超过 2000 字'
    }
    return null
  }

  const invalid = validationError()

  async function accept() {
    if (busy) return
    if (invalid) {
      setNote(invalid)
      return
    }
    setBusy(true)
    setNote(null)
    try {
      let override: ChatProposal['payload'] | undefined
      if (item.kind === 'fact' || item.kind === 'tag') override = { content: draft.trim() }
      else if (item.kind === 'record') {
        override = { day, score: Number(score), note: reason.trim() }
      }
      const res = await api.acceptProposal(item.id, visible, override)
      setItem(res.proposal)
      if (res.action) {
        setNote('正在生成报告…')
        try {
          await api.generateSingleInsight({
            periodType: res.action.periodType,
            start: res.action.start || undefined,
            end: res.action.end || undefined
          })
          navigate('/insights')
        } catch {
          setNote('已采纳，但生成失败，去报告页手动重试。')
        }
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  async function reject() {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      const res = await api.rejectProposal(item.id)
      setItem(res.proposal)
    } catch (e) {
      setNote(e instanceof Error ? e.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={'chat-proposal ' + item.status}>
      <div className="chat-proposal-head">
        <span className="chat-proposal-kind">{KIND_LABEL[item.kind]}</span>
        {item.kind === 'tag' && p?.tagType && (
          <span className="chat-proposal-day">
            {[
              p.recordDay || '',
              p.recordIndex ? `第 ${p.recordIndex} 颗` : '',
              p.recordScore != null ? `${p.recordScore} 分` : '',
              TAG_TYPE_LABEL[p.tagType] || p.tagType,
              p.recordMissing ? '已被删除' : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>
      {editable && item.kind === 'record' ? (
        <div className="chat-proposal-record">
          <label>
            <span>日期</span>
            <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label>
            <span>分值</span>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={score}
              onChange={(e) => setScore(e.target.value)}
            />
          </label>
          <label>
            <span>理由</span>
            <textarea
              rows={2}
              maxLength={2000}
              placeholder="可选"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </div>
      ) : editable ? (
        <textarea
          className="chat-proposal-edit"
          value={draft}
          maxLength={500}
          rows={2}
          onChange={(e) => setDraft(e.target.value)}
        />
      ) : (
        <p className="chat-proposal-body">{proposalText(item)}</p>
      )}
      {pending && (item.kind === 'fact' || item.kind === 'tag') && (
        <label className="chat-proposal-toggle">
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          对另一半可见
        </label>
      )}
      {pending && item.kind === 'tag' && p?.existingTag && (
        <p className={'chat-proposal-replace' + (p.existingTag.source === 'user' ? ' blocked' : '')}>
          {p.existingTag.source === 'user' ? '已有你手动添加的标签，AI 标签无法覆盖：' : '将替换现有标签：'}
          {TAG_TYPE_LABEL[p.existingTag.tagType] || p.existingTag.tagType} ·{' '}
          {p.existingTag.content.length > 60 ? `${p.existingTag.content.slice(0, 60)}…` : p.existingTag.content}
        </p>
      )}
      {pending ? (
        <div className="chat-proposal-actions">
          <button type="button" className="primary-btn" onClick={accept} disabled={busy || Boolean(invalid)}>
            {busy ? '处理中…' : '采纳'}
          </button>
          <button type="button" className="ghost-btn small" onClick={reject} disabled={busy}>
            忽略
          </button>
        </div>
      ) : (
        <span className="chat-proposal-status">
          {item.status === 'accepted'
            ? item.kind === 'report'
              ? '已采纳'
              : item.kind === 'record'
                ? `已保存（${p?.day || ''}${p?.score != null ? ` · ${p.score} 分` : ''}${item.edited ? ' · 已修改' : ''}）`
                : `已保存（${item.coupleVisible ? '对另一半可见' : '仅自己可见'}${item.edited ? ' · 已修改' : ''}）`
            : item.status === 'expired'
              ? '已作废（你继续了新对话）'
              : '已忽略'}
        </span>
      )}
      {pending && invalid && <span className="chat-proposal-note">{invalid}</span>}
      {note && <span className="chat-proposal-note">{note}</span>}
    </div>
  )
}
