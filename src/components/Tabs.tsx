import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, ChatMode, KeyBundle, KeyEpochRecord, LiveEncInfo, PeerInfo } from '../types'
import { buildSignatureInput, decryptAES, tamperHex, verifyECDSA } from '../crypto'
import { fmtBytes, fmtDur, isFilePayload, isImagePayload, isVoicePayload, safeStorageGet, safeStorageSet } from '../utils'
import { Avatar } from './SharedUI'

// ═══════════════════════════════════════════════════════════════
// ENCRYPT VIEW
// ═══════════════════════════════════════════════════════════════
export function EncryptView({ liveEnc, chatMode = 'direct' }: { liveEnc: LiveEncInfo | null; chatMode?: ChatMode }) {
  const steps: Array<[string, string, string, string, string]> = [
    [
      '1',
      chatMode === 'group' ? 'PBKDF2 / HKDF Group Key' : 'ECDH + HKDF-SHA-256',
      chatMode === 'group'
        ? 'Dẫn xuất khóa nhóm AES-256 (PBKDF2 100k vòng) & phân phối khóa xoay PFS qua ECDH từng thành viên (tự đồng bộ thành viên vào sau)'
        : 'Trao đổi khóa P-256 và dẫn xuất khóa phiên AES-256 bằng HKDF có salt phòng',
      '#B5D4F4',
      '#0C447C',
    ],
    ['2', 'IV & AAD Binding', 'Sinh 96-bit CSPRNG nonce + gắn AAD (Room | Sender | ID | Seq#)', '#C0DD97', '#27500A'],
    ['3', 'AES-256-GCM (AEAD)', 'Mã hóa đồng thời tạo 128-bit authentication tag bảo vệ ciphertext + AAD', '#9FE1CB', '#085041'],
    ['4', 'ECDSA Encrypt-then-Sign', 'Ký số P-256/SHA-256 trên (AAD ‖ IV ‖ Ciphertext) chống giả mạo', '#CECBF6', '#3C3489'],
    ['5', 'Anti-Replay Check', 'Kiểm tra Seen-ID Set + Sequence # tăng đơn điệu theo từng người gửi + cửa sổ 120s', '#FAC775', '#854F0B'],
    ['6', 'Verify & Decrypt', 'Xác minh chữ ký ECDSA trước khi giải mã AES-GCM + đối chiếu AAD', '#9FE1CB', '#085041'],
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
        {[
          ['🔑', chatMode === 'group' ? 'PBKDF2 + ECDH' : 'ECDH + HKDF', chatMode === 'group' ? 'Group E2E + PFS' : 'NIST SP 800-56A', '#E6F1FB', '#0C447C', '#85B7EB'],
          ['🔒', 'AES-256-GCM', 'AEAD + AAD 128-bit', '#E1F5EE', '#0F6E56', '#5DCAA5'],
          ['✍', 'ECDSA P-256', 'Encrypt-then-Sign', '#EEEDFE', '#3C3489', '#AFA9EC'],
        ].map(([icon, title, sub, bg, fg, border]) => (
          <div
            key={title}
            style={{
              background: bg,
              border: `0.5px solid ${border}`,
              borderRadius: 9,
              padding: '10px 8px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 22, lineHeight: 1 }}>{icon}</div>
            <div style={{ fontSize: 11, fontWeight: 700, color: fg, marginTop: 4 }}>{title}</div>
            <div style={{ fontSize: 9, color: fg, opacity: 0.78, marginTop: 2 }}>{sub}</div>
          </div>
        ))}
      </div>

      <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 9, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 10 }}>
          Quy trình mã hóa End-to-End v2.10 ({chatMode === 'group' ? 'Chế độ Nhóm' : 'Chế độ 1-1'})
        </div>
        {steps.map(([n, name, desc, bg, fg], i) => (
          <div key={n} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: i < steps.length - 1 ? 8 : 0 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: bg,
                  color: fg,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              >
                {n}
              </div>
              {i < steps.length - 1 && <div style={{ width: 1, height: 10, background: 'var(--sc-border2)' }} />}
            </div>
            <div style={{ paddingTop: 1 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--sc-text1)' }}>{name}</div>
              <div style={{ fontSize: 10, color: 'var(--sc-text2)', marginTop: 1, lineHeight: 1.45 }}>{desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 9, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 8 }}>
          {liveEnc ? 'Gói tin vừa mã hóa (thời gian thực)' : 'Gửi tin nhắn để xem gói tin mã hóa thực tế'}
        </div>
        {liveEnc ? (
          <>
            {[
              ['Plaintext (UTF-8)', liveEnc.plainText.slice(0, 120) + (liveEnc.plainText.length > 120 ? '…' : '')],
              ['AAD (Metadata Binding)', liveEnc.aad],
              ['IV / Nonce (96-bit hex)', liveEnc.iv],
              [`Ciphertext + Tag (${liveEnc.bytes}B, AES-GCM)`, liveEnc.ct],
              ['ECDSA Signature (P-256)', liveEnc.sig],
              ['Epoch / Sequence #', `Epoch #${liveEnc.keyEpoch} · Seq #${liveEnc.seq}`],
            ].map(([lbl, val]) => (
              <div key={lbl} style={{ marginBottom: 7 }}>
                <div style={{ fontSize: 9, color: 'var(--sc-text3)', marginBottom: 2, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                  {lbl}
                </div>
                <div
                  style={{
                    fontSize: 9.5,
                    fontFamily: 'ui-monospace, Consolas, monospace',
                    background: 'var(--sc-bg3)',
                    padding: '4px 7px',
                    borderRadius: 5,
                    wordBreak: 'break-all',
                    color: 'var(--sc-text2)',
                    lineHeight: 1.4,
                    border: '0.5px solid var(--sc-border2)',
                  }}
                >
                  {val}
                </div>
              </div>
            ))}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 9px',
                background: liveEnc.sigOk ? '#E1F5EE' : '#FCEBEB',
                borderRadius: 6,
                marginTop: 4,
                border: `0.5px solid ${liveEnc.sigOk ? '#5DCAA5' : '#F09595'}`,
              }}
            >
              <span style={{ fontSize: 13 }}>{liveEnc.sigOk ? '✓' : '✗'}</span>
              <span style={{ fontSize: 10, color: liveEnc.sigOk ? '#0F6E56' : '#A32D2D', fontWeight: 600 }}>
                Chữ ký {liveEnc.sigOk ? 'hợp lệ' : 'KHÔNG hợp lệ'} · {liveEnc.bytes} bytes · AAD bảo vệ toàn vẹn
              </span>
            </div>
          </>
        ) : (
          <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--sc-text3)', fontSize: 11 }}>—</div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// MITM & ATTACK SIMULATION LAB
// ═══════════════════════════════════════════════════════════════
type AttackMode = 'bitflip' | 'aad' | 'sigforge'

interface MitmResult {
  mode: AttackMode
  originalSample: string
  tamperedSample: string
  decryptOk: boolean
  sigOk: boolean
  detected: boolean
  explanation: string
}

export function MitmView({
  msgs,
  sharedKey,
  keyHistory,
  peerECDSAPub,
  peerPubKeys,
  myECDSAPub,
  me,
  nameMap,
  onSimulateReplay,
}: {
  msgs: ChatMessage[]
  sharedKey: CryptoKey | null
  keyHistory: Map<number, KeyEpochRecord>
  peerECDSAPub: CryptoKey | null
  peerPubKeys?: Record<string, CryptoKey>
  myECDSAPub: CryptoKey | null
  me: string | null
  nameMap?: Record<string, string>
  onSimulateReplay: (msg: ChatMessage) => void
}) {
  const [mode, setMode] = useState<AttackMode>('bitflip')
  const [result, setResult] = useState<MitmResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [targetId, setTargetId] = useState<string | null>(null)
  const encMsgs = msgs.filter((m) => !m.system && m.ct && m.iv && m.sig && m.aad && !m.destroyed)

  const simulateAttack = async (msg: ChatMessage) => {
    const epochRec = msg.keyEpoch != null ? keyHistory.get(msg.keyEpoch) : undefined
    const sk = epochRec?.sharedKey || sharedKey
    const pubKey =
      msg.sender === me
        ? epochRec?.myECDSAPub || myECDSAPub
        : epochRec?.peerPubKeys?.[msg.sender] ||
          peerPubKeys?.[msg.sender] ||
          epochRec?.peerECDSAPub ||
          peerECDSAPub
    if (!sk || !msg.ct || !msg.iv || !msg.sig || !msg.aad) return

    setLoading(true)
    setTargetId(msg.id)
    setResult(null)

    let testCT = msg.ct
    let testAAD = msg.aad
    let testSig = msg.sig
    let originalSample = ''
    let tamperedSample = ''
    let explanation = ''

    if (mode === 'bitflip') {
      testCT = tamperHex(msg.ct)
      originalSample = `CT: ${msg.ct.slice(0, 32)}…`
      tamperedSample = `CT: ${testCT.slice(0, 32)}…`
      explanation = 'Đảo 1 nibble trong Ciphertext → cả AES-GCM AuthTag lẫn chữ ký ECDSA (Encrypt-then-Sign) đều phát hiện ngay.'
    } else if (mode === 'aad') {
      testAAD = `${msg.aad}|FORGED`
      originalSample = `AAD: ${msg.aad}`
      tamperedSample = `AAD: ${testAAD}`
      explanation = 'Kẻ tấn công sửa metadata (Seq# / Sender / Room) mà giữ nguyên ciphertext → AES-GCM AAD và ECDSA cùng chặn đứng.'
    } else {
      testSig = tamperHex(msg.sig)
      originalSample = `SIG: ${msg.sig.slice(0, 32)}…`
      tamperedSample = `SIG: ${testSig.slice(0, 32)}…`
      explanation = 'Kẻ tấn công giả mạo chữ ký ECDSA → bước xác minh chữ ký từ chối gói tin trước khi xử lý.'
    }

    let decryptOk = false
    try {
      await decryptAES(msg.iv, testCT, sk, testAAD)
      decryptOk = true
    } catch {
      decryptOk = false
    }

    const sigOk = pubKey
      ? await verifyECDSA(buildSignatureInput(msg.iv, testCT, testAAD), testSig, pubKey)
      : false

    await new Promise((r) => setTimeout(r, 350))
    setResult({
      mode,
      originalSample,
      tamperedSample,
      decryptOk,
      sigOk,
      detected: !decryptOk || !sigOk,
      explanation,
    })
    setLoading(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ background: '#FAEEDA', border: '0.5px solid #EF9F27', borderRadius: 9, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: '#854F0B', marginBottom: 4 }}>
          ⚔️ Phòng Lab Mô Phỏng Tấn Công Bảo Mật
        </div>
        <div style={{ fontSize: 10.5, color: '#854F0B', lineHeight: 1.65 }}>
          Chọn kịch bản tấn công và kiểm chứng khả năng phát hiện thời gian thực của AES-256-GCM (AEAD + AAD), ECDSA P-256 và Anti-Replay.
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {(
          [
            ['bitflip', '🔀 Sửa Ciphertext (MITM)'],
            ['aad', '🏷 Giả mạo Metadata (AAD)'],
            ['sigforge', '✍ Giả mạo Chữ ký ECDSA'],
          ] as Array<[AttackMode, string]>
        ).map(([m, label]) => (
          <button
            key={m}
            onClick={() => {
              setMode(m)
              setResult(null)
            }}
            style={{
              flex: 1,
              minWidth: 130,
              padding: '7px 9px',
              borderRadius: 8,
              fontSize: 10.5,
              fontWeight: mode === m ? 700 : 500,
              cursor: 'pointer',
              border: `0.5px solid ${mode === m ? '#EF9F27' : 'var(--sc-border1)'}`,
              background: mode === m ? '#FAEEDA' : 'var(--sc-bg2)',
              color: mode === m ? '#854F0B' : 'var(--sc-text2)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {encMsgs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--sc-text3)', fontSize: 11 }}>
          Gửi ít nhất một tin nhắn mã hóa rồi quay lại thử nghiệm.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--sc-text1)' }}>
            Chọn gói tin mục tiêu ({encMsgs.length} gói tin):
          </div>
          {encMsgs.slice(-6).map((msg) => {
            const imgP = isImagePayload(msg.plainText)
            const vP = isVoicePayload(msg.plainText)
            const fP = isFilePayload(msg.plainText)
            return (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  background: targetId === msg.id ? '#FAEEDA' : 'var(--sc-bg2)',
                  border: `0.5px solid ${targetId === msg.id ? '#EF9F27' : 'var(--sc-border2)'}`,
                  borderRadius: 8,
                }}
              >
                <Avatar agentId={msg.sender} displayName={nameMap?.[msg.sender] || msg.senderName} size={22} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--sc-text1)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {imgP ? `🖼 ${imgP.name || 'Hình ảnh'}` : vP ? `🎙 Voice ${fmtDur(vP.duration || 0)}` : fP ? `📎 ${fP.name}` : msg.plainText}
                  </div>
                  <div style={{ fontSize: 9, fontFamily: 'ui-monospace, Consolas, monospace', color: 'var(--sc-text3)', marginTop: 1 }}>
                    Epoch#{msg.keyEpoch ?? 0} · Seq#{msg.seq} · {msg.ct ? msg.ct.length / 2 : 0}B
                  </div>
                </div>
                <button
                  onClick={() => void simulateAttack(msg)}
                  disabled={loading}
                  style={{
                    padding: '4px 9px',
                    borderRadius: 6,
                    border: '0.5px solid #EF9F27',
                    background: '#FAEEDA',
                    color: '#854F0B',
                    fontSize: 10,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  {loading && targetId === msg.id ? '⏳…' : '⚔️ Tấn công'}
                </button>
                <button
                  onClick={() => onSimulateReplay(msg)}
                  title="Phát lại gói tin cũ để kiểm tra Anti-Replay"
                  style={{
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '0.5px solid var(--sc-border1)',
                    background: 'var(--sc-bg1)',
                    color: 'var(--sc-text2)',
                    fontSize: 10,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  🔁 Replay
                </button>
              </div>
            )
          })}
        </div>
      )}

      {result && (
        <div
          style={{
            background: result.detected ? '#E1F5EE' : '#FCEBEB',
            border: `0.5px solid ${result.detected ? '#5DCAA5' : '#F09595'}`,
            borderRadius: 9,
            padding: 14,
            animation: 'scFadeIn 0.25s ease',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: result.detected ? '#0F6E56' : '#A32D2D' }}>
            {result.detected ? '🛡️ Tấn công ĐÃ BỊ PHÁT HIỆN & CHẶN!' : '⚠️ Cảnh báo nghiêm trọng!'}
          </div>
          <div style={{ fontSize: 10.5, color: result.detected ? '#0F6E56' : '#A32D2D', marginBottom: 10, lineHeight: 1.55 }}>
            {result.explanation}
          </div>
          {[
            ['Gói gốc', result.originalSample],
            ['Sau giả mạo', result.tamperedSample],
            ['AES-GCM + AAD', result.decryptOk ? '✓ Giải mã được (chỉ chữ ký bị sửa)' : '✗ THẤT BẠI — AuthTag / AAD không khớp'],
            ['Xác minh ECDSA', result.sigOk ? '✓ Hợp lệ' : '✗ THẤT BẠI — Chữ ký không khớp gói tin'],
            ['Kết luận', result.detected ? '🛡️ BLOCKED' : '⚠️ UNDETECTED'],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 10, marginBottom: 5, fontSize: 10, alignItems: 'flex-start' }}>
              <span style={{ color: 'var(--sc-text2)', flexShrink: 0, minWidth: 105, fontWeight: 600 }}>{k}:</span>
              <span style={{ fontFamily: 'ui-monospace, Consolas, monospace', color: 'var(--sc-text1)', wordBreak: 'break-all' }}>{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// KEYS VIEW
// ═══════════════════════════════════════════════════════════════
export function KeysView({
  chatMode,
  myKeys,
  myDisplayName,
  peerInfo,
  peers,
  onRotate,
  ready,
  rotations,
  room,
  peerVerified,
  autoRotateMins,
  onChangeAutoRotate,
  onShowFP,
  onShowMembers,
}: {
  chatMode: ChatMode
  myKeys: KeyBundle | null
  myDisplayName?: string
  peerInfo: PeerInfo | null
  peers: PeerInfo[]
  onRotate: () => void
  ready: boolean
  rotations: number
  room: string | null
  peerVerified: boolean
  autoRotateMins: number
  onChangeAutoRotate: (mins: number) => void
  onShowFP: () => void
  onShowMembers: () => void
}) {
  if (!myKeys) {
    return (
      <div style={{ textAlign: 'center', padding: 50, color: 'var(--sc-text2)', fontSize: 12 }}>
        ⏳ Đang khởi tạo cặp khóa…
      </div>
    )
  }

  const isGroup = chatMode === 'group'
  const securityItems: Array<[string, string, number]> = [
    ['Mã hóa AEAD + AAD', 'AES-256-GCM (128-bit auth tag + metadata AAD)', 100],
    [
      'Trao đổi khóa & KDF',
      isGroup ? 'PBKDF2-SHA-256 (100k) + ECDH Wrapped PFS' : 'ECDH P-256 + HKDF-SHA-256 (NIST SP 800-56A)',
      100,
    ],
    ['Chữ ký số', 'ECDSA P-256 / SHA-256 (Encrypt-then-Sign)', 100],
    isGroup
      ? [
          'Thành viên trực tuyến',
          `${peers.length + 1} thành viên đang trong nhóm (xác thực ECDSA riêng từng người)`,
          peers.length > 0 ? 100 : 85,
        ]
      : [
          'Xác minh danh tính (SAS)',
          peerVerified ? 'Đã xác minh Safety Number ✓' : 'Chưa xác minh thủ công (khuyến nghị)',
          peerVerified ? 100 : 70,
        ],
    [
      'Perfect Forward Secrecy',
      rotations > 0 ? `Đã xoay khóa ${rotations} lần` : 'Sẵn sàng xoay khóa phiên',
      rotations > 0 ? 100 : 85,
    ],
    ['Anti-Replay & Ẩn danh', 'Monotonic Seq# + Seen-ID Set + Zero Server', 100],
  ]
  const totalScore = Math.round(securityItems.reduce((acc, x) => acc + x[2], 0) / securityItems.length)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 9, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 8 }}>
          Thông tin phiên bảo mật ({isGroup ? 'Chat Nhóm E2E' : 'Chat 1-1'})
        </div>
        {[
          ['Chế độ phòng', isGroup ? '👥 Chat Nhóm E2E' : '💬 1-1 Riêng tư'],
          ['Danh tính (bạn)', myDisplayName ? `${myDisplayName} (${myKeys.agentId})` : myKeys.agentId],
          isGroup
            ? ['Thành viên trực tuyến', `${peers.length + 1} thành viên (${peers.length} người khác)`]
            : [
                'Đối phương',
                peerInfo?.displayName
                  ? `${peerInfo.displayName} (${peerInfo.agentId})`
                  : peerInfo?.agentId || '—',
              ],
          ['Session ID', myKeys.sid],
          ['Room Code', room || '—'],
          ...(isGroup ? [] : [['Safety Number', peerVerified ? '✅ Đã xác minh' : '⏳ Chưa xác minh']]),
          ['Key Rotations (PFS)', `${rotations} lần`],
          ['Key Derivation', isGroup ? 'PBKDF2-SHA-256 → HKDF Group Epoch' : 'ECDH P-256 → HKDF-SHA-256'],
          ['Cipher Suite', 'AES-256-GCM (AEAD + AAD)'],
          ['Signature Scheme', 'ECDSA P-256 / SHA-256 (Encrypt-then-Sign)'],
        ].map(([k, v]) => (
          <div
            key={k}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              padding: '4.5px 0',
              borderBottom: '0.5px solid var(--sc-border2)',
              gap: 8,
              alignItems: 'baseline',
            }}
          >
            <span style={{ fontSize: 10.5, color: 'var(--sc-text2)', flexShrink: 0 }}>{k}</span>
            <span
              style={{
                fontSize: 10,
                fontFamily: 'ui-monospace, Consolas, monospace',
                color: 'var(--sc-text1)',
                textAlign: 'right',
                wordBreak: 'break-all',
              }}
            >
              {v}
            </span>
          </div>
        ))}
      </div>

      {isGroup ? (
        <button
          onClick={onShowMembers}
          style={{
            padding: '10px',
            borderRadius: 9,
            border: '0.5px solid #5DCAA5',
            background: '#E1F5EE',
            color: '#0F6E56',
            fontSize: 11.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          👥 Xem danh sách thành viên nhóm ({peers.length + 1}) & Fingerprint
        </button>
      ) : (
        <button
          onClick={onShowFP}
          style={{
            padding: '10px',
            borderRadius: 9,
            border: `0.5px solid ${peerVerified ? '#5DCAA5' : '#85B7EB'}`,
            background: peerVerified ? '#E1F5EE' : '#E6F1FB',
            color: peerVerified ? '#0F6E56' : '#0C447C',
            fontSize: 11.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {peerVerified ? '✅ Xem lại Safety Number đã xác minh' : '🔑 So sánh Safety Number để xác minh danh tính'}
        </button>
      )}

      <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 9, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)', marginBottom: 5 }}>
          Perfect Forward Secrecy (PFS)
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--sc-text2)', lineHeight: 1.65, marginBottom: 10 }}>
          {isGroup
            ? 'Sinh khóa nhóm 256-bit ngẫu nhiên mới, bọc riêng bằng ECDH P-256 cho từng thành viên đang trực tuyến và ký xác thực ECDSA trước khi phân phối. Thành viên vào sau tự động nhận khóa Epoch mới nhất.'
            : 'Tạo cặp khóa ECDH mới và nâng Key Epoch. Tin nhắn cũ vẫn được xác minh chữ ký nhờ lưu lịch sử Public Key theo Epoch, trong khi khóa phiên cũ bị loại bỏ.'}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={onRotate}
            disabled={!ready}
            style={{
              padding: '7px 14px',
              borderRadius: 7,
              border: '0.5px solid #5DCAA5',
              background: '#E1F5EE',
              color: '#0F6E56',
              fontSize: 11,
              fontWeight: 600,
              cursor: ready ? 'pointer' : 'not-allowed',
              opacity: ready ? 1 : 0.5,
            }}
          >
            {isGroup ? '🔄 Xoay khóa nhóm ngay' : '🔄 Xoay khóa ngay'}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 'auto' }}>
            <span style={{ fontSize: 10, color: 'var(--sc-text2)' }}>Tự động xoay:</span>
            <select
              value={autoRotateMins}
              onChange={(e) => onChangeAutoRotate(Number(e.target.value))}
              style={{
                fontSize: 10.5,
                padding: '4px 7px',
                borderRadius: 6,
                border: '0.5px solid var(--sc-border1)',
                background: 'var(--sc-bg1)',
                color: 'var(--sc-text1)',
                cursor: 'pointer',
              }}
            >
              <option value={0}>Tắt</option>
              <option value={2}>Mỗi 2 phút</option>
              <option value={5}>Mỗi 5 phút</option>
              <option value={10}>Mỗi 10 phút</option>
            </select>
          </div>
        </div>
      </div>

      <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 9, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)' }}>Điểm bảo mật thực tế</div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 800,
              color: totalScore >= 95 ? '#0F6E56' : '#854F0B',
              background: totalScore >= 95 ? '#E1F5EE' : '#FAEEDA',
              padding: '2px 12px',
              borderRadius: 8,
              border: `0.5px solid ${totalScore >= 95 ? '#5DCAA5' : '#EF9F27'}`,
            }}
          >
            {totalScore}/100
          </div>
        </div>
        {securityItems.map(([lbl, note, val]) => (
          <div key={lbl} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, marginBottom: 3 }}>
              <span style={{ color: 'var(--sc-text1)' }}>{lbl}</span>
              <span style={{ color: val === 100 ? '#0F6E56' : '#854F0B', fontWeight: 600 }}>{val}%</span>
            </div>
            <div style={{ height: 3.5, background: 'var(--sc-border2)', borderRadius: 2, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${val}%`,
                  background: val === 100 ? 'linear-gradient(90deg,#1D9E75,#0A7055)' : '#EF9F27',
                  borderRadius: 2,
                }}
              />
            </div>
            <div style={{ fontSize: 9.5, color: 'var(--sc-text3)', marginTop: 2 }}>{note}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// AI VIEW — Offline Analyzer + Claude API + Gemini API
// ═══════════════════════════════════════════════════════════════
type AIProvider = 'local' | 'gemini' | 'claude'

interface AIHistoryItem {
  role: 'user' | 'assistant'
  content: string
}

const runLocalAnalysis = (
  query: string,
  msgs: ChatMessage[],
  me: string | null,
  nameMap?: Record<string, string>,
): string => {
  const valid = msgs.filter((m) => !m.system && !m.destroyed && m.plainText)
  if (valid.length === 0) {
    return '📭 Chưa có tin nhắn nào trong phiên để phân tích.'
  }

  const q = query.toLowerCase()
  const myCount = valid.filter((m) => m.sender === me).length
  const peerCount = valid.length - myCount
  const images = valid.filter((m) => Boolean(isImagePayload(m.plainText))).length
  const voices = valid.filter((m) => Boolean(isVoicePayload(m.plainText))).length
  const files = valid.filter((m) => Boolean(isFilePayload(m.plainText))).length
  const textMsgs = valid.filter(
    (m) => !isImagePayload(m.plainText) && !isVoicePayload(m.plainText) && !isFilePayload(m.plainText),
  )

  const links = new Set<string>()
  const piiFlags: string[] = []
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
  const phoneRe = /(?:\+84|0)[35789]\d{8}\b/
  const tokenRe = /(?:sk-[a-zA-Z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,})/
  const urlRe = /https?:\/\/[^\s<>"]+/g

  for (const m of textMsgs) {
    for (const u of m.plainText.match(urlRe) || []) links.add(u.replace(/[.,!?;:)\]]+$/, ''))
    if (emailRe.test(m.plainText)) piiFlags.push(`Email trong tin Seq#${m.seq ?? '?'}`)
    if (phoneRe.test(m.plainText)) piiFlags.push(`SĐT Việt Nam trong tin Seq#${m.seq ?? '?'}`)
    if (tokenRe.test(m.plainText)) piiFlags.push(`⚠️ API Key / Token trong tin Seq#${m.seq ?? '?'}`)
  }

  if (q.includes('link') || q.includes('url') || q.includes('liên kết')) {
    return links.size
      ? `🔗 Tìm thấy ${links.size} liên kết trong cuộc trò chuyện:\n${Array.from(links).map((u) => `• ${u}`).join('\n')}`
      : '🔗 Không có đường dẫn URL nào trong lịch sử chat hiện tại.'
  }

  if (q.includes('nhạy cảm') || q.includes('bảo mật') || q.includes('pii') || q.includes('rò rỉ') || q.includes('quét')) {
    return piiFlags.length
      ? `🛡️ Quét dữ liệu nhạy cảm cục bộ (0 byte gửi ra ngoài):\n${piiFlags.map((f) => `• ${f}`).join('\n')}\n\nKhuyến nghị: Bật chế độ tự hủy (Self-Destruct) cho các tin nhắn chứa thông tin cá nhân.`
      : '✅ Quét cục bộ không phát hiện Email, SĐT hay API Token nào trong cuộc trò chuyện.'
  }

  const recentPreview = textMsgs
    .slice(-5)
    .map((m) => {
      const who = m.sender === me ? 'Bạn' : nameMap?.[m.sender] || m.senderName || m.sender
      return `• ${who}: ${m.plainText.slice(0, 90)}${m.plainText.length > 90 ? '…' : ''}`
    })
    .join('\n')

  return [
    `📊 Tóm tắt cục bộ (100% Offline — không gửi dữ liệu lên đám mây):`,
    `• Tổng tin nhắn: ${valid.length} (Bạn: ${myCount} · Thành viên khác: ${peerCount})`,
    `• Media: ${images} ảnh · ${voices} thoại · ${files} tệp · ${links.size} liên kết`,
    `• Cảnh báo dữ liệu nhạy cảm: ${piiFlags.length ? `${piiFlags.length} mục phát hiện` : 'An toàn (0 mục)'}`,
    recentPreview ? `\n📝 Tin nhắn gần nhất:\n${recentPreview}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function AIView({
  msgs,
  me,
  nameMap,
}: {
  msgs: ChatMessage[]
  me: string | null
  nameMap?: Record<string, string>
}) {
  const [provider, setProvider] = useState<AIProvider>('local')
  const [apiKeys, setApiKeys] = useState<{ gemini: string; claude: string }>(() => ({
    gemini: safeStorageGet('sc-ai-key-gemini', true) || safeStorageGet('sc-ai-key', true) || '',
    claude: safeStorageGet('sc-ai-key-claude', true) || '',
  }))
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<AIHistoryItem[]>([])
  const [showKey, setShowKey] = useState(false)
  const histRef = useRef<HTMLDivElement | null>(null)

  const apiKey = provider === 'gemini' ? apiKeys.gemini : provider === 'claude' ? apiKeys.claude : ''

  useEffect(() => {
    if (histRef.current) histRef.current.scrollTop = histRef.current.scrollHeight
  }, [history])

  const saveKey = (k: string) => {
    if (provider === 'gemini') {
      safeStorageSet('sc-ai-key-gemini', k, true)
      setApiKeys((prev) => ({ ...prev, gemini: k }))
    } else if (provider === 'claude') {
      safeStorageSet('sc-ai-key-claude', k, true)
      setApiKeys((prev) => ({ ...prev, claude: k }))
    }
  }

  const buildContext = () =>
    msgs
      .filter((m) => !m.system && !m.destroyed && m.plainText)
      .slice(-30)
      .map((m) => {
        const v = isVoicePayload(m.plainText)
        const f = isFilePayload(m.plainText)
        const img = isImagePayload(m.plainText)
        const txt = v
          ? `[🎙 Tin nhắn thoại ${fmtDur(v.duration)}]`
          : f
            ? `[📎 File: ${f.name} ${fmtBytes(f.size)}]`
            : img
              ? `[🖼 Hình: ${img.name || 'image'}]`
              : m.plainText
        const who = m.sender === me ? 'Bạn' : nameMap?.[m.sender] || m.senderName || m.sender
        return `${who}: ${txt}`
      })
      .join('\n')

  const ask = async (preset?: string) => {
    const qText = (preset ?? query).trim()
    if (!qText || loading) return
    if (provider !== 'local' && !apiKey.trim()) {
      setShowKey(true)
      return
    }

    const userMsg: AIHistoryItem = { role: 'user', content: qText }
    const newHist = [...history, userMsg]
    setHistory(newHist)
    setQuery('')
    setLoading(true)

    try {
      if (provider === 'local') {
        const reply = runLocalAnalysis(qText, msgs, me, nameMap)
        setHistory([...newHist, { role: 'assistant', content: reply }])
      } else if (provider === 'gemini') {
        const prompt = `Bạn là trợ lý bảo mật trong SecureChat. Trả lời ngắn gọn bằng tiếng Việt.\n\nNgữ cảnh cuộc trò chuyện:\n${buildContext()}\n\nCâu hỏi: ${qText}`
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          },
        )
        const rawText = await res.text()
        let data: {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
          error?: { message?: string }
        } = {}
        try {
          data = JSON.parse(rawText) as typeof data
        } catch {
          // Non-JSON error body
        }
        const reply =
          (res.ok ? data.candidates?.[0]?.content?.parts?.[0]?.text : undefined) ||
          `⚠️ Lỗi Gemini API (${res.status}): ${data.error?.message || res.statusText || rawText.slice(0, 140)}`
        setHistory([...newHist, { role: 'assistant', content: reply }])
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            max_tokens: 1000,
            system: `Bạn là AI trợ lý bảo mật trong SecureChat. Trả lời ngắn gọn bằng tiếng Việt.\n\nNgữ cảnh cuộc trò chuyện:\n${buildContext()}`,
            messages: newHist,
          }),
        })
        const rawText = await res.text()
        let data: {
          content?: Array<{ text?: string }>
          error?: { message?: string }
        } = {}
        try {
          data = JSON.parse(rawText) as typeof data
        } catch {
          // Non-JSON error body
        }
        const reply =
          (res.ok ? data.content?.[0]?.text : undefined) ||
          `⚠️ Lỗi Claude API (${res.status}): ${data.error?.message || res.statusText || rawText.slice(0, 140)}`
        setHistory([...newHist, { role: 'assistant', content: reply }])
      }
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e)
      setHistory([...newHist, { role: 'assistant', content: `⚠️ Không kết nối được API: ${errMsg}` }])
    }
    setLoading(false)
  }

  const canSend = Boolean(query.trim() && !loading && (provider === 'local' || apiKey.trim()))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9, height: '100%' }}>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        {(
          [
            ['local', '🛡️ Cục bộ (Offline)'],
            ['gemini', '✨ Gemini API'],
            ['claude', '🤖 Claude API'],
          ] as Array<[AIProvider, string]>
        ).map(([p, lbl]) => (
          <button
            key={p}
            onClick={() => setProvider(p)}
            style={{
              flex: 1,
              padding: '6px 8px',
              borderRadius: 8,
              fontSize: 10.5,
              fontWeight: provider === p ? 700 : 500,
              cursor: 'pointer',
              border: `0.5px solid ${provider === p ? '#5DCAA5' : 'var(--sc-border1)'}`,
              background: provider === p ? '#E1F5EE' : 'var(--sc-bg2)',
              color: provider === p ? '#0F6E56' : 'var(--sc-text2)',
            }}
          >
            {lbl}
          </button>
        ))}
      </div>

      {provider === 'local' ? (
        <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 8, padding: '8px 11px', flexShrink: 0 }}>
          <div style={{ fontSize: 10.5, color: '#0F6E56', lineHeight: 1.55 }}>
            <strong>🛡️ Chế độ Zero-Cloud:</strong> Phân tích thống kê, trích xuất liên kết và quét rò rỉ dữ liệu nhạy cảm (Email, SĐT, API Key) ngay trên trình duyệt — không cần API key.
          </div>
        </div>
      ) : (
        <div style={{ background: 'var(--sc-bg2)', border: '0.5px solid var(--sc-border2)', borderRadius: 8, padding: 9, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: showKey || !apiKey ? 6 : 0 }}>
            <span style={{ fontSize: 10, color: 'var(--sc-text2)' }}>
              🔑 {provider === 'gemini' ? 'Gemini API Key:' : 'Anthropic API Key:'}
            </span>
            {apiKey ? (
              <span style={{ fontSize: 10, fontFamily: 'ui-monospace, Consolas, monospace', color: '#0F6E56' }}>
                ••••{apiKey.slice(-4)}
              </span>
            ) : (
              <span style={{ fontSize: 10, color: '#A32D2D' }}>Chưa cấu hình</span>
            )}
            <button
              onClick={() => setShowKey((s) => !s)}
              style={{
                fontSize: 9.5,
                padding: '2px 7px',
                borderRadius: 4,
                border: '0.5px solid var(--sc-border1)',
                background: 'none',
                cursor: 'pointer',
                color: 'var(--sc-text3)',
                marginLeft: 'auto',
              }}
            >
              {showKey ? 'Ẩn' : 'Sửa'}
            </button>
          </div>
          {(showKey || !apiKey) && (
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => saveKey(e.target.value)}
                placeholder={provider === 'gemini' ? 'AIzaSy...' : 'sk-ant-api03-...'}
                style={{
                  flex: 1,
                  padding: '6px 9px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  border: '0.5px solid var(--sc-border1)',
                  background: 'var(--sc-bg1)',
                  color: 'var(--sc-text1)',
                  outline: 'none',
                }}
              />
              <button
                onClick={() => setShowKey(false)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: 'none',
                  background: '#1D9E75',
                  color: 'white',
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                ✓
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick prompts */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', flexShrink: 0 }}>
        {['Tóm tắt cuộc trò chuyện', 'Quét dữ liệu nhạy cảm', 'Liệt kê các liên kết'].map((p) => (
          <button
            key={p}
            onClick={() => void ask(p)}
            disabled={loading || (provider !== 'local' && !apiKey.trim())}
            style={{
              padding: '4px 9px',
              borderRadius: 10,
              fontSize: 10,
              border: '0.5px solid var(--sc-border1)',
              background: 'var(--sc-bg2)',
              color: 'var(--sc-text2)',
              cursor: 'pointer',
            }}
          >
            ⚡ {p}
          </button>
        ))}
      </div>

      {/* Chat history */}
      <div ref={histRef} style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
        {history.length === 0 && (
          <div style={{ textAlign: 'center', padding: '26px 0', color: 'var(--sc-text3)', fontSize: 11 }}>
            Hỏi trợ lý về nội dung cuộc trò chuyện…
          </div>
        )}
        {history.map((h, i) => (
          <div
            key={i}
            style={{
              padding: '8px 11px',
              borderRadius: 10,
              fontSize: 12,
              lineHeight: 1.6,
              background: h.role === 'user' ? 'linear-gradient(135deg,#1D9E75,#0A7055)' : 'var(--sc-bg2)',
              color: h.role === 'user' ? 'white' : 'var(--sc-text1)',
              border: h.role === 'user' ? 'none' : '0.5px solid var(--sc-border2)',
              alignSelf: h.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '90%',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {h.content}
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', color: 'var(--sc-text3)', fontSize: 11 }}>
            <span>⏳ Đang phân tích…</span>
          </div>
        )}
      </div>

      {/* Input */}
      <div style={{ display: 'flex', gap: 7, flexShrink: 0 }}>
        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void ask()
            }
          }}
          placeholder="Nhập câu hỏi… (Enter gửi, Shift+Enter xuống dòng)"
          rows={2}
          style={{
            flex: 1,
            padding: '7px 10px',
            fontSize: 12,
            border: '0.5px solid var(--sc-border1)',
            borderRadius: 8,
            background: 'var(--sc-bg1)',
            color: 'var(--sc-text1)',
            outline: 'none',
            resize: 'none',
            lineHeight: 1.5,
          }}
        />
        <button
          onClick={() => void ask()}
          disabled={!canSend}
          style={{
            padding: '8px 13px',
            borderRadius: 8,
            border: 'none',
            flexShrink: 0,
            background: canSend ? 'linear-gradient(135deg,#1D9E75,#0A7055)' : 'var(--sc-bg3)',
            color: canSend ? 'white' : 'var(--sc-text3)',
            fontSize: 11.5,
            fontWeight: 600,
            cursor: canSend ? 'pointer' : 'not-allowed',
            alignSelf: 'flex-end',
          }}
        >
          🤖 Hỏi
        </button>
      </div>
      {history.length > 0 && (
        <button
          onClick={() => setHistory([])}
          style={{
            fontSize: 10,
            color: 'var(--sc-text3)',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            textDecoration: 'underline',
            flexShrink: 0,
          }}
        >
          Xóa lịch sử AI
        </button>
      )}
    </div>
  )
}
