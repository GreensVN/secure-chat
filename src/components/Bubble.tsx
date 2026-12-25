import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { ChatMessage } from '../types'
import { copyText, downloadDataUrl, EMOJI_LIST, fmtBytes, fmtDur, getFileMeta, inferMimeFromFilename, isFilePayload, isImagePayload, isVideoPayload, isVoicePayload, useMediaObjectUrl } from '../utils'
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
    let intersecting = false
    const syncTimer = () => {
      if (intersecting && !document.hidden) {
        if (!timerRef.current) {
          timerRef.current = setTimeout(() => {
            timerRef.current = null
            if (!document.hidden) onRead(msgId)
          }, 1200)
        }
      } else if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        intersecting = entry.isIntersecting
        syncTimer()
      },
      { threshold: 0.6 },
    )
    obs.observe(ref.current)
    document.addEventListener('visibilitychange', syncTimer)
    return () => {
      obs.disconnect()
      document.removeEventListener('visibilitychange', syncTimer)
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [msgId, alreadyRead, onRead])

  return <div ref={ref}>{children}</div>
}

function MediaVideoPlayer({
  data,
  mime,
  poster,
  style,
}: {
  data: string
  mime?: string
  poster?: string
  style?: CSSProperties
}) {
  const src = useMediaObjectUrl(data, mime)
  return (
    <video
      controls
      playsInline
      preload="metadata"
      poster={poster}
      src={src}
      onClick={(e) => e.stopPropagation()}
      style={style}
    />
  )
}

function MediaAudioPlayer({
  data,
  mime,
  style,
}: {
  data: string
  mime?: string
  style?: CSSProperties
}) {
  const src = useMediaObjectUrl(data, mime)
  return <audio controls preload="metadata" src={src} onClick={(e) => e.stopPropagation()} style={style} />
}

interface BubbleProps {
  msg: ChatMessage
  me: string | null
  nameMap?: Record<string, string>
  showRaw: boolean
  onReact: (id: string, emoji: string) => void
  onDelete: (id: string) => void
  onDestroy: (id: string) => void
  onReply: (msg: ChatMessage) => void
  onShowCrypto: (msg: ChatMessage) => void
  onEdit: (msg: ChatMessage) => void
  onPin: (id: string) => void
  onZoomImage: (src: string, name?: string, caption?: string, meta?: string, mediaType?: 'image' | 'video', poster?: string, mime?: string) => void
  onCopyToast: () => void
  onJumpToMessage?: (id: string) => void
  isGrouped: boolean
  highlighted?: boolean
  onRead?: ((id: string) => void) | null
}

export function Bubble({
  msg,
  me,
  nameMap,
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

  const senderDisplayName = nameMap?.[msg.sender] || msg.senderName
  const replyDisplayName = msg.replyTo
    ? msg.replyTo.senderName || nameMap?.[msg.replyTo.sender] || msg.replyTo.sender
    : ''

  const reactEntries = Object.entries(msg.reactions || {}).filter(([, users]) => users.length > 0)
  const hasReact = reactEntries.length > 0
  const t = msg.time instanceof Date ? msg.time : new Date(msg.time)
  const imgP = isImagePayload(msg.plainText)
  const videoP = isVideoPayload(msg.plainText)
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
          ? imgP.caption || `[Hình: ${imgP.name || 'image'}]`
          : videoP
            ? videoP.caption || `[Video: ${videoP.name || 'video'}]`
            : voiceP
              ? '[Tin nhắn thoại]'
              : fileP
                ? fileP.caption || `[File: ${fileP.name}]`
                : msg.plainText
        void copyText(txt)
        onCopyToast()
        setMenu(false)
      },
      false,
    ],
    ...(msg.ct ? [['🔍  Xem mã hóa', () => { onShowCrypto(msg); setMenu(false) }, false] as [string, () => void, boolean]] : []),
    ...(sent && !imgP && !videoP && !voiceP && !fileP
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
        gap: 8,
        paddingBottom: hasReact ? 22 : 0,
        paddingLeft: 4,
        paddingRight: 4,
        position: 'relative',
        marginTop: isGrouped ? 3 : 12,
        borderRadius: 14,
        background: highlighted ? 'var(--sc-accent-soft)' : 'transparent',
        transition: 'background 0.4s ease',
        animation: 'scFadeIn 0.16s ease',
      }}
    >
      {isGrouped ? (
        <div style={{ width: 28, flexShrink: 0 }} />
      ) : (
        <Avatar agentId={msg.sender} displayName={senderDisplayName} size={28} />
      )}
      <div style={{ maxWidth: 'min(76%, 560px)', position: 'relative' }}>
        {!sent && !isGrouped && (
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: 'var(--sc-accent)',
              marginBottom: 4,
              marginLeft: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <span>{senderDisplayName || msg.sender}</span>
            {senderDisplayName && (
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 500,
                  color: 'var(--sc-text3)',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                }}
              >
                {msg.sender}
              </span>
            )}
          </div>
        )}

        {msg.replyTo && (
          <div
            onClick={() => msg.replyTo && onJumpToMessage?.(msg.replyTo.id)}
            title="Nhấn để cuộn tới tin nhắn gốc"
            style={{
              marginBottom: 5,
              padding: '5px 10px',
              borderRadius: 10,
              background: 'var(--sc-bg2)',
              border: '0.5px solid var(--sc-border2)',
              borderLeft: '3px solid var(--sc-accent)',
              fontSize: 10.5,
              color: 'var(--sc-text2)',
              wordBreak: 'break-word',
              lineHeight: 1.45,
              cursor: onJumpToMessage ? 'pointer' : 'default',
            }}
          >
            <span
              style={{
                fontWeight: 700,
                color: 'var(--sc-accent)',
                fontSize: 9.5,
              }}
            >
              ↩ {replyDisplayName}:
            </span>{' '}
            {msg.replyTo.text.slice(0, 80)}
            {msg.replyTo.text.length > 80 ? '…' : ''}
          </div>
        )}

        <div
          className="sc-bubble-card"
          onClick={() => {
            if (!menu && wrapperRef.current) {
              setOpenDown(wrapperRef.current.getBoundingClientRect().top < 270)
            }
            setMenu((v) => !v)
            setPicker(false)
          }}
          style={{
            padding: imgP || videoP ? '7px 8px 8px' : '9px 13px',
            borderRadius: 18,
            borderBottomRightRadius: sent ? 5 : 18,
            borderBottomLeftRadius: sent ? 18 : 5,
            borderTopRightRadius: sent && isGrouped ? 7 : 18,
            borderTopLeftRadius: !sent && isGrouped ? 7 : 18,
            background: sent
              ? 'linear-gradient(135deg, #10B981 0%, #059669 58%, #047857 100%)'
              : 'var(--sc-bubble-in)',
            border: sent ? '0.5px solid rgba(255,255,255,0.16)' : '0.5px solid var(--sc-border1)',
            cursor: 'pointer',
            boxShadow: sent
              ? '0 3px 14px rgba(16, 185, 129, 0.24)'
              : '0 2px 8px rgba(0, 0, 0, 0.06)',
          }}
        >
          {msg.pinned && (
            <div
              style={{
                fontSize: 9.5,
                marginBottom: 4,
                color: sent ? 'rgba(255,255,255,0.88)' : 'var(--sc-accent)',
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
                  const metaParts = [
                    imgP.width && imgP.height ? `${imgP.width}×${imgP.height}` : '',
                    imgP.size ? fmtBytes(imgP.size) : '',
                  ].filter(Boolean)
                  onZoomImage(imgP.data, imgP.name, imgP.caption, metaParts.join(' · ') || undefined, 'image')
                }}
                style={{
                  maxWidth: 260,
                  maxHeight: 250,
                  borderRadius: 12,
                  display: 'block',
                  cursor: 'zoom-in',
                  objectFit: 'cover',
                }}
              />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 5,
                  paddingLeft: 2,
                  paddingRight: 2,
                }}
              >
                <span
                  style={{
                    fontSize: 9.5,
                    color: sent ? 'rgba(255,255,255,0.8)' : 'var(--sc-text3)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                  }}
                >
                  {imgP.name || 'image'}
                  {imgP.width && imgP.height ? ` · ${imgP.width}×${imgP.height}` : ''}
                  {imgP.size ? ` · ${fmtBytes(imgP.size)}` : ''}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    downloadDataUrl(imgP.data, imgP.name || 'securechat-image.png')
                  }}
                  title="Tải hình ảnh xuống"
                  style={{
                    border: 'none',
                    background: sent ? 'rgba(255,255,255,0.18)' : 'var(--sc-bg2)',
                    color: sent ? '#ECFDF5' : 'var(--sc-accent)',
                    borderRadius: 6,
                    padding: '2px 7px',
                    fontSize: 9.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  ⬇ Tải
                </button>
              </div>
              {imgP.caption && (
                <div style={{ fontSize: 13, lineHeight: 1.5, wordBreak: 'break-word', marginTop: 6, paddingLeft: 2 }}>
                  <MarkdownText text={imgP.caption} sent={sent} />
                </div>
              )}
            </div>
          ) : videoP ? (
            <div>
              <MediaVideoPlayer
                data={videoP.data}
                mime={inferMimeFromFilename(videoP.name || 'video.mp4', videoP.mime)}
                poster={videoP.poster}
                style={{
                  maxWidth: 290,
                  maxHeight: 240,
                  width: '100%',
                  borderRadius: 12,
                  display: 'block',
                  background: '#000',
                }}
              />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  marginTop: 5,
                  paddingLeft: 2,
                  paddingRight: 2,
                }}
              >
                <span
                  style={{
                    fontSize: 9.5,
                    color: sent ? 'rgba(255,255,255,0.82)' : 'var(--sc-text3)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                  }}
                >
                  🎬 {videoP.name || 'video'}
                  {videoP.duration ? ` · ${fmtDur(videoP.duration)}` : ''}
                  {videoP.width && videoP.height ? ` · ${videoP.width}×${videoP.height}` : ''}
                  {videoP.size ? ` · ${fmtBytes(videoP.size)}` : ''}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      const metaParts = [
                        videoP.duration ? fmtDur(videoP.duration) : '',
                        videoP.width && videoP.height ? `${videoP.width}×${videoP.height}` : '',
                        videoP.size ? fmtBytes(videoP.size) : '',
                      ].filter(Boolean)
                      onZoomImage(
                        videoP.data,
                        videoP.name,
                        videoP.caption,
                        metaParts.join(' · ') || undefined,
                        'video',
                        videoP.poster,
                        inferMimeFromFilename(videoP.name || 'video.mp4', videoP.mime),
                      )
                    }}
                    title="Xem video lớn"
                    style={{
                      border: 'none',
                      background: sent ? 'rgba(255,255,255,0.18)' : 'var(--sc-bg2)',
                      color: sent ? '#ECFDF5' : 'var(--sc-accent)',
                      borderRadius: 6,
                      padding: '2px 7px',
                      fontSize: 9.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    ⛶ Xem lớn
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      downloadDataUrl(videoP.data, videoP.name || 'securechat-video.mp4')
                    }}
                    title="Tải video xuống"
                    style={{
                      border: 'none',
                      background: sent ? 'rgba(255,255,255,0.18)' : 'var(--sc-bg2)',
                      color: sent ? '#ECFDF5' : 'var(--sc-accent)',
                      borderRadius: 6,
                      padding: '2px 7px',
                      fontSize: 9.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    ⬇ Tải
                  </button>
                </div>
              </div>
              {videoP.caption && (
                <div style={{ fontSize: 13, lineHeight: 1.5, wordBreak: 'break-word', marginTop: 6, paddingLeft: 2 }}>
                  <MarkdownText text={videoP.caption} sent={sent} />
                </div>
              )}
            </div>
          ) : voiceP ? (
            <div onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                <span style={{ fontSize: 15 }}>🎙</span>
                <span
                  style={{
                    fontSize: 10.5,
                    color: sent ? 'rgba(255,255,255,0.9)' : 'var(--sc-text2)',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                >
                  Tin nhắn thoại · {fmtDur(voiceP.duration || 0)}
                </span>
              </div>
              <MediaAudioPlayer
                data={voiceP.data}
                mime={voiceP.mime}
                style={{ height: 30, maxWidth: 240, width: '100%', display: 'block' }}
              />
            </div>
          ) : fileP ? (
            (() => {
              const resolvedMime = inferMimeFromFilename(fileP.name || 'file', fileP.mime || '')
              const fmeta = getFileMeta(fileP.name || 'file', resolvedMime)
              const isVideo = resolvedMime.startsWith('video/')
              const isAudio = resolvedMime.startsWith('audio/')
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '2px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 11,
                        background: sent ? 'rgba(255,255,255,0.18)' : 'var(--sc-bg2)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 20,
                        flexShrink: 0,
                      }}
                    >
                      {fmeta.icon}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: sent ? 'white' : 'var(--sc-text1)',
                          wordBreak: 'break-word',
                        }}
                      >
                        {fileP.name || 'file'}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 10,
                          color: sent ? 'rgba(255,255,255,0.82)' : 'var(--sc-text3)',
                          marginTop: 2,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          style={{
                            padding: '1px 6px',
                            borderRadius: 5,
                            background: sent ? 'rgba(255,255,255,0.16)' : 'var(--sc-bg3)',
                            fontWeight: 700,
                            fontSize: 9,
                          }}
                        >
                          {fmeta.label}
                        </span>
                        <span>{fmtBytes(fileP.size || 0)}</span>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        downloadDataUrl(fileP.data, fileP.name || 'securechat-file')
                      }}
                      title="Tải tệp xuống"
                      style={{
                        border: 'none',
                        background: sent ? 'rgba(255,255,255,0.2)' : 'var(--sc-accent-soft)',
                        color: sent ? 'white' : 'var(--sc-accent)',
                        borderRadius: 8,
                        padding: '6px 10px',
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      ⬇ Tải
                    </button>
                  </div>
                  {isVideo && (
                    <MediaVideoPlayer
                      data={fileP.data}
                      mime={resolvedMime}
                      style={{ maxWidth: 280, maxHeight: 210, width: '100%', borderRadius: 10, display: 'block', background: '#000' }}
                    />
                  )}
                  {isAudio && (
                    <MediaAudioPlayer
                      data={fileP.data}
                      mime={resolvedMime}
                      style={{ height: 32, maxWidth: 250, width: '100%', display: 'block' }}
                    />
                  )}
                  {fileP.caption && (
                    <div style={{ fontSize: 13, lineHeight: 1.5, wordBreak: 'break-word' }}>
                      <MarkdownText text={fileP.caption} sent={sent} />
                    </div>
                  )}
                </div>
              )
            })()
          ) : (
            <div style={{ fontSize: 13.5, lineHeight: 1.58, wordBreak: 'break-word' }}>
              <MarkdownText text={msg.plainText} sent={sent} />
              {msg.edited && (
                <span style={{ fontSize: 9.5, opacity: 0.72, marginLeft: 5, fontStyle: 'italic' }}>(đã sửa)</span>
              )}
            </div>
          )}

          {showRaw && msg.ct && (
            <div
              style={{
                marginTop: 7,
                fontSize: 9,
                fontFamily: 'ui-monospace, Consolas, monospace',
                color: sent ? 'rgba(255,255,255,0.74)' : 'var(--sc-text3)',
                background: sent ? 'rgba(0,0,0,0.18)' : 'var(--sc-bg2)',
                padding: '5px 7px',
                borderRadius: 7,
                wordBreak: 'break-all',
                lineHeight: 1.45,
                borderTop: sent ? '0.5px solid rgba(255,255,255,0.2)' : '0.5px solid var(--sc-border2)',
              }}
            >
              <span style={{ opacity: 0.72 }}>IV: </span>
              {msg.iv?.slice(0, 16)}…<br />
              <span style={{ opacity: 0.72 }}>CT: </span>
              {msg.ct.slice(0, 40)}…<br />
              {msg.seq != null && (
                <>
                  <span style={{ opacity: 0.72 }}>Seq: </span>#{msg.seq} · Epoch #{msg.keyEpoch ?? 0}
                </>
              )}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 5,
              justifyContent: sent ? 'flex-end' : 'flex-start',
              flexWrap: 'wrap',
            }}
          >
            <RelTime t={t} style={{ fontSize: 9.5, color: sent ? 'rgba(255,255,255,0.72)' : 'var(--sc-text3)' }} />
            {msg.sigOk !== undefined && (
              <span
                title={msg.sigOk ? 'Chữ ký ECDSA P-256 hợp lệ' : 'Chữ ký không hợp lệ'}
                style={{
                  fontSize: 9,
                  padding: '1px 6px',
                  borderRadius: 99,
                  background: sent
                    ? 'rgba(255,255,255,0.16)'
                    : msg.sigOk
                      ? 'var(--sc-accent-soft)'
                      : 'rgba(239,68,68,0.12)',
                  color: sent
                    ? 'rgba(255,255,255,0.95)'
                    : msg.sigOk
                      ? 'var(--sc-accent)'
                      : '#DC2626',
                  fontWeight: 600,
                }}
              >
                🔒 {msg.sigOk ? '✓' : '✗'}
              </span>
            )}
            {sent && (
              <span
                title={msg.read ? 'Đã đọc' : msg.delivered ? 'Đã gửi' : 'Đang gửi'}
                style={{ fontSize: 10, fontWeight: 700, color: msg.read ? '#ECFDF5' : 'rgba(255,255,255,0.58)' }}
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
              bottom: -19,
              [sent ? 'right' : 'left']: 6,
              display: 'flex',
              gap: 4,
              flexWrap: 'wrap',
            }}
          >
            {reactEntries.map(([emoji, users]) => {
              const iReacted = Boolean(me && users.includes(me))
              const tooltip = users.map((u) => nameMap?.[u] || u).join(', ')
              return (
                <button
                  key={emoji}
                  onClick={() => onReact(msg.id, emoji)}
                  title={tooltip}
                  style={{
                    fontSize: 11.5,
                    background: iReacted ? 'var(--sc-accent-soft)' : 'var(--sc-bg1)',
                    color: iReacted ? 'var(--sc-accent)' : 'var(--sc-text1)',
                    border: `0.5px solid ${iReacted ? 'var(--sc-accent)' : 'var(--sc-border1)'}`,
                    borderRadius: 99,
                    padding: '1px 7px',
                    cursor: 'pointer',
                    lineHeight: 1.6,
                    fontWeight: iReacted ? 700 : 500,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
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
              ...(openDown ? { top: 'calc(100% + 6px)' } : { bottom: 'calc(100% + 6px)' }),
              background: 'var(--sc-bg1)',
              border: '0.5px solid var(--sc-border1)',
              borderRadius: 12,
              padding: 5,
              zIndex: 30,
              minWidth: 172,
              boxShadow: '0 10px 30px var(--sc-shadow)',
              animation: 'scFadeIn 0.14s ease',
            }}
          >
            {menuActions.map(([lbl, fn, danger]) => (
              <button
                key={lbl}
                className="sc-menu-item"
                onClick={fn}
                style={{
                  color: danger ? '#EF4444' : 'var(--sc-text1)',
                  fontWeight: danger ? 600 : 500,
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
              ...(openDown ? { top: 'calc(100% + 6px)' } : { bottom: 'calc(100% + 6px)' }),
              background: 'var(--sc-bg1)',
              border: '0.5px solid var(--sc-border1)',
              borderRadius: 14,
              padding: 9,
              zIndex: 30,
              width: 240,
              boxShadow: '0 10px 30px var(--sc-shadow)',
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
                padding: '6px 9px',
                fontSize: 11,
                border: '0.5px solid var(--sc-border1)',
                borderRadius: 8,
                background: 'var(--sc-bg2)',
                color: 'var(--sc-text1)',
                outline: 'none',
                marginBottom: 7,
              }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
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
                    padding: '3px 4px',
                    borderRadius: 7,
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
