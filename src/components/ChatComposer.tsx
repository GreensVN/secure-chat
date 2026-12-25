import type { Dispatch, RefObject, SetStateAction } from 'react'
import { VoiceRecorder } from './VoiceRecorder'
import { MAX_PENDING_FILES } from '../appHelpers'
import type { ChatMessage, ChatMode, PendingFile, ToastType, TransferProgress } from '../types'
import { EMOJI_LIST, fmtBytes, fmtDur, getFileMeta, safeStorageSet, summarizeMessageText } from '../utils'

export interface ChatComposerProps {
  addToast: (msg: string, type?: ToastType) => void
  canSendInput: boolean
  canSendSession: boolean
  chatMode: ChatMode
  clearChat: () => void
  clearPendingFiles: () => void
  composerEmojiQuery: string
  decoyMode: boolean
  destSecs: number
  editText: string
  editingMsg: ChatMessage | null
  emojiPopoverRef: RefObject<HTMLDivElement | null>
  exportChat: () => void
  fileInputRef: RefObject<HTMLInputElement | null>
  handleInputChange: (val: string) => void
  hdImageMode: boolean
  imageInputRef: RefObject<HTMLInputElement | null>
  input: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  insertEmojiAtCursor: (emoji: string, closePopover?: boolean) => void
  isSendingMedia: boolean
  nameMap: Record<string, string>
  onCancelTransfer: () => void
  pendingFiles: PendingFile[]
  pingMs: number | null
  removePendingFile: (id: string) => void
  replyTo: ChatMessage | null
  sendMsg: () => Promise<void>
  sendVoice: (voiceData: { type: 'voice'; data: string; duration: number; mime: string }) => Promise<void>
  seqDisplay: number
  setComposerEmojiQuery: Dispatch<SetStateAction<string>>
  setDestSecs: Dispatch<SetStateAction<number>>
  setEditText: Dispatch<SetStateAction<string>>
  setEditingMsg: Dispatch<SetStateAction<ChatMessage | null>>
  setHdImageMode: Dispatch<SetStateAction<boolean>>
  setReplyTo: Dispatch<SetStateAction<ChatMessage | null>>
  setShowEmojiPicker: Dispatch<SetStateAction<boolean>>
  setShowRaw: Dispatch<SetStateAction<boolean>>
  setShowSearch: Dispatch<SetStateAction<boolean>>
  setVoiceMode: Dispatch<SetStateAction<boolean>>
  showEmojiPicker: boolean
  showRaw: boolean
  stats: { n: number; r: number }
  transferProgress: TransferProgress | null
  voiceMode: boolean
}

export function ChatComposer({
  addToast,
  canSendInput,
  canSendSession,
  chatMode,
  clearChat,
  clearPendingFiles,
  composerEmojiQuery,
  decoyMode,
  destSecs,
  editText,
  editingMsg,
  emojiPopoverRef,
  exportChat,
  fileInputRef,
  handleInputChange,
  hdImageMode,
  imageInputRef,
  input,
  inputRef,
  insertEmojiAtCursor,
  isSendingMedia,
  nameMap,
  onCancelTransfer,
  pendingFiles,
  pingMs,
  removePendingFile,
  replyTo,
  sendMsg,
  sendVoice,
  seqDisplay,
  setComposerEmojiQuery,
  setDestSecs,
  setEditText,
  setEditingMsg,
  setHdImageMode,
  setReplyTo,
  setShowEmojiPicker,
  setShowRaw,
  setShowSearch,
  setVoiceMode,
  showEmojiPicker,
  showRaw,
  stats,
  transferProgress,
  voiceMode,
}: ChatComposerProps) {
  return (
    <>
    {/* INPUT AREA */}
    <div
      style={{
        padding: '8px 12px 10px',
        borderTop: '0.5px solid var(--sc-border1)',
        background: 'var(--sc-bg2)',
        flexShrink: 0,
      }}
    >
      {editingMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 10px',
            background: '#FAEEDA',
            border: '0.5px solid #EF9F27',
            borderRadius: 6,
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 10.5, color: '#854F0B', flex: 1 }}>✏️ Đang chỉnh sửa tin nhắn</span>
          <button
            onClick={() => {
              setEditingMsg(null)
              setEditText('')
            }}
            style={{ fontSize: 10, color: '#854F0B', border: 'none', background: 'none', cursor: 'pointer' }}
          >
            ✕ Hủy
          </button>
        </div>
      )}

      {replyTo && !editingMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 10px',
            background: 'var(--sc-bg1)',
            border: '0.5px solid var(--sc-border2)',
            borderRadius: 6,
            borderLeft: '3px solid #1D9E75',
            marginBottom: 6,
          }}
        >
          <span
            style={{
              fontSize: 10.5,
              color: 'var(--sc-text2)',
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            ↩ {replyTo.senderName || nameMap[replyTo.sender] || replyTo.sender}: {summarizeMessageText(replyTo.plainText, 60)}
          </span>
          <button
            onClick={() => setReplyTo(null)}
            style={{ fontSize: 10, color: 'var(--sc-text3)', border: 'none', background: 'none', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>
      )}

      {transferProgress && (
        <div
          style={{
            padding: '6px 10px',
            background: 'var(--sc-bg1)',
            border: '0.5px solid var(--sc-accent)',
            borderRadius: 8,
            marginBottom: 6,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 10.5,
              fontWeight: 600,
              color: 'var(--sc-accent)',
              marginBottom: 4,
            }}
          >
            <span>
              {transferProgress.direction === 'send'
                ? '⬆ Đang truyền tệp mã hóa qua Relay…'
                : '⬇ Đang nhận tệp mã hóa từ đối phương…'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span>
                {Math.min(100, Math.round((transferProgress.current / transferProgress.total) * 100))}% (
                {transferProgress.current}/{transferProgress.total})
              </span>
              {transferProgress.direction === 'send' && (
                <button
                  onClick={onCancelTransfer}
                  title="Hủy truyền tệp đang gửi"
                  style={{
                    border: '0.5px solid #EF4444',
                    background: 'transparent',
                    color: '#EF4444',
                    borderRadius: 5,
                    padding: '0px 6px',
                    fontSize: 9.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Hủy gửi
                </button>
              )}
            </span>
          </div>
          <div
            style={{
              height: 4,
              borderRadius: 99,
              background: 'var(--sc-bg3)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, Math.round((transferProgress.current / transferProgress.total) * 100))}%`,
                background: 'linear-gradient(90deg, #10B981, #059669)',
                transition: 'width 0.12s linear',
              }}
            />
          </div>
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div
          style={{
            padding: '7px 10px',
            background: 'var(--sc-bg1)',
            border: '0.5px solid var(--sc-border2)',
            borderRadius: 10,
            marginBottom: 6,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 6,
              fontSize: 10,
              color: 'var(--sc-text2)',
            }}
          >
            <span style={{ fontWeight: 600 }}>
              📎 {pendingFiles.length}/{MAX_PENDING_FILES} tệp chờ gửi · nhập chú thích bên dưới nếu muốn
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                onClick={() => {
                  setHdImageMode((v) => {
                    const next = !v
                    safeStorageSet('sc-img-hd', next ? '1' : '0')
                    addToast(
                      next
                        ? '✨ Chế độ ảnh HD (tối đa 2560px) sẽ áp dụng cho ảnh chọn tiếp theo'
                        : '🗜 Chế độ nén tối ưu (~650KB) sẽ áp dụng cho ảnh chọn tiếp theo',
                      'info',
                    )
                    return next
                  })
                }}
                title="Chuyển giữa nén tối ưu (nhanh) và HD (nét hơn)"
                style={{
                  border: `0.5px solid ${hdImageMode ? 'var(--sc-accent)' : 'var(--sc-border2)'}`,
                  background: hdImageMode ? 'var(--sc-accent-soft)' : 'var(--sc-bg2)',
                  color: hdImageMode ? 'var(--sc-accent)' : 'var(--sc-text2)',
                  borderRadius: 99,
                  padding: '1px 7px',
                  fontSize: 9.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {hdImageMode ? 'HD' : 'Nén nhanh'}
              </button>
              {pendingFiles.length > 1 && (
                <button
                  onClick={clearPendingFiles}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: '#EF4444',
                    fontSize: 10,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Xóa hết
                </button>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
            {pendingFiles.map((pf) => {
              const isImg = pf.kind === 'image'
              const isVid = pf.kind === 'video'
              const fmeta = getFileMeta(pf.name, pf.type)
              return (
                <div
                  key={pf.id}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '5px 8px',
                    borderRadius: 8,
                    background: 'var(--sc-bg2)',
                    border: '0.5px solid var(--sc-border2)',
                    minWidth: 170,
                    maxWidth: 240,
                    flexShrink: 0,
                  }}
                >
                  {isImg ? (
                    <img
                      src={pf.data}
                      alt={pf.name}
                      style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                    />
                  ) : isVid && pf.poster ? (
                    <div style={{ position: 'relative', width: 44, height: 40, borderRadius: 6, overflow: 'hidden', flexShrink: 0, background: '#000' }}>
                      <img src={pf.poster} alt={pf.name} style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.88 }} />
                      <span
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'white',
                          fontSize: 13,
                          textShadow: '0 1px 4px rgba(0,0,0,0.8)',
                        }}
                      >
                        ▶
                      </span>
                    </div>
                  ) : (
                    <span style={{ fontSize: 22, flexShrink: 0 }}>{fmeta.icon}</span>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: 'var(--sc-text1)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {pf.name}
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--sc-text3)' }}>
                      {isVid && pf.duration ? `🎬 ${fmtDur(pf.duration)} · ` : ''}
                      {pf.compressed && pf.originalSize
                        ? `${fmtBytes(pf.originalSize)} → ${fmtBytes(pf.size)}`
                        : fmtBytes(pf.size)}
                      {pf.width && pf.height ? ` · ${pf.width}×${pf.height}` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => removePendingFile(pf.id)}
                    title="Gỡ tệp này"
                    style={{
                      fontSize: 11,
                      color: 'var(--sc-text3)',
                      border: 'none',
                      background: 'none',
                      cursor: 'pointer',
                      padding: '2px 3px',
                      flexShrink: 0,
                    }}
                  >
                    ✕
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {voiceMode && !editingMsg && (
        <div style={{ marginBottom: 6 }}>
          <VoiceRecorder
            onSend={(d) => void sendVoice(d)}
            onCancel={() => setVoiceMode(false)}
            onError={(m) => addToast(`⚠️ ${m}`, 'error')}
            disabled={!canSendSession}
          />
        </div>
      )}

      {!voiceMode && (
        <div
          className={`sc-composer-box ${editingMsg ? 'sc-composer-box-edit' : ''}`}
          style={{ marginBottom: 8, position: 'relative' }}
        >
          <button
            className="sc-composer-action"
            onClick={() => imageInputRef.current?.click()}
            disabled={!canSendSession}
            title="Gửi hình ảnh & video (chọn nhiều tệp, ảnh tự động nén hoặc HD)"
            aria-label="Gửi hình ảnh và video"
          >
            🖼
          </button>

          <button
            className="sc-composer-action"
            onClick={() => fileInputRef.current?.click()}
            disabled={!canSendSession}
            title="Đính kèm tệp hoặc kéo thả (tệp 12MB, video 16MB, tối đa 6 tệp)"
            aria-label="Đính kèm tệp"
          >
            📎
          </button>

          <button
            className="sc-composer-action"
            onClick={() => setVoiceMode(true)}
            disabled={!canSendSession}
            title="Ghi âm tin nhắn thoại"
            aria-label="Ghi âm tin nhắn thoại"
          >
            🎙
          </button>

          <div ref={emojiPopoverRef} style={{ position: 'relative', display: 'inline-flex' }}>
            <button
              className="sc-composer-action"
              onClick={() => setShowEmojiPicker((s) => !s)}
              disabled={!canSendSession}
              title="Chèn biểu tượng cảm xúc"
              aria-label="Chèn biểu tượng cảm xúc"
              style={showEmojiPicker ? { color: 'var(--sc-accent)' } : undefined}
            >
              😊
            </button>
            {showEmojiPicker && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 10px)',
                  left: 0,
                  zIndex: 60,
                  width: 244,
                  padding: 8,
                  borderRadius: 12,
                  background: 'var(--sc-bg1)',
                  border: '0.5px solid var(--sc-border1)',
                  boxShadow: '0 10px 28px rgba(0,0,0,0.22)',
                  animation: 'scFadeIn 0.14s ease',
                }}
              >
                <input
                  value={composerEmojiQuery}
                  onChange={(e) => setComposerEmojiQuery(e.target.value)}
                  placeholder="Tìm emoji (vd: tim, ok, cười)…"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '5px 8px',
                    fontSize: 11,
                    borderRadius: 7,
                    border: '0.5px solid var(--sc-border2)',
                    background: 'var(--sc-bg2)',
                    color: 'var(--sc-text1)',
                    outline: 'none',
                    marginBottom: 7,
                  }}
                />
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(6, 1fr)',
                    gap: 3,
                    maxHeight: 150,
                    overflowY: 'auto',
                  }}
                >
                  {EMOJI_LIST.filter((item) => {
                    const q = composerEmojiQuery.trim().toLowerCase()
                    return !q || item.k.toLowerCase().includes(q) || item.e.includes(q)
                  }).map((item) => (
                    <button
                      key={item.e}
                      onClick={() => insertEmojiAtCursor(item.e)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        borderRadius: 7,
                        padding: '4px 0',
                        fontSize: 17,
                        cursor: 'pointer',
                      }}
                      title={item.k}
                    >
                      {item.e}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <textarea
            ref={inputRef}
            value={editingMsg ? editText : input}
            onChange={(e) => (editingMsg ? setEditText(e.target.value) : handleInputChange(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void sendMsg()
              }
            }}
            placeholder={
              editingMsg
                ? 'Chỉnh sửa tin nhắn… (Markdown hỗ trợ)'
                : pendingFiles.length > 0
                  ? 'Thêm chú thích cho ảnh/tệp (không bắt buộc)…'
                  : canSendSession
                    ? chatMode === 'group'
                      ? 'Nhập tin nhắn gửi cả nhóm… (kéo thả tệp hoặc dán ảnh)'
                      : 'Nhập tin nhắn bảo mật… (kéo thả tệp hoặc dán ảnh)'
                    : 'Chờ đối phương tham gia…'
            }
            disabled={!canSendSession}
            maxLength={4000}
            rows={1}
            style={{
              flex: 1,
              padding: '7px 6px',
              fontSize: 13.5,
              border: 'none',
              background: 'transparent',
              color: 'var(--sc-text1)',
              outline: 'none',
              resize: 'none',
              lineHeight: 1.48,
              minHeight: 34,
              maxHeight: 110,
              overflowY: 'auto',
            }}
          />

          <button
            className="sc-send-btn"
            onClick={() => void sendMsg()}
            disabled={!canSendInput}
            style={{
              background: canSendInput
                ? editingMsg
                  ? 'linear-gradient(135deg,#F59E0B,#D97706)'
                  : 'linear-gradient(135deg,#10B981,#059669)'
                : 'var(--sc-bg3)',
              color: canSendInput ? 'white' : 'var(--sc-text3)',
              cursor: canSendInput ? 'pointer' : 'not-allowed',
              boxShadow: canSendInput ? '0 3px 10px rgba(16,185,129,0.32)' : 'none',
            }}
          >
            {isSendingMedia ? '⏳ Mã hóa…' : editingMsg ? '✏️ Lưu' : pendingFiles.length > 1 ? `🔒 Gửi (${pendingFiles.length})` : '🔒 Gửi'}
          </button>
        </div>
      )}

      {/* Controls row */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 7px',
            borderRadius: 7,
            background: destSecs > 0 ? 'var(--sc-accent-soft)' : 'var(--sc-bg1)',
            border: `0.5px solid ${destSecs > 0 ? 'var(--sc-accent)' : 'var(--sc-border2)'}`,
          }}
        >
          <span style={{ fontSize: 10.5, color: destSecs > 0 ? 'var(--sc-accent)' : 'var(--sc-text2)', fontWeight: destSecs > 0 ? 600 : 400 }}>
            ⏱ Tự hủy:
          </span>
          <select
            value={destSecs}
            onChange={(e) => setDestSecs(Number(e.target.value))}
            style={{
              fontSize: 10.5,
              padding: '1px 2px',
              border: 'none',
              background: 'transparent',
              color: destSecs > 0 ? 'var(--sc-accent)' : 'var(--sc-text1)',
              fontWeight: destSecs > 0 ? 700 : 500,
              cursor: 'pointer',
              outline: 'none',
            }}
          >
            <option value={0}>Tắt</option>
            <option value={10}>10s</option>
            <option value={30}>30s</option>
            <option value={60}>1 phút</option>
            <option value={300}>5 phút</option>
            <option value={600}>10 phút</option>
          </select>
        </div>
        <label
          className="sc-util-btn"
          style={{
            background: showRaw ? 'var(--sc-accent-soft)' : undefined,
            borderColor: showRaw ? 'var(--sc-accent)' : undefined,
            color: showRaw ? 'var(--sc-accent)' : undefined,
          }}
        >
          <input
            type="checkbox"
            checked={showRaw}
            onChange={(e) => setShowRaw(e.target.checked)}
            style={{ width: 11, height: 11, margin: 0, accentColor: '#10B981' }}
          />
          Ciphertext
        </label>
        <button className="sc-util-btn" onClick={() => setShowSearch((s) => !s)}>
          🔍 Tìm
        </button>
        <button className="sc-util-btn" onClick={clearChat}>
          🗑 Xóa
        </button>
        {!decoyMode && (
          <button className="sc-util-btn" onClick={exportChat}>
            💾 Xuất
          </button>
        )}
        {(editingMsg ? editText : input).length > 0 && (
          <span
            style={{
              fontSize: 10,
              fontFamily: 'ui-monospace, Consolas, monospace',
              color:
                (editingMsg ? editText : input).length > 3500
                  ? '#EF4444'
                  : (editingMsg ? editText : input).length > 2800
                    ? '#F59E0B'
                    : 'var(--sc-text3)',
            }}
          >
            {(editingMsg ? editText : input).length}/4000
          </span>
        )}
        <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--sc-text3)' }}>
          {stats.n} tin · {stats.r} đọc · Seq#{seqDisplay}
          {pingMs != null && (
            <>
              {' '}
              ·{' '}
              <span style={{ color: pingMs < 150 ? '#1D9E75' : pingMs < 400 ? '#854F0B' : '#A32D2D' }}>
                {pingMs}ms
              </span>
            </>
          )}
        </span>
      </div>
    </div>
    </>
  )
}
