import { useState } from 'react'
import { genRoom, hashDecoyPhrase, normalizeRoomCode } from '../crypto'
import { safeStorageGet, safeStorageRemove, safeStorageSet } from '../utils'

interface SetupScreenProps {
  initialRoom?: string
  onJoin: (roomCode: string) => void
  darkMode: boolean
  onToggleDark: () => void
}

export function SetupScreen({ initialRoom, onJoin, darkMode, onToggleDark }: SetupScreenProps) {
  const [room, setRoom] = useState(() => (initialRoom ? normalizeRoomCode(initialRoom) : genRoom()))
  const [showDecoy, setShowDecoy] = useState(false)
  const [decoyPhrase, setDecoyPhrase] = useState('')
  const [decoyStored, setDecoyStored] = useState(false)
  const [hasDecoy, setHasDecoy] = useState(() => Boolean(safeStorageGet('sc-decoy-hash', true)))

  const saveDecoy = async () => {
    const normalized = normalizeRoomCode(decoyPhrase)
    if (!normalized) return
    const digest = await hashDecoyPhrase(normalized)
    safeStorageSet('sc-decoy-hash', digest, true)
    setHasDecoy(true)
    setDecoyPhrase('')
    setDecoyStored(true)
    setTimeout(() => setDecoyStored(false), 2000)
  }

  const clearDecoy = () => {
    safeStorageRemove('sc-decoy-hash', true)
    setHasDecoy(false)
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
        gap: 16,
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
            width: 56,
            height: 56,
            margin: '0 auto 10px',
            borderRadius: 16,
            background: 'linear-gradient(135deg,#1D9E75,#0A5C44)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 28,
            boxShadow: '0 8px 24px rgba(29,158,117,0.35)',
          }}
        >
          🔒
        </div>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.14em', color: 'var(--sc-text1)' }}>
          SECURECHAT <span style={{ fontSize: 11, fontWeight: 600, color: '#1D9E75' }}>v2.0</span>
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
          ECDH P-256 · HKDF-SHA-256 · AES-256-GCM · ECDSA · PFS
        </div>
      </div>

      <div
        style={{
          background: 'var(--sc-bg2)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 14,
          padding: 18,
          width: '100%',
          maxWidth: 340,
          display: 'flex',
          flexDirection: 'column',
          gap: 13,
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
          <div style={{ fontSize: 10.5, color: '#0F6E56', lineHeight: 1.65 }}>
            <strong>🕵️ Danh tính ẩn danh tuyệt đối:</strong>
            <br />
            ID sinh ngẫu nhiên từ SHA-256 Public Key — không máy chủ, không lưu dữ liệu cá nhân.
          </div>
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
            <span>Mã phòng (tối đa 12 ký tự)</span>
            <span style={{ color: 'var(--sc-text3)' }}>{room.length}/12</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={room}
              onChange={(e) => setRoom(normalizeRoomCode(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && room.trim()) onJoin(room.trim())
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

        <button
          onClick={() => room.trim() && onJoin(room.trim())}
          disabled={!room.trim()}
          style={{
            padding: '11px',
            borderRadius: 9,
            border: 'none',
            background: room.trim() ? 'linear-gradient(135deg,#1D9E75,#0A7055)' : 'var(--sc-bg3)',
            color: room.trim() ? 'white' : 'var(--sc-text3)',
            fontSize: 13,
            fontWeight: 700,
            cursor: room.trim() ? 'pointer' : 'not-allowed',
            boxShadow: room.trim() ? '0 3px 12px rgba(29,158,117,0.38)' : 'none',
            transition: 'all 0.2s',
          }}
        >
          🔐 Tham gia kênh bảo mật
        </button>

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
                disabled={!decoyPhrase.trim()}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: 'none',
                  background: decoyStored ? '#1D9E75' : '#EF9F27',
                  color: 'white',
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: decoyPhrase.trim() ? 'pointer' : 'not-allowed',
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
          padding: '10px 14px',
          maxWidth: 340,
          width: '100%',
        }}
      >
        <div style={{ fontSize: 10.5, color: '#0C447C', lineHeight: 1.7 }}>
          <strong>📖 Hướng dẫn nhanh:</strong>
          <br />
          1. Nhấn <strong>Tham gia kênh bảo mật</strong>
          <br />
          2. Nhấn <strong>Mở Tab thứ 2</strong> (hoặc nhập cùng mã phòng ở tab khác)
          <br />
          3. So sánh <strong>Safety Number</strong> và chat E2E với Voice, File, Markdown!
        </div>
      </div>

      <div
        style={{
          background: '#FCEBEB',
          border: '0.5px solid #F09595',
          borderRadius: 9,
          padding: '9px 14px',
          maxWidth: 340,
          width: '100%',
        }}
      >
        <div style={{ fontSize: 10.5, color: '#A32D2D', lineHeight: 1.65 }}>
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
  room: string | null
  onLeave: () => void
}

export function WaitingScreen({ myAgentId, room, onLeave }: WaitingScreenProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)

  const copyCode = () => {
    if (!room) return
    navigator.clipboard?.writeText(room).catch(() => undefined)
    setCopied('code')
    setTimeout(() => setCopied(null), 2000)
  }

  const getInviteUrl = () => {
    const url = new URL(window.location.href)
    if (room) url.searchParams.set('room', room)
    return url.toString()
  }

  const copyLink = () => {
    navigator.clipboard?.writeText(getInviteUrl()).catch(() => undefined)
    setCopied('link')
    setTimeout(() => setCopied(null), 2000)
  }

  const openSecondTab = () => {
    window.open(getInviteUrl(), '_blank', 'noopener,noreferrer')
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        gap: 16,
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
          Kết nối ngang hàng cục bộ qua BroadcastChannel API
        </div>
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
              fontFamily: 'ui-monospace, Consolas, monospace',
              fontWeight: 700,
              color: '#0F6E56',
              letterSpacing: '0.06em',
            }}
          >
            {myAgentId}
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
          onClick={openSecondTab}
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
          🪟 Mở Tab thứ 2 ngay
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
        <button
          onClick={copyLink}
          style={{
            padding: '8px 14px',
            borderRadius: 8,
            border: '0.5px solid var(--sc-border1)',
            background: copied === 'link' ? '#E1F5EE' : 'var(--sc-bg2)',
            cursor: 'pointer',
            fontSize: 11,
            color: copied === 'link' ? '#0F6E56' : 'var(--sc-text2)',
          }}
        >
          {copied === 'link' ? '✓ Đã chép link' : '🔗 Chép link mời'}
        </button>
      </div>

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
