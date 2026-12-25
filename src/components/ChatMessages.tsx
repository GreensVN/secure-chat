import type { Dispatch, RefObject, SetStateAction } from 'react'
import { Bubble } from './Bubble'
import { TypingIndicator } from './SharedUI'
import { formatDateDivider, getDateKey } from '../appHelpers'
import type { ChatMessage, ChatMode, SearchFilter, ToastType } from '../types'
import { summarizeMessageText } from '../utils'

export interface ChatMessagesProps {
  activePinned: ChatMessage | null
  addReact: (id: string, emoji: string) => void
  addToast: (msg: string, type?: ToastType) => void
  atBottom: boolean
  chatMode: ChatMode
  chatRef: RefObject<HTMLDivElement | null>
  copyInviteLink: () => void
  decoyMode: boolean
  delMsg: (id: string) => void
  destroyMsg: (id: string) => void
  handleReadMsg: (id: string) => void
  handleScroll: () => void
  highlightedMsgId: string | null
  jumpToMessage: (msgId: string) => void
  me: string | null
  nameMap: Record<string, string>
  newBelow: number
  peerAgentId: string | undefined
  peerOnline: boolean
  peerVerified: boolean
  pinnedIdx: number
  pinnedMsgs: ChatMessage[]
  search: string
  searchFilter: SearchFilter
  setAtBottom: Dispatch<SetStateAction<boolean>>
  setCryptoMsg: Dispatch<SetStateAction<ChatMessage | null>>
  setLightboxImg: Dispatch<
    SetStateAction<{
      src: string
      name?: string
      caption?: string
      meta?: string
      mediaType?: 'image' | 'video'
      poster?: string
      mime?: string
    } | null>
  >
  setNewBelow: Dispatch<SetStateAction<number>>
  setPinnedIdx: Dispatch<SetStateAction<number>>
  setReplyTo: Dispatch<SetStateAction<ChatMessage | null>>
  setSearch: Dispatch<SetStateAction<string>>
  setSearchFilter: Dispatch<SetStateAction<SearchFilter>>
  setShowFPModal: Dispatch<SetStateAction<boolean>>
  showRaw: boolean
  showSearch: boolean
  startEdit: (m: ChatMessage) => void
  stats: { n: number; r: number }
  togglePin: (id: string) => void
  triggerRehandshake: () => void
  typingPeers: string[]
  visible: ChatMessage[]
}

export function ChatMessages({
  activePinned,
  addReact,
  addToast,
  atBottom,
  chatMode,
  chatRef,
  copyInviteLink,
  decoyMode,
  delMsg,
  destroyMsg,
  handleReadMsg,
  handleScroll,
  highlightedMsgId,
  jumpToMessage,
  me,
  nameMap,
  newBelow,
  peerAgentId,
  peerOnline,
  peerVerified,
  pinnedIdx,
  pinnedMsgs,
  search,
  searchFilter,
  setAtBottom,
  setCryptoMsg,
  setLightboxImg,
  setNewBelow,
  setPinnedIdx,
  setReplyTo,
  setSearch,
  setSearchFilter,
  setShowFPModal,
  showRaw,
  showSearch,
  startEdit,
  stats,
  togglePin,
  triggerRehandshake,
  typingPeers,
  visible,
}: ChatMessagesProps) {
  return (
    <>
    {activePinned && (
      <div
        onClick={() => jumpToMessage(activePinned.id)}
        title="Nhấn để cuộn tới tin nhắn đã ghim"
        style={{
          padding: '5px 12px',
          background: 'var(--sc-bg2)',
          borderBottom: '0.5px solid var(--sc-border2)',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 10.5,
          color: 'var(--sc-text2)',
          flexShrink: 0,
          cursor: 'pointer',
        }}
      >
        <span style={{ color: '#1D9E75', fontWeight: 700, flexShrink: 0 }}>
          📌 Ghim {pinnedMsgs.length > 1 ? `(${(pinnedIdx % pinnedMsgs.length) + 1}/${pinnedMsgs.length})` : ''}:
        </span>
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {summarizeMessageText(activePinned.plainText, 90)}
        </span>
        {pinnedMsgs.length > 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              setPinnedIdx((idx) => (idx + 1) % pinnedMsgs.length)
            }}
            title="Xem tin nhắn ghim tiếp theo"
            style={{
              border: '0.5px solid var(--sc-border1)',
              borderRadius: 4,
              background: 'var(--sc-bg1)',
              color: 'var(--sc-text2)',
              fontSize: 10,
              padding: '1px 6px',
              cursor: 'pointer',
            }}
          >
            Tiếp ›
          </button>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation()
            togglePin(activePinned.id)
          }}
          style={{
            border: 'none',
            background: 'none',
            color: 'var(--sc-text3)',
            fontSize: 10,
            cursor: 'pointer',
          }}
        >
          Bỏ ghim
        </button>
      </div>
    )}

    {showSearch && (
      <div
        style={{
          padding: '6px 12px',
          background: 'var(--sc-bg2)',
          borderBottom: '0.5px solid var(--sc-border1)',
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
            placeholder="🔍 Tìm nội dung hoặc tên người gửi… (Esc để đóng)"
            style={{
              flex: 1,
              padding: '6px 10px',
              fontSize: 12,
              borderRadius: 7,
              border: '0.5px solid var(--sc-border1)',
              background: 'var(--sc-bg1)',
              color: 'var(--sc-text1)',
              outline: 'none',
            }}
          />
          {(search.trim() || searchFilter !== 'all') && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: visible.length > 0 ? '#0F6E56' : '#A32D2D',
                background: visible.length > 0 ? '#E1F5EE' : '#FCEBEB',
                padding: '3px 8px',
                borderRadius: 99,
                whiteSpace: 'nowrap',
              }}
            >
              {visible.length > 0 ? `${visible.length} kết quả` : 'Không tìm thấy'}
            </span>
          )}
          {(search || searchFilter !== 'all') && (
            <button
              onClick={() => {
                setSearch('')
                setSearchFilter('all')
              }}
              title="Xóa bộ lọc"
              style={{
                border: 'none',
                background: 'none',
                color: 'var(--sc-text3)',
                fontSize: 12,
                cursor: 'pointer',
                padding: '2px 4px',
              }}
            >
              ✕
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {(
            [
              ['all', 'Tất cả'],
              ['image', '🖼 Ảnh'],
              ['video', '🎬 Video'],
              ['file', '📎 Tệp'],
              ['voice', '🎙 Thoại'],
              ['link', '🔗 Link'],
            ] as const
          ).map(([fk, flbl]) => {
            const active = searchFilter === fk
            return (
              <button
                key={fk}
                onClick={() => setSearchFilter(fk)}
                style={{
                  padding: '2px 8px',
                  borderRadius: 99,
                  fontSize: 10,
                  fontWeight: active ? 700 : 500,
                  border: `0.5px solid ${active ? 'var(--sc-accent)' : 'var(--sc-border2)'}`,
                  background: active ? 'var(--sc-accent-soft)' : 'var(--sc-bg1)',
                  color: active ? 'var(--sc-accent)' : 'var(--sc-text2)',
                  cursor: 'pointer',
                }}
              >
                {flbl}
              </button>
            )
          })}
        </div>
      </div>
    )}

    {/* MESSAGES */}
    <div
      ref={chatRef}
      className="sc-chat-canvas"
      onScroll={handleScroll}
      style={{
        flex: 1,
        overflowY: 'auto',
        padding: '14px 16px',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      {stats.n === 0 && !search.trim() && (
        <div
          style={{
            margin: '18px auto 12px',
            maxWidth: 340,
            textAlign: 'center',
            padding: '16px 18px',
            borderRadius: 16,
            background: 'var(--sc-bg1)',
            border: '0.5px solid var(--sc-border1)',
            boxShadow: '0 4px 18px rgba(0,0,0,0.06)',
            animation: 'scFadeIn 0.25s ease',
          }}
        >
          <div style={{ fontSize: 26, marginBottom: 6 }}>{chatMode === 'group' ? '👥' : '🛡️'}</div>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 4 }}>
            {chatMode === 'group' ? 'Phòng nhóm mã hóa E2E đã sẵn sàng' : 'Kênh mã hóa đầu cuối đã sẵn sàng'}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--sc-text2)', lineHeight: 1.6 }}>
            Mọi tin nhắn, ảnh, tệp và thoại đều được mã hóa AES-256-GCM + ký số ECDSA P-256 ngay trên thiết bị.
          </div>
          {!decoyMode && chatMode === 'group' && (
            <button
              onClick={copyInviteLink}
              style={{
                marginTop: 10,
                padding: '5px 12px',
                borderRadius: 99,
                border: '0.5px solid var(--sc-accent)',
                background: 'var(--sc-accent-soft)',
                color: 'var(--sc-accent)',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🔗 Chép link mời vào nhóm
            </button>
          )}
          {!decoyMode && chatMode === 'direct' && peerAgentId && !peerVerified && (
            <button
              onClick={() => setShowFPModal(true)}
              style={{
                marginTop: 10,
                padding: '5px 12px',
                borderRadius: 99,
                border: '0.5px solid var(--sc-accent)',
                background: 'var(--sc-accent-soft)',
                color: 'var(--sc-accent)',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🔑 Xác minh Safety Number
            </button>
          )}
        </div>
      )}
      {visible.map((msg, i) => {
        const prev = visible[i - 1]
        const curDate = new Date(msg.time)
        const showDateDivider = !prev || getDateKey(curDate) !== getDateKey(new Date(prev.time))
        const dateDividerEl = showDateDivider ? (
          <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 8px' }}>
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: 'var(--sc-text3)',
                background: 'var(--sc-bg3)',
                border: '0.5px solid var(--sc-border2)',
                padding: '2px 10px',
                borderRadius: 99,
              }}
            >
              {formatDateDivider(curDate)}
            </span>
          </div>
        ) : null
        if (msg.system) {
          return (
            <div key={msg.id}>
              {dateDividerEl}
              <div style={{ display: 'flex', justifyContent: 'center', margin: '7px 0' }}>
                <div
                  style={{
                    fontSize: 10,
                    color: 'var(--sc-text3)',
                    background: 'var(--sc-bg2)',
                    padding: '3px 10px',
                    borderRadius: 8,
                    border: '0.5px solid var(--sc-border2)',
                    animation: 'scFadeIn 0.2s ease',
                  }}
                >
                  {msg.plainText}
                </div>
              </div>
            </div>
          )
        }
        const isGrouped = Boolean(
          !showDateDivider &&
            prev &&
            !prev.system &&
            prev.sender === msg.sender &&
            curDate.getTime() - new Date(prev.time).getTime() < 120_000,
        )
        return (
          <div key={msg.id}>
            {dateDividerEl}
            <Bubble
              msg={msg}
              me={me}
              nameMap={nameMap}
              showRaw={showRaw}
              onReact={addReact}
              onDelete={delMsg}
              onDestroy={destroyMsg}
              onReply={setReplyTo}
              onShowCrypto={setCryptoMsg}
              onEdit={startEdit}
              onPin={togglePin}
              onZoomImage={(src, name, caption, meta, mediaType, poster, mime) => setLightboxImg({ src, name, caption, meta, mediaType, poster, mime })}
              onCopyToast={() => addToast('📋 Đã sao chép tin nhắn', 'info')}
              onJumpToMessage={jumpToMessage}
              isGrouped={isGrouped}
              highlighted={highlightedMsgId === msg.id}
              onRead={msg.sender !== me ? handleReadMsg : null}
            />
          </div>
        )
      })}

      {typingPeers.length > 0 && <TypingIndicator agentIds={typingPeers} nameMap={nameMap} />}
      <div style={{ height: 6 }} />
    </div>

    {!atBottom && (
      <button
        onClick={() => {
          if (chatRef.current) {
            chatRef.current.scrollTop = chatRef.current.scrollHeight
          }
          setAtBottom(true)
          setNewBelow(0)
        }}
        title="Cuộn xuống cuối"
        aria-label="Cuộn xuống cuối"
        style={{
          position: 'absolute',
          bottom: 162,
          right: 18,
          minWidth: 34,
          height: 34,
          padding: newBelow > 0 ? '0 10px' : 0,
          borderRadius: 17,
          border: `0.5px solid ${newBelow > 0 ? '#5DCAA5' : 'var(--sc-border1)'}`,
          background: newBelow > 0 ? '#1D9E75' : 'var(--sc-bg2)',
          color: newBelow > 0 ? 'white' : 'var(--sc-text1)',
          cursor: 'pointer',
          fontSize: newBelow > 0 ? 12 : 16,
          fontWeight: 700,
          boxShadow: '0 2px 10px var(--sc-shadow)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          zIndex: 15,
        }}
      >
        ↓{newBelow > 0 ? ` ${newBelow}` : ''}
      </button>
    )}

    {chatMode === 'direct' && !peerOnline && !decoyMode && (
      <div
        style={{
          padding: '6px 12px',
          background: '#FAEEDA',
          borderTop: '0.5px solid #EF9F27',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 10.5,
          color: '#854F0B',
          flexShrink: 0,
        }}
      >
        <span style={{ flex: 1 }}>📡 Đối phương đang ngoại tuyến — đang tự động chờ kết nối lại…</span>
        <button
          onClick={triggerRehandshake}
          style={{
            padding: '3px 9px',
            borderRadius: 6,
            border: '0.5px solid #EF9F27',
            background: 'white',
            color: '#854F0B',
            fontSize: 10,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          🔄 Gửi lại bắt tay
        </button>
      </div>
    )}
    </>
  )
}
