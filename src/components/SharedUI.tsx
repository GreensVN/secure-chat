import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ToastItem } from '../types'
import { agentInit, agentPal, toRelTime, useGlobalClock } from '../utils'

export function Avatar({ agentId, size = 26 }: { agentId?: string | null; size?: number }) {
  const pal = agentPal(agentId || '?')
  const init = agentInit(agentId || '?')
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: pal.bg,
        color: pal.c,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size > 28 ? 10 : 8,
        fontWeight: 700,
        flexShrink: 0,
        userSelect: 'none',
        boxShadow: '0 1px 4px rgba(0,0,0,0.16)',
        border: '1.5px solid rgba(255,255,255,0.55)',
        fontFamily: 'ui-monospace, Consolas, monospace',
      }}
    >
      {init}
    </div>
  )
}

export function TypingIndicator({ agentId }: { agentId: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' }}>
      <Avatar agentId={agentId} size={22} />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          background: 'var(--sc-bg2)',
          border: '0.5px solid var(--sc-border2)',
          borderRadius: 12,
          padding: '6px 10px',
        }}
      >
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              width: 5,
              height: 5,
              borderRadius: '50%',
              background: 'var(--sc-text3)',
              animation: `scTyping 1s ease-in-out ${i * 0.15}s infinite`,
            }}
          />
        ))}
      </div>
    </div>
  )
}

export function DestructBar({
  destructAt,
  destructSecs,
  onDestroy,
  sent = false,
}: {
  destructAt?: number | null
  destructSecs?: number
  onDestroy: () => void
  sent?: boolean
}) {
  const [rem, setRem] = useState(() => (destructAt ? Math.max(0, (destructAt - Date.now()) / 1000) : 0))
  const cbRef = useRef(onDestroy)
  const firedRef = useRef(false)

  useEffect(() => {
    cbRef.current = onDestroy
  }, [onDestroy])

  useEffect(() => {
    if (!destructAt) return
    firedRef.current = false
    const id = setInterval(() => {
      const r = Math.max(0, (destructAt - Date.now()) / 1000)
      setRem(r)
      if (r <= 0 && !firedRef.current) {
        firedRef.current = true
        clearInterval(id)
        cbRef.current()
      }
    }, 150)
    return () => clearInterval(id)
  }, [destructAt])

  if (!destructAt || !destructSecs || destructSecs <= 0) return null
  const pct = Math.min(100, Math.max(0, (rem / destructSecs) * 100))
  const col = pct > 60 ? '#1D9E75' : pct > 25 ? '#EF9F27' : '#E24B4A'

  return (
    <div style={{ marginTop: 5 }}>
      <div style={{ height: 2.5, background: 'rgba(128,128,128,0.18)', borderRadius: 2, overflow: 'hidden' }}>
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            background: col,
            borderRadius: 2,
            transition: 'width 0.15s linear',
          }}
        />
      </div>
      <div
        style={{
          fontSize: 9,
          marginTop: 2,
          fontFamily: 'ui-monospace, Consolas, monospace',
          color: sent
            ? pct > 25
              ? 'rgba(255,255,255,0.82)'
              : '#FFE0B2'
            : pct > 25
              ? 'var(--sc-text3)'
              : '#A32D2D',
        }}
      >
        ⏳ Tự hủy sau {rem.toFixed(1)}s
      </div>
    </div>
  )
}

export function RelTime({ t, style }: { t: Date | string | number; style?: CSSProperties }) {
  useGlobalClock()
  return <span style={style}>{toRelTime(t)}</span>
}

export function ToastContainer({ toasts }: { toasts: ToastItem[] }) {
  if (!toasts.length) return null
  return (
    <div
      style={{
        position: 'fixed',
        top: 16,
        right: 16,
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        pointerEvents: 'none',
      }}
    >
      {toasts.map((t) => {
        const colors: Record<ToastItem['type'], [string, string, string]> = {
          success: ['#E1F5EE', '#0F6E56', '#5DCAA5'],
          error: ['#FCEBEB', '#A32D2D', '#F09595'],
          warning: ['#FAEEDA', '#854F0B', '#EF9F27'],
          info: ['#E6F1FB', '#0C447C', '#85B7EB'],
        }
        const [bg, fg, bd] = colors[t.type] || colors.info
        return (
          <div
            key={t.id}
            style={{
              background: bg,
              border: `0.5px solid ${bd}`,
              color: fg,
              borderRadius: 9,
              padding: '8px 14px',
              fontSize: 12,
              fontWeight: 500,
              boxShadow: '0 4px 16px rgba(0,0,0,0.16)',
              animation: 'scSlideR 0.25s ease',
              maxWidth: 300,
              lineHeight: 1.45,
            }}
          >
            {t.msg}
          </div>
        )
      })}
    </div>
  )
}
