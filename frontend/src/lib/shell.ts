/** 壳层偏好：侧栏折叠、收藏、最近访问（localStorage；隐私模式静默降级） */

const FAVORITES_KEY = 'qa-favorites'
const RECENT_KEY = 'qa-recent'
const SIDEBAR_KEY = 'qa-sidebar-collapsed'

function readList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : []
  } catch {
    return []
  }
}

function writeList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    // 静默降级
  }
}

export function readFavorites(): string[] {
  return readList(FAVORITES_KEY)
}

export function toggleFavorite(path: string): string[] {
  const list = readFavorites()
  const next = list.includes(path) ? list.filter((p) => p !== path) : [...list, path]
  writeList(FAVORITES_KEY, next)
  return next
}

export function readRecent(): string[] {
  return readList(RECENT_KEY)
}

export function pushRecent(path: string): string[] {
  const list = readRecent().filter((p) => p !== path)
  const next = [path, ...list].slice(0, 6)
  writeList(RECENT_KEY, next)
  return next
}

export function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0')
  } catch {
    // 静默降级
  }
}
