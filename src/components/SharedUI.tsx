import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ToastItem } from '../types'
import { agentInit, agentPal, toRelTime, useGlobalClock } from '../utils'

const getAvatarLabel = (agentId?: string | null, displayName?: string): string => {
  const clean = displayName?.trim()
  if (clean) {
    const words = clean.split(/\s+/).filter(Boolean)
    if (words.length >= 2) {
      return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
    }
    return clean.slice(0, 2).toUpperCase()
  }
  return agentInit(agentId || '?')
}

export function Avatar({
  agentId,
  displayName,
  size = 28,
}: {
  agentId?: string | null
  displayName?: string
  size?: number
}) {
  const pal = agentPal(agentId || '?')
  const init = getAvatarLabel(agentId, displayName)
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
        fontSize: size > 28 ? 10.5 : 9,
        fontWeight: 700,
        flexShrink: 0,
        userSelect: 'none',
        boxShadow: '0 2px 6px rgba(0,0,0,0.14)',
        border: '1.5px solid rgba(255,255,255,0.45)',
        fontFamily: displayName ? 'inherit' : 'ui-monospace, Consolas, monospace',
      }}
    >
      {init}
    </div>
  )
}

export function TypingIndicator({
  agentIds,
  nameMap,
}: {
  agentIds: string[]
  nameMap?: Record<string, string>
}) {
  if (!agentIds.length) return null
  const shown = agentIds.slice(0, 3)
  const resolveName = (id: string) => nameMap?.[id] || id
  const label =
    agentIds.length === 1
      ? `${resolveName(agentIds[0])} đang nhập`
      : agentIds.length === 2
        ? `${resolveName(agentIds[0])}, ${resolveName(agentIds[1])} đang nhập`
        : `${resolveName(agentIds[0])} và ${agentIds.length - 1} người khác đang nhập`

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', animation: 'scFadeIn 0.18s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {shown.map((id, idx) => (
          <div key={id} style={{ marginLeft: idx === 0 ? 0 : -8, zIndex: shown.length - idx }}>
            <Avatar agentId={id} displayName={nameMap?.[id]} size={24} />
          </div>
        ))}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--sc-bubble-in)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 16,
          borderBottomLeftRadius: 5,
          padding: '7px 12px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              style={{
                width: 5.5,
                height: 5.5,
                borderRadius: '50%',
                background: 'var(--sc-accent)',
                opacity: 0.8,
                animation: `scTyping 1s ease-in-out ${i * 0.15}s infinite`,
              }}
            />
          ))}
        </div>
        <span style={{ fontSize: 10, color: 'var(--sc-text3)', marginLeft: 2 }}>{label}</span>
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
  const col = pct > 60 ? '#10B981' : pct > 25 ? '#F59E0B' : '#EF4444'

  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ height: 3, background: sent ? 'rgba(255,255,255,0.2)' : 'rgba(128,128,128,0.18)', borderRadius: 2, overflow: 'hidden' }}>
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
          fontSize: 9.5,
          marginTop: 3,
          fontFamily: 'ui-monospace, Consolas, monospace',
          color: sent
            ? pct > 25
              ? 'rgba(255,255,255,0.86)'
              : '#FDE68A'
            : pct > 25
              ? 'var(--sc-text3)'
              : '#DC2626',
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
          success: ['#ECFDF5', '#065F46', '#6EE7B7'],
          error: ['#FEF2F2', '#991B1B', '#FCA5A5'],
          warning: ['#FFFBEB', '#92400E', '#FCD34D'],
          info: ['#EFF6FF', '#1E40AF', '#93C5FD'],
        }
        const [bg, fg, bd] = colors[t.type] || colors.info
        return (
          <div
            key={t.id}
            style={{
              background: bg,
              border: `0.5px solid ${bd}`,
              color: fg,
              borderRadius: 11,
              padding: '9px 14px',
              fontSize: 12,
              fontWeight: 500,
              boxShadow: '0 8px 24px rgba(0,0,0,0.16)',
              animation: 'scSlideR 0.22s ease',
              maxWidth: 310,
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
