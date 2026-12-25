import { useEffect, useRef, useState } from 'react'
import { genRoom, hashDecoyPhrase, normalizeRoomCode } from '../crypto'
import { isValidRelayUrl } from '../transport'
import type { ChatMode, TransportStatus } from '../types'
import { copyText, safeStorageGet, safeStorageRemove, safeStorageSet } from '../utils'

interface SetupScreenProps {
  initialRoom?: string
  chatMode: ChatMode
  onChangeChatMode: (mode: ChatMode) => void
  displayName: string
  onChangeDisplayName: (name: string) => void
  customBroker: string
  onChangeCustomBroker: (url: string) => void
  onJoin: (roomCode: string, groupPassphrase?: string) => void
  darkMode: boolean
  onToggleDark: () => void
}

export function SetupScreen({
  initialRoom,
  chatMode,
  onChangeChatMode,
  displayName,
  onChangeDisplayName,
  customBroker,
  onChangeCustomBroker,
  onJoin,
  darkMode,
  onToggleDark,
}: SetupScreenProps) {
  const [room, setRoom] = useState(() => (initialRoom ? normalizeRoomCode(initialRoom) : genRoom()))
  const [groupPassphrase, setGroupPassphrase] = useState('')
  const [showGroupPass, setShowGroupPass] = useState(false)
  const [showDecoy, setShowDecoy] = useState(false)
  const [showNetSettings, setShowNetSettings] = useState(false)
  const [decoyPhrase, setDecoyPhrase] = useState('')
  const [decoyStored, setDecoyStored] = useState(false)
  const [hasDecoy, setHasDecoy] = useState(() => Boolean(safeStorageGet('sc-decoy-hash', true)))
  const decoyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (decoyTimerRef.current) clearTimeout(decoyTimerRef.current)
    }
  }, [])

  const hasWebCrypto = typeof window !== 'undefined' && window.isSecureContext && Boolean(window.crypto?.subtle)
  const customBrokerInvalid = Boolean(customBroker.trim()) && !isValidRelayUrl(customBroker)

  const saveDecoy = async () => {
    const normalized = normalizeRoomCode(decoyPhrase)
    if (!normalized || !hasWebCrypto) return
    const digest = await hashDecoyPhrase(normalized)
    safeStorageSet('sc-decoy-hash', digest, true)
    setHasDecoy(true)
    setDecoyPhrase('')
    setDecoyStored(true)
    if (decoyTimerRef.current) clearTimeout(decoyTimerRef.current)
    decoyTimerRef.current = setTimeout(() => setDecoyStored(false), 2000)
  }

  const clearDecoy = () => {
    safeStorageRemove('sc-decoy-hash', true)
    setHasDecoy(false)
  }

  const triggerJoin = () => {
    if (!room.trim() || !hasWebCrypto) return
    onJoin(room.trim(), chatMode === 'group' ? groupPassphrase : undefined)
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        overflowY: 'auto',
        gap: 14,
        padding: 20,
        position: 'relative',
        background: 'var(--sc-bg1)',
      }}
    >
      <button
        onClick={onToggleDark}
        title={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
        style={{
          position: 'absolute',
          top: 14,
          right: 14,
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 20,
          padding: '5px 11px',
          background: 'var(--sc-bg2)',
          cursor: 'pointer',
          fontSize: 14,
          lineHeight: 1,
        }}
      >
        {darkMode ? '☀️' : '🌙'}
      </button>

      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 54,
            height: 54,
            margin: '0 auto 10px',
            borderRadius: 16,
            background: 'linear-gradient(135deg,#1D9E75,#0A5C44)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 27,
            boxShadow: '0 8px 24px rgba(29,158,117,0.35)',
          }}
        >
          🔒
        </div>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.14em', color: 'var(--sc-text1)' }}>
          SECURECHAT <span style={{ fontSize: 11, fontWeight: 600, color: '#1D9E75' }}>v2.14</span>
        </div>
        <div
          style={{
            fontSize: 10,
            color: 'var(--sc-text3)',
            marginTop: 4,
            fontFamily: 'ui-monospace, Consolas, monospace',
            letterSpacing: '0.05em',
          }}
        >
          ECDH P-256 · HKDF · AES-256-GCM · ECDSA · DIRECT & GROUP E2E
        </div>
      </div>

      {initialRoom && hasWebCrypto && (
        <div
          style={{
            background: '#E1F5EE',
            border: '0.5px solid #5DCAA5',
            borderRadius: 10,
            padding: '8px 14px',
            maxWidth: 360,
            width: '100%',
            fontSize: 10.5,
            color: '#0F6E56',
            lineHeight: 1.55,
            textAlign: 'center',
          }}
        >
          📩 Bạn được mời vào {chatMode === 'group' ? 'nhóm' : 'phòng'}{' '}
          <strong>{normalizeRoomCode(initialRoom)}</strong> — nhấn nút bên dưới để tham gia ngay!
        </div>
      )}

      {!hasWebCrypto && (
        <div
          style={{
            background: '#FCEBEB',
            border: '0.5px solid #F09595',
            borderRadius: 10,
            padding: '10px 14px',
            maxWidth: 360,
            width: '100%',
            fontSize: 10.5,
            color: '#A32D2D',
            lineHeight: 1.6,
          }}
        >
          <strong>⚠️ Trình duyệt đang chặn WebCrypto (không phải HTTPS):</strong>
          <br />
          Khi mở bằng IP LAN dạng <code>http://192.168.x.x</code>, trình duyệt tắt API mã hóa. Hãy mở qua <strong>HTTPS</strong> (deploy lên GitHub Pages / Vercel) hoặc <code>localhost</code> để mã hóa E2E hoạt động.
        </div>
      )}

      <div
        style={{
          background: 'var(--sc-bg2)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 14,
          padding: 18,
          width: '100%',
          maxWidth: 360,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            background: '#E1F5EE',
            border: '0.5px solid #5DCAA5',
            borderRadius: 9,
            padding: '8px 12px',
          }}
        >
          <div style={{ fontSize: 10.5, color: '#0F6E56', lineHeight: 1.6 }}>
            {chatMode === 'group' ? (
              <>
                <strong>👥 Chat Nhóm E2E (Đa thiết bị):</strong>
                <br />
                Nhiều người cùng trò chuyện bảo mật qua Internet Relay. Mọi tin nhắn được mã hóa AES-256-GCM và ký số ECDSA P-256 riêng cho từng thành viên.
              </>
            ) : (
              <>
                <strong>💬 Chat 1-1 Riêng tư (Zero-Knowledge E2E):</strong>
                <br />
                Trao đổi khóa ECDH P-256 trực tiếp giữa 2 thiết bị, có mã xác minh Safety Number và tự động chặn thiết bị thứ 3.
              </>
            )}
          </div>
        </div>

        {/* Room Mode Selector */}
        <div>
          <div
            style={{
              fontSize: 10,
              color: 'var(--sc-text2)',
              marginBottom: 6,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>Chế độ phòng</span>
            <button
              onClick={() => setShowNetSettings((v) => !v)}
              style={{
                fontSize: 9.5,
                color: '#1D9E75',
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                textDecoration: 'underline',
                padding: 0,
                textTransform: 'none',
                letterSpacing: 0,
              }}
            >
              {showNetSettings ? 'Ẩn Relay' : '⚙️ Tùy chỉnh Relay'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {(
              [
                ['direct', '💬 1-1 Riêng tư'],
                ['group', '👥 Chat Nhóm E2E'],
              ] as Array<[ChatMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => onChangeChatMode(m)}
                style={{
                  flex: 1,
                  padding: '8px 8px',
                  borderRadius: 8,
                  fontSize: 10.5,
                  fontWeight: chatMode === m ? 700 : 500,
                  cursor: 'pointer',
                  border: `0.5px solid ${chatMode === m ? '#5DCAA5' : 'var(--sc-border1)'}`,
                  background: chatMode === m ? '#E1F5EE' : 'var(--sc-bg1)',
                  color: chatMode === m ? '#0F6E56' : 'var(--sc-text2)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {showNetSettings && (
            <div style={{ marginTop: 8 }}>
              <input
                value={customBroker}
                onChange={(e) => onChangeCustomBroker(e.target.value)}
                placeholder="Mặc định: tự động EMQX → HiveMQ → Mosquitto"
                style={{
                  width: '100%',
                  padding: '6px 9px',
                  borderRadius: 7,
                  fontSize: 10.5,
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  border: `0.5px solid ${customBrokerInvalid ? '#F09595' : 'var(--sc-border1)'}`,
                  background: 'var(--sc-bg1)',
                  color: 'var(--sc-text1)',
                  outline: 'none',
                }}
              />
              <div style={{ fontSize: 9.5, color: customBrokerInvalid ? '#A32D2D' : 'var(--sc-text3)', marginTop: 4 }}>
                {customBrokerInvalid
                  ? 'URL Relay phải bắt đầu bằng wss:// hoặc ws:// (nếu sai sẽ tự dùng Relay mặc định).'
                  : 'Để trống để tự động chọn máy chủ Relay công cộng (WSS) ổn định nhất.'}
              </div>
            </div>
          )}
        </div>

        {/* Optional Display Name */}
        <div>
          <div
            style={{
              fontSize: 10,
              color: 'var(--sc-text2)',
              marginBottom: 5,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>Tên hiển thị (tùy chọn)</span>
            <span style={{ color: 'var(--sc-text3)' }}>{displayName.length}/24</span>
          </div>
          <input
            value={displayName}
            onChange={(e) => onChangeDisplayName(e.target.value.slice(0, 24))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') triggerJoin()
            }}
            placeholder="Để trống để dùng ID ẩn danh (Agent-XXXXXX)"
            maxLength={24}
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 8,
              fontSize: 12,
              border: '0.5px solid var(--sc-border1)',
              background: 'var(--sc-bg1)',
              color: 'var(--sc-text1)',
              outline: 'none',
            }}
          />
        </div>

        <div>
          <div
            style={{
              fontSize: 10,
              color: 'var(--sc-text2)',
              marginBottom: 6,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>{chatMode === 'group' ? 'Mã nhóm (tối đa 12 ký tự)' : 'Mã phòng (tối đa 12 ký tự)'}</span>
            <span style={{ color: 'var(--sc-text3)' }}>{room.length}/12</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={room}
              onChange={(e) => setRoom(normalizeRoomCode(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') triggerJoin()
              }}
              placeholder="VD: XKCD42"
              style={{
                flex: 1,
                padding: '9px 12px',
                borderRadius: 8,
                fontSize: 15,
                fontWeight: 700,
                fontFamily: 'ui-monospace, Consolas, monospace',
                letterSpacing: '0.18em',
                textAlign: 'center',
                border: '0.5px solid var(--sc-border1)',
                background: 'var(--sc-bg1)',
                color: 'var(--sc-text1)',
                outline: 'none',
              }}
            />
            <button
              onClick={() => setRoom(genRoom())}
              title="Tạo mã ngẫu nhiên mới"
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                border: '0.5px solid var(--sc-border1)',
                background: 'var(--sc-bg1)',
                cursor: 'pointer',
                fontSize: 15,
                color: 'var(--sc-text2)',
              }}
            >
              🔄
            </button>
          </div>
        </div>

        {chatMode === 'group' && (
          <div>
            <div
              style={{
                fontSize: 10,
                color: 'var(--sc-text2)',
                marginBottom: 5,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                fontWeight: 600,
              }}
            >
              Mật khẩu nhóm (tùy chọn)
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type={showGroupPass ? 'text' : 'password'}
                value={groupPassphrase}
                onChange={(e) => setGroupPassphrase(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') triggerJoin()
                }}
                placeholder="Để trống hoặc nhập mật khẩu chung…"
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  border: '0.5px solid var(--sc-border1)',
                  background: 'var(--sc-bg1)',
                  color: 'var(--sc-text1)',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => setShowGroupPass((v) => !v)}
                title={showGroupPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{
                  padding: '6px 10px',
                  borderRadius: 8,
                  border: '0.5px solid var(--sc-border1)',
                  background: 'var(--sc-bg1)',
                  cursor: 'pointer',
                  fontSize: 13,
                  color: 'var(--sc-text2)',
                }}
              >
                {showGroupPass ? '🙈' : '👁'}
              </button>
            </div>
            <div style={{ fontSize: 9.5, color: 'var(--sc-text3)', marginTop: 4 }}>
              Mọi thành viên phải nhập cùng mã nhóm (và cùng mật khẩu nếu có) để giải mã.
            </div>
          </div>
        )}

        <button
          onClick={triggerJoin}
          disabled={!room.trim() || !hasWebCrypto}
          style={{
            padding: '11px',
            borderRadius: 9,
            border: 'none',
            background: room.trim() && hasWebCrypto ? 'linear-gradient(135deg,#1D9E75,#0A7055)' : 'var(--sc-bg3)',
            color: room.trim() && hasWebCrypto ? 'white' : 'var(--sc-text3)',
            fontSize: 13,
            fontWeight: 700,
            cursor: room.trim() && hasWebCrypto ? 'pointer' : 'not-allowed',
            boxShadow: room.trim() && hasWebCrypto ? '0 3px 12px rgba(29,158,117,0.38)' : 'none',
            transition: 'all 0.2s',
          }}
        >
          {chatMode === 'group' ? '👥 Tham gia nhóm bảo mật' : '🔐 Tham gia kênh 1-1 bảo mật'}
        </button>

        {/* Plausible Deniability */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            onClick={() => setShowDecoy((s) => !s)}
            style={{
              fontSize: 10.5,
              color: 'var(--sc-text3)',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
              padding: 0,
            }}
          >
            🎭 {showDecoy ? 'Ẩn' : 'Cấu hình'} mật khẩu giả (Plausible Deniability)
          </button>
          {hasDecoy && (
            <span
              style={{
                fontSize: 9,
                padding: '1px 6px',
                borderRadius: 6,
                background: '#FAEEDA',
                color: '#854F0B',
                border: '0.5px solid #EF9F27',
                fontWeight: 600,
              }}
            >
              Đã bật
            </span>
          )}
        </div>

        {showDecoy && (
          <div
            style={{
              background: '#FAEEDA',
              border: '0.5px solid #EF9F27',
              borderRadius: 9,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ fontSize: 10, color: '#854F0B', lineHeight: 1.6 }}>
              🎭 Nhập mã phòng giả (chữ/số, tối đa 12 ký tự, chỉ lưu mã băm <strong>SHA-256</strong>). Khi nhập mã này vào ô Mã phòng, ứng dụng sẽ mở một đoạn chat bình thường vô hại.
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                value={decoyPhrase}
                onChange={(e) => setDecoyPhrase(normalizeRoomCode(e.target.value))}
                placeholder="VD: COFFEE123"
                maxLength={12}
                style={{
                  flex: 1,
                  padding: '6px 9px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  letterSpacing: '0.1em',
                  border: '0.5px solid #EF9F27',
                  background: 'white',
                  color: '#854F0B',
                  outline: 'none',
                }}
              />
              <button
                onClick={() => void saveDecoy()}
                disabled={!decoyPhrase.trim() || !hasWebCrypto}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: 'none',
                  background: decoyStored ? '#1D9E75' : '#EF9F27',
                  color: 'white',
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: decoyPhrase.trim() && hasWebCrypto ? 'pointer' : 'not-allowed',
                }}
              >
                {decoyStored ? '✓ Đã lưu' : 'Lưu'}
              </button>
              {hasDecoy && (
                <button
                  onClick={clearDecoy}
                  title="Xóa mã giả"
                  style={{
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '0.5px solid #EF9F27',
                    background: 'white',
                    color: '#854F0B',
                    fontSize: 10,
                    cursor: 'pointer',
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div
        style={{
          background: '#E6F1FB',
          border: '0.5px solid #85B7EB',
          borderRadius: 9,
          padding: '9px 14px',
          maxWidth: 360,
          width: '100%',
        }}
      >
        <div style={{ fontSize: 10.5, color: '#0C447C', lineHeight: 1.65 }}>
          {chatMode === 'group' ? (
            <>
              <strong>📖 Cách tạo & mời vào nhóm E2E:</strong>
              <br />
              1. Chọn <strong>Chat Nhóm E2E</strong>, đặt mã nhóm (và mật khẩu nếu cần) rồi nhấn <strong>Tham gia</strong>
              <br />
              2. Nhấn nút <strong>🔗 Chép link mời</strong> gửi cho các thành viên khác
              <br />
              3. Mọi người vào cùng mã nhóm là có thể chat ngay, hỗ trợ xoay khóa nhóm PFS!
            </>
          ) : (
            <>
              <strong>📖 Cách kết nối 1-1 trên 2 thiết bị:</strong>
              <br />
              1. Chọn <strong>1-1 Riêng tư</strong> và nhấn <strong>Tham gia kênh</strong>
              <br />
              2. Gửi <strong>mã phòng</strong> hoặc <strong>link mời</strong> cho đối phương mở trên máy khác
              <br />
              3. Hai máy tự trao đổi khóa ECDH & hiển thị <strong>Safety Number</strong> để xác minh!
            </>
          )}
        </div>
      </div>

      <div
        style={{
          background: '#FCEBEB',
          border: '0.5px solid #F09595',
          borderRadius: 9,
          padding: '8px 14px',
          maxWidth: 360,
          width: '100%',
        }}
      >
        <div style={{ fontSize: 10.5, color: '#A32D2D', lineHeight: 1.6 }}>
          <strong>🚨 Panic Button:</strong> Nhấn{' '}
          <kbd
            style={{
              padding: '1px 5px',
              border: '0.5px solid #F09595',
              borderRadius: 3,
              fontFamily: 'ui-monospace, Consolas, monospace',
              background: 'white',
            }}
          >
            Esc
          </kbd>{' '}
          × 3 để <strong>xóa sạch khóa & tự hủy khẩn cấp</strong>.
        </div>
      </div>
    </div>
  )
}

interface WaitingScreenProps {
  myAgentId: string | null
  myDisplayName?: string
  room: string | null
  transportStatus: TransportStatus | null
  onLeave: () => void
}

export function WaitingScreen({ myAgentId, myDisplayName, room, transportStatus, onLeave }: WaitingScreenProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    }
  }, [])

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const copyCode = () => {
    if (!room) return
    void copyText(room)
    setCopied('code')
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(null), 2000)
  }

  const getInviteUrl = () => {
    const url = new URL(window.location.href)
    if (room) url.searchParams.set('room', room)
    url.searchParams.set('mode', 'direct')
    return url.toString()
  }

  const copyLink = () => {
    void copyText(getInviteUrl())
    setCopied('link')
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(null), 2000)
  }

  const shareInvite = () => {
    if (!canNativeShare || !room) return
    navigator
      .share({
        title: `SecureChat — Phòng ${room}`,
        text: `Tham gia phòng chat mã hóa E2E SecureChat với mã: ${room}`,
        url: getInviteUrl(),
      })
      .catch(() => undefined)
  }

  const statusColors: Record<TransportStatus['state'], { bg: string; fg: string; border: string; icon: string }> = {
    connected: { bg: '#E1F5EE', fg: '#0F6E56', border: '#5DCAA5', icon: '🟢' },
    connecting: { bg: '#FAEEDA', fg: '#854F0B', border: '#EF9F27', icon: '🟡' },
    reconnecting: { bg: '#FCEBEB', fg: '#A32D2D', border: '#F09595', icon: '🔄' },
  }
  const st = transportStatus ? statusColors[transportStatus.state] : statusColors.connecting

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        overflowY: 'auto',
        gap: 14,
        padding: 24,
        textAlign: 'center',
        background: 'var(--sc-bg1)',
      }}
    >
      <div style={{ fontSize: 38, animation: 'scPulse 1.5s ease-in-out infinite' }}>📡</div>
      <div>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 4 }}>
          Đang chờ đối phương tham gia…
        </div>
        <div style={{ fontSize: 11, color: 'var(--sc-text3)' }}>
          Tự động phát tín hiệu bắt tay ECDH qua Internet Relay (WSS)
        </div>
      </div>

      {/* Relay Status Pill */}
      <div
        style={{
          padding: '5px 12px',
          borderRadius: 20,
          background: st.bg,
          color: st.fg,
          border: `0.5px solid ${st.border}`,
          fontSize: 10.5,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span>{st.icon}</span>
        <span>{transportStatus?.detail || 'Đang khởi tạo kết nối Relay…'}</span>
      </div>

      {myAgentId && (
        <div
          style={{
            background: 'var(--sc-bg2)',
            border: '0.5px solid var(--sc-border1)',
            borderRadius: 10,
            padding: '8px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span style={{ fontSize: 10.5, color: 'var(--sc-text2)' }}>Danh tính của bạn:</span>
          <span
            style={{
              fontFamily: myDisplayName ? 'inherit' : 'ui-monospace, Consolas, monospace',
              fontWeight: 700,
              color: '#0F6E56',
              letterSpacing: myDisplayName ? '0' : '0.06em',
            }}
          >
            {myDisplayName ? `${myDisplayName} (${myAgentId})` : myAgentId}
          </span>
        </div>
      )}

      <div
        style={{
          fontFamily: 'ui-monospace, Consolas, monospace',
          fontSize: 24,
          fontWeight: 800,
          letterSpacing: '0.26em',
          padding: '12px 28px',
          borderRadius: 12,
          background: '#E1F5EE',
          color: '#0F6E56',
          border: '1.5px solid #5DCAA5',
          animation: 'scPulse 2s ease-in-out infinite',
        }}
      >
        {room}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <button
          onClick={copyLink}
          style={{
            padding: '8px 16px',
            borderRadius: 8,
            border: 'none',
            background: 'linear-gradient(135deg,#1D9E75,#0A7055)',
            color: 'white',
            cursor: 'pointer',
            fontSize: 11.5,
            fontWeight: 600,
            boxShadow: '0 2px 10px rgba(29,158,117,0.35)',
          }}
        >
          {copied === 'link' ? '✓ Đã sao chép link mời' : '🔗 Chép link mời'}
        </button>
        <button
          onClick={copyCode}
          style={{
            padding: '8px 14px',
            borderRadius: 8,
            border: '0.5px solid var(--sc-border1)',
            background: copied === 'code' ? '#E1F5EE' : 'var(--sc-bg2)',
            cursor: 'pointer',
            fontSize: 11,
            color: copied === 'code' ? '#0F6E56' : 'var(--sc-text2)',
          }}
        >
          {copied === 'code' ? '✓ Đã sao chép mã' : '📋 Chép mã phòng'}
        </button>
        {canNativeShare && (
          <button
            onClick={shareInvite}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '0.5px solid var(--sc-border1)',
              background: 'var(--sc-bg2)',
              cursor: 'pointer',
              fontSize: 11,
              color: 'var(--sc-text2)',
            }}
          >
            📤 Chia sẻ
          </button>
        )}
      </div>

      {isLocalhost && (
        <div
          style={{
            maxWidth: 380,
            fontSize: 10,
            color: '#854F0B',
            background: '#FAEEDA',
            border: '0.5px solid #EF9F27',
            borderRadius: 8,
            padding: '8px 12px',
            lineHeight: 1.55,
          }}
        >
          💡 <strong>Mẹo dùng 2 máy:</strong> Trình duyệt yêu cầu <strong>HTTPS</strong> cho WebCrypto khi mở từ máy khác. Hãy mở trang web HTTPS đã deploy rồi nhập cùng mã <strong>{room}</strong>!
        </div>
      )}

      <button
        onClick={onLeave}
        style={{
          padding: '7px 14px',
          borderRadius: 8,
          border: '0.5px solid var(--sc-border2)',
          background: 'none',
          cursor: 'pointer',
          fontSize: 11,
          color: 'var(--sc-text3)',
        }}
      >
        ← Quay lại màn hình chính
      </button>
    </div>
  )
}
