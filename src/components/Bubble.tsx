import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ChatMessage } from '../types'
import { copyText, EMOJI_LIST, fmtBytes, fmtDur, isFilePayload, isImagePayload, isVoicePayload } from '../utils'
import { MarkdownText } from './MarkdownText'
import { Avatar, DestructBar, RelTime } from './SharedUI'

function ReadObserver({
  msgId,
  alreadyRead,
  onRead,
  children,
}: {
  msgId: string
  alreadyRead: boolean
  onRead: (id: string) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (alreadyRead || !ref.current) return
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          timerRef.current = setTimeout(() => onRead(msgId), 1200)
        } else if (timerRef.current) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
      },
      { threshold: 0.6 },
    )
    obs.observe(ref.current)
    return () => {
      obs.disconnect()
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [msgId, alreadyRead, onRead])

  return <div ref={ref}>{children}</div>
}

interface BubbleProps {
  msg: ChatMessage
  me: string | null
  showRaw: boolean
  onReact: (id: string, emoji: string) => void
  onDelete: (id: string) => void
  onDestroy: (id: string) => void
  onReply: (msg: ChatMessage) => void
  onShowCrypto: (msg: ChatMessage) => void
  onEdit: (msg: ChatMessage) => void
  onPin: (id: string) => void
  onZoomImage: (src: string, name?: string) => void
  onCopyToast: () => void
  onJumpToMessage?: (id: string) => void
  isGrouped: boolean
  highlighted?: boolean
  onRead?: ((id: string) => void) | null
}

export function Bubble({
  msg,
  me,
  showRaw,
  onReact,
  onDelete,
  onDestroy,
  onReply,
  onShowCrypto,
  onEdit,
  onPin,
  onZoomImage,
  onCopyToast,
  onJumpToMessage,
  isGrouped,
  highlighted = false,
  onRead,
}: BubbleProps) {
  const sent = msg.sender === me
  const [menu, setMenu] = useState(false)
  const [picker, setPicker] = useState(false)
  const [openDown, setOpenDown] = useState(false)
  const [emojiSearch, setEmojiSearch] = useState('')
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menu && !picker) return
    const onOutside = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setMenu(false)
        setPicker(false)
        setEmojiSearch('')
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(false)
        setPicker(false)
        setEmojiSearch('')
      }
    }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu, picker])

  const reactEntries = Object.entries(msg.reactions || {}).filter(([, users]) => users.length > 0)
  const hasReact = reactEntries.length > 0
  const t = msg.time instanceof Date ? msg.time : new Date(msg.time)
  const imgP = isImagePayload(msg.plainText)
  const voiceP = isVoicePayload(msg.plainText)
  const fileP = isFilePayload(msg.plainText)

  const filteredEmojis = emojiSearch.trim()
    ? EMOJI_LIST.filter(
        (item) =>
          item.e.includes(emojiSearch.trim()) ||
          item.k.toLowerCase().includes(emojiSearch.trim().toLowerCase()),
      )
    : EMOJI_LIST

  const menuActions: Array<[string, () => void, boolean]> = [
    ['😊  Reaction', () => { setPicker(true); setMenu(false) }, false],
    ['↩  Trả lời', () => { onReply(msg); setMenu(false) }, false],
    [msg.pinned ? '📌  Bỏ ghim' : '📌  Ghim tin nhắn', () => { onPin(msg.id); setMenu(false) }, false],
    [
      '📋  Sao chép',
      () => {
        const txt = imgP
          ? `[Hình: ${imgP.name || 'image'}]`
          : voiceP
            ? '[Tin nhắn thoại]'
            : fileP
              ? `[File: ${fileP.name}]`
              : msg.plainText
        void copyText(txt)
        onCopyToast()
        setMenu(false)
      },
      false,
    ],
    ...(msg.ct ? [['🔍  Xem mã hóa', () => { onShowCrypto(msg); setMenu(false) }, false] as [string, () => void, boolean]] : []),
    ...(sent && !imgP && !voiceP && !fileP
      ? [['✏️  Chỉnh sửa', () => { onEdit(msg); setMenu(false) }, false] as [string, () => void, boolean]]
      : []),
    ...(sent ? [['🗑  Xóa', () => { onDelete(msg.id); setMenu(false) }, true] as [string, () => void, boolean]] : []),
  ]

  const inner = (
    <div
      ref={wrapperRef}
      data-msg-id={msg.id}
      style={{
        display: 'flex',
        flexDirection: sent ? 'row-reverse' : 'row',
        alignItems: 'flex-end',
        gap: 6,
        paddingBottom: hasReact ? 20 : 0,
        position: 'relative',
        marginTop: isGrouped ? 2 : 9,
        borderRadius: 12,
        background: highlighted ? 'rgba(29,158,117,0.16)' : 'transparent',
        transition: 'background 0.4s ease',
      }}
    >
      {isGrouped ? <div style={{ width: 26, flexShrink: 0 }} /> : <Avatar agentId={msg.sender} />}
      <div style={{ maxWidth: '75%', position: 'relative' }}>
        {!sent && !isGrouped && (
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#1D9E75',
              marginBottom: 3,
              marginLeft: 2,
              fontFamily: 'ui-monospace, Consolas, monospace',
              letterSpacing: '0.04em',
            }}
          >
            {msg.sender}
          </div>
        )}

        {msg.replyTo && (
          <div
            onClick={() => msg.replyTo && onJumpToMessage?.(msg.replyTo.id)}
            title="Nhấn để cuộn tới tin nhắn gốc"
            style={{
              marginBottom: 4,
              padding: '4px 9px',
              borderRadius: 7,
              background: 'var(--sc-bg2)',
              borderLeft: `3px solid ${sent ? '#5DCAA5' : '#1D9E75'}`,
              fontSize: 10,
              color: 'var(--sc-text2)',
              wordBreak: 'break-word',
              lineHeight: 1.4,
              cursor: onJumpToMessage ? 'pointer' : 'default',
            }}
          >
            <span
              style={{
                fontWeight: 600,
                color: '#1D9E75',
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 9,
              }}
            >
              ↩ {msg.replyTo.sender}:
            </span>{' '}
            {msg.replyTo.text.slice(0, 80)}
            {msg.replyTo.text.length > 80 ? '…' : ''}
          </div>
        )}

        <div
          onClick={() => {
            if (!menu && wrapperRef.current) {
              setOpenDown(wrapperRef.current.getBoundingClientRect().top < 270)
            }
            setMenu((v) => !v)
            setPicker(false)
          }}
          style={{
            padding: '7px 11px',
            borderRadius: 13,
            borderBottomRightRadius: sent ? 3 : 13,
            borderBottomLeftRadius: sent ? 13 : 3,
            background: sent ? 'linear-gradient(135deg,#1D9E75,#0A7055)' : 'var(--sc-bg2)',
            border: sent ? 'none' : '0.5px solid var(--sc-border2)',
            cursor: 'pointer',
            boxShadow: sent ? '0 2px 10px rgba(29,158,117,0.28)' : '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          {msg.pinned && (
            <div
              style={{
                fontSize: 9,
                marginBottom: 3,
                color: sent ? 'rgba(255,255,255,0.8)' : '#1D9E75',
                fontWeight: 600,
              }}
            >
              📌 Đã ghim
            </div>
          )}

          {imgP ? (
            <div>
              <img
                src={imgP.data}
                alt={imgP.name || 'image'}
                onClick={(e) => {
                  e.stopPropagation()
                  onZoomImage(imgP.data, imgP.name)
                }}
                style={{
                  maxWidth: 220,
                  maxHeight: 200,
                  borderRadius: 8,
                  display: 'block',
                  cursor: 'zoom-in',
                  objectFit: 'cover',
                }}
              />
              {imgP.name && (
                <div style={{ fontSize: 9, marginTop: 3, color: sent ? 'rgba(255,255,255,0.7)' : 'var(--sc-text3)' }}>
                  {imgP.name}
                </div>
              )}
            </div>
          ) : voiceP ? (
            <div onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 15 }}>🎙</span>
                <span
                  style={{
                    fontSize: 10,
                    color: sent ? 'rgba(255,255,255,0.85)' : 'var(--sc-text2)',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                >
                  Tin nhắn thoại · {fmtDur(voiceP.duration || 0)}
                </span>
              </div>
              <audio controls src={voiceP.data} style={{ height: 28, maxWidth: 230, width: '100%', display: 'block' }} />
            </div>
          ) : fileP ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 22 }}>📎</span>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: sent ? 'white' : 'var(--sc-text1)', wordBreak: 'break-all' }}>
                  {fileP.name || 'file'}
                </div>
                <div style={{ fontSize: 10, color: sent ? 'rgba(255,255,255,0.7)' : 'var(--sc-text3)' }}>
                  {fmtBytes(fileP.size || 0)} · {fileP.mime || 'binary'}
                </div>
                <a
                  href={fileP.data}
                  download={fileP.name || 'file'}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    fontSize: 10.5,
                    color: sent ? '#E6FFF7' : '#1D9E75',
                    textDecoration: 'underline',
                    fontWeight: 600,
                  }}
                >
                  ⬇ Tải xuống
                </a>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 13, lineHeight: 1.55, wordBreak: 'break-word' }}>
              <MarkdownText text={msg.plainText} sent={sent} />
              {msg.edited && (
                <span style={{ fontSize: 9, opacity: 0.65, marginLeft: 5, fontStyle: 'italic' }}>(đã sửa)</span>
              )}
            </div>
          )}

          {showRaw && msg.ct && (
            <div
              style={{
                marginTop: 6,
                fontSize: 9,
                fontFamily: 'ui-monospace, Consolas, monospace',
                color: sent ? 'rgba(255,255,255,0.65)' : 'var(--sc-text3)',
                background: sent ? 'rgba(0,0,0,0.16)' : 'var(--sc-bg3)',
                padding: '4px 6px',
                borderRadius: 5,
                wordBreak: 'break-all',
                lineHeight: 1.4,
                borderTop: sent ? '0.5px solid rgba(255,255,255,0.18)' : '0.5px solid var(--sc-border2)',
              }}
            >
              <span style={{ opacity: 0.7 }}>IV: </span>
              {msg.iv?.slice(0, 16)}…<br />
              <span style={{ opacity: 0.7 }}>CT: </span>
              {msg.ct.slice(0, 40)}…<br />
              {msg.seq != null && (
                <>
                  <span style={{ opacity: 0.7 }}>Seq: </span>#{msg.seq} · Epoch #{msg.keyEpoch ?? 0}
                </>
              )}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              marginTop: 4,
              justifyContent: sent ? 'flex-end' : 'flex-start',
              flexWrap: 'wrap',
            }}
          >
            <RelTime t={t} style={{ fontSize: 9, color: sent ? 'rgba(255,255,255,0.6)' : 'var(--sc-text3)' }} />
            {msg.sigOk !== undefined && (
              <span
                style={{
                  fontSize: 9,
                  padding: '1px 5px',
                  borderRadius: 8,
                  background: sent
                    ? 'rgba(255,255,255,0.16)'
                    : msg.sigOk
                      ? '#E1F5EE'
                      : '#FCEBEB',
                  color: sent
                    ? 'rgba(255,255,255,0.92)'
                    : msg.sigOk
                      ? '#0F6E56'
                      : '#A32D2D',
                  border: `0.5px solid ${sent ? 'rgba(255,255,255,0.28)' : msg.sigOk ? '#5DCAA5' : '#F09595'}`,
                }}
              >
                🔒 {msg.sigOk ? '✓' : '✗'} sig
              </span>
            )}
            {sent && (
              <span
                title={msg.read ? 'Đã đọc' : msg.delivered ? 'Đã gửi' : 'Đang gửi'}
                style={{ fontSize: 9.5, color: msg.read ? '#E6FFF7' : 'rgba(255,255,255,0.48)' }}
              >
                {msg.read ? '✓✓' : msg.delivered ? '✓' : '···'}
              </span>
            )}
          </div>

          {msg.destructAt && (
            <DestructBar
              destructAt={msg.destructAt}
              destructSecs={msg.destructSecs}
              onDestroy={() => onDestroy(msg.id)}
              sent={sent}
            />
          )}
        </div>

        {hasReact && (
          <div
            style={{
              position: 'absolute',
              bottom: -18,
              [sent ? 'right' : 'left']: 4,
              display: 'flex',
              gap: 3,
              flexWrap: 'wrap',
            }}
          >
            {reactEntries.map(([emoji, users]) => {
              const iReacted = Boolean(me && users.includes(me))
              return (
                <button
                  key={emoji}
                  onClick={() => onReact(msg.id, emoji)}
                  title={users.join(', ')}
                  style={{
                    fontSize: 11,
                    background: iReacted ? '#E1F5EE' : 'var(--sc-bg1)',
                    color: iReacted ? '#0F6E56' : 'var(--sc-text1)',
                    border: `0.5px solid ${iReacted ? '#5DCAA5' : 'var(--sc-border1)'}`,
                    borderRadius: 10,
                    padding: '0 5px',
                    cursor: 'pointer',
                    lineHeight: 1.7,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                  }}
                >
                  {emoji}
                  {users.length > 1 ? ` ${users.length}` : ''}
                </button>
              )
            })}
          </div>
        )}

        {menu && (
          <div
            style={{
              position: 'absolute',
              [sent ? 'right' : 'left']: 0,
              ...(openDown ? { top: 'calc(100% + 4px)' } : { bottom: 'calc(100% + 4px)' }),
              background: 'var(--sc-bg1)',
              border: '0.5px solid var(--sc-border1)',
              borderRadius: 10,
              padding: 4,
              zIndex: 30,
              minWidth: 165,
              boxShadow: '0 6px 24px var(--sc-shadow)',
              animation: 'scFadeIn 0.14s ease',
            }}
          >
            {menuActions.map(([lbl, fn, danger]) => (
              <button
                key={lbl}
                onClick={fn}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '6px 10px',
                  fontSize: 11.5,
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  borderRadius: 6,
                  color: danger ? '#A32D2D' : 'var(--sc-text1)',
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}

        {picker && (
          <div
            style={{
              position: 'absolute',
              [sent ? 'right' : 'left']: 0,
              ...(openDown ? { top: 'calc(100% + 4px)' } : { bottom: 'calc(100% + 4px)' }),
              background: 'var(--sc-bg1)',
              border: '0.5px solid var(--sc-border1)',
              borderRadius: 12,
              padding: 8,
              zIndex: 30,
              width: 230,
              boxShadow: '0 6px 24px var(--sc-shadow)',
              animation: 'scFadeIn 0.14s ease',
            }}
          >
            <input
              value={emojiSearch}
              onChange={(e) => setEmojiSearch(e.target.value)}
              placeholder="Tìm emoji (vd: fire, tim, cuoi)…"
              autoFocus
              style={{
                width: '100%',
                padding: '5px 8px',
                fontSize: 11,
                border: '0.5px solid var(--sc-border2)',
                borderRadius: 6,
                background: 'var(--sc-bg2)',
                color: 'var(--sc-text1)',
                outline: 'none',
                marginBottom: 6,
              }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
              {filteredEmojis.map((item) => (
                <button
                  key={item.e}
                  onClick={() => {
                    onReact(msg.id, item.e)
                    setPicker(false)
                    setEmojiSearch('')
                  }}
                  style={{
                    fontSize: 18,
                    cursor: 'pointer',
                    lineHeight: 1.35,
                    padding: '2px 3px',
                    borderRadius: 5,
                    border: 'none',
                    background: 'none',
                  }}
                >
                  {item.e}
                </button>
              ))}
              {filteredEmojis.length === 0 && (
                <span style={{ fontSize: 10, color: 'var(--sc-text3)' }}>Không tìm thấy emoji</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )

  if (!sent && onRead) {
    return (
      <ReadObserver msgId={msg.id} alreadyRead={msg.read} onRead={onRead}>
        {inner}
      </ReadObserver>
    )
  }
  return inner
}
