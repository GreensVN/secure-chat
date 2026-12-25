import { useCallback } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { MAX_SEEN_IDS, scrubMessage, toggleReactionMap } from '../appHelpers'
import {
  buildAAD,
  buildGroupKeyRotateInput,
  buildKeyRotateInput,
  buildSignatureInput,
  decryptAES,
  deriveGroupEpochKey,
  deriveGroupKey,
  deriveSharedKey,
  generateMyKeys,
  genId,
  hashDecoyPhrase,
  importECDSAPubKey,
  normalizeRoomCode,
  verifyECDSA,
} from '../crypto'
import { SecureTransport } from '../transport'
import type {
  AppPhase,
  BroadcastPacket,
  ChatMessage,
  ChatMode,
  KeyBundle,
  KeyEpochRecord,
  LogType,
  PeerInfo,
  TabId,
  ToastType,
  TransferProgress,
  TransportStatus,
} from '../types'
import {
  createDecoyMessages,
  playError,
  playMsg,
  safeStorageGet,
} from '../utils'

export interface UseSessionJoinParams {
  addLog: (event: string, detail: string, type?: LogType) => void
  addToast: (msg: string, type?: ToastType) => void
  atBottomRef: MutableRefObject<boolean>
  chatModeRef: MutableRefObject<ChatMode>
  clearTypingTimers: () => void
  closeChannel: () => void
  currentGroupRotSidRef: MutableRefObject<string | null>
  currentGroupSecretHexRef: MutableRefObject<string | null>
  customBroker: string
  keyEpochRef: MutableRefObject<number>
  keyHistoryRef: MutableRefObject<Map<number, KeyEpochRecord>>
  knownPeerSidsRef: MutableRefObject<Map<string, number>>
  lastPeerSeenMapRef: MutableRefObject<Map<string, number>>
  lastPeerSeenRef: MutableRefObject<number>
  meRef: MutableRefObject<string | null>
  modeMismatchWarnedRef: MutableRefObject<Map<string, number>>
  msgsRef: MutableRefObject<ChatMessage[]>
  myKeysRef: MutableRefObject<KeyBundle | null>
  mySeqRef: MutableRefObject<number>
  notifOnRef: MutableRefObject<boolean>
  peerECDSAPubRef: MutableRefObject<CryptoKey | null>
  peerInfoRef: MutableRefObject<PeerInfo | null>
  peerOnlineRef: MutableRefObject<boolean>
  peerPubMapRef: MutableRefObject<Map<string, CryptoKey>>
  peerSeqMapRef: MutableRefObject<Map<string, number>>
  peerSeqRef: MutableRefObject<number>
  peerSidRef: MutableRefObject<string | null>
  peersMapRef: MutableRefObject<Map<string, PeerInfo>>
  pendingGroupMsgsRef: MutableRefObject<
    Map<string, Array<{ packet: Extract<BroadcastPacket, { type: 'MSG' }>; queuedAt: number }>>
  >
  presenceBurstTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>
  processGroupPresence: (
    data: Extract<BroadcastPacket, { type: 'PRESENCE' }>,
    tr: SecureTransport,
    keys: KeyBundle,
    roomCode: string,
  ) => Promise<void>
  processPeerPresence: (
    data: Extract<BroadcastPacket, { type: 'PRESENCE' }>,
    keys: KeyBundle,
    roomCode: string,
  ) => Promise<void>
  recordKeyEpoch: (
    epoch: number,
    sk: CryptoKey,
    myPub: CryptoKey,
    peerPub?: CryptoKey,
    groupPeerPubs?: Record<string, CryptoKey>,
  ) => void
  removeTypingPeer: (sender: string) => void
  roomRef: MutableRefObject<string | null>
  seenMsgIdsRef: MutableRefObject<Set<string>>
  sendPresence: (tr: SecureTransport, keys: KeyBundle, roomCode: string, mode: ChatMode) => void
  setDecoyMode: Dispatch<SetStateAction<boolean>>
  setHasGroupPassphrase: Dispatch<SetStateAction<boolean>>
  setKeyHistory: Dispatch<SetStateAction<Map<number, KeyEpochRecord>>>
  setMe: Dispatch<SetStateAction<string | null>>
  setMsgs: Dispatch<SetStateAction<ChatMessage[]>>
  setMyECDSAPub: Dispatch<SetStateAction<CryptoKey | null>>
  setMyKeys: Dispatch<SetStateAction<KeyBundle | null>>
  setNewBelow: Dispatch<SetStateAction<number>>
  setPeerECDSAPub: Dispatch<SetStateAction<CryptoKey | null>>
  setPeerInfo: Dispatch<SetStateAction<PeerInfo | null>>
  setPeerOnline: Dispatch<SetStateAction<boolean>>
  setPeerPubKeys: Dispatch<SetStateAction<Record<string, CryptoKey>>>
  setPeerVerified: Dispatch<SetStateAction<boolean>>
  setPeers: Dispatch<SetStateAction<PeerInfo[]>>
  setPhase: Dispatch<SetStateAction<AppPhase>>
  setPingMs: Dispatch<SetStateAction<number | null>>
  setPinnedIdx: Dispatch<SetStateAction<number>>
  setRoom: Dispatch<SetStateAction<string | null>>
  setRotations: Dispatch<SetStateAction<number>>
  setSeqDisplay: Dispatch<SetStateAction<number>>
  setSharedKey: Dispatch<SetStateAction<CryptoKey | null>>
  setTabUnread: Dispatch<SetStateAction<number>>
  setTransferProgress: Dispatch<SetStateAction<TransferProgress | null>>
  setTransportStatus: Dispatch<SetStateAction<TransportStatus | null>>
  setTypingPeers: Dispatch<SetStateAction<string[]>>
  setUnread: Dispatch<SetStateAction<number>>
  sharedKeyRef: MutableRefObject<CryptoKey | null>
  soundOnRef: MutableRefObject<boolean>
  startPing: (tr: SecureTransport, roomCode: string, mode: ChatMode) => void
  startPresenceBeacon: (tr: SecureTransport, roomCode: string, mode: ChatMode) => void
  syncPeersState: () => void
  tabRef: MutableRefObject<TabId>
  transportRef: MutableRefObject<SecureTransport | null>
  typingTimersMapRef: MutableRefObject<Map<string, ReturnType<typeof setTimeout>>>
  unloadRef: MutableRefObject<(() => void) | null>
}

export function useSessionJoin(params: UseSessionJoinParams) {
  const {
    addLog,
    addToast,
    atBottomRef,
    chatModeRef,
    clearTypingTimers,
    closeChannel,
    currentGroupRotSidRef,
    currentGroupSecretHexRef,
    customBroker,
    keyEpochRef,
    keyHistoryRef,
    knownPeerSidsRef,
    lastPeerSeenMapRef,
    lastPeerSeenRef,
    meRef,
    modeMismatchWarnedRef,
    msgsRef,
    myKeysRef,
    mySeqRef,
    notifOnRef,
    peerECDSAPubRef,
    peerInfoRef,
    peerOnlineRef,
    peerPubMapRef,
    peerSeqMapRef,
    peerSeqRef,
    peerSidRef,
    peersMapRef,
    pendingGroupMsgsRef,
    presenceBurstTimerRef,
    processGroupPresence,
    processPeerPresence,
    recordKeyEpoch,
    removeTypingPeer,
    roomRef,
    seenMsgIdsRef,
    sendPresence,
    setDecoyMode,
    setHasGroupPassphrase,
    setKeyHistory,
    setMe,
    setMsgs,
    setMyECDSAPub,
    setMyKeys,
    setNewBelow,
    setPeerECDSAPub,
    setPeerInfo,
    setPeerOnline,
    setPeerPubKeys,
    setPeerVerified,
    setPeers,
    setPhase,
    setPingMs,
    setPinnedIdx,
    setRoom,
    setRotations,
    setSeqDisplay,
    setSharedKey,
    setTabUnread,
    setTransferProgress,
    setTransportStatus,
    setTypingPeers,
    setUnread,
    sharedKeyRef,
    soundOnRef,
    startPing,
    startPresenceBeacon,
    syncPeersState,
    tabRef,
    transportRef,
    typingTimersMapRef,
    unloadRef,
  } = params

  const handleJoin = useCallback(
    async (rawCode: string, groupPassphrase = '') => {
      const roomCode = normalizeRoomCode(rawCode)
      if (!roomCode) return
      if (!window.isSecureContext || !window.crypto?.subtle) {
        addToast('⚠️ Cần mở bằng HTTPS (hoặc localhost) để sử dụng WebCrypto E2E!', 'error')
        addLog('CRYPTO_UNAVAILABLE', 'window.crypto.subtle bị chặn trên kết nối HTTP không bảo mật', 'error')
        return
      }

      // Plausible Deniability check via SHA-256 hash
      const storedDecoyHash = safeStorageGet('sc-decoy-hash', true)
      if (storedDecoyHash) {
        const inputHash = await hashDecoyPhrase(roomCode)
        if (inputHash === storedDecoyHash) {
          closeChannel()
          setDecoyMode(true)
          setMe('me-decoy')
          setRoom(roomCode)
          setPhase('ready')
          setMsgs(createDecoyMessages())
          addLog('SESSION_INIT', `Tham gia phòng ${roomCode}`, 'info')
          return
        }
      }

      const mode = chatModeRef.current
      closeChannel()
      setDecoyMode(false)
      setRoom(roomCode)
      roomRef.current = roomCode
      setHasGroupPassphrase(mode === 'group' && Boolean(groupPassphrase.trim()))
      setPeerOnline(false)
      peerOnlineRef.current = false
      peerSidRef.current = null
      lastPeerSeenRef.current = 0
      peersMapRef.current.clear()
      peerPubMapRef.current.clear()
      peerSeqMapRef.current.clear()
      lastPeerSeenMapRef.current.clear()
      knownPeerSidsRef.current.clear()
      setPeers([])
      setPeerPubKeys({})
      setPinnedIdx(0)
      seenMsgIdsRef.current.clear()

      addLog(
        'SESSION_INIT',
        `Đang tham gia ${mode === 'group' ? 'nhóm' : 'phòng 1-1'} ${roomCode} (WSS Relay + Local)…`,
      )

      const keys = await generateMyKeys()
      setMe(keys.agentId)
      meRef.current = keys.agentId
      setMyKeys(keys)
      myKeysRef.current = keys
      setMyECDSAPub(keys.ecdsa.publicKey)
      mySeqRef.current = 0
      setSeqDisplay(0)
      keyEpochRef.current = 0
      keyHistoryRef.current = new Map()
      setKeyHistory(new Map())
      currentGroupSecretHexRef.current = null
      currentGroupRotSidRef.current = null
      modeMismatchWarnedRef.current.clear()
      pendingGroupMsgsRef.current.clear()

      addLog('AGENT_ID', `ID ẩn danh: ${keys.agentId}`, 'success')
      addLog('KEY_GEN_ECDH', `P-256 FP: ${keys.fp}`, 'success')
      addLog('KEY_GEN_ECDSA', 'Cặp khóa ký số ECDSA P-256 sẵn sàng ✓', 'success')

      if (mode === 'group') {
        const groupSk = await deriveGroupKey(roomCode, groupPassphrase)
        setSharedKey(groupSk)
        sharedKeyRef.current = groupSk
        recordKeyEpoch(0, groupSk, keys.ecdsa.publicKey, undefined, {})
        setPhase('ready')
        addLog(
          'GROUP_KEY_READY',
          `PBKDF2-SHA-256 (100k vòng${groupPassphrase.trim() ? ' + mật khẩu nhóm' : ''}) → AES-256-GCM ✓`,
          'success',
        )
        setMsgs([
          {
            id: genId(),
            sender: 'system',
            plainText: `👥 Đã vào phòng nhóm E2E ${roomCode} · Chia sẻ link mời để thêm thành viên`,
            system: true,
            time: new Date(),
            reactions: {},
            read: true,
            delivered: true,
            destroyed: false,
            edited: false,
          },
        ])
      } else {
        setPhase('waiting')
      }

      const handleIncomingMsg = async (
        data: Extract<BroadcastPacket, { type: 'MSG' }>,
        activeTr: SecureTransport,
        curMe: string,
        curKeys: KeyBundle,
        activeRoom: string,
        activeMode: ChatMode,
        allowQueueMissingKey = true,
      ) => {
        if (data.sender === curMe) return
        if (activeMode === 'group' && data.keyEpoch > keyEpochRef.current) {
          if (allowQueueMissingKey) {
            const list = pendingGroupMsgsRef.current.get(data.sender) || []
            if (!list.some((item) => item.packet.id === data.id)) {
              const trimmed = list.filter((item) => Date.now() - item.queuedAt <= 30_000).slice(-19)
              trimmed.push({ packet: data, queuedAt: Date.now() })
              pendingGroupMsgsRef.current.set(data.sender, trimmed)
            }
            addLog(
              'EPOCH_SYNC_WAIT',
              `Tạm giữ tin Epoch#${data.keyEpoch} từ ${data.sender} trong khi chờ đồng bộ khóa nhóm…`,
              'info',
            )
            sendPresence(activeTr, curKeys, activeRoom, 'group')
          }
          return
        }

        const epochRec = keyHistoryRef.current.get(data.keyEpoch)
        const sk = epochRec?.sharedKey || sharedKeyRef.current
        const senderPub =
          activeMode === 'group'
            ? epochRec?.peerPubKeys?.[data.sender] || peerPubMapRef.current.get(data.sender)
            : epochRec?.peerECDSAPub || peerECDSAPubRef.current
        if (!sk) return

        if (seenMsgIdsRef.current.has(data.id)) {
          addLog('ANTI_REPLAY', `Chặn tin nhắn trùng lặp ID ${data.id.slice(-8)}!`, 'error')
          addToast('🚫 Phát hiện Replay Attack! Tin nhắn trùng lặp bị chặn.', 'error')
          return
        }
        const seqKey = `${data.sender}:${data.keyEpoch}`
        const lastSeq = peerSeqMapRef.current.get(seqKey) ?? -1
        if (data.seq <= lastSeq) {
          addLog('ANTI_REPLAY', `${data.sender} (Epoch#${data.keyEpoch}): Seq#${data.seq} ≤ Seq#${lastSeq} — bị chặn!`, 'error')
          addToast('🚫 Phát hiện Replay Attack (Seq không hợp lệ)!', 'error')
          return
        }
        const msgTimeMs = new Date(data.time).getTime()
        const msgAge = Date.now() - msgTimeMs
        const maxAllowedAgeMs = data.ct.length > 200_000 ? 300_000 : 120_000
        if (Number.isNaN(msgAge) || msgAge > maxAllowedAgeMs || msgAge < -60_000) {
          addLog(
            'ANTI_REPLAY',
            `Timestamp ngoài cửa sổ cho phép (${Number.isNaN(msgAge) ? 'NaN' : `${Math.floor(msgAge / 1000)}s`})!`,
            'error',
          )
          addToast('🚫 Tin nhắn ngoài cửa sổ thời gian — nghi ngờ Replay Attack!', 'error')
          return
        }

        const expectedAad = buildAAD(activeRoom, data.sender, data.id, data.seq)
        if (data.aad !== expectedAad) {
          addLog('AAD_MISMATCH', 'Metadata AAD không khớp gói tin!', 'error')
          addToast('🚨 Phát hiện giả mạo metadata (AAD)!', 'error')
          return
        }

        try {
          if (!senderPub) {
            if (activeMode === 'group' && allowQueueMissingKey) {
              const list = pendingGroupMsgsRef.current.get(data.sender) || []
              if (!list.some((item) => item.packet.id === data.id)) {
                const trimmed = list.filter((item) => Date.now() - item.queuedAt <= 25_000).slice(-19)
                trimmed.push({ packet: data, queuedAt: Date.now() })
                pendingGroupMsgsRef.current.set(data.sender, trimmed)
              }
              addLog(
                'SIG_QUEUED',
                `Tạm giữ tin Seq#${data.seq} từ ${data.sender} trong khi chờ khóa ECDSA (PRESENCE)…`,
                'info',
              )
              sendPresence(activeTr, curKeys, activeRoom, 'group')
            } else {
              addLog('SIG_MISSING_KEY', `Chưa nhận khóa ECDSA của ${data.sender}, đang gửi lại tín hiệu trao đổi khóa…`, 'warning')
            }
            return
          }
          const sigOk = await verifyECDSA(buildSignatureInput(data.iv, data.ct, data.aad), data.sig, senderPub)
          if (!sigOk) {
            addLog('SIG_INVALID', `Từ chối gói tin Seq#${data.seq} từ ${data.sender} do chữ ký ECDSA không hợp lệ!`, 'error')
            addToast('🚨 Chặn tin nhắn có chữ ký ECDSA không hợp lệ!', 'error')
            if (soundOnRef.current) playError()
            return
          }
          const plainText = await decryptAES(data.iv, data.ct, sk, data.aad)
          if (seenMsgIdsRef.current.size >= MAX_SEEN_IDS) {
            const first = seenMsgIdsRef.current.values().next().value
            if (first) seenMsgIdsRef.current.delete(first)
          }
          seenMsgIdsRef.current.add(data.id)
          peerSeqMapRef.current.set(seqKey, data.seq)
          if (activeMode === 'group') {
            lastPeerSeenMapRef.current.set(data.sender, Date.now())
          } else {
            if (data.keyEpoch >= keyEpochRef.current) {
              peerSeqRef.current = data.seq
            }
            lastPeerSeenRef.current = Date.now()
          }
          const destructAt = data.destructSecs > 0 ? Date.now() + data.destructSecs * 1000 : null
          const senderDisplay =
            activeMode === 'group'
              ? peersMapRef.current.get(data.sender)?.displayName
              : peerInfoRef.current?.displayName
          const msg: ChatMessage = {
            id: data.id,
            sender: data.sender,
            senderName: senderDisplay,
            plainText,
            iv: data.iv,
            ct: data.ct,
            sig: data.sig,
            aad: data.aad,
            sigOk,
            time: new Date(data.time),
            reactions: {},
            read: false,
            delivered: true,
            destroyed: false,
            edited: false,
            seq: data.seq,
            keyEpoch: data.keyEpoch,
            replyTo: data.replyTo,
            destructAt,
            destructSecs: data.destructSecs,
          }
          removeTypingPeer(data.sender)
          setMsgs((p) => [...p, msg])
          if (!atBottomRef.current) {
            setNewBelow((n) => n + 1)
          }
          activeTr.send({ type: 'ACK', msgId: data.id, sender: curMe, room: activeRoom })
          if (tabRef.current !== 'chat') setTabUnread((n) => n + 1)
          if (document.hidden) {
            setUnread((n) => n + 1)
            if (notifOnRef.current && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification('SecureChat', {
                  body: 'Có tin nhắn mã hóa mới',
                  tag: 'securechat-msg',
                })
              } catch {
                // Ignore Notification API restrictions
              }
            }
          }
          if (soundOnRef.current) playMsg()
          addLog(
            'DECRYPT_DONE',
            `${data.sender} → ✓ sig valid · Epoch#${data.keyEpoch} · Seq#${data.seq}`,
            'success',
          )
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err)
          addLog('DECRYPT_FAIL', `Lỗi giải mã / xác thực: ${errMsg}`, 'error')
          addToast('🚨 Lỗi giải mã AES-GCM! Gói tin có thể bị sửa đổi.', 'error')
          if (soundOnRef.current) playError()
        }
      }

      let packetChain = Promise.resolve()

      const tr = new SecureTransport(
        roomCode,
        {
          onTransferProgress: (prog) => {
            setTransferProgress(prog)
          },
          onStatus: (st) => {
            setTransportStatus(st)
            if (st.state === 'connected') {
              addLog('RELAY_CONNECTED', `Đã kết nối ${st.brokerName} (WSS Zero-Knowledge)`, 'success')
            } else if (st.state === 'reconnecting') {
              addLog('RELAY_RETRY', st.detail, 'warning')
            }
          },
          onRelayReady: () => {
            const curKeys = myKeysRef.current
            if (curKeys) {
              sendPresence(tr, curKeys, roomCode, mode)
              if (presenceBurstTimerRef.current) clearTimeout(presenceBurstTimerRef.current)
              presenceBurstTimerRef.current = setTimeout(() => {
                presenceBurstTimerRef.current = null
                const latestKeys = myKeysRef.current
                if (latestKeys && transportRef.current === tr) {
                  sendPresence(tr, latestKeys, roomCode, mode)
                }
              }, 900)
            }
          },
          onPacket: (data) => {
            packetChain = packetChain
              .then(async () => {
                if (!data || data.room !== roomCode) return
                const curMe = meRef.current
                const curKeys = myKeysRef.current
                if (!curMe || !curKeys) return

                if (data.type === 'PRESENCE') {
                  if (data.agentId === curMe) return
                  if (data.chatMode && data.chatMode !== mode) {
                    const nowTs = Date.now()
                    const lastWarn = modeMismatchWarnedRef.current.get(data.agentId) || 0
                    if (nowTs - lastWarn > 15_000) {
                      modeMismatchWarnedRef.current.set(data.agentId, nowTs)
                      const peerModeLabel = data.chatMode === 'group' ? 'Nhóm' : '1-1'
                      const myModeLabel = mode === 'group' ? 'Nhóm' : '1-1'
                      addLog(
                        'MODE_MISMATCH',
                        `${data.agentId} đang ở chế độ ${peerModeLabel}, còn bạn đang ở chế độ ${myModeLabel} — bỏ qua bắt tay`,
                        'warning',
                      )
                      addToast(
                        `⚠️ ${data.displayName?.trim() || data.agentId} đang ở chế độ ${peerModeLabel} (bạn đang ở ${myModeLabel}). Hãy dùng đúng link mời!`,
                        'warning',
                      )
                    }
                    return
                  }
                  if (mode === 'group') {
                    try {
                      await processGroupPresence(data, tr, curKeys, roomCode)
                      const queued = pendingGroupMsgsRef.current.get(data.agentId)
                      if (queued && queued.length > 0) {
                        pendingGroupMsgsRef.current.delete(data.agentId)
                        const fresh = queued
                          .filter((entry) => Date.now() - entry.queuedAt <= 25_000)
                          .sort((a, b) => a.packet.seq - b.packet.seq)
                        for (const entry of fresh) {
                          await handleIncomingMsg(entry.packet, tr, curMe, curKeys, roomCode, 'group', false)
                        }
                      }
                    } catch (err) {
                      const errMsg = err instanceof Error ? err.message : String(err)
                      addLog('HANDSHAKE_FAIL', `Khóa công khai thành viên không hợp lệ: ${errMsg}`, 'error')
                    }
                    return
                  }

                  if (peerOnlineRef.current && peerSidRef.current && peerSidRef.current !== data.sid) {
                    addLog(
                      'PEER_CONFLICT',
                      `Chặn thiết bị thứ 3 (${data.agentId}) vào cùng phòng 1-1 khi phiên đang hoạt động`,
                      'warning',
                    )
                    addToast(`🛡️ Đã chặn thiết bị thứ 3 (${data.agentId}) vào cùng phòng 1-1!`, 'warning')
                    return
                  }
                  lastPeerSeenRef.current = Date.now()
                  sendPresence(tr, curKeys, roomCode, 'direct')
                  try {
                    await processPeerPresence(data, curKeys, roomCode)
                  } catch (err) {
                    const errMsg = err instanceof Error ? err.message : String(err)
                    addLog('HANDSHAKE_FAIL', `Khóa công khai ECDH/ECDSA không hợp lệ: ${errMsg}`, 'error')
                  }
                  return
                }

                if (data.type === 'MSG') {
                  await handleIncomingMsg(data, tr, curMe, curKeys, roomCode, mode, true)
                  return
                }

                if (data.type === 'EDIT') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()

                  const targetMsg = msgsRef.current.find((m) => m.id === data.msgId)
                  if (!targetMsg || targetMsg.sender !== data.sender || targetMsg.destroyed) return

                  const expectedAad = buildAAD(roomCode, data.sender, data.msgId, targetMsg.seq ?? 0)
                  if (data.aad !== expectedAad) {
                    addLog('EDIT_AAD_MISMATCH', `Từ chối sửa tin ${data.msgId.slice(-6)} do AAD không khớp!`, 'error')
                    addToast('🚨 Chặn bản sửa tin nhắn bị giả mạo AAD!', 'error')
                    return
                  }

                  const epochRec = keyHistoryRef.current.get(data.keyEpoch)
                  const sk = epochRec?.sharedKey || sharedKeyRef.current
                  const senderPub =
                    mode === 'group'
                      ? epochRec?.peerPubKeys?.[data.sender] || peerPubMapRef.current.get(data.sender)
                      : epochRec?.peerECDSAPub || peerECDSAPubRef.current
                  if (!sk || !senderPub) return

                  try {
                    const sigOk = await verifyECDSA(buildSignatureInput(data.iv, data.ct, data.aad), data.sig, senderPub)
                    if (!sigOk) {
                      addLog('EDIT_SIG_INVALID', `Từ chối sửa tin ${data.msgId.slice(-6)} do chữ ký ECDSA sai!`, 'error')
                      addToast('🚨 Chặn bản sửa tin nhắn có chữ ký không hợp lệ!', 'error')
                      if (soundOnRef.current) playError()
                      return
                    }
                    const updatedText = await decryptAES(data.iv, data.ct, sk, data.aad)
                    setMsgs((p) =>
                      p.map((m) =>
                        m.id === data.msgId && m.sender === data.sender && !m.destroyed
                          ? {
                              ...m,
                              plainText: updatedText,
                              edited: true,
                              iv: data.iv,
                              ct: data.ct,
                              sig: data.sig,
                              aad: data.aad,
                              keyEpoch: data.keyEpoch,
                              sigOk,
                            }
                          : m,
                      ),
                    )
                    addLog('MSG_EDIT_RX', `${data.sender} đã chỉnh sửa tin ${data.msgId.slice(-6)} ✓`, 'info')
                  } catch (err) {
                    const errMsg = err instanceof Error ? err.message : String(err)
                    addLog('EDIT_DECRYPT_FAIL', `Lỗi giải mã bản chỉnh sửa: ${errMsg}`, 'error')
                    if (soundOnRef.current) playError()
                  }
                  return
                }

                if (data.type === 'ACK') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  setMsgs((p) => p.map((m) => (m.id === data.msgId ? { ...m, delivered: true } : m)))
                  return
                }

                if (data.type === 'READ') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  setMsgs((p) => p.map((m) => (m.id === data.msgId ? { ...m, delivered: true, read: true } : m)))
                  return
                }

                if (data.type === 'TYPING') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()

                  if (data.isTyping) {
                    const prevTimer = typingTimersMapRef.current.get(data.sender)
                    if (prevTimer) clearTimeout(prevTimer)
                    setTypingPeers((prev) => (prev.includes(data.sender) ? prev : [...prev, data.sender]))
                    const t = setTimeout(() => {
                      typingTimersMapRef.current.delete(data.sender)
                      setTypingPeers((prev) => prev.filter((id) => id !== data.sender))
                    }, 4000)
                    typingTimersMapRef.current.set(data.sender, t)
                  } else {
                    removeTypingPeer(data.sender)
                  }
                  return
                }

                if (data.type === 'REACT') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  setMsgs((p) =>
                    p.map((m) =>
                      m.id === data.msgId
                        ? { ...m, reactions: toggleReactionMap(m.reactions, data.emoji, data.sender) }
                        : m,
                    ),
                  )
                  return
                }

                if (data.type === 'PIN') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  setMsgs((p) => p.map((m) => (m.id === data.msgId ? { ...m, pinned: data.pinned } : m)))
                  return
                }

                if (data.type === 'DELETE') {
                  if (data.sender !== curMe) {
                    if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                    else lastPeerSeenRef.current = Date.now()
                  }
                  setMsgs((p) =>
                    p.map((m) => (m.id === data.msgId && m.sender === data.sender ? scrubMessage(m) : m)),
                  )
                  return
                }

                if (data.type === 'DISCONNECT') {
                  if (data.agentId === curMe) return
                  if (mode === 'group') {
                    const leavingPeer = peersMapRef.current.get(data.agentId)
                    if (!leavingPeer) return
                    const leftLabel = leavingPeer.displayName ? `${leavingPeer.displayName} (${data.agentId})` : data.agentId
                    peersMapRef.current.delete(data.agentId)
                    lastPeerSeenMapRef.current.delete(data.agentId)
                    for (const k of Array.from(knownPeerSidsRef.current.keys())) {
                      if (k.startsWith(`${data.agentId}:`)) knownPeerSidsRef.current.delete(k)
                    }
                    removeTypingPeer(data.agentId)
                    syncPeersState()
                    setMsgs((p) => [
                      ...p,
                      {
                        id: genId(),
                        sender: 'system',
                        plainText: `👋 ${leftLabel} đã rời nhóm (${peersMapRef.current.size + 1} thành viên)`,
                        system: true,
                        time: new Date(),
                        reactions: {},
                        read: true,
                        delivered: true,
                        destroyed: false,
                        edited: false,
                      },
                    ])
                    addLog('MEMBER_LEFT', `${leftLabel} đã rời nhóm`, 'warning')
                    addToast(`👋 ${leavingPeer.displayName || data.agentId} đã rời nhóm`, 'info')
                    return
                  }

                  if (peerInfoRef.current && data.agentId !== peerInfoRef.current.agentId) return
                  const pa = peerInfoRef.current?.displayName || data.agentId || 'Đối phương'
                  setPeerOnline(false)
                  peerOnlineRef.current = false
                  clearTypingTimers()
                  peerSidRef.current = null
                  setMsgs((p) => [
                    ...p,
                    {
                      id: genId(),
                      sender: 'system',
                      plainText: `⚠️ ${pa} đã ngắt kết nối`,
                      system: true,
                      time: new Date(),
                      reactions: {},
                      read: true,
                      delivered: true,
                      destroyed: false,
                      edited: false,
                    },
                  ])
                  addLog('PEER_DISCONNECTED', `${pa} đã rời phòng`, 'warning')
                  addToast(`⚠️ ${pa} đã ngắt kết nối — đang chờ kết nối lại…`, 'warning')
                  if (soundOnRef.current) playError()
                  startPresenceBeacon(tr, roomCode, 'direct')
                  return
                }

                if (data.type === 'GROUP_KEY_ROTATE' && mode === 'group') {
                  if (data.sender === curMe) return
                  if (data.keyEpoch <= keyEpochRef.current) return
                  const myShare = data.shares[curMe]
                  if (!myShare) return
                  const senderPub = peerPubMapRef.current.get(data.sender)
                  if (!senderPub) {
                    addLog('GROUP_ROTATE_FAIL', `Không có khóa ECDSA của ${data.sender} để xác minh xoay khóa nhóm`, 'error')
                    return
                  }
                  try {
                    const sigInput = buildGroupKeyRotateInput(
                      roomCode,
                      data.sender,
                      data.keyEpoch,
                      data.sid,
                      Object.keys(data.shares),
                    )
                    const ok = await verifyECDSA(sigInput, data.sig, senderPub)
                    if (!ok) {
                      addLog('GROUP_ROTATE_FAIL', `Từ chối xoay khóa nhóm từ ${data.sender} do chữ ký ECDSA sai!`, 'error')
                      addToast('🚨 Chặn gói xoay khóa nhóm giả mạo!', 'error')
                      if (soundOnRef.current) playError()
                      return
                    }
                    const pairwiseKey = await deriveSharedKey(curKeys.ecdh.privateKey, data.senderEcdhPubHex, roomCode)
                    const shareAad = `GROUP_SHARE|${roomCode}|${data.sender}|${curMe}|${data.keyEpoch}|${data.sid}`
                    const secretHex = await decryptAES(myShare.iv, myShare.ct, pairwiseKey, shareAad)
                    const nextEpoch = Math.max(keyEpochRef.current + 1, data.keyEpoch)
                    const newGroupKey = await deriveGroupEpochKey(secretHex, roomCode, nextEpoch)

                    currentGroupSecretHexRef.current = secretHex
                    currentGroupRotSidRef.current = data.sid
                    keyEpochRef.current = nextEpoch
                    const pubSnapshot = Object.fromEntries(peerPubMapRef.current.entries())
                    recordKeyEpoch(nextEpoch, newGroupKey, curKeys.ecdsa.publicKey, undefined, pubSnapshot)
                    setSharedKey(newGroupKey)
                    sharedKeyRef.current = newGroupKey
                    mySeqRef.current = 0
                    setSeqDisplay(0)
                    if (!data.isSync) setRotations((r) => r + 1)
                    lastPeerSeenMapRef.current.set(data.sender, Date.now())

                    const senderLabel = peersMapRef.current.get(data.sender)?.displayName || data.sender
                    if (data.isSync) {
                      addLog('GROUP_KEY_SYNC', `Đã đồng bộ khóa nhóm PFS từ ${senderLabel} → Epoch #${nextEpoch}`, 'success')
                      addToast(`🔑 Đã đồng bộ khóa nhóm PFS (Epoch #${nextEpoch})`, 'success')
                      setMsgs((p) => [
                        ...p,
                        {
                          id: genId(),
                          sender: 'system',
                          plainText: `🔑 Đã đồng bộ khóa nhóm PFS · Epoch #${nextEpoch}`,
                          system: true,
                          time: new Date(),
                          reactions: {},
                          read: true,
                          delivered: true,
                          destroyed: false,
                          edited: false,
                        },
                      ])
                    } else {
                      addLog('GROUP_KEY_ROTATION', `${senderLabel} xoay khóa nhóm → Epoch #${nextEpoch}`, 'success')
                      addToast(`🔄 ${senderLabel} đã xoay khóa nhóm (Epoch #${nextEpoch})`, 'success')
                      setMsgs((p) => [
                        ...p,
                        {
                          id: genId(),
                          sender: 'system',
                          plainText: `🔄 ${senderLabel} đã xoay khóa nhóm PFS · Epoch #${nextEpoch}`,
                          system: true,
                          time: new Date(),
                          reactions: {},
                          read: true,
                          delivered: true,
                          destroyed: false,
                          edited: false,
                        },
                      ])
                    }

                    // Flush any group messages queued while waiting for this epoch key
                    for (const [queuedSender, queuedList] of Array.from(pendingGroupMsgsRef.current.entries())) {
                      const ready = queuedList
                        .filter((entry) => Date.now() - entry.queuedAt <= 30_000 && entry.packet.keyEpoch <= nextEpoch)
                        .sort((a, b) => a.packet.seq - b.packet.seq)
                      const remaining = queuedList.filter(
                        (entry) => Date.now() - entry.queuedAt <= 30_000 && entry.packet.keyEpoch > nextEpoch,
                      )
                      if (remaining.length > 0) pendingGroupMsgsRef.current.set(queuedSender, remaining)
                      else pendingGroupMsgsRef.current.delete(queuedSender)
                      for (const entry of ready) {
                        await handleIncomingMsg(entry.packet, tr, curMe, curKeys, roomCode, 'group', false)
                      }
                    }
                  } catch (err) {
                    const errMsg = err instanceof Error ? err.message : String(err)
                    addLog('GROUP_ROTATE_FAIL', `Không thể giải mã khóa nhóm mới: ${errMsg}`, 'error')
                  }
                  return
                }

                if (data.type === 'KEY_ROTATE' && mode === 'direct') {
                  if (data.sender === curMe) return
                  if (peerInfoRef.current && data.sender !== peerInfoRef.current.agentId) return
                  if (data.sid === peerSidRef.current || data.keyEpoch <= keyEpochRef.current) return
                  try {
                    if (peerECDSAPubRef.current) {
                      if (!data.sig) {
                        addLog('KEY_ROTATE_FAIL', 'Từ chối yêu cầu xoay khóa không có chữ ký ECDSA!', 'error')
                        addToast('🚨 Chặn yêu cầu xoay khóa thiếu chữ ký!', 'error')
                        if (soundOnRef.current) playError()
                        return
                      }
                      const rotInput = buildKeyRotateInput(
                        roomCode,
                        data.sender,
                        data.ecdhPubHex,
                        data.ecdsaPubHex,
                        data.keyEpoch,
                        data.sid,
                      )
                      const rotOk = await verifyECDSA(rotInput, data.sig, peerECDSAPubRef.current)
                      if (!rotOk) {
                        addLog('KEY_ROTATE_FAIL', 'Từ chối yêu cầu xoay khóa do chữ ký ECDSA không hợp lệ!', 'error')
                        addToast('🚨 Chặn yêu cầu xoay khóa giả mạo!', 'error')
                        if (soundOnRef.current) playError()
                        return
                      }
                    }
                    const newPeerPub = await importECDSAPubKey(data.ecdsaPubHex)
                    const newSk = await deriveSharedKey(curKeys.ecdh.privateKey, data.ecdhPubHex, roomCode)
                    const nextEpoch = Math.max(keyEpochRef.current + 1, data.keyEpoch)
                    keyEpochRef.current = nextEpoch
                    recordKeyEpoch(nextEpoch, newSk, curKeys.ecdsa.publicKey, newPeerPub)

                    const updPeer: PeerInfo = {
                      agentId: data.agentId || peerInfoRef.current?.agentId || 'Peer',
                      displayName: peerInfoRef.current?.displayName,
                      ecdhPubHex: data.ecdhPubHex,
                      ecdsaPubHex: data.ecdsaPubHex,
                      fp: data.fp,
                      sid: data.sid,
                    }
                    setPeerInfo(updPeer)
                    peerInfoRef.current = updPeer
                    setSharedKey(newSk)
                    sharedKeyRef.current = newSk
                    setPeerECDSAPub(newPeerPub)
                    peerECDSAPubRef.current = newPeerPub
                    peerSidRef.current = data.sid
                    peerSeqRef.current = -1
                    lastPeerSeenRef.current = Date.now()
                    setRotations((r) => r + 1)
                    setPeerVerified(false)
                    addLog('KEY_ROTATION', `Đối phương xoay khóa → Epoch #${nextEpoch} · Session: ${data.sid}`, 'success')
                    addToast(`🔄 Đối phương xoay khóa PFS (Epoch #${nextEpoch})`, 'success')
                    setMsgs((p) => [
                      ...p,
                      {
                        id: genId(),
                        sender: 'system',
                        plainText: `🔄 Đối phương xoay khóa PFS · Epoch #${nextEpoch} · ${data.sid}`,
                        system: true,
                        time: new Date(),
                        reactions: {},
                        read: true,
                        delivered: true,
                        destroyed: false,
                        edited: false,
                      },
                    ])
                  } catch (err) {
                    const errMsg = err instanceof Error ? err.message : String(err)
                    addLog('KEY_ROTATE_FAIL', `Lỗi xử lý xoay khóa: ${errMsg}`, 'error')
                  }
                  return
                }

                if (data.type === 'PING') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  tr.send({ type: 'PONG', sender: curMe, ts: data.ts, room: roomCode })
                  return
                }

                if (data.type === 'PONG') {
                  if (data.sender === curMe) return
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  setPingMs(Math.max(1, Date.now() - data.ts))
                }
              })
              .catch(() => {
                // Keep packet serialization chain alive even if a single packet throws unexpectedly
              })
          },
        },
        customBroker,
      )

      transportRef.current = tr
      await tr.start()
      sendPresence(tr, keys, roomCode, mode)
      startPing(tr, roomCode, mode)
      startPresenceBeacon(tr, roomCode, mode)

      const onUnload = () => {
        try {
          tr.send({ type: 'DISCONNECT', agentId: keys.agentId, room: roomCode })
        } catch {
          // Ignore
        }
      }
      window.addEventListener('beforeunload', onUnload)
      unloadRef.current = onUnload
    },
    [
      addLog,
      addToast,
      atBottomRef,
      chatModeRef,
      clearTypingTimers,
      closeChannel,
      currentGroupRotSidRef,
      currentGroupSecretHexRef,
      customBroker,
      keyEpochRef,
      keyHistoryRef,
      knownPeerSidsRef,
      lastPeerSeenMapRef,
      lastPeerSeenRef,
      meRef,
      modeMismatchWarnedRef,
      msgsRef,
      myKeysRef,
      mySeqRef,
      notifOnRef,
      peerECDSAPubRef,
      peerInfoRef,
      peerOnlineRef,
      peerPubMapRef,
      peerSeqMapRef,
      peerSeqRef,
      peerSidRef,
      peersMapRef,
      pendingGroupMsgsRef,
      presenceBurstTimerRef,
      processGroupPresence,
      processPeerPresence,
      recordKeyEpoch,
      removeTypingPeer,
      roomRef,
      seenMsgIdsRef,
      sendPresence,
      setDecoyMode,
      setHasGroupPassphrase,
      setKeyHistory,
      setMe,
      setMsgs,
      setMyECDSAPub,
      setMyKeys,
      setNewBelow,
      setPeerECDSAPub,
      setPeerInfo,
      setPeerOnline,
      setPeerPubKeys,
      setPeerVerified,
      setPeers,
      setPhase,
      setPingMs,
      setPinnedIdx,
      setRoom,
      setRotations,
      setSeqDisplay,
      setSharedKey,
      setTabUnread,
      setTransferProgress,
      setTransportStatus,
      setTypingPeers,
      setUnread,
      sharedKeyRef,
      soundOnRef,
      startPing,
      startPresenceBeacon,
      syncPeersState,
      tabRef,
      transportRef,
      typingTimersMapRef,
      unloadRef,
    ],
  )

  return handleJoin
}
