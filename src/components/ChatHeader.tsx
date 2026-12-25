import type { Dispatch, SetStateAction } from 'react'
import { Avatar } from './SharedUI'
import type { ChatMode, PeerInfo, TabId, TransportStatus } from '../types'
import { playPanic } from '../utils'

export interface ChatHeaderProps {
  chatMode: ChatMode
  copyInviteLink: () => void
  darkMode: boolean
  decoyMode: boolean
  displayName: string
  editingMyName: boolean
  handleLeave: () => void
  me: string | null
  myNameDraft: string
  notifOn: boolean
  peerAgentId: string | undefined
  peerInfo: PeerInfo | null
  peerOnline: boolean
  peerVerified: boolean
  peers: PeerInfo[]
  room: string | null
  saveLiveDisplayName: () => void
  setEditingMyName: Dispatch<SetStateAction<boolean>>
  setMyNameDraft: Dispatch<SetStateAction<string>>
  setPrivacyShield: Dispatch<SetStateAction<boolean>>
  setShowFPModal: Dispatch<SetStateAction<boolean>>
  setShowMembersModal: Dispatch<SetStateAction<boolean>>
  setShowPanic: Dispatch<SetStateAction<boolean>>
  setTab: Dispatch<SetStateAction<TabId>>
  soundOn: boolean
  tab: TabId
  tabUnread: number
  toggleDark: () => void
  toggleNotif: () => void
  toggleSound: () => void
  transportStatus: TransportStatus | null
}

export function ChatHeader({
  chatMode,
  copyInviteLink,
  darkMode,
  decoyMode,
  displayName,
  editingMyName,
  handleLeave,
  me,
  myNameDraft,
  notifOn,
  peerAgentId,
  peerInfo,
  peerOnline,
  peerVerified,
  peers,
  room,
  saveLiveDisplayName,
  setEditingMyName,
  setMyNameDraft,
  setPrivacyShield,
  setShowFPModal,
  setShowMembersModal,
  setShowPanic,
  setTab,
  soundOn,
  tab,
  tabUnread,
  toggleDark,
  toggleNotif,
  toggleSound,
  transportStatus,
}: ChatHeaderProps) {
  const TABS: Array<[TabId, string]> = [
    ['chat', '💬 Chat'],
    ['encrypt', '🔐 Mã hóa'],
    ['mitm', '⚔️ Lab MITM'],
    ['log', '📋 Nhật ký'],
    ['keys', '🗝 Khóa'],
    ['ai', '🤖 AI'],
  ]

  return (
    <>
    {/* HEADER */}
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '9px 14px',
        borderBottom: '0.5px solid var(--sc-border1)',
        background: 'var(--sc-bg2)',
        flexShrink: 0,
        gap: 8,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: 'linear-gradient(135deg,#1D9E75,#0A5C44)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 17,
            flexShrink: 0,
            boxShadow: '0 2px 8px rgba(29,158,117,0.38)',
          }}
        >
          {chatMode === 'group' && !decoyMode ? '👥' : '🔒'}
        </div>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--sc-text1)',
              letterSpacing: '0.03em',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              flexWrap: 'wrap',
            }}
          >
            SecureChat
            {chatMode === 'group' && !decoyMode && (
              <span
                style={{
                  fontSize: 8.5,
                  background: '#E1F5EE',
                  color: '#0F6E56',
                  border: '0.5px solid #5DCAA5',
                  borderRadius: 5,
                  padding: '1px 5px',
                  fontWeight: 700,
                }}
              >
                👥 NHÓM
              </span>
            )}
            {chatMode === 'direct' && peerVerified && !decoyMode && (
              <span
                title="Safety Number đã xác minh"
                style={{
                  fontSize: 9,
                  background: '#E1F5EE',
                  color: '#0F6E56',
                  border: '0.5px solid #5DCAA5',
                  borderRadius: 5,
                  padding: '1px 5px',
                  fontWeight: 700,
                }}
              >
                ✓ VERIFIED
              </span>
            )}
            {!decoyMode && transportStatus && (
              <span
                title={transportStatus.detail}
                style={{
                  fontSize: 8.5,
                  background: transportStatus.state === 'connected' ? '#E6F1FB' : 'var(--sc-bg3)',
                  color: transportStatus.state === 'connected' ? '#0C447C' : 'var(--sc-text2)',
                  border: `0.5px solid ${transportStatus.state === 'connected' ? '#85B7EB' : 'var(--sc-border2)'}`,
                  borderRadius: 5,
                  padding: '1px 5px',
                  fontWeight: 600,
                }}
              >
                {transportStatus.state === 'connected'
                  ? `🌐 ${transportStatus.brokerName}`
                  : '🟡 Relay…'}
              </span>
            )}
            {decoyMode && (
              <span
                style={{
                  fontSize: 9,
                  background: '#FAEEDA',
                  color: '#854F0B',
                  border: '0.5px solid #EF9F27',
                  borderRadius: 4,
                  padding: '1px 5px',
                  fontWeight: 600,
                }}
              >
                🎭 DECOY
              </span>
            )}
          </div>
          <div
            style={{
              fontSize: 9.5,
              color: 'var(--sc-text3)',
              fontFamily: 'ui-monospace, Consolas, monospace',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              overflow: 'hidden',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {room} · {displayName.trim() ? `${displayName.trim()} (${me})` : me}
            </span>
            {!decoyMode && !editingMyName && (
              <button
                onClick={() => {
                  setMyNameDraft(displayName)
                  setEditingMyName(true)
                }}
                title="Đổi tên hiển thị ngay trong phiên"
                style={{
                  border: 'none',
                  background: 'none',
                  color: 'var(--sc-text3)',
                  cursor: 'pointer',
                  fontSize: 9.5,
                  padding: '0 2px',
                  flexShrink: 0,
                }}
              >
                ✏️
              </button>
            )}
            {!decoyMode && editingMyName && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                <input
                  value={myNameDraft}
                  onChange={(e) => setMyNameDraft(e.target.value.slice(0, 24))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveLiveDisplayName()
                    if (e.key === 'Escape') setEditingMyName(false)
                  }}
                  autoFocus
                  maxLength={24}
                  placeholder="Tên hiển thị…"
                  style={{
                    width: 110,
                    padding: '1px 5px',
                    fontSize: 10,
                    borderRadius: 4,
                    border: '0.5px solid #1D9E75',
                    background: 'var(--sc-bg1)',
                    color: 'var(--sc-text1)',
                    outline: 'none',
                  }}
                />
                <button
                  onClick={saveLiveDisplayName}
                  style={{
                    border: 'none',
                    background: '#1D9E75',
                    color: 'white',
                    borderRadius: 4,
                    fontSize: 9,
                    padding: '1px 5px',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Lưu
                </button>
                <button
                  onClick={() => setEditingMyName(false)}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--sc-text3)',
                    fontSize: 9.5,
                    cursor: 'pointer',
                    padding: '0 2px',
                  }}
                >
                  ✕
                </button>
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {chatMode === 'group' && !decoyMode ? (
          <button
            onClick={() => setShowMembersModal(true)}
            title="Xem danh sách thành viên nhóm"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 9px',
              background: peers.length > 0 ? '#E1F5EE' : 'var(--sc-bg3)',
              border: `0.5px solid ${peers.length > 0 ? '#5DCAA5' : 'var(--sc-border2)'}`,
              borderRadius: 8,
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                fontSize: 10.5,
                color: peers.length > 0 ? '#0F6E56' : 'var(--sc-text2)',
                fontWeight: 700,
              }}
            >
              👥 {peers.length + 1} thành viên
            </span>
            <div
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: peers.length > 0 ? '#1D9E75' : '#9E9C96',
                boxShadow: peers.length > 0 ? '0 0 0 2px rgba(29,158,117,0.25)' : 'none',
              }}
            />
          </button>
        ) : (
          peerAgentId && (
            <button
              onClick={() => setShowFPModal(true)}
              title="Nhấn để xác minh Safety Number"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 8px',
                background: peerOnline ? '#E1F5EE' : 'var(--sc-bg3)',
                border: `0.5px solid ${peerOnline ? '#5DCAA5' : 'var(--sc-border2)'}`,
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              <Avatar agentId={peerAgentId} displayName={peerInfo?.displayName} size={18} />
              <span
                style={{
                  fontSize: 10,
                  fontFamily: peerInfo?.displayName ? 'var(--font-sans)' : 'ui-monospace, Consolas, monospace',
                  color: peerOnline ? '#0F6E56' : 'var(--sc-text3)',
                  fontWeight: 600,
                  maxWidth: 120,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {peerInfo?.displayName || peerAgentId.slice(0, 14)}
              </span>
              <div
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: peerOnline ? '#1D9E75' : '#9E9C96',
                  boxShadow: peerOnline ? '0 0 0 2px rgba(29,158,117,0.25)' : 'none',
                }}
              />
            </button>
          )
        )}
        {!decoyMode && room && (
          <button
            className="sc-icon-btn"
            onClick={copyInviteLink}
            title={chatMode === 'group' ? 'Sao chép link mời nhóm' : 'Sao chép link mời vào phòng'}
            aria-label={chatMode === 'group' ? 'Sao chép link mời nhóm' : 'Sao chép link mời vào phòng'}
          >
            🔗
          </button>
        )}
        <button
          className="sc-icon-btn"
          onClick={toggleDark}
          title={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
          aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
        >
          {darkMode ? '☀️' : '🌙'}
        </button>
        <button
          className="sc-icon-btn"
          onClick={toggleSound}
          title={soundOn ? 'Tắt âm báo' : 'Bật âm báo'}
          aria-label={soundOn ? 'Tắt âm báo' : 'Bật âm báo'}
        >
          {soundOn ? '🔊' : '🔇'}
        </button>
        <button
          className="sc-icon-btn"
          onClick={() => void toggleNotif()}
          title={notifOn ? 'Tắt thông báo nền bảo mật' : 'Bật thông báo nền (không lộ nội dung)'}
          aria-label={notifOn ? 'Tắt thông báo nền' : 'Bật thông báo nền'}
          style={notifOn ? { borderColor: 'var(--sc-accent)', color: 'var(--sc-accent)' } : undefined}
        >
          {notifOn ? '🔔' : '🔕'}
        </button>
        <button
          className="sc-icon-btn"
          onClick={() => setPrivacyShield(true)}
          title="Che màn hình nhanh (Alt+H)"
          aria-label="Che màn hình nhanh"
        >
          🙈
        </button>
        <button
          className="sc-icon-btn sc-icon-btn-danger"
          onClick={() => {
            if (soundOn) playPanic()
            setShowPanic(true)
          }}
          title="Panic Mode — tự hủy khẩn cấp (hoặc Esc × 3)"
          aria-label="Panic Mode — tự hủy khẩn cấp"
        >
          🚨
        </button>
        <button
          className="sc-icon-btn"
          onClick={handleLeave}
          title="Rời kênh"
          aria-label="Rời kênh"
          style={{ fontSize: 11, fontWeight: 700 }}
        >
          ✕
        </button>
      </div>
    </div>

    {/* TABS */}
    <div
      style={{
        display: 'flex',
        gap: 4,
        padding: '6px 10px',
        borderBottom: '0.5px solid var(--sc-border1)',
        background: 'var(--sc-bg2)',
        flexShrink: 0,
        overflowX: 'auto',
        scrollbarWidth: 'none',
      }}
    >
      {TABS.map(([k, lbl]) => (
        <button
          key={k}
          className={`sc-tab-btn ${tab === k ? 'sc-tab-btn-active' : ''}`}
          onClick={() => setTab(k)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
        >
          <span>{lbl}</span>
          {k === 'chat' && tabUnread > 0 && (
            <span
              style={{
                background: '#10B981',
                color: 'white',
                fontSize: 9.5,
                fontWeight: 700,
                padding: '1px 5px',
                borderRadius: 99,
                lineHeight: 1.3,
                minWidth: 16,
                textAlign: 'center',
              }}
            >
              {tabUnread > 99 ? '99+' : tabUnread}
            </span>
          )}
        </button>
      ))}
    </div>
    </>
  )
}
