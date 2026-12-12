import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type DensityMode = 'dense' | 'comfortable'

interface DensityCtx {
  mode: DensityMode
  setMode: (mode: DensityMode) => void
  toggle: () => void
}

const Ctx = createContext<DensityCtx>({ mode: 'dense', setMode: () => {}, toggle: () => {} })

const STORAGE_KEY = 'qa-density'

function initialDensity(): DensityMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'comfortable' ? 'comfortable' : 'dense'
  } catch {
    return 'dense'
  }
}

/**
 * 全局密度：dense（终端默认）/ comfortable。
 * 通过 <html data-density> 驱动 CSS 变量（行高、控件高、面板内边距）。
 */
export function DensityProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<DensityMode>(initialDensity)

  useEffect(() => {
    document.documentElement.setAttribute('data-density', mode)
    try {
      localStorage.setItem(STORAGE_KEY, mode)
    } catch {
      // localStorage 不可用时静默降级（仅本次会话生效）
    }
  }, [mode])

  const value = useMemo<DensityCtx>(
    () => ({
      mode,
      setMode,
      toggle: () => setMode((m) => (m === 'dense' ? 'comfortable' : 'dense')),
    }),
    [mode],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDensity(): DensityCtx {
  return useContext(Ctx)
}
