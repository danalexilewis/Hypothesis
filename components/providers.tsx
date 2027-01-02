'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

type Theme = 'system' | 'light' | 'dark'
const ThemeContext = createContext<{ theme: Theme; setTheme: (value: Theme) => void }>({ theme: 'system', setTheme: () => {} })

export function useTheme() { return useContext(ThemeContext) }

export function Providers({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('system')
  useEffect(() => {
    // Opened from another device through Tailscale. tools/desktop/devices.cjs enforces what that allows.
    document.documentElement.toggleAttribute('data-remote', window.location.hostname.endsWith('.ts.net'))
    try {
      const stored = localStorage.getItem('hypothesis-theme')
      if (stored === 'light' || stored === 'dark' || stored === 'system') setThemeState(stored)
    } catch { /* System appearance remains available without storage. */ }
  }, [])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches))
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
  function setTheme(value: Theme) {
    setThemeState(value)
    try { localStorage.setItem('hypothesis-theme', value) } catch { /* Keep the choice for this session. */ }
  }
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}
