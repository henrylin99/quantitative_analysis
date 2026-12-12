import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DARK_CHART, LIGHT_CHART, type ChartPalette } from './tokens'

export type ThemeMode = 'dark' | 'light'
export type { ChartPalette }

interface ThemeCtx {
  mode: ThemeMode
  toggle: () => void
  palette: ChartPalette
}

const Ctx = createContext<ThemeCtx>({ mode: 'dark', toggle: () => {}, palette: DARK_CHART })

const THEME_STORAGE_KEY = 'qa-theme'

function initialTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(initialTheme)

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', mode)
    root.setAttribute('data-bs-theme', mode)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode)
    } catch {
      // 隐私模式等场景 localStorage 不可用时静默降级
    }
  }, [mode])

  const value = useMemo<ThemeCtx>(
    () => ({
      mode,
      toggle: () => setMode((m) => (m === 'dark' ? 'light' : 'dark')),
      palette: mode === 'dark' ? DARK_CHART : LIGHT_CHART,
    }),
    [mode],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTheme(): ThemeCtx {
  return useContext(Ctx)
}
