import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ChatComposer } from './components/ChatComposer'
import { ChatHeader } from './components/ChatHeader'
import { ChatMessages } from './components/ChatMessages'
import { CryptoModal, FingerprintModal, ImageLightbox, MembersModal, PanicOverlay } from './components/Modals'
import { SetupScreen, WaitingScreen } from './components/Screens'
import { ToastContainer } from './components/SharedUI'
import { AIView, EncryptView, KeysView, MitmView } from './components/Tabs'
import {
  getInitialChatMode,
  getInitialDarkMode,
  getInitialRoomFromUrl,
  scrubMessage,
} from './appHelpers'
import {
  buildGroupKeyRotateInput,
  buildKeyRotateInput,
  deriveGroupEpochKey,
  deriveSharedKey,
  encryptAES,
  generateMyKeys,
  genId,
  importECDSAPubKey,
  rng,
  signECDSA,
  toHex,
} from './crypto'
import { useMessageActions } from './hooks/useMessageActions'
import { useSessionJoin } from './hooks/useSessionJoin'
import { SecureTransport } from './transport'
import type {
  AppPhase,
  BroadcastPacket,
  ChatMessage,
  ChatMode,
  KeyBundle,
  KeyEpochRecord,
  LiveEncInfo,
  LogEntry,
  LogType,
  PeerInfo,
  PendingFile,
  SearchFilter,
  TabId,
  ToastItem,
  ToastType,
  TransferProgress,
  TransportStatus,
  WrappedGroupShare,
} from './types'
import {
  copyText,
  DARK_THEME,
  LIGHT_THEME,
  LOGCOL,
  playConnect,
  playPanic,
  safeStorageGet,
  safeStorageSet,
} from './utils'

export default function App() {
  const [phase, setPhase] = useState<AppPhase>('setup')
  const [me, setMe] = useState<string | null>(null)
  const [room, setRoom] = useState<string | null>(null)
  const [peerOnline, setPeerOnline] = useState(false)
  const [peerVerified, setPeerVerified] = useState(false)

  const [chatMode, setChatMode] = useState<ChatMode>(getInitialChatMode)
  const [hasGroupPassphrase, setHasGroupPassphrase] = useState(false)
  const [customBroker, setCustomBroker] = useState<string>(() => safeStorageGet('sc-custom-broker') || '')
  const [displayName, setDisplayName] = useState<string>(() => (safeStorageGet('sc-display-name') || '').slice(0, 24))
  const [editingMyName, setEditingMyName] = useState(false)
  const [myNameDraft, setMyNameDraft] = useState('')
  const [transportStatus, setTransportStatus] = useState<TransportStatus | null>(null)

  const [myKeys, setMyKeys] = useState<KeyBundle | null>(null)
  const [peerInfo, setPeerInfo] = useState<PeerInfo | null>(null)
  const [peers, setPeers] = useState<PeerInfo[]>([])
  const [peerPubKeys, setPeerPubKeys] = useState<Record<string, CryptoKey>>({})
  const [sharedKey, setSharedKey] = useState<CryptoKey | null>(null)
  const [myECDSAPub, setMyECDSAPub] = useState<CryptoKey | null>(null)
  const [peerECDSAPub, setPeerECDSAPub] = useState<CryptoKey | null>(null)
  const [keyHistory, setKeyHistory] = useState<Map<number, KeyEpochRecord>>(() => new Map())

  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [tab, setTab] = useState<TabId>('chat')
  const [log, setLog] = useState<LogEntry[]>([])
  const [showRaw, setShowRaw] = useState(false)
  const [destSecs, setDestSecs] = useState(0)
  const [liveEnc, setLiveEnc] = useState<LiveEncInfo | null>(null)
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('all')
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [composerEmojiQuery, setComposerEmojiQuery] = useState('')
  const [cryptoMsg, setCryptoMsg] = useState<ChatMessage | null>(null)
  const [lightboxImg, setLightboxImg] = useState<{
    src: string
    name?: string
    caption?: string
    meta?: string
    mediaType?: 'image' | 'video'
    poster?: string
    mime?: string
  } | null>(null)
  const [typingPeers, setTypingPeers] = useState<string[]>([])
  const [rotations, setRotations] = useState(0)
  const [autoRotateMins, setAutoRotateMins] = useState(0)
  const [atBottom, setAtBottom] = useState(true)
  const [dragActive, setDragActive] = useState(false)

  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null)
  const [editText, setEditText] = useState('')

  const [darkMode, setDarkMode] = useState<boolean>(getInitialDarkMode)
  const [soundOn, setSoundOn] = useState<boolean>(() => safeStorageGet('sc-sound') !== '0')
  const [notifOn, setNotifOn] = useState<boolean>(
    () =>
      safeStorageGet('sc-notif') === '1' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted',
  )
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [showFPModal, setShowFPModal] = useState(false)
  const [showMembersModal, setShowMembersModal] = useState(false)
  const [pingMs, setPingMs] = useState<number | null>(null)
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([])
  const [hdImageMode, setHdImageMode] = useState<boolean>(() => safeStorageGet('sc-img-hd') === '1')
  const [isSendingMedia, setIsSendingMedia] = useState(false)
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null)
  const [voiceMode, setVoiceMode] = useState(false)
  const [unread, setUnread] = useState(0)
  const [tabUnread, setTabUnread] = useState(0)
  const [showPanic, setShowPanic] = useState(false)
  const [decoyMode, setDecoyMode] = useState(false)
  const [seqDisplay, setSeqDisplay] = useState(0)
  const [pinnedIdx, setPinnedIdx] = useState(0)
  const [newBelow, setNewBelow] = useState(0)
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null)
  const [privacyShield, setPrivacyShield] = useState(false)

  const initialRoom = useMemo(getInitialRoomFromUrl, [])

  // Strip ?room= and ?mode= from address bar immediately so room code does not linger in browser history
  useEffect(() => {
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has('room') || url.searchParams.has('mode')) {
        url.searchParams.delete('room')
        url.searchParams.delete('mode')
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [])

  const chatRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const hdImageModeRef = useRef(hdImageMode)
  const sendingMediaRef = useRef(false)
  const emojiPopoverRef = useRef<HTMLDivElement | null>(null)
  const tabRef = useRef<TabId>('chat')
  const notifOnRef = useRef(notifOn)
  const transportRef = useRef<SecureTransport | null>(null)
  const myKeysRef = useRef<KeyBundle | null>(null)
  const sharedKeyRef = useRef<CryptoKey | null>(null)
  const peerECDSAPubRef = useRef<CryptoKey | null>(null)
  const keyHistoryRef = useRef<Map<number, KeyEpochRecord>>(new Map())
  const keyEpochRef = useRef(0)
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const typingTimersMapRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const lastPeerSeenRef = useRef<number>(0)
  const presenceBeaconRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const msgsRef = useRef<ChatMessage[]>(msgs)
  const meRef = useRef<string | null>(null)
  const roomRef = useRef<string | null>(null)
  const chatModeRef = useRef<ChatMode>(chatMode)
  const peerSidRef = useRef<string | null>(null)
  const peerOnlineRef = useRef(false)
  const unloadRef = useRef<(() => void) | null>(null)
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const peerInfoRef = useRef<PeerInfo | null>(null)
  const soundOnRef = useRef(soundOn)

  const displayNameRef = useRef<string>(displayName)
  const presenceBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const modeMismatchWarnedRef = useRef<Map<string, number>>(new Map())
  const pendingGroupMsgsRef = useRef<
    Map<string, Array<{ packet: Extract<BroadcastPacket, { type: 'MSG' }>; queuedAt: number }>>
  >(new Map())
  const pendingFilesCountRef = useRef(0)

  // Group mode refs
  const peersMapRef = useRef<Map<string, PeerInfo>>(new Map())
  const peerPubMapRef = useRef<Map<string, CryptoKey>>(new Map())
  const peerSeqMapRef = useRef<Map<string, number>>(new Map())
  const lastPeerSeenMapRef = useRef<Map<string, number>>(new Map())
  const knownPeerSidsRef = useRef<Map<string, number>>(new Map())
  const currentGroupSecretHexRef = useRef<string | null>(null)
  const currentGroupRotSidRef = useRef<string | null>(null)

  const seenMsgIdsRef = useRef<Set<string>>(new Set())
  const mySeqRef = useRef(0)
  const peerSeqRef = useRef(-1)
  const panicCountRef = useRef(0)
  const panicTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const decoyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rotatingRef = useRef(false)
  const dragCounterRef = useRef(0)
  const atBottomRef = useRef(true)

  useEffect(() => { myKeysRef.current = myKeys }, [myKeys])
  useEffect(() => { sharedKeyRef.current = sharedKey }, [sharedKey])
  useEffect(() => { peerECDSAPubRef.current = peerECDSAPub }, [peerECDSAPub])
  useEffect(() => { meRef.current = me }, [me])
  useEffect(() => { roomRef.current = room }, [room])
  useEffect(() => { chatModeRef.current = chatMode }, [chatMode])
  useEffect(() => { peerInfoRef.current = peerInfo }, [peerInfo])
  useEffect(() => { peerOnlineRef.current = peerOnline }, [peerOnline])
  useEffect(() => { soundOnRef.current = soundOn }, [soundOn])
  useEffect(() => { atBottomRef.current = atBottom }, [atBottom])
  useEffect(() => { msgsRef.current = msgs }, [msgs])

  const handleChangeChatMode = useCallback((mode: ChatMode) => {
    setChatMode(mode)
    chatModeRef.current = mode
    safeStorageSet('sc-chat-mode', mode)
  }, [])

  const handleChangeCustomBroker = useCallback((url: string) => {
    setCustomBroker(url)
    safeStorageSet('sc-custom-broker', url)
  }, [])

  const handleChangeDisplayName = useCallback((name: string) => {
    const clamped = name.slice(0, 24)
    setDisplayName(clamped)
    displayNameRef.current = clamped
    safeStorageSet('sc-display-name', clamped.trim())
  }, [])

  const clearTypingTimers = useCallback(() => {
    for (const t of typingTimersMapRef.current.values()) {
      clearTimeout(t)
    }
    typingTimersMapRef.current.clear()
    setTypingPeers([])
  }, [])

  const removeTypingPeer = useCallback((sender: string) => {
    const existing = typingTimersMapRef.current.get(sender)
    if (existing) {
      clearTimeout(existing)
      typingTimersMapRef.current.delete(sender)
    }
    setTypingPeers((prev) => (prev.includes(sender) ? prev.filter((id) => id !== sender) : prev))
  }, [])

  const stopPing = useCallback(() => {
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current)
      pingTimerRef.current = null
    }
  }, [])

  const stopPresenceBeacon = useCallback(() => {
    if (presenceBeaconRef.current) {
      clearInterval(presenceBeaconRef.current)
      presenceBeaconRef.current = null
    }
  }, [])

  const startPresenceBeacon = useCallback(
    (tr: SecureTransport, roomCode: string, mode: ChatMode) => {
      stopPresenceBeacon()
      const intervalMs = mode === 'group' ? 8000 : 3000
      presenceBeaconRef.current = setInterval(() => {
        if (mode === 'direct' && peerOnlineRef.current) {
          stopPresenceBeacon()
          return
        }
        const curKeys = myKeysRef.current
        if (curKeys && transportRef.current === tr) {
          tr.send({
            type: 'PRESENCE',
            agentId: curKeys.agentId,
            displayName: displayNameRef.current.trim() || undefined,
            ecdhPubHex: curKeys.ecdhPubHex,
            ecdsaPubHex: curKeys.ecdsaPubHex,
            fp: curKeys.fp,
            sid: curKeys.sid,
            room: roomCode,
            chatMode: mode,
          })
        }
      }, intervalMs)
    },
    [stopPresenceBeacon],
  )

  const closeChannel = useCallback(() => {
    stopPresenceBeacon()
    if (presenceBurstTimerRef.current) {
      clearTimeout(presenceBurstTimerRef.current)
      presenceBurstTimerRef.current = null
    }
    if (transportRef.current) {
      try {
        if (meRef.current && roomRef.current) {
          transportRef.current.send({ type: 'DISCONNECT', agentId: meRef.current, room: roomRef.current })
        }
      } catch {
        // Ignore
      }
      transportRef.current.close()
      transportRef.current = null
    }
    if (unloadRef.current) {
      window.removeEventListener('beforeunload', unloadRef.current)
      unloadRef.current = null
    }
    stopPing()
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current)
      typingTimerRef.current = null
    }
    clearTypingTimers()
    if (decoyTimerRef.current) {
      clearTimeout(decoyTimerRef.current)
      decoyTimerRef.current = null
    }
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = null
    }
  }, [stopPing, stopPresenceBeacon, clearTypingTimers])

  useEffect(() => {
    return () => {
      closeChannel()
      if (panicTimerRef.current) clearTimeout(panicTimerRef.current)
    }
  }, [closeChannel])

  const executePanic = useCallback(() => {
    try {
      closeChannel()
      try {
        localStorage.clear()
      } catch {
        // Ignore
      }
      try {
        sessionStorage.clear()
      } catch {
        // Ignore
      }
    } finally {
      window.location.replace('https://www.google.com')
    }
  }, [closeChannel])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault()
        setPrivacyShield((v) => !v)
        return
      }
      if (e.key === 'Escape') {
        if (showPanic) {
          setShowPanic(false)
          panicCountRef.current = 0
          return
        }
        if (lightboxImg) {
          setLightboxImg(null)
          panicCountRef.current = 0
          return
        }
        if (cryptoMsg) {
          setCryptoMsg(null)
          panicCountRef.current = 0
          return
        }
        if (showFPModal) {
          setShowFPModal(false)
          panicCountRef.current = 0
          return
        }
        if (showMembersModal) {
          setShowMembersModal(false)
          panicCountRef.current = 0
          return
        }
        if (editingMyName) {
          setEditingMyName(false)
          panicCountRef.current = 0
          return
        }
        if (showEmojiPicker) {
          setShowEmojiPicker(false)
          panicCountRef.current = 0
          return
        }
        if (voiceMode) {
          setVoiceMode(false)
          panicCountRef.current = 0
          return
        }
        if (showSearch) {
          setShowSearch(false)
          setSearch('')
          setSearchFilter('all')
          panicCountRef.current = 0
          return
        }
        if (editingMsg) {
          setEditingMsg(null)
          setEditText('')
          panicCountRef.current = 0
          return
        }
        panicCountRef.current++
        if (panicTimerRef.current) clearTimeout(panicTimerRef.current)
        if (panicCountRef.current >= 3) {
          panicCountRef.current = 0
          if (soundOnRef.current) playPanic()
          setShowPanic(true)
          return
        }
        panicTimerRef.current = setTimeout(() => {
          panicCountRef.current = 0
        }, 1500)
        setShowSearch(false)
        setSearch('')
        setSearchFilter('all')
        setReplyTo(null)
        setEditingMsg(null)
        setEditText('')
        setVoiceMode(false)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [cryptoMsg, editingMsg, editingMyName, lightboxImg, showEmojiPicker, showFPModal, showMembersModal, showPanic, showSearch, voiceMode])

  useEffect(() => {
    tabRef.current = tab
    if (tab === 'chat') setTabUnread(0)
  }, [tab])

  useEffect(() => {
    notifOnRef.current = notifOn
  }, [notifOn])

  useEffect(() => {
    hdImageModeRef.current = hdImageMode
  }, [hdImageMode])
  useEffect(() => {
    pendingFilesCountRef.current = pendingFiles.length
  }, [pendingFiles.length])

  useEffect(() => {
    if (!showEmojiPicker) return
    const onDown = (e: MouseEvent) => {
      if (emojiPopoverRef.current && !emojiPopoverRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [showEmojiPicker])

  useEffect(() => {
    const onVis = () => {
      if (!document.hidden) setUnread(0)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) SecureChat` : 'SecureChat — E2E Encrypted'
  }, [unread])

  // Global self-destruct sweeper (runs even when Chat tab is not active)
  const hasExpiringMsgs = useMemo(() => msgs.some((m) => !m.destroyed && Boolean(m.destructAt)), [msgs])

  useEffect(() => {
    if (!hasExpiringMsgs) return
    const id = setInterval(() => {
      const now = Date.now()
      setMsgs((prev) => {
        let changed = false
        const next = prev.map((m) => {
          if (!m.destroyed && m.destructAt && m.destructAt <= now) {
            changed = true
            return scrubMessage(m)
          }
          return m
        })
        return changed ? next : prev
      })
    }, 500)
    return () => clearInterval(id)
  }, [hasExpiringMsgs])

  const toggleDark = useCallback(() => {
    setDarkMode((d) => {
      const next = !d
      safeStorageSet('sc-dark', next ? '1' : '0')
      return next
    })
  }, [])

  const toggleSound = useCallback(() => {
    setSoundOn((s) => {
      const next = !s
      safeStorageSet('sc-sound', next ? '1' : '0')
      return next
    })
  }, [])

  const addToast = useCallback((msg: string, type: ToastType = 'info') => {
    const id = genId()
    setToasts((p) => [...p.slice(-4), { id, msg, type }])
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3200)
  }, [])

  const addLog = useCallback((event: string, detail: string, type: LogType = 'info') => {
    setLog((p) =>
      [
        {
          id: genId(),
          t: new Date().toLocaleTimeString('vi-VN', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          event,
          detail,
          type,
        },
        ...p,
      ].slice(0, 500),
    )
  }, [])

  const syncPeersState = useCallback(() => {
    const list = Array.from(peersMapRef.current.values())
    setPeers(list)
    setPeerOnline(list.length > 0)
    peerOnlineRef.current = list.length > 0
  }, [])

  const startPing = useCallback(
    (tr: SecureTransport, roomCode: string, mode: ChatMode) => {
      stopPing()
      pingTimerRef.current = setInterval(() => {
        if (!meRef.current) return
        if (mode === 'group') {
          const now = Date.now()
          const timedOut: string[] = []
          for (const [aid, lastSeen] of lastPeerSeenMapRef.current.entries()) {
            if (now - lastSeen > 25_000) {
              timedOut.push(aid)
            }
          }
          if (timedOut.length > 0) {
            for (const aid of timedOut) {
              const timedOutName = peersMapRef.current.get(aid)?.displayName
              const label = timedOutName ? `${timedOutName} (${aid})` : aid
              peersMapRef.current.delete(aid)
              lastPeerSeenMapRef.current.delete(aid)
              for (const k of Array.from(knownPeerSidsRef.current.keys())) {
                if (k.startsWith(`${aid}:`)) knownPeerSidsRef.current.delete(k)
              }
              removeTypingPeer(aid)
              addLog('MEMBER_TIMEOUT', `${label} mất tín hiệu (>25s)`, 'warning')
            }
            syncPeersState()
          }
          if (peersMapRef.current.size > 0) {
            tr.send({
              type: 'PING',
              sender: meRef.current,
              ts: Date.now(),
              room: roomCode,
            })
          }
          return
        }

        if (!peerOnlineRef.current) return
        if (lastPeerSeenRef.current > 0 && Date.now() - lastPeerSeenRef.current > 22_000) {
          const pa = peerInfoRef.current?.displayName || peerInfoRef.current?.agentId || 'Đối phương'
          setPeerOnline(false)
          peerOnlineRef.current = false
          clearTypingTimers()
          peerSidRef.current = null
          setPingMs(null)
          addLog('PEER_TIMEOUT', `${pa} mất tín hiệu (>22s không phản hồi)`, 'warning')
          addToast(`⚠️ ${pa} mất tín hiệu — đang chờ kết nối lại…`, 'warning')
          setMsgs((p) => [
            ...p,
            {
              id: genId(),
              sender: 'system',
              plainText: `⚠️ ${pa} mất kết nối mạng — đang tự động chờ kết nối lại…`,
              system: true,
              time: new Date(),
              reactions: {},
              read: true,
              delivered: true,
              destroyed: false,
              edited: false,
            },
          ])
          startPresenceBeacon(tr, roomCode, 'direct')
          return
        }
        tr.send({
          type: 'PING',
          sender: meRef.current,
          ts: Date.now(),
          room: roomCode,
        })
      }, 6000)
    },
    [stopPing, addLog, addToast, startPresenceBeacon, clearTypingTimers, removeTypingPeer, syncPeersState],
  )

  const recordKeyEpoch = useCallback(
    (
      epoch: number,
      sk: CryptoKey,
      myPub: CryptoKey,
      peerPub?: CryptoKey,
      groupPeerPubs?: Record<string, CryptoKey>,
    ) => {
      const next = new Map(keyHistoryRef.current)
      next.set(epoch, {
        sharedKey: sk,
        myECDSAPub: myPub,
        peerECDSAPub: peerPub,
        peerPubKeys: groupPeerPubs ? { ...groupPeerPubs } : undefined,
      })
      while (next.size > 20) {
        const oldest = next.keys().next().value
        if (oldest !== undefined) next.delete(oldest)
        else break
      }
      keyHistoryRef.current = next
      setKeyHistory(next)
    },
    [],
  )

  const sendPresence = useCallback((tr: SecureTransport, keys: KeyBundle, roomCode: string, mode: ChatMode) => {
    tr.send({
      type: 'PRESENCE',
      agentId: keys.agentId,
      displayName: displayNameRef.current.trim() || undefined,
      ecdhPubHex: keys.ecdhPubHex,
      ecdsaPubHex: keys.ecdsaPubHex,
      fp: keys.fp,
      sid: keys.sid,
      room: roomCode,
      chatMode: mode,
    })
  }, [])

  const processPeerPresence = useCallback(
    async (
      data: Extract<BroadcastPacket, { type: 'PRESENCE' }>,
      keys: KeyBundle,
      roomCode: string,
    ) => {
      const peerDisplay = data.displayName?.trim() || undefined
      if (peerSidRef.current === data.sid) {
        if (peerInfoRef.current && peerInfoRef.current.displayName !== peerDisplay) {
          const updated: PeerInfo = { ...peerInfoRef.current, displayName: peerDisplay }
          peerInfoRef.current = updated
          setPeerInfo(updated)
          addLog('NAME_UPDATED', `${data.agentId} đổi tên hiển thị thành "${peerDisplay || data.agentId}"`, 'info')
        }
        return
      }
      peerSidRef.current = data.sid
      stopPresenceBeacon()
      const pInfo: PeerInfo = {
        agentId: data.agentId,
        displayName: peerDisplay,
        ecdhPubHex: data.ecdhPubHex,
        ecdsaPubHex: data.ecdsaPubHex,
        fp: data.fp,
        sid: data.sid,
      }
      const sk = await deriveSharedKey(keys.ecdh.privateKey, data.ecdhPubHex, roomCode)
      const ecdsaPub = await importECDSAPubKey(data.ecdsaPubHex)
      keyEpochRef.current = 0
      keyHistoryRef.current = new Map()
      recordKeyEpoch(0, sk, keys.ecdsa.publicKey, ecdsaPub)
      setPeerInfo(pInfo)
      peerInfoRef.current = pInfo
      setSharedKey(sk)
      sharedKeyRef.current = sk
      setPeerECDSAPub(ecdsaPub)
      peerECDSAPubRef.current = ecdsaPub
      setMyECDSAPub(keys.ecdsa.publicKey)
      lastPeerSeenRef.current = Date.now()
      setPeerOnline(true)
      peerOnlineRef.current = true
      setPeerVerified(false)
      setPhase('ready')
      peerSeqRef.current = -1
      peerSeqMapRef.current.clear()
      seenMsgIdsRef.current.clear()
      if (soundOnRef.current) playConnect()
      const peerLabel = peerDisplay ? `${peerDisplay} (${data.agentId})` : data.agentId
      addLog('PEER_CONNECTED', `${peerLabel} · FP: ${data.fp}`, 'success')
      addLog('HKDF_DERIVED', `ECDH P-256 → HKDF-SHA-256 (salt=${roomCode}) ✓`, 'success')
      addLog('CHANNEL_READY', `AES-256-GCM AEAD+AAD active · Session ${keys.sid}`, 'success')
      addToast(`🔐 ${peerDisplay || data.agentId} đã kết nối!`, 'success')
      setMsgs((p) => [
        ...p,
        {
          id: genId(),
          sender: 'system',
          plainText: `🔐 Kênh bảo mật E2E đã thiết lập với ${peerLabel} · Session ${keys.sid}`,
          system: true,
          time: new Date(),
          reactions: {},
          read: true,
          delivered: true,
          destroyed: false,
          edited: false,
        },
      ])
    },
    [addLog, addToast, recordKeyEpoch, stopPresenceBeacon],
  )

  const processGroupPresence = useCallback(
    async (
      data: Extract<BroadcastPacket, { type: 'PRESENCE' }>,
      tr: SecureTransport,
      keys: KeyBundle,
      roomCode: string,
    ) => {
      const now = Date.now()
      const existing = peersMapRef.current.get(data.agentId)
      const isNewMember = !existing
      const sidChanged = existing?.sid !== data.sid

      const peerDisplay = data.displayName?.trim() || undefined
      if (existing && (existing.displayName || '') !== (peerDisplay || '')) {
        addLog('NAME_UPDATED', `${data.agentId} đổi tên thành "${peerDisplay || data.agentId}"`, 'info')
      }
      const pInfo: PeerInfo = {
        agentId: data.agentId,
        displayName: peerDisplay,
        ecdhPubHex: data.ecdhPubHex,
        ecdsaPubHex: data.ecdsaPubHex,
        fp: data.fp,
        sid: data.sid,
      }
      const ecdsaPub = await importECDSAPubKey(data.ecdsaPubHex)
      peersMapRef.current.set(data.agentId, pInfo)
      peerPubMapRef.current.set(data.agentId, ecdsaPub)
      lastPeerSeenMapRef.current.set(data.agentId, now)
      if (isNewMember || sidChanged) {
        peerSeqMapRef.current.set(data.agentId, -1)
      }

      const pubSnapshot = Object.fromEntries(peerPubMapRef.current.entries())
      setPeerPubKeys(pubSnapshot)

      // Keep current epoch's peerPubKeys updated for ECDSA verification
      const curEpoch = keyEpochRef.current
      const curRec = keyHistoryRef.current.get(curEpoch)
      if (curRec) {
        const nextMap = new Map(keyHistoryRef.current)
        nextMap.set(curEpoch, { ...curRec, peerPubKeys: { ...pubSnapshot } })
        keyHistoryRef.current = nextMap
        setKeyHistory(nextMap)
      }

      syncPeersState()

      // Anti-storm reply: only reply if new peer/sid or >10s since last reply to this peer
      const lastReplied = knownPeerSidsRef.current.get(`${data.agentId}:${data.sid}`) || 0
      if (isNewMember || sidChanged || now - lastReplied > 10_000) {
        knownPeerSidsRef.current.set(`${data.agentId}:${data.sid}`, now)
        sendPresence(tr, keys, roomCode, 'group')
      }

      if (isNewMember) {
        const peerLabel = peerDisplay ? `${peerDisplay} (${data.agentId})` : data.agentId
        if (soundOnRef.current) playConnect()
        addLog('MEMBER_JOINED', `${peerLabel} tham gia nhóm · FP: ${data.fp}`, 'success')
        addToast(`👥 ${peerDisplay || data.agentId} đã tham gia nhóm!`, 'success')
        setMsgs((p) => [
          ...p,
          {
            id: genId(),
            sender: 'system',
            plainText: `👥 ${peerLabel} đã tham gia nhóm (${peersMapRef.current.size + 1} thành viên)`,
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

      // Auto-sync current PFS group epoch key to late-joiner or reconnecting member
      const activeSecret = currentGroupSecretHexRef.current
      if (curEpoch > 0 && activeSecret && (isNewMember || sidChanged)) {
        const otherExistingIds = Array.from(peersMapRef.current.keys()).filter((id) => id !== data.agentId)
        const leaderCandidates = [keys.agentId, ...otherExistingIds].sort()
        if (leaderCandidates[0] === keys.agentId) {
          try {
            const syncSid = currentGroupRotSidRef.current || toHex(rng(6)).toUpperCase()
            const pairwiseKey = await deriveSharedKey(keys.ecdh.privateKey, data.ecdhPubHex, roomCode)
            const shareAad = `GROUP_SHARE|${roomCode}|${keys.agentId}|${data.agentId}|${curEpoch}|${syncSid}`
            const { iv, ct } = await encryptAES(activeSecret, pairwiseKey, shareAad)
            const shares: Record<string, WrappedGroupShare> = { [data.agentId]: { iv, ct } }
            const sig = await signECDSA(
              buildGroupKeyRotateInput(roomCode, keys.agentId, curEpoch, syncSid, [data.agentId]),
              keys.ecdsa.privateKey,
            )
            tr.send({
              type: 'GROUP_KEY_ROTATE',
              sender: keys.agentId,
              senderEcdhPubHex: keys.ecdhPubHex,
              keyEpoch: curEpoch,
              sid: syncSid,
              shares,
              sig,
              room: roomCode,
              isSync: true,
            })
            addLog('GROUP_KEY_SYNC', `Đã đồng bộ khóa PFS Epoch #${curEpoch} cho ${data.agentId}`, 'success')
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err)
            addLog('GROUP_SYNC_FAIL', `Lỗi đồng bộ khóa PFS cho ${data.agentId}: ${errMsg}`, 'warning')
          }
        }
      }
    },
    [addLog, addToast, sendPresence, syncPeersState],
  )


  const handleJoin = useSessionJoin({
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
  })

  const handleLeave = useCallback(() => {
    closeChannel()
    peerSidRef.current = null
    lastPeerSeenRef.current = 0
    peersMapRef.current.clear()
    peerPubMapRef.current.clear()
    peerSeqMapRef.current.clear()
    lastPeerSeenMapRef.current.clear()
    knownPeerSidsRef.current.clear()
    seenMsgIdsRef.current.clear()
    mySeqRef.current = 0
    peerSeqRef.current = -1
    keyEpochRef.current = 0
    keyHistoryRef.current = new Map()
    setKeyHistory(new Map())
    currentGroupSecretHexRef.current = null
    currentGroupRotSidRef.current = null
    modeMismatchWarnedRef.current.clear()
    pendingGroupMsgsRef.current.clear()
    setSeqDisplay(0)
    setDecoyMode(false)
    setHasGroupPassphrase(false)
    setTransportStatus(null)
    setPhase('setup')
    setMe(null)
    setRoom(null)
    setMyKeys(null)
    setPeerInfo(null)
    setPeers([])
    setPeerPubKeys({})
    setSharedKey(null)
    setMyECDSAPub(null)
    setPeerECDSAPub(null)
    peerECDSAPubRef.current = null
    setLiveEnc(null)
    setPeerOnline(false)
    peerOnlineRef.current = false
    setPeerVerified(false)
    setShowMembersModal(false)
    setEditingMyName(false)
    setMsgs([])
    setLog([])
    setRotations(0)
    setAutoRotateMins(0)
    setPingMs(null)
    setUnread(0)
    setTabUnread(0)
    setShowEmojiPicker(false)
    setComposerEmojiQuery('')
    setEditingMsg(null)
    setEditText('')
    setReplyTo(null)
    setPendingFiles([])
    setTransferProgress(null)
    setIsSendingMedia(false)
    sendingMediaRef.current = false
    setVoiceMode(false)
    setShowSearch(false)
    setSearch('')
    setSearchFilter('all')
    setPinnedIdx(0)
    setNewBelow(0)
    setHighlightedMsgId(null)
    setPrivacyShield(false)
  }, [closeChannel])

  const rotateKeys = useCallback(async () => {
    const curKeys = myKeysRef.current
    const curRoom = roomRef.current
    const curMe = meRef.current
    if (!curKeys || !curRoom || !curMe || rotatingRef.current) return
    rotatingRef.current = true
    try {
      if (chatModeRef.current === 'group') {
        const onlineMembers = Array.from(peersMapRef.current.values())
        if (onlineMembers.length === 0) {
          addToast('👥 Cần ít nhất 1 thành viên khác trực tuyến để xoay khóa nhóm', 'warning')
          return
        }
        addLog('GROUP_KEY_ROTATION', `Đang xoay khóa nhóm cho ${onlineMembers.length} thành viên…`, 'warning')
        const nextEpoch = keyEpochRef.current + 1
        const rotSid = toHex(rng(6)).toUpperCase()
        const secretHex = toHex(rng(32))
        const newGroupKey = await deriveGroupEpochKey(secretHex, curRoom, nextEpoch)

        const shares: Record<string, WrappedGroupShare> = {}
        for (const member of onlineMembers) {
          const pairwiseKey = await deriveSharedKey(curKeys.ecdh.privateKey, member.ecdhPubHex, curRoom)
          const shareAad = `GROUP_SHARE|${curRoom}|${curMe}|${member.agentId}|${nextEpoch}|${rotSid}`
          const { iv, ct } = await encryptAES(secretHex, pairwiseKey, shareAad)
          shares[member.agentId] = { iv, ct }
        }

        const sig = await signECDSA(
          buildGroupKeyRotateInput(curRoom, curMe, nextEpoch, rotSid, Object.keys(shares)),
          curKeys.ecdsa.privateKey,
        )

        currentGroupSecretHexRef.current = secretHex
        currentGroupRotSidRef.current = rotSid
        keyEpochRef.current = nextEpoch
        const pubSnapshot = Object.fromEntries(peerPubMapRef.current.entries())
        recordKeyEpoch(nextEpoch, newGroupKey, curKeys.ecdsa.publicKey, undefined, pubSnapshot)
        setSharedKey(newGroupKey)
        sharedKeyRef.current = newGroupKey
        mySeqRef.current = 0
        setSeqDisplay(0)
        setRotations((r) => r + 1)

        transportRef.current?.send({
          type: 'GROUP_KEY_ROTATE',
          sender: curMe,
          senderEcdhPubHex: curKeys.ecdhPubHex,
          keyEpoch: nextEpoch,
          sid: rotSid,
          shares,
          sig,
          room: curRoom,
        })

        addLog('GROUP_KEY_ROTATION', `Hoàn tất xoay khóa nhóm → Epoch #${nextEpoch} (${onlineMembers.length} thành viên)`, 'success')
        addToast(`🔄 Đã xoay khóa nhóm PFS (Epoch #${nextEpoch})`, 'success')
        setMsgs((p) => [
          ...p,
          {
            id: genId(),
            sender: 'system',
            plainText: `🔄 Bạn đã xoay khóa nhóm PFS · Epoch #${nextEpoch} (${onlineMembers.length} thành viên)`,
            system: true,
            time: new Date(),
            reactions: {},
            read: true,
            delivered: true,
            destroyed: false,
            edited: false,
          },
        ])
        return
      }

      addLog('KEY_ROTATION', 'Đang tạo cặp khóa ECDH/ECDSA mới (PFS)…', 'warning')
      const newKeys = await generateMyKeys()
      newKeys.agentId = curKeys.agentId
      setMyKeys(newKeys)
      myKeysRef.current = newKeys

      const curPeer = peerInfoRef.current
      const newSk = curPeer ? await deriveSharedKey(newKeys.ecdh.privateKey, curPeer.ecdhPubHex, curRoom) : null
      const nextEpoch = keyEpochRef.current + 1
      keyEpochRef.current = nextEpoch

      if (newSk && peerECDSAPubRef.current) {
        setSharedKey(newSk)
        sharedKeyRef.current = newSk
        recordKeyEpoch(nextEpoch, newSk, newKeys.ecdsa.publicKey, peerECDSAPubRef.current)
      }

      setMyECDSAPub(newKeys.ecdsa.publicKey)
      setRotations((r) => r + 1)
      setPeerVerified(false)
      mySeqRef.current = 0
      setSeqDisplay(0)

      addLog('KEY_ROTATION', `Hoàn tất Epoch #${nextEpoch} · SID: ${newKeys.sid} · FP: ${newKeys.fp}`, 'success')
      addToast(`🔄 Đã xoay khóa PFS (Epoch #${nextEpoch})`, 'success')

      const rotSig = await signECDSA(
        buildKeyRotateInput(curRoom, curMe, newKeys.ecdhPubHex, newKeys.ecdsaPubHex, nextEpoch, newKeys.sid),
        curKeys.ecdsa.privateKey,
      )

      transportRef.current?.send({
        type: 'KEY_ROTATE',
        sender: curMe,
        agentId: curKeys.agentId,
        ecdhPubHex: newKeys.ecdhPubHex,
        ecdsaPubHex: newKeys.ecdsaPubHex,
        fp: newKeys.fp,
        sid: newKeys.sid,
        keyEpoch: nextEpoch,
        sig: rotSig,
        room: curRoom,
      })

      setMsgs((p) => [
        ...p,
        {
          id: genId(),
          sender: 'system',
          plainText: `🔄 Bạn đã xoay khóa PFS · Epoch #${nextEpoch} · ${newKeys.sid}`,
          system: true,
          time: new Date(),
          reactions: {},
          read: true,
          delivered: true,
          destroyed: false,
          edited: false,
        },
      ])
    } finally {
      rotatingRef.current = false
    }
  }, [addLog, addToast, recordKeyEpoch])

  // Auto-rotation interval (deterministic leader election prevents simultaneous key divergence)
  useEffect(() => {
    if (!autoRotateMins || !peerOnline || decoyMode) return
    const id = setInterval(() => {
      const curMe = meRef.current
      if (!curMe) return
      if (chatModeRef.current === 'group') {
        const allIds = [curMe, ...Array.from(peersMapRef.current.keys())].sort()
        if (allIds[0] !== curMe) return
      } else {
        const curPeer = peerInfoRef.current
        if (curPeer && curMe > curPeer.agentId) return
      }
      void rotateKeys()
    }, autoRotateMins * 60 * 1000)
    return () => clearInterval(id)
  }, [autoRotateMins, peerOnline, decoyMode, rotateKeys])

  useEffect(() => {
    if (tab === 'chat' && chatRef.current && atBottom) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight
    }
  }, [msgs, tab, atBottom])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f' && tab === 'chat') {
        e.preventDefault()
        setShowSearch((s) => !s)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [tab])

  const handleScroll = useCallback(() => {
    if (!chatRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = chatRef.current
    const isBottom = scrollHeight - scrollTop - clientHeight < 60
    setAtBottom(isBottom)
    if (isBottom) setNewBelow(0)
  }, [])

  useEffect(() => {
    if (!inputRef.current) return
    inputRef.current.style.height = 'auto'
    inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 110)}px`
  }, [input, editText])


  const {
    removePendingFile,
    clearPendingFiles,
    handleReadMsg,
    handleFilePick,
    sendVoice,
    sendMsg,
    handleInputChange,
    addReact,
    togglePin,
    delMsg,
    destroyMsg,
    simulateReplay,
    clearChat,
    exportChat,
    startEdit,
    canSendSession,
    handleDrop,
    jumpToMessage,
    nameMap,
    visible,
  } = useMessageActions({
    addLog,
    addToast,
    chatMode,
    chatModeRef,
    chatRef,
    decoyMode,
    decoyTimerRef,
    destSecs,
    displayName,
    displayNameRef,
    dragCounterRef,
    editText,
    editingMsg,
    hdImageModeRef,
    highlightTimerRef,
    input,
    inputRef,
    keyEpochRef,
    me,
    meRef,
    msgs,
    myKeys,
    mySeqRef,
    peerInfo,
    peerInfoRef,
    peerOnline,
    peers,
    peersMapRef,
    pendingFiles,
    pendingFilesCountRef,
    phase,
    replyTo,
    room,
    roomRef,
    search,
    searchFilter,
    sendingMediaRef,
    setAtBottom,
    setDragActive,
    setEditText,
    setEditingMsg,
    setHighlightedMsgId,
    setInput,
    setIsSendingMedia,
    setLiveEnc,
    setMsgs,
    setPendingFiles,
    setReplyTo,
    setSeqDisplay,
    setVoiceMode,
    sharedKey,
    soundOnRef,
    transportRef,
    typingTimerRef,
  })

  const copyInviteLink = useCallback(() => {
    if (!room) return
    const url = new URL(window.location.href)
    url.searchParams.set('room', room)
    url.searchParams.set('mode', chatModeRef.current === 'group' ? 'group' : 'direct')
    void copyText(url.toString())
    addToast(
      chatModeRef.current === 'group'
        ? `🔗 Đã sao chép link mời nhóm ${room}`
        : `🔗 Đã sao chép link mời phòng ${room}`,
      'success',
    )
  }, [room, addToast])

  const copyRoomCode = useCallback(() => {
    if (!room) return
    void copyText(room)
    addToast(`📋 Đã sao chép mã phòng ${room}`, 'success')
  }, [room, addToast])

  const toggleNotif = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      addToast('⚠️ Trình duyệt không hỗ trợ thông báo hệ thống', 'error')
      return
    }
    if (notifOn) {
      setNotifOn(false)
      safeStorageSet('sc-notif', '0')
      addToast('🔕 Đã tắt thông báo nền bảo mật', 'info')
      return
    }
    if (Notification.permission === 'denied') {
      addToast('⚠️ Bạn đã chặn quyền thông báo trong cài đặt trình duyệt', 'error')
      return
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm === 'granted') {
      setNotifOn(true)
      safeStorageSet('sc-notif', '1')
      addToast('🔔 Đã bật thông báo nền (không lộ nội dung tin nhắn)', 'success')
    } else {
      addToast('⚠️ Chưa được cấp quyền thông báo', 'info')
    }
  }, [notifOn, addToast])

  const insertEmojiAtCursor = useCallback(
    (emoji: string) => {
      const el = inputRef.current
      const cur = editingMsg ? editText : input
      const start = el ? el.selectionStart ?? cur.length : cur.length
      const end = el ? el.selectionEnd ?? cur.length : cur.length
      const next = (cur.slice(0, start) + emoji + cur.slice(end)).slice(0, 4000)
      if (editingMsg) {
        setEditText(next)
      } else {
        setInput(next)
      }
      setShowEmojiPicker(false)
      setComposerEmojiQuery('')
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus()
          const pos = Math.min(start + emoji.length, next.length)
          inputRef.current.setSelectionRange(pos, pos)
        }
      })
    },
    [editingMsg, editText, input],
  )

  const saveLiveDisplayName = useCallback(() => {
    const cleaned = myNameDraft.trim().slice(0, 24)
    handleChangeDisplayName(cleaned)
    setEditingMyName(false)
    if (transportRef.current && myKeysRef.current && roomRef.current) {
      sendPresence(transportRef.current, myKeysRef.current, roomRef.current, chatModeRef.current)
    }
    addToast(
      cleaned ? `✏️ Đã đổi tên hiển thị thành "${cleaned}"` : '✏️ Đã quay lại dùng Agent-ID ẩn danh',
      'success',
    )
  }, [myNameDraft, handleChangeDisplayName, sendPresence, addToast])

  const triggerRehandshake = useCallback(() => {
    const tr = transportRef.current
    const curKeys = myKeysRef.current
    const curRoom = roomRef.current
    if (!tr || !curKeys || !curRoom) return
    sendPresence(tr, curKeys, curRoom, chatModeRef.current)
    startPresenceBeacon(tr, curRoom, chatModeRef.current)
    addToast('📡 Đã gửi lại tín hiệu bắt tay ECDH…', 'info')
  }, [sendPresence, startPresenceBeacon, addToast])

  const pinnedMsgs = useMemo(() => msgs.filter((m) => !m.destroyed && m.pinned), [msgs])
  const activePinned = pinnedMsgs.length > 0 ? pinnedMsgs[pinnedIdx % pinnedMsgs.length] : null

  const stats = useMemo(
    () => ({
      n: msgs.filter((m) => !m.destroyed && !m.system).length,
      r: msgs.filter((m) => !m.destroyed && !m.system && m.read && m.sender === me).length,
    }),
    [msgs, me],
  )


  const themeVars = (darkMode ? DARK_THEME : LIGHT_THEME) as CSSProperties
  const peerAgentId = peerInfo?.agentId
  const canSendInput =
    canSendSession &&
    !isSendingMedia &&
    (editingMsg ? Boolean(editText.trim()) : Boolean(pendingFiles.length > 0 || input.trim()))

  return (
    <div
      style={{
        width: '100%',
        height: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'clamp(0px, 1.5vw, 14px)',
        background: darkMode ? '#090C10' : '#E2E8F0',
        ...themeVars,
      }}
    >
      <ToastContainer toasts={toasts} />

      {privacyShield && (
        <div
          onClick={() => setPrivacyShield(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9500,
            background: 'rgba(18,18,16,0.92)',
            backdropFilter: 'blur(22px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            color: '#F0EFE9',
            cursor: 'pointer',
            textAlign: 'center',
            padding: 24,
          }}
        >
          <div style={{ fontSize: 42 }}>🙈</div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Màn hình đang được che bảo mật</div>
          <div style={{ fontSize: 11.5, color: '#A5A39C', maxWidth: 320, lineHeight: 1.6 }}>
            Kênh mã hóa E2E vẫn đang kết nối ngầm. Nhấn bất kỳ đâu hoặc bấm <strong>Alt + H</strong> để tiếp tục.
          </div>
        </div>
      )}

      {showPanic && (
        <PanicOverlay
          onConfirm={executePanic}
          onCancel={() => {
            setShowPanic(false)
            panicCountRef.current = 0
          }}
        />
      )}

      {lightboxImg && (
        <ImageLightbox
          src={lightboxImg.src}
          name={lightboxImg.name}
          caption={lightboxImg.caption}
          meta={lightboxImg.meta}
          mediaType={lightboxImg.mediaType}
          poster={lightboxImg.poster}
          mime={lightboxImg.mime}
          onClose={() => setLightboxImg(null)}
          onCopyResult={(ok) =>
            addToast(ok ? '📋 Đã sao chép hình ảnh vào clipboard' : '⚠️ Trình duyệt không hỗ trợ chép ảnh trực tiếp', ok ? 'success' : 'warning')
          }
        />
      )}

      {cryptoMsg && phase === 'ready' && (
        <CryptoModal
          key={cryptoMsg.id}
          msg={cryptoMsg}
          me={me}
          keyHistory={keyHistory}
          myECDSAPub={myECDSAPub}
          peerECDSAPub={peerECDSAPub}
          peerPubKeys={peerPubKeys}
          onClose={() => setCryptoMsg(null)}
          onCopyToast={() => addToast('📋 Đã sao chép gói tin mã hóa JSON', 'success')}
        />
      )}

      {showFPModal && phase === 'ready' && chatMode === 'direct' && (
        <FingerprintModal
          myKeys={myKeys}
          myDisplayName={displayName.trim() || undefined}
          peerInfo={peerInfo}
          room={room}
          peerVerified={peerVerified}
          onToggleVerified={() => {
            setPeerVerified((v) => {
              const next = !v
              addLog('SAS_VERIFY', next ? 'Đã xác minh Safety Number ✓' : 'Đã bỏ đánh dấu xác minh', next ? 'success' : 'warning')
              addToast(next ? '✅ Đã xác minh Safety Number của đối phương!' : 'Đã hủy trạng thái xác minh', next ? 'success' : 'info')
              return next
            })
          }}
          onClose={() => setShowFPModal(false)}
        />
      )}

      {showMembersModal && phase === 'ready' && chatMode === 'group' && (
        <MembersModal
          myKeys={myKeys}
          myDisplayName={displayName.trim() || undefined}
          peers={peers}
          room={room}
          hasPassphrase={hasGroupPassphrase}
          onCopyInvite={copyInviteLink}
          onCopyCode={copyRoomCode}
          onClose={() => setShowMembersModal(false)}
        />
      )}

      <input ref={fileInputRef} type="file" accept="*/*" multiple onChange={handleFilePick} style={{ display: 'none' }} />
      <input ref={imageInputRef} type="file" accept="image/*,video/*" multiple onChange={handleFilePick} style={{ display: 'none' }} />

      <div
        onDragEnter={(e) => {
          e.preventDefault()
          if (phase === 'ready' && canSendSession) {
            dragCounterRef.current++
            setDragActive(true)
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
          if (dragCounterRef.current === 0) setDragActive(false)
        }}
        onDrop={handleDrop}
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          maxWidth: 920,
          height: '100%',
          maxHeight: 860,
          background: 'var(--sc-bg1)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 'clamp(0px, 1.5vw, 18px)',
          overflow: 'hidden',
          fontFamily: 'var(--font-sans)',
          boxShadow: '0 12px 40px var(--sc-shadow)',
        }}
      >
        {dragActive && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 500,
              background: 'rgba(29,158,117,0.16)',
              border: '2px dashed #1D9E75',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              backdropFilter: 'blur(2px)',
            }}
          >
            <div
              style={{
                background: 'var(--sc-bg1)',
                color: '#0F6E56',
                padding: '14px 24px',
                borderRadius: 12,
                fontSize: 14,
                fontWeight: 700,
                boxShadow: '0 8px 24px var(--sc-shadow)',
              }}
            >
              📎 Thả tối đa 6 ảnh, video hoặc tệp để mã hóa E2E & gửi
            </div>
          </div>
        )}

        {phase === 'setup' && (
          <SetupScreen
            initialRoom={initialRoom}
            chatMode={chatMode}
            onChangeChatMode={handleChangeChatMode}
            displayName={displayName}
            onChangeDisplayName={handleChangeDisplayName}
            customBroker={customBroker}
            onChangeCustomBroker={handleChangeCustomBroker}
            onJoin={(code, pass) => void handleJoin(code, pass)}
            darkMode={darkMode}
            onToggleDark={toggleDark}
          />
        )}

        {phase === 'waiting' && (
          <WaitingScreen
            myAgentId={me}
            myDisplayName={displayName.trim() || undefined}
            room={room}
            transportStatus={transportStatus}
            onLeave={handleLeave}
          />
        )}

        {(phase === 'ready' || decoyMode) && (
          <>
            <ChatHeader
              chatMode={chatMode}
              copyInviteLink={copyInviteLink}
              darkMode={darkMode}
              decoyMode={decoyMode}
              displayName={displayName}
              editingMyName={editingMyName}
              handleLeave={handleLeave}
              me={me}
              myNameDraft={myNameDraft}
              notifOn={notifOn}
              peerAgentId={peerAgentId}
              peerInfo={peerInfo}
              peerOnline={peerOnline}
              peerVerified={peerVerified}
              peers={peers}
              room={room}
              saveLiveDisplayName={saveLiveDisplayName}
              setEditingMyName={setEditingMyName}
              setMyNameDraft={setMyNameDraft}
              setPrivacyShield={setPrivacyShield}
              setShowFPModal={setShowFPModal}
              setShowMembersModal={setShowMembersModal}
              setShowPanic={setShowPanic}
              setTab={setTab}
              soundOn={soundOn}
              tab={tab}
              tabUnread={tabUnread}
              toggleDark={toggleDark}
              toggleNotif={toggleNotif}
              toggleSound={toggleSound}
              transportStatus={transportStatus}
            />

            {/* CHAT TAB */}
            {tab === 'chat' && (
              <>
                <ChatMessages
                  activePinned={activePinned}
                  addReact={addReact}
                  addToast={addToast}
                  atBottom={atBottom}
                  chatMode={chatMode}
                  chatRef={chatRef}
                  copyInviteLink={copyInviteLink}
                  decoyMode={decoyMode}
                  delMsg={delMsg}
                  destroyMsg={destroyMsg}
                  handleReadMsg={handleReadMsg}
                  handleScroll={handleScroll}
                  highlightedMsgId={highlightedMsgId}
                  jumpToMessage={jumpToMessage}
                  me={me}
                  nameMap={nameMap}
                  newBelow={newBelow}
                  peerAgentId={peerAgentId}
                  peerOnline={peerOnline}
                  peerVerified={peerVerified}
                  pinnedIdx={pinnedIdx}
                  pinnedMsgs={pinnedMsgs}
                  search={search}
                  searchFilter={searchFilter}
                  setAtBottom={setAtBottom}
                  setCryptoMsg={setCryptoMsg}
                  setLightboxImg={setLightboxImg}
                  setNewBelow={setNewBelow}
                  setPinnedIdx={setPinnedIdx}
                  setReplyTo={setReplyTo}
                  setSearch={setSearch}
                  setSearchFilter={setSearchFilter}
                  setShowFPModal={setShowFPModal}
                  showRaw={showRaw}
                  showSearch={showSearch}
                  startEdit={startEdit}
                  stats={stats}
                  togglePin={togglePin}
                  triggerRehandshake={triggerRehandshake}
                  typingPeers={typingPeers}
                  visible={visible}
                />
                <ChatComposer
                  addToast={addToast}
                  canSendInput={canSendInput}
                  canSendSession={canSendSession}
                  chatMode={chatMode}
                  clearChat={clearChat}
                  clearPendingFiles={clearPendingFiles}
                  composerEmojiQuery={composerEmojiQuery}
                  decoyMode={decoyMode}
                  destSecs={destSecs}
                  editText={editText}
                  editingMsg={editingMsg}
                  emojiPopoverRef={emojiPopoverRef}
                  exportChat={exportChat}
                  fileInputRef={fileInputRef}
                  handleInputChange={handleInputChange}
                  hdImageMode={hdImageMode}
                  imageInputRef={imageInputRef}
                  input={input}
                  inputRef={inputRef}
                  insertEmojiAtCursor={insertEmojiAtCursor}
                  isSendingMedia={isSendingMedia}
                  nameMap={nameMap}
                  onCancelTransfer={() => {
                    if (transportRef.current?.cancelActiveMediaTransfer()) {
                      addToast('⏹ Đã hủy truyền tệp đang gửi', 'warning')
                      addLog('MEDIA_CANCEL', 'Người dùng đã hủy truyền tệp/video đang gửi', 'warning')
                    }
                  }}
                  pendingFiles={pendingFiles}
                  pingMs={pingMs}
                  removePendingFile={removePendingFile}
                  replyTo={replyTo}
                  sendMsg={sendMsg}
                  sendVoice={sendVoice}
                  seqDisplay={seqDisplay}
                  setComposerEmojiQuery={setComposerEmojiQuery}
                  setDestSecs={setDestSecs}
                  setEditText={setEditText}
                  setEditingMsg={setEditingMsg}
                  setHdImageMode={setHdImageMode}
                  setReplyTo={setReplyTo}
                  setShowEmojiPicker={setShowEmojiPicker}
                  setShowRaw={setShowRaw}
                  setShowSearch={setShowSearch}
                  setVoiceMode={setVoiceMode}
                  showEmojiPicker={showEmojiPicker}
                  showRaw={showRaw}
                  stats={stats}
                  transferProgress={transferProgress}
                  voiceMode={voiceMode}
                />
              </>
            )}

            {tab === 'encrypt' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
                <EncryptView liveEnc={liveEnc} chatMode={chatMode} />
              </div>
            )}

            {tab === 'mitm' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
                <MitmView
                  msgs={msgs}
                  sharedKey={sharedKey}
                  keyHistory={keyHistory}
                  peerECDSAPub={peerECDSAPub}
                  peerPubKeys={peerPubKeys}
                  myECDSAPub={myECDSAPub}
                  me={me}
                  nameMap={nameMap}
                  onSimulateReplay={simulateReplay}
                />
              </div>
            )}

            {tab === 'log' && (
              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sc-text1)' }}>
                    Nhật ký bảo mật · {log.length} sự kiện
                  </span>
                  <button
                    onClick={() => setLog([])}
                    style={{
                      fontSize: 10,
                      padding: '3px 9px',
                      border: '0.5px solid var(--sc-border2)',
                      borderRadius: 5,
                      background: 'none',
                      cursor: 'pointer',
                      color: 'var(--sc-text2)',
                    }}
                  >
                    Xóa log
                  </button>
                </div>
                {log.map((l) => {
                  const [bg, fg, border] = LOGCOL[l.type] || LOGCOL.info
                  return (
                    <div
                      key={l.id}
                      style={{
                        display: 'flex',
                        gap: 8,
                        fontSize: 10,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: bg,
                        border: `0.5px solid ${border}`,
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          color: 'var(--sc-text3)',
                          fontFamily: 'ui-monospace, Consolas, monospace',
                          flexShrink: 0,
                          fontSize: 9.5,
                        }}
                      >
                        {l.t}
                      </span>
                      <span
                        style={{
                          fontFamily: 'ui-monospace, Consolas, monospace',
                          fontWeight: 700,
                          flexShrink: 0,
                          color: fg,
                        }}
                      >
                        {l.event}
                      </span>
                      <span style={{ color: 'var(--sc-text2)', wordBreak: 'break-all', lineHeight: 1.4 }}>{l.detail}</span>
                    </div>
                  )
                })}
                {log.length === 0 && (
                  <div style={{ textAlign: 'center', color: 'var(--sc-text3)', fontSize: 11, paddingTop: 24 }}>
                    Nhật ký trống
                  </div>
                )}
              </div>
            )}

            {tab === 'keys' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
                <KeysView
                  chatMode={chatMode}
                  myKeys={myKeys}
                  myDisplayName={displayName.trim() || undefined}
                  peerInfo={peerInfo}
                  peers={peers}
                  onRotate={() => void rotateKeys()}
                  ready={peerOnline}
                  rotations={rotations}
                  room={room}
                  peerVerified={peerVerified}
                  autoRotateMins={autoRotateMins}
                  onChangeAutoRotate={setAutoRotateMins}
                  onShowFP={() => setShowFPModal(true)}
                  onShowMembers={() => setShowMembersModal(true)}
                />
              </div>
            )}

            {tab === 'ai' && (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  padding: 14,
                  minHeight: 0,
                  overflow: 'hidden',
                }}
              >
                {decoyMode ? (
                  <div style={{ textAlign: 'center', padding: 40, color: 'var(--sc-text3)', fontSize: 11 }}>
                    🎭 Trợ lý AI không khả dụng trong chế độ Decoy
                  </div>
                ) : (
                  <AIView msgs={msgs} me={me} nameMap={nameMap} />
                )}
              </div>
            )}

            {/* STATUS BAR */}
            <div
              style={{
                padding: '4px 14px',
                borderTop: '0.5px solid var(--sc-border1)',
                background: 'var(--sc-bg3)',
                flexShrink: 0,
                display: 'flex',
                gap: 10,
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              {[
                '🔒 AES-256-GCM + AAD',
                chatMode === 'group' ? '👥 Group E2E + PFS' : '🔑 ECDH P-256 + HKDF',
                '✍ ECDSA EtS',
                chatMode === 'group' ? '🔑 Per-Member Verify' : '🛡️ SAS Verify',
                '💥 Self-Destruct',
                '🚫 Anti-Replay',
                '🚨 Panic (Esc×3)',
              ].map((s) => (
                <span
                  key={s}
                  style={{
                    fontSize: 9,
                    color: 'var(--sc-text3)',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                >
                  {s}
                </span>
              ))}
              <span
                style={{
                  fontSize: 9,
                  color: 'var(--sc-text3)',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  marginLeft: 'auto',
                }}
              >
                SecureChat v2.15 · Direct & Group E2E
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
