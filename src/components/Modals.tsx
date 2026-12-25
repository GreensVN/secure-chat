import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, KeyBundle, KeyEpochRecord, PeerInfo, SafetyNumberInfo } from '../types'
import { buildSignatureInput, computeSafetyNumber, verifyECDSA } from '../crypto'
import { copyImageDataUrl, copyText, downloadDataUrl, isFilePayload, isImagePayload, isVideoPayload, isVoicePayload, useMediaObjectUrl } from '../utils'
import { Avatar } from './SharedUI'

interface FingerprintModalProps {
  myKeys: KeyBundle | null
  myDisplayName?: string
  peerInfo: PeerInfo | null
  room: string | null
  peerVerified: boolean
  onToggleVerified: () => void
  onClose: () => void
}

export function FingerprintModal({
  myKeys,
  myDisplayName,
  peerInfo,
  room,
  peerVerified,
  onToggleVerified,
  onClose,
}: FingerprintModalProps) {
  const [sas, setSas] = useState<SafetyNumberInfo | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!myKeys || !peerInfo || !room) return
    let cancelled = false
    void computeSafetyNumber(myKeys, peerInfo, room).then((info) => {
      if (!cancelled) setSas(info)
    })
    return () => {
      cancelled = true
    }
  }, [myKeys, peerInfo, room])

  const copySas = () => {
    const text = sas
      ? `Safety Number: ${sas.numericCode.replace('\n', ' ')} (${sas.emojis.join(' ')})`
      : myKeys?.fp || ''
    void copyText(text)
    setCopied(true)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
  }

  const myLabel = myDisplayName ? `${myDisplayName} (${myKeys?.agentId || '?'}) · bạn` : `${myKeys?.agentId || '?'} (bạn)`
  const peerLabel = peerInfo?.displayName
    ? `${peerInfo.displayName} (${peerInfo.agentId})`
    : peerInfo?.agentId || 'Đối phương'

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.58)',
        backdropFilter: 'blur(5px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--sc-bg1)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 16,
          padding: 22,
          maxWidth: 440,
          width: '92vw',
          maxHeight: '88vh',
          overflowY: 'auto',
          boxShadow: '0 24px 64px rgba(0,0,0,0.38)',
          animation: 'scFadeIn 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--sc-text1)' }}>
            🔑 Xác minh Safety Number (SAS)
          </div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontSize: 18,
              color: 'var(--sc-text3)',
              width: 28,
              height: 28,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
        </div>

        <div
          style={{
            fontSize: 10.5,
            color: 'var(--sc-text2)',
            lineHeight: 1.65,
            marginBottom: 14,
            background: 'var(--sc-bg2)',
            padding: '9px 12px',
            borderRadius: 9,
            border: '0.5px solid var(--sc-border2)',
          }}
        >
          ℹ️ <strong>Safety Number</strong> được tính đối xứng từ khóa công khai ECDH + ECDSA của cả hai bên. Hãy so sánh chuỗi emoji và mã số dưới đây qua kênh ngoài (gọi điện / gặp mặt) — nếu <strong>giống hệt nhau trên cả 2 thiết bị</strong> thì không có tấn công MITM.
        </div>

        {sas ? (
          <div
            style={{
              background: peerVerified ? '#E1F5EE' : 'var(--sc-bg2)',
              border: `1px solid ${peerVerified ? '#5DCAA5' : 'var(--sc-border1)'}`,
              borderRadius: 12,
              padding: 14,
              marginBottom: 14,
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 700, color: peerVerified ? '#0F6E56' : 'var(--sc-text2)', marginBottom: 8, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              Shared Safety Number (Cả 2 bên phải giống nhau)
            </div>
            <div style={{ fontSize: 24, letterSpacing: '0.18em', marginBottom: 8 }}>
              {sas.emojis.join(' ')}
            </div>
            <pre
              style={{
                margin: 0,
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: '0.14em',
                color: peerVerified ? '#0F6E56' : 'var(--sc-text1)',
                lineHeight: 1.7,
              }}
            >
              {sas.numericCode}
            </pre>
          </div>
        ) : (
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              textAlign: 'center',
              fontSize: 11,
              background: '#FAEEDA',
              color: '#854F0B',
              border: '0.5px solid #EF9F27',
              marginBottom: 14,
            }}
          >
            ⏳ Chờ đối phương hoàn tất trao đổi khóa ECDH…
          </div>
        )}

        {[
          { label: myLabel, displayName: myDisplayName, fp: myKeys?.fp, isMine: true },
          { label: peerLabel, displayName: peerInfo?.displayName, fp: peerInfo?.fp, isMine: false },
        ].map(({ label, displayName, fp, isMine }) => (
          <div key={isMine ? 'my' : 'peer'} style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 5 }}>
              <Avatar agentId={isMine ? myKeys?.agentId : peerInfo?.agentId} displayName={displayName} size={22} />
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--sc-text1)' }}>{label}</span>
              <span style={{ fontSize: 9, color: 'var(--sc-text3)', marginLeft: 'auto' }}>Individual Key FP</span>
            </div>
            <div
              style={{
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 12,
                letterSpacing: '0.14em',
                padding: '8px 10px',
                borderRadius: 8,
                textAlign: 'center',
                wordBreak: 'break-all',
                background: isMine ? '#E6F1FB' : '#EAF3DE',
                color: isMine ? '#0C447C' : '#27500A',
                border: `0.5px solid ${isMine ? '#85B7EB' : '#97C459'}`,
              }}
            >
              {fp || '—'}
            </div>
          </div>
        ))}

        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          {sas && (
            <button
              onClick={onToggleVerified}
              style={{
                flex: 1,
                padding: '9px 10px',
                borderRadius: 8,
                border: peerVerified ? '0.5px solid #5DCAA5' : 'none',
                background: peerVerified ? '#E1F5EE' : 'linear-gradient(135deg,#1D9E75,#0A7055)',
                color: peerVerified ? '#0F6E56' : 'white',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {peerVerified ? '✅ Đã xác minh đối phương' : '🛡 Đánh dấu đã xác minh'}
            </button>
          )}
          <button
            onClick={copySas}
            style={{
              padding: '9px 12px',
              borderRadius: 8,
              cursor: 'pointer',
              fontSize: 11,
              border: '0.5px solid var(--sc-border1)',
              background: 'var(--sc-bg2)',
              color: 'var(--sc-text2)',
              fontWeight: 500,
            }}
          >
            {copied ? '✓ Đã chép' : '📋 Sao chép'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface MembersModalProps {
  myKeys: KeyBundle | null
  myDisplayName?: string
  peers: PeerInfo[]
  room: string | null
  hasPassphrase: boolean
  onCopyInvite: () => void
  onCopyCode?: () => void
  onClose: () => void
}

export function MembersModal({
  myKeys,
  myDisplayName,
  peers,
  room,
  hasPassphrase,
  onCopyInvite,
  onCopyCode,
  onClose,
}: MembersModalProps) {
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.58)',
        backdropFilter: 'blur(5px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--sc-bg1)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 16,
          padding: 22,
          maxWidth: 440,
          width: '92vw',
          maxHeight: '86vh',
          overflowY: 'auto',
          boxShadow: '0 24px 64px rgba(0,0,0,0.38)',
          animation: 'scFadeIn 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--sc-text1)' }}>
            👥 Thành viên nhóm ({peers.length + 1})
          </div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontSize: 18,
              color: 'var(--sc-text3)',
              width: 28,
              height: 28,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
        </div>

        <div
          style={{
            fontSize: 10.5,
            color: 'var(--sc-text2)',
            lineHeight: 1.6,
            marginBottom: 14,
            background: 'var(--sc-bg2)',
            padding: '9px 12px',
            borderRadius: 9,
            border: '0.5px solid var(--sc-border2)',
          }}
        >
          Phòng nhóm <strong style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{room || '—'}</strong> ·{' '}
          {hasPassphrase ? '🔐 Bảo vệ bằng mật khẩu nhóm (PBKDF2)' : '🔒 Mã hóa E2E AES-256-GCM + chữ ký ECDSA từng thành viên'}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
          {myKeys && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 11px',
                borderRadius: 10,
                background: '#E6F1FB',
                border: '0.5px solid #85B7EB',
              }}
            >
              <Avatar agentId={myKeys.agentId} displayName={myDisplayName} size={30} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0C447C', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{myDisplayName || myKeys.agentId}</span>
                  {myDisplayName && (
                    <span style={{ fontSize: 9.5, fontFamily: 'ui-monospace, Consolas, monospace', opacity: 0.78 }}>
                      {myKeys.agentId}
                    </span>
                  )}
                  <span style={{ fontSize: 9.5, padding: '1px 6px', borderRadius: 6, background: 'rgba(12,68,124,0.12)' }}>
                    Bạn
                  </span>
                </div>
                <div style={{ fontSize: 9.5, fontFamily: 'ui-monospace, Consolas, monospace', color: '#0C447C', opacity: 0.8, marginTop: 2 }}>
                  FP: {myKeys.fp}
                </div>
              </div>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#1D9E75' }} />
            </div>
          )}

          {peers.map((p) => (
            <div
              key={p.agentId}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 11px',
                borderRadius: 10,
                background: 'var(--sc-bg2)',
                border: '0.5px solid var(--sc-border1)',
              }}
            >
              <Avatar agentId={p.agentId} displayName={p.displayName} size={30} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{p.displayName || p.agentId}</span>
                  {p.displayName && (
                    <span style={{ fontSize: 9.5, fontFamily: 'ui-monospace, Consolas, monospace', color: 'var(--sc-text3)', fontWeight: 500 }}>
                      {p.agentId}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 9.5, fontFamily: 'ui-monospace, Consolas, monospace', color: 'var(--sc-text3)', marginTop: 2 }}>
                  FP: {p.fp}
                </div>
              </div>
              <div
                title="Đang trực tuyến"
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: '#1D9E75',
                  boxShadow: '0 0 0 2px rgba(29,158,117,0.25)',
                }}
              />
            </div>
          ))}

          {peers.length === 0 && (
            <div
              style={{
                padding: '14px 12px',
                borderRadius: 10,
                textAlign: 'center',
                fontSize: 11,
                background: 'var(--sc-bg2)',
                color: 'var(--sc-text3)',
                border: '0.5px dashed var(--sc-border1)',
              }}
            >
              Chưa có thành viên khác trực tuyến. Gửi link mời bên dưới để mọi người tham gia nhóm!
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onCopyInvite}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: 9,
              border: 'none',
              background: 'linear-gradient(135deg,#1D9E75,#0A7055)',
              color: 'white',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 2px 10px rgba(29,158,117,0.32)',
            }}
          >
            🔗 Chép link mời
          </button>
          {onCopyCode && (
            <button
              onClick={onCopyCode}
              style={{
                padding: '10px 13px',
                borderRadius: 9,
                border: '0.5px solid var(--sc-border1)',
                background: 'var(--sc-bg2)',
                color: 'var(--sc-text1)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              📋 Mã nhóm
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

interface CryptoModalProps {
  msg: ChatMessage
  me: string | null
  keyHistory: Map<number, KeyEpochRecord>
  myECDSAPub: CryptoKey | null
  peerECDSAPub: CryptoKey | null
  peerPubKeys?: Record<string, CryptoKey>
  onClose: () => void
  onCopyToast?: () => void
}

export function CryptoModal({
  msg,
  me,
  keyHistory,
  myECDSAPub,
  peerECDSAPub,
  peerPubKeys,
  onClose,
  onCopyToast,
}: CryptoModalProps) {
  const [verifyState, setVerifyState] = useState<'checking' | 'valid' | 'invalid'>('checking')

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      if (!msg.sig || !msg.iv || !msg.ct || !msg.aad) {
        if (!cancelled) setVerifyState('invalid')
        return
      }
      const epochRec = msg.keyEpoch != null ? keyHistory.get(msg.keyEpoch) : undefined
      const pubKey =
        msg.sender === me
          ? epochRec?.myECDSAPub || myECDSAPub
          : epochRec?.peerPubKeys?.[msg.sender] ||
            peerPubKeys?.[msg.sender] ||
            epochRec?.peerECDSAPub ||
            peerECDSAPub
      if (!pubKey) {
        if (!cancelled) setVerifyState('invalid')
        return
      }
      const ok = await verifyECDSA(buildSignatureInput(msg.iv, msg.ct, msg.aad), msg.sig, pubKey)
      if (!cancelled) setVerifyState(ok ? 'valid' : 'invalid')
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [msg, me, keyHistory, myECDSAPub, peerECDSAPub, peerPubKeys])

  const stateMap: Record<'checking' | 'valid' | 'invalid', [string, string, string]> = {
    checking: ['#E6F1FB', '#0C447C', '⏳ Đang xác minh chữ ký ECDSA (Encrypt-then-Sign)…'],
    valid: ['#E1F5EE', '#0F6E56', '✓ Chữ ký ECDSA P-256 hợp lệ — toàn vẹn cả Ciphertext + AAD'],
    invalid: ['#FCEBEB', '#A32D2D', '✗ Chữ ký KHÔNG hợp lệ — cảnh báo giả mạo!'],
  }
  const [sbg, sfg, slabel] = stateMap[verifyState]
  const imgP = isImagePayload(msg.plainText)
  const videoP = isVideoPayload(msg.plainText)
  const voiceP = isVoicePayload(msg.plainText)
  const fileP = isFilePayload(msg.plainText)

  const rows: Array<[string, string | undefined, boolean]> = [
    ['Người gửi', msg.senderName ? `${msg.senderName} (${msg.sender})` : msg.sender, false],
    [
      'Thời gian',
      msg.time instanceof Date
        ? msg.time.toLocaleString('vi-VN')
        : new Date(msg.time).toLocaleString('vi-VN'),
      false,
    ],
    [
      'Plaintext (UTF-8)',
      imgP
        ? `[🖼 Hình ảnh: ${imgP.name || 'image'}]`
        : videoP
          ? `[🎬 Video: ${videoP.name || 'video'}]`
          : voiceP
            ? `[🎙 Tin nhắn thoại ${voiceP.duration}s]`
            : fileP
              ? `[📎 File: ${fileP.name}]`
              : msg.plainText,
      true,
    ],
    ['AAD (Authenticated Metadata)', msg.aad, true],
    ['IV / Nonce (96-bit CSPRNG)', msg.iv, true],
    ['Ciphertext + 128-bit GCM AuthTag', msg.ct, true],
    ['ECDSA Signature (P-256 / SHA-256)', msg.sig, true],
    ['Key Epoch / Sequence #', `Epoch #${msg.keyEpoch ?? 0} · Seq #${msg.seq ?? '—'}`, true],
  ]

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.58)',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--sc-bg1)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 14,
          padding: 20,
          maxWidth: 520,
          width: '92vw',
          maxHeight: '84vh',
          overflowY: 'auto',
          boxShadow: '0 24px 64px rgba(0,0,0,0.38)',
          animation: 'scFadeIn 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--sc-text1)' }}>🔍 Chi tiết gói tin mã hóa</div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontSize: 18,
              color: 'var(--sc-text3)',
              width: 28,
              height: 28,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
        </div>
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            marginBottom: 14,
            background: sbg,
            fontSize: 11,
            fontWeight: 600,
            color: sfg,
            border: `0.5px solid ${sfg}55`,
          }}
        >
          {slabel}
        </div>
        {rows.map(([label, val, mono]) => (
          <div key={label} style={{ marginBottom: 9 }}>
            <div
              style={{
                fontSize: 9,
                color: 'var(--sc-text3)',
                marginBottom: 3,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
              }}
            >
              {label}
            </div>
            <div
              style={{
                fontSize: mono ? 9.5 : 11,
                fontFamily: mono ? 'ui-monospace, Consolas, monospace' : 'inherit',
                background: 'var(--sc-bg2)',
                padding: '6px 9px',
                borderRadius: 7,
                wordBreak: 'break-all',
                color: 'var(--sc-text1)',
                lineHeight: 1.5,
                border: '0.5px solid var(--sc-border2)',
                maxHeight: 96,
                overflowY: 'auto',
              }}
            >
              {val || '—'}
            </div>
          </div>
        ))}
        <button
          onClick={() => {
            void copyText(
              JSON.stringify(
                {
                  sender: msg.sender,
                  aad: msg.aad,
                  iv: msg.iv,
                  ct: msg.ct,
                  sig: msg.sig,
                  seq: msg.seq,
                  keyEpoch: msg.keyEpoch,
                  sigValid: verifyState === 'valid',
                  bytes: msg.ct ? msg.ct.length / 2 : 0,
                },
                null,
                2,
              ),
            )
            onCopyToast?.()
            onClose()
          }}
          style={{
            width: '100%',
            marginTop: 4,
            padding: '9px',
            borderRadius: 8,
            border: '0.5px solid var(--sc-border1)',
            background: 'var(--sc-bg2)',
            color: 'var(--sc-text2)',
            fontSize: 11,
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          📋 Sao chép JSON crypto payload
        </button>
      </div>
    </div>
  )
}

export function PanicOverlay({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9998,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(163,45,45,0.92)',
        backdropFilter: 'blur(8px)',
        animation: 'scFadeIn 0.15s ease',
      }}
    >
      <div
        style={{
          background: '#FCEBEB',
          border: '1px solid #F09595',
          borderRadius: 16,
          padding: 26,
          maxWidth: 330,
          width: '90vw',
          textAlign: 'center',
          boxShadow: '0 16px 48px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ fontSize: 40, marginBottom: 10 }}>🚨</div>
        <div style={{ fontSize: 16, fontWeight: 800, color: '#A32D2D', marginBottom: 8 }}>PANIC MODE</div>
        <div style={{ fontSize: 12, color: '#A32D2D', lineHeight: 1.7, marginBottom: 20 }}>
          Sẽ <strong>xóa sạch</strong> toàn bộ khóa, tin nhắn, nhật ký, bộ nhớ trình duyệt và{' '}
          <strong>chuyển hướng khẩn cấp</strong>.
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: 9,
              border: '1px solid #F09595',
              background: 'white',
              color: '#A32D2D',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Hủy
          </button>
          <button
            onClick={onConfirm}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: 9,
              border: 'none',
              background: 'linear-gradient(135deg,#A32D2D,#7C1515)',
              color: 'white',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(163,45,45,0.5)',
            }}
          >
            🚨 Xác nhận tự hủy
          </button>
        </div>
      </div>
    </div>
  )
}

export function ImageLightbox({
  src,
  name,
  caption,
  meta,
  mediaType = 'image',
  poster,
  mime,
  onClose,
  onCopyResult,
}: {
  src: string
  name?: string
  caption?: string
  meta?: string
  mediaType?: 'image' | 'video'
  poster?: string
  mime?: string
  onClose: () => void
  onCopyResult?: (ok: boolean) => void
}) {
  const [zoomed, setZoomed] = useState(false)
  const videoObjUrl = useMediaObjectUrl(mediaType === 'video' ? src : undefined, mime)
  const isVideo = mediaType === 'video'

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        background: 'rgba(0,0,0,0.88)',
        backdropFilter: 'blur(6px)',
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '94vw',
          maxHeight: '76vh',
          overflow: !isVideo && zoomed ? 'auto' : 'hidden',
          borderRadius: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {isVideo ? (
          <video
            controls
            autoPlay
            playsInline
            poster={poster}
            src={videoObjUrl}
            style={{
              maxWidth: '92vw',
              maxHeight: '76vh',
              borderRadius: 10,
              boxShadow: '0 16px 48px rgba(0,0,0,0.6)',
              background: '#000',
            }}
          />
        ) : (
          <img
            src={src}
            alt={name || 'image'}
            onClick={() => setZoomed((z) => !z)}
            title={zoomed ? 'Nhấn để thu nhỏ' : 'Nhấn để phóng to'}
            style={{
              maxWidth: zoomed ? 'none' : '92vw',
              maxHeight: zoomed ? 'none' : '76vh',
              width: zoomed ? 'min(1400px, 160vw)' : 'auto',
              borderRadius: 10,
              boxShadow: '0 16px 48px rgba(0,0,0,0.6)',
              objectFit: 'contain',
              cursor: zoomed ? 'zoom-out' : 'zoom-in',
              transition: 'transform 0.18s ease',
            }}
          />
        )}
      </div>
      {caption && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            color: 'rgba(255,255,255,0.92)',
            fontSize: 12.5,
            maxWidth: 520,
            textAlign: 'center',
            lineHeight: 1.5,
          }}
        >
          {caption}
        </div>
      )}
      <div
        style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}
        onClick={(e) => e.stopPropagation()}
      >
        {(name || meta) && (
          <span style={{ color: 'rgba(255,255,255,0.78)', fontSize: 11.5 }}>
            {[name, meta].filter(Boolean).join(' · ')}
          </span>
        )}
        {!isVideo && (
          <button
            onClick={() => setZoomed((z) => !z)}
            style={{
              padding: '6px 11px',
              borderRadius: 7,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(255,255,255,0.1)',
              color: 'white',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {zoomed ? '🔍 Thu nhỏ' : '🔎 Phóng to'}
          </button>
        )}
        {!isVideo && (
          <button
            onClick={() => {
              void copyImageDataUrl(src).then((ok) => onCopyResult?.(ok))
            }}
            style={{
              padding: '6px 11px',
              borderRadius: 7,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(255,255,255,0.1)',
              color: 'white',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            📋 Chép ảnh
          </button>
        )}
        <button
          onClick={() => downloadDataUrl(src, name || (isVideo ? 'securechat-video.mp4' : 'securechat-image.png'))}
          style={{
            padding: '6px 12px',
            borderRadius: 7,
            border: 'none',
            background: '#1D9E75',
            color: 'white',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {isVideo ? '⬇ Tải video' : '⬇ Tải ảnh'}
        </button>
        <button
          onClick={onClose}
          style={{
            padding: '6px 12px',
            borderRadius: 7,
            border: '1px solid rgba(255,255,255,0.25)',
            background: 'rgba(255,255,255,0.1)',
            color: 'white',
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          ✕ Đóng
        </button>
      </div>
    </div>
  )
}
