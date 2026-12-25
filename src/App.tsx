import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, DragEvent } from 'react'
import { Bubble } from './components/Bubble'
import { CryptoModal, FingerprintModal, ImageLightbox, MembersModal, PanicOverlay } from './components/Modals'
import { SetupScreen, WaitingScreen } from './components/Screens'
import { Avatar, ToastContainer, TypingIndicator } from './components/SharedUI'
import { AIView, EncryptView, KeysView, MitmView } from './components/Tabs'
import { VoiceRecorder } from './components/VoiceRecorder'
import {
  buildAAD,
  buildGroupKeyRotateInput,
  buildKeyRotateInput,
  buildSignatureInput,
  decryptAES,
  deriveGroupEpochKey,
  deriveGroupKey,
  deriveSharedKey,
  encryptAES,
  generateMyKeys,
  genId,
  hashDecoyPhrase,
  importECDSAPubKey,
  normalizeRoomCode,
  rng,
  signECDSA,
  toHex,
  verifyECDSA,
} from './crypto'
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
  TabId,
  ToastItem,
  ToastType,
  TransferProgress,
  TransportStatus,
  WrappedGroupShare,
} from './types'
import {
  compressImageFile,
  copyText,
  createDecoyMessages,
  DARK_THEME,
  DECOY_REPLIES,
  EMOJI_LIST,
  fmtBytes,
  fmtDur,
  getFileMeta,
  isFilePayload,
  isImagePayload,
  isRasterImageFile,
  isVoicePayload,
  LIGHT_THEME,
  LOGCOL,
  playConnect,
  playError,
  playMsg,
  playPanic,
  safeStorageGet,
  safeStorageSet,
  summarizeMessageText,
} from './utils'

const MAX_SEEN_IDS = 2000
const MAX_PENDING_FILES = 6
const MAX_FILE_BYTES = 8 * 1024 * 1024
const MAX_IMAGE_RAW_BYTES = 20 * 1024 * 1024
const MAX_IMAGE_FINAL_BYTES = 3.5 * 1024 * 1024

const scrubMessage = (m: ChatMessage): ChatMessage => ({
  ...m,
  plainText: '',
  iv: undefined,
  ct: undefined,
  sig: undefined,
  aad: undefined,
  replyTo: null,
  reactions: {},
  pinned: false,
  destroyed: true,
})

const getInitialRoomFromUrl = (): string => {
  try {
    const params = new URLSearchParams(window.location.search)
    return normalizeRoomCode(params.get('room') || '')
  } catch {
    return ''
  }
}

const getInitialChatMode = (): ChatMode => {
  try {
    const params = new URLSearchParams(window.location.search)
    const m = params.get('mode')
    if (m === 'group') return 'group'
    if (m === 'direct') return 'direct'
    if (params.has('room')) return 'direct'
  } catch {
    // Ignore URL errors
  }
  return safeStorageGet('sc-chat-mode') === 'group' ? 'group' : 'direct'
}

const getDateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const formatDateDivider = (d: Date): string => {
  const now = new Date()
  if (getDateKey(d) === getDateKey(now)) return 'Hôm nay'
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (getDateKey(d) === getDateKey(yesterday)) return 'Hôm qua'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

const getInitialDarkMode = (): boolean => {
  const saved = safeStorageGet('sc-dark')
  if (saved === '1') return true
  if (saved === '0') return false
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

const toggleReactionMap = (
  reactions: Record<string, string[]>,
  emoji: string,
  sender: string,
): Record<string, string[]> => {
  const cur = reactions[emoji] || []
  const exists = cur.includes(sender)
  const nextUsers = exists ? cur.filter((u) => u !== sender) : [...cur, sender]
  const next = { ...reactions }
  if (nextUsers.length === 0) {
    delete next[emoji]
  } else {
    next[emoji] = nextUsers
  }
  return next
}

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
  const [searchFilter, setSearchFilter] = useState<'all' | 'image' | 'file' | 'voice' | 'link'>('all')
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [composerEmojiQuery, setComposerEmojiQuery] = useState('')
  const [cryptoMsg, setCryptoMsg] = useState<ChatMessage | null>(null)
  const [lightboxImg, setLightboxImg] = useState<{ src: string; name?: string; caption?: string; meta?: string } | null>(null)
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
          return
        }
        if (cryptoMsg) {
          setCryptoMsg(null)
          return
        }
        if (showFPModal) {
          setShowFPModal(false)
          return
        }
        if (showMembersModal) {
          setShowMembersModal(false)
          return
        }
        if (editingMyName) {
          setEditingMyName(false)
          return
        }
        if (showEmojiPicker) {
          setShowEmojiPicker(false)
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
  }, [lightboxImg, cryptoMsg, showFPModal, showMembersModal, showPanic, editingMyName, showEmojiPicker])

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
            void (async () => {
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
                if (data.sender === curMe) return
                const epochRec = keyHistoryRef.current.get(data.keyEpoch)
                const sk = epochRec?.sharedKey || sharedKeyRef.current
                const senderPub =
                  mode === 'group'
                    ? epochRec?.peerPubKeys?.[data.sender] || peerPubMapRef.current.get(data.sender)
                    : epochRec?.peerECDSAPub || peerECDSAPubRef.current
                if (!sk) return

                if (seenMsgIdsRef.current.has(data.id)) {
                  addLog('ANTI_REPLAY', `Chặn tin nhắn trùng lặp ID ${data.id.slice(-8)}!`, 'error')
                  addToast('🚫 Phát hiện Replay Attack! Tin nhắn trùng lặp bị chặn.', 'error')
                  return
                }
                const lastSeq = mode === 'group' ? (peerSeqMapRef.current.get(data.sender) ?? -1) : peerSeqRef.current
                if (data.seq <= lastSeq) {
                  addLog('ANTI_REPLAY', `${data.sender}: Seq#${data.seq} ≤ Seq#${lastSeq} — bị chặn!`, 'error')
                  addToast('🚫 Phát hiện Replay Attack (Seq không hợp lệ)!', 'error')
                  return
                }
                const msgAge = Date.now() - new Date(data.time).getTime()
                if (msgAge > 120_000 || msgAge < -60_000) {
                  addLog('ANTI_REPLAY', `Timestamp ngoài cửa sổ cho phép (${Math.floor(msgAge / 1000)}s)!`, 'error')
                  addToast('🚫 Tin nhắn ngoài cửa sổ thời gian — nghi ngờ Replay Attack!', 'error')
                  return
                }

                const expectedAad = buildAAD(roomCode, data.sender, data.id, data.seq)
                if (data.aad !== expectedAad) {
                  addLog('AAD_MISMATCH', 'Metadata AAD không khớp gói tin!', 'error')
                  addToast('🚨 Phát hiện giả mạo metadata (AAD)!', 'error')
                  return
                }

                try {
                  if (!senderPub) {
                    addLog('SIG_MISSING_KEY', `Chưa nhận khóa ECDSA của ${data.sender}, đang gửi lại tín hiệu trao đổi khóa…`, 'warning')
                    if (mode === 'group') {
                      sendPresence(tr, curKeys, roomCode, 'group')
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
                  if (mode === 'group') {
                    peerSeqMapRef.current.set(data.sender, data.seq)
                    lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  } else {
                    peerSeqRef.current = data.seq
                    lastPeerSeenRef.current = Date.now()
                  }
                  const destructAt = data.destructSecs > 0 ? Date.now() + data.destructSecs * 1000 : null
                  const senderDisplay =
                    mode === 'group'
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
                  tr.send({ type: 'ACK', msgId: data.id, sender: curMe, room: roomCode })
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
                  addLog('DECRYPT_FAIL', `AES-GCM AuthTag/AAD mismatch (sai mật khẩu nhóm hoặc MITM) · ${errMsg}`, 'error')
                  addToast(
                    mode === 'group'
                      ? '🚨 Giải mã thất bại! Kiểm tra lại mật khẩu nhóm hoặc cảnh báo MITM.'
                      : '🚨 Giải mã thất bại! Phát hiện tấn công MITM?',
                    'error',
                  )
                  if (soundOnRef.current) playError()
                }
                return
              }

              if (data.type === 'EDIT') {
                if (data.sender === curMe) return
                const epochRec = keyHistoryRef.current.get(data.keyEpoch)
                const sk = epochRec?.sharedKey || sharedKeyRef.current
                const senderPub =
                  mode === 'group'
                    ? epochRec?.peerPubKeys?.[data.sender] || peerPubMapRef.current.get(data.sender)
                    : epochRec?.peerECDSAPub || peerECDSAPubRef.current
                if (!sk) return
                const expectedAadPrefix = `${roomCode}|${data.sender}|${data.msgId}|`
                if (!data.aad.startsWith(expectedAadPrefix)) {
                  addLog('EDIT_FAIL', 'Từ chối bản chỉnh sửa do AAD không khớp tin nhắn!', 'error')
                  addToast('🚨 Chặn bản chỉnh sửa giả mạo AAD!', 'error')
                  return
                }
                try {
                  const sigOk = senderPub
                    ? await verifyECDSA(buildSignatureInput(data.iv, data.ct, data.aad), data.sig, senderPub)
                    : false
                  if (!sigOk) {
                    addLog('EDIT_FAIL', 'Từ chối bản chỉnh sửa do chữ ký ECDSA không hợp lệ!', 'error')
                    addToast('🚨 Chặn bản chỉnh sửa không hợp lệ!', 'error')
                    return
                  }
                  const newText = await decryptAES(data.iv, data.ct, sk, data.aad)
                  setMsgs((p) =>
                    p.map((m) =>
                      m.id === data.msgId && m.sender === data.sender
                        ? { ...m, plainText: newText, sigOk, edited: true, iv: data.iv, ct: data.ct, sig: data.sig, aad: data.aad, keyEpoch: data.keyEpoch }
                        : m,
                    ),
                  )
                  if (mode === 'group') lastPeerSeenMapRef.current.set(data.sender, Date.now())
                  else lastPeerSeenRef.current = Date.now()
                  addLog('MSG_EDIT', `Tin nhắn ${data.msgId.slice(-6)} được sửa bởi ${data.sender}`, 'info')
                } catch {
                  addLog('EDIT_FAIL', 'Không thể giải mã bản chỉnh sửa (AuthTag lỗi)', 'error')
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
                  peerSeqMapRef.current.clear()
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
            })()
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
      clearTypingTimers,
      closeChannel,
      customBroker,
      processGroupPresence,
      processPeerPresence,
      recordKeyEpoch,
      removeTypingPeer,
      sendPresence,
      startPing,
      startPresenceBeacon,
      syncPeersState,
    ],
  )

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
        peerSeqMapRef.current.clear()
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

  const loadFilesToPending = useCallback(
    (rawFiles: File[]) => {
      if (rawFiles.length === 0) return
      const files = rawFiles.slice(0, MAX_PENDING_FILES)
      if (rawFiles.length > MAX_PENDING_FILES) {
        addToast(`⚠️ Chỉ đính kèm tối đa ${MAX_PENDING_FILES} tệp/ảnh mỗi lần`, 'warning')
      }
      const hdMode = hdImageModeRef.current
      for (const file of files) {
        const isImg = isRasterImageFile(file)
        if (isImg) {
          if (file.size > MAX_IMAGE_RAW_BYTES) {
            addToast(`⚠️ Ảnh "${file.name || 'image'}" quá lớn (tối đa 20MB trước khi nén)`, 'warning')
            continue
          }
          void compressImageFile(file, { hdMode })
            .then(({ data, size, type, width, height, compressed }) => {
              if (size > MAX_IMAGE_FINAL_BYTES) {
                addToast(`⚠️ Ảnh "${file.name || 'image'}" vẫn vượt quá 3.5MB sau khi nén`, 'warning')
                return
              }
              const item: PendingFile = {
                id: genId(),
                data,
                name: file.name || `image-${Date.now().toString().slice(-4)}.${type === 'image/webp' ? 'webp' : 'jpg'}`,
                type,
                size,
                originalSize: file.size,
                width,
                height,
                compressed,
                isFile: false,
              }
              setPendingFiles((prev) => {
                if (prev.length >= MAX_PENDING_FILES) {
                  addToast(`⚠️ Hàng chờ tối đa ${MAX_PENDING_FILES} tệp/ảnh`, 'warning')
                  return prev
                }
                return [...prev, item]
              })
              if (files.length === 1) {
                addToast(
                  compressed
                    ? `🗜 Đã nén ảnh ${fmtBytes(file.size)} → ${fmtBytes(size)} (${width}×${height})`
                    : `🖼 ${item.name} (${width}×${height}) đã sẵn sàng`,
                  'info',
                )
              }
            })
            .catch(() => {
              addToast(`⚠️ Không thể đọc hoặc nén ảnh "${file.name || 'image'}"`, 'error')
            })
          continue
        }
        if (file.size > MAX_FILE_BYTES) {
          addToast(`⚠️ Tệp "${file.name}" quá lớn (tối đa 8MB)`, 'warning')
          continue
        }
        const reader = new FileReader()
        reader.onload = (ev) => {
          if (typeof ev.target?.result === 'string') {
            const item: PendingFile = {
              id: genId(),
              data: ev.target.result,
              name: file.name || 'file',
              type: file.type || 'application/octet-stream',
              size: file.size,
              isFile: true,
            }
            setPendingFiles((prev) => {
              if (prev.length >= MAX_PENDING_FILES) {
                addToast(`⚠️ Hàng chờ tối đa ${MAX_PENDING_FILES} tệp/ảnh`, 'warning')
                return prev
              }
              return [...prev, item]
            })
            if (files.length === 1) {
              addToast(`📎 ${item.name} (${fmtBytes(item.size)}) đã sẵn sàng`, 'info')
            }
          }
        }
        reader.onerror = () => {
          addToast(`⚠️ Không thể đọc tệp "${file.name}"`, 'error')
        }
        reader.readAsDataURL(file)
      }
    },
    [addToast],
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (phase !== 'ready') return
      const items = e.clipboardData?.items
      if (!items) return
      const pastedFiles: File[] = []
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile()
          if (f) pastedFiles.push(f)
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault()
        loadFilesToPending(pastedFiles)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [phase, loadFilesToPending])

  const handleReadMsg = useCallback(
    (msgId: string) => {
      if (decoyMode) return
      const tr = transportRef.current
      if (!tr || !meRef.current || !roomRef.current) return
      tr.send({
        type: 'READ',
        msgId,
        sender: meRef.current,
        room: roomRef.current,
      })
      setMsgs((p) => p.map((m) => (m.id === msgId ? { ...m, read: true } : m)))
    },
    [decoyMode],
  )

  const handleFilePick = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const picked = e.target.files ? Array.from(e.target.files) : []
      if (picked.length > 0) loadFilesToPending(picked)
      e.target.value = ''
    },
    [loadFilesToPending],
  )

  const sendVoice = useCallback(
    async (voiceData: { type: 'voice'; data: string; duration: number; mime: string }) => {
      const rawText = JSON.stringify(voiceData)
      if (decoyMode && me) {
        const msg: ChatMessage = {
          id: genId(),
          sender: me,
          senderName: displayNameRef.current.trim() || undefined,
          plainText: rawText,
          sigOk: true,
          time: new Date(),
          reactions: {},
          read: true,
          delivered: true,
          destroyed: false,
          edited: false,
        }
        setMsgs((p) => [...p, msg])
        setVoiceMode(false)
        setReplyTo(null)
        return
      }
      if (!sharedKey || !myKeys || !me || !roomRef.current) return
      const tr = transportRef.current
      const seq = mySeqRef.current++
      setSeqDisplay(mySeqRef.current)
      const msgId = genId()
      const msgTime = new Date()
      const epoch = keyEpochRef.current
      try {
        const aad = buildAAD(roomRef.current, me, msgId, seq)
        const { iv, ct, bytes } = await encryptAES(rawText, sharedKey, aad)
        const sig = await signECDSA(buildSignatureInput(iv, ct, aad), myKeys.ecdsa.privateKey)
        const sigOk = await verifyECDSA(buildSignatureInput(iv, ct, aad), sig, myKeys.ecdsa.publicKey)

        const replyPreview = replyTo
          ? {
              id: replyTo.id,
              sender: replyTo.sender,
              senderName:
                replyTo.sender === me
                  ? displayNameRef.current.trim() || undefined
                  : replyTo.senderName ||
                    (chatModeRef.current === 'group'
                      ? peersMapRef.current.get(replyTo.sender)?.displayName
                      : peerInfoRef.current?.displayName),
              text: summarizeMessageText(replyTo.plainText, 80),
            }
          : null
        const msg: ChatMessage = {
          id: msgId,
          sender: me,
          senderName: displayNameRef.current.trim() || undefined,
          plainText: rawText,
          iv,
          ct,
          sig,
          aad,
          sigOk,
          seq,
          keyEpoch: epoch,
          time: msgTime,
          reactions: {},
          read: false,
          delivered: false,
          destroyed: false,
          edited: false,
          replyTo: replyPreview,
          destructAt: destSecs > 0 ? Date.now() + destSecs * 1000 : null,
          destructSecs: destSecs,
        }
        setMsgs((p) => [...p, msg])
        setAtBottom(true)
        tr?.send({
          type: 'MSG',
          id: msgId,
          sender: me,
          iv,
          ct,
          sig,
          aad,
          seq,
          keyEpoch: epoch,
          replyTo: replyPreview,
          destructSecs: destSecs,
          time: msgTime.toISOString(),
          room: roomRef.current,
        })
        addLog('VOICE_SENT', `Voice ${fmtDur(voiceData.duration)} · ${bytes}B · Seq#${seq}`, 'success')
        setReplyTo(null)
        setVoiceMode(false)
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        addLog('ENCRYPT_FAIL', `Lỗi mã hóa tin nhắn thoại: ${errMsg}`, 'error')
        addToast('⚠️ Không thể mã hóa tin nhắn thoại', 'error')
      }
    },
    [sharedKey, myKeys, me, replyTo, destSecs, addLog, addToast, decoyMode],
  )

  const sendMsg = useCallback(async () => {
    if (decoyMode && me) {
      if (editingMsg) {
        const text = editText.trim()
        if (!text) return
        setMsgs((p) => p.map((m) => (m.id === editingMsg.id ? { ...m, plainText: text, edited: true } : m)))
        setEditingMsg(null)
        setEditText('')
        return
      }
      const captionText = input.trim()
      const queued = pendingFiles
      const payloads: string[] =
        queued.length > 0
          ? queued.map((pf, idx) => {
              const cap = idx === 0 && captionText ? captionText : undefined
              return !pf.isFile && pf.type.startsWith('image/')
                ? JSON.stringify({
                    type: 'image',
                    data: pf.data,
                    name: pf.name,
                    size: pf.size,
                    width: pf.width,
                    height: pf.height,
                    ...(cap ? { caption: cap } : {}),
                  })
                : JSON.stringify({
                    type: 'file',
                    data: pf.data,
                    name: pf.name,
                    mime: pf.type,
                    size: pf.size,
                    ...(cap ? { caption: cap } : {}),
                  })
            })
          : captionText
            ? [captionText]
            : []
      if (payloads.length === 0) return
      setInput('')
      setPendingFiles([])
      const curReply = replyTo
      setReplyTo(null)
      const newMsgs: ChatMessage[] = payloads.map((rawText, idx) => ({
        id: genId(),
        sender: me,
        senderName: displayNameRef.current.trim() || undefined,
        plainText: rawText,
        sigOk: true,
        time: new Date(),
        reactions: {},
        read: true,
        delivered: true,
        destroyed: false,
        edited: false,
        replyTo:
          idx === 0 && curReply
            ? {
                id: curReply.id,
                sender: curReply.sender,
                senderName: curReply.senderName,
                text: summarizeMessageText(curReply.plainText, 80),
              }
            : null,
        destructAt: destSecs > 0 ? Date.now() + destSecs * 1000 : null,
        destructSecs: destSecs,
      }))
      setMsgs((p) => [...p, ...newMsgs])
      setAtBottom(true)
      if (decoyTimerRef.current) clearTimeout(decoyTimerRef.current)
      decoyTimerRef.current = setTimeout(() => {
        decoyTimerRef.current = null
        const replyText = DECOY_REPLIES[Math.floor(Math.random() * DECOY_REPLIES.length)]
        setMsgs((p) => [
          ...p,
          {
            id: genId(),
            sender: 'Agent-DECOY',
            plainText: replyText,
            sigOk: true,
            time: new Date(),
            reactions: {},
            read: true,
            delivered: true,
            destroyed: false,
            edited: false,
          },
        ])
      }, 1400)
      return
    }

    if (!sharedKey || !myKeys || !me || !roomRef.current) return
    const tr = transportRef.current
    const curRoom = roomRef.current
    const epoch = keyEpochRef.current

    if (editingMsg) {
      const text = editText.trim()
      if (!text) return
      try {
        const aad = buildAAD(curRoom, me, editingMsg.id, editingMsg.seq ?? 0)
        const { iv, ct, bytes } = await encryptAES(text, sharedKey, aad)
        const sig = await signECDSA(buildSignatureInput(iv, ct, aad), myKeys.ecdsa.privateKey)
        const sigOk = await verifyECDSA(buildSignatureInput(iv, ct, aad), sig, myKeys.ecdsa.publicKey)
        setMsgs((p) =>
          p.map((m) =>
            m.id === editingMsg.id ? { ...m, plainText: text, sigOk, edited: true, iv, ct, sig, aad, keyEpoch: epoch } : m,
          ),
        )
        if (tr) {
          tr.send({
            type: 'EDIT',
            msgId: editingMsg.id,
            sender: me,
            iv,
            ct,
            sig,
            aad,
            keyEpoch: epoch,
            room: curRoom,
          })
          tr.send({ type: 'TYPING', sender: me, isTyping: false, room: curRoom })
        }
        setEditingMsg(null)
        setEditText('')
        addToast('✏️ Tin nhắn đã được cập nhật', 'info')
        addLog('MSG_EDIT', `Sửa tin ${editingMsg.id.slice(-6)} · ${bytes}B`, 'info')
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        addLog('EDIT_FAIL', `Lỗi mã hóa bản chỉnh sửa: ${errMsg}`, 'error')
        addToast('⚠️ Không thể cập nhật tin nhắn', 'error')
      }
      return
    }

    if (sendingMediaRef.current) return
    const captionText = input.trim()
    const filesToSend = pendingFiles
    const batch: Array<{ rawText: string; isMedia: boolean; label: string }> =
      filesToSend.length > 0
        ? filesToSend.map((pf, idx) => {
            const cap = idx === 0 && captionText ? captionText : undefined
            const isImg = !pf.isFile && pf.type.startsWith('image/')
            const payload = isImg
              ? JSON.stringify({
                  type: 'image',
                  data: pf.data,
                  name: pf.name,
                  size: pf.size,
                  width: pf.width,
                  height: pf.height,
                  ...(cap ? { caption: cap } : {}),
                })
              : JSON.stringify({
                  type: 'file',
                  data: pf.data,
                  name: pf.name,
                  mime: pf.type,
                  size: pf.size,
                  ...(cap ? { caption: cap } : {}),
                })
            return { rawText: payload, isMedia: true, label: pf.name }
          })
        : captionText
          ? [{ rawText: captionText, isMedia: false, label: 'text' }]
          : []
    if (batch.length === 0) return

    const curReply = replyTo
    setInput('')
    setPendingFiles([])
    setReplyTo(null)
    tr?.send({ type: 'TYPING', sender: me, isTyping: false, room: curRoom })
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current)

    const hasMedia = batch.some((b) => b.isMedia)
    if (hasMedia) {
      sendingMediaRef.current = true
      setIsSendingMedia(true)
    }

    try {
      for (let i = 0; i < batch.length; i++) {
        const { rawText, isMedia, label } = batch[i]
        const seq = mySeqRef.current++
        setSeqDisplay(mySeqRef.current)
        const msgId = genId()
        const msgTime = new Date()
        const aad = buildAAD(curRoom, me, msgId, seq)

        addLog('ENCRYPT_START', `sender=${me} · ${isMedia ? `media=${label}` : `len=${rawText.length}ch`} · Epoch#${epoch}`)
        const { iv, ct, bytes } = await encryptAES(rawText, sharedKey, aad)
        const sig = await signECDSA(buildSignatureInput(iv, ct, aad), myKeys.ecdsa.privateKey)
        const sigOk = await verifyECDSA(buildSignatureInput(iv, ct, aad), sig, myKeys.ecdsa.publicKey)

        if (!isMedia) {
          addLog('ENCRYPT_DONE', `IV=${iv.slice(0, 16)}… · ${bytes}B · Seq#${seq}`, 'success')
          setLiveEnc({
            plainText: rawText,
            iv,
            ct: `${ct.slice(0, 88)}…`,
            sig: `${sig.slice(0, 88)}…`,
            aad,
            bytes,
            sigOk,
            seq,
            keyEpoch: epoch,
          })
        } else {
          addLog('MEDIA_SENT', `${label} · ${fmtBytes(bytes)} encrypted · Seq#${seq}`, 'success')
        }

        const replyPreview =
          i === 0 && curReply
            ? {
                id: curReply.id,
                sender: curReply.sender,
                senderName:
                  curReply.sender === me
                    ? displayNameRef.current.trim() || undefined
                    : curReply.senderName ||
                      (chatModeRef.current === 'group'
                        ? peersMapRef.current.get(curReply.sender)?.displayName
                        : peerInfoRef.current?.displayName),
                text: summarizeMessageText(curReply.plainText, 80),
              }
            : null

        const msg: ChatMessage = {
          id: msgId,
          sender: me,
          senderName: displayNameRef.current.trim() || undefined,
          plainText: rawText,
          iv,
          ct,
          sig,
          aad,
          sigOk,
          seq,
          keyEpoch: epoch,
          time: msgTime,
          reactions: {},
          read: false,
          delivered: false,
          destroyed: false,
          edited: false,
          replyTo: replyPreview,
          destructAt: destSecs > 0 ? Date.now() + destSecs * 1000 : null,
          destructSecs: destSecs,
        }
        setMsgs((p) => [...p, msg])
        setAtBottom(true)

        tr?.send({
          type: 'MSG',
          id: msgId,
          sender: me,
          iv,
          ct,
          sig,
          aad,
          seq,
          keyEpoch: epoch,
          replyTo: replyPreview,
          destructSecs: destSecs,
          time: msgTime.toISOString(),
          room: curRoom,
        })
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      addLog('ENCRYPT_FAIL', `Lỗi mã hóa tin nhắn: ${errMsg}`, 'error')
      addToast('⚠️ Không thể mã hóa hoặc gửi tin nhắn', 'error')
    } finally {
      if (hasMedia) {
        sendingMediaRef.current = false
        setIsSendingMedia(false)
      }
    }
  }, [sharedKey, myKeys, input, me, replyTo, destSecs, addLog, editingMsg, editText, pendingFiles, addToast, decoyMode])

  const handleInputChange = useCallback((val: string) => {
    setInput(val)
    const tr = transportRef.current
    if (!tr || !meRef.current || !roomRef.current) return
    const curMe = meRef.current
    const curRoom = roomRef.current
    tr.send({ type: 'TYPING', sender: curMe, isTyping: true, room: curRoom })
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
    typingTimerRef.current = setTimeout(() => {
      tr.send({ type: 'TYPING', sender: curMe, isTyping: false, room: curRoom })
    }, 1500)
  }, [])

  const addReact = useCallback((id: string, emoji: string) => {
    const curMe = meRef.current
    if (!curMe) return
    setMsgs((p) =>
      p.map((m) => (m.id === id ? { ...m, reactions: toggleReactionMap(m.reactions, emoji, curMe) } : m)),
    )
    if (transportRef.current && roomRef.current) {
      transportRef.current.send({
        type: 'REACT',
        msgId: id,
        emoji,
        sender: curMe,
        room: roomRef.current,
      })
    }
  }, [])

  const togglePin = useCallback((id: string) => {
    const curMe = meRef.current
    let nextPinned = true
    setMsgs((p) =>
      p.map((m) => {
        if (m.id === id) {
          nextPinned = !m.pinned
          return { ...m, pinned: nextPinned }
        }
        return m
      }),
    )
    if (transportRef.current && curMe && roomRef.current) {
      transportRef.current.send({
        type: 'PIN',
        msgId: id,
        pinned: nextPinned,
        sender: curMe,
        room: roomRef.current,
      })
    }
  }, [])

  const delMsg = useCallback(
    (id: string) => {
      const curMe = meRef.current
      if (!curMe) return
      setMsgs((p) => p.map((m) => (m.id === id ? scrubMessage(m) : m)))
      addLog('MSG_DELETE', `Tin nhắn bị xóa bởi ${curMe}`, 'warning')
      if (transportRef.current && roomRef.current) {
        transportRef.current.send({ type: 'DELETE', msgId: id, sender: curMe, room: roomRef.current })
      }
    },
    [addLog],
  )

  const destroyMsg = useCallback(
    (id: string) => {
      setMsgs((p) => p.map((m) => (m.id === id ? scrubMessage(m) : m)))
      addLog('AUTODESTRUCT', 'Tin nhắn đã tự hủy ✓', 'warning')
    },
    [addLog],
  )

  const simulateReplay = useCallback(
    (msg: ChatMessage) => {
      const idShort = msg.id.slice(-8)
      addLog('ANTI_REPLAY', `[LAB] Chặn gói tin phát lại ID=${idShort}, Seq#${msg.seq ?? 0}!`, 'error')
      addToast(`🚫 Anti-Replay: Đã chặn gói tin phát lại Seq#${msg.seq ?? 0}!`, 'error')
      if (soundOnRef.current) playError()
    },
    [addLog, addToast],
  )

  const clearChat = useCallback(() => {
    setMsgs([])
    setLiveEnc(null)
    setReplyTo(null)
    setEditingMsg(null)
    addLog('CLEAR_CHAT', 'Đã xóa lịch sử trò chuyện cục bộ', 'warning')
    addToast('🗑 Đã xóa lịch sử chat', 'info')
  }, [addLog, addToast])

  const exportChat = useCallback(() => {
    if (!myKeys) return
    const data = JSON.stringify(
      {
        version: 'SecureChat-2.12',
        chatMode: chatModeRef.current,
        session: myKeys.sid,
        room,
        exportedAt: new Date().toISOString(),
        agentId: myKeys.agentId,
        displayName: displayNameRef.current.trim() || undefined,
        messages: msgs
          .filter((m) => !m.destroyed && !m.system)
          .map((m) => ({
            id: m.id,
            sender: m.sender,
            senderName: m.senderName,
            text: summarizeMessageText(m.plainText, 4000),
            time: m.time,
            iv: m.iv,
            aad: m.aad,
            sigOk: m.sigOk,
            seq: m.seq,
            keyEpoch: m.keyEpoch,
            edited: m.edited,
          })),
      },
      null,
      2,
    )
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `securechat-${myKeys.sid}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    addLog('EXPORT', 'Đã xuất lịch sử trò chuyện dạng JSON', 'info')
    addToast('💾 Đã xuất chat thành công', 'success')
  }, [msgs, myKeys, room, addLog, addToast])

  const startEdit = useCallback(
    (msg: ChatMessage) => {
      if (isImagePayload(msg.plainText) || isVoicePayload(msg.plainText) || isFilePayload(msg.plainText)) {
        addToast('Không thể chỉnh sửa tin nhắn media', 'warning')
        return
      }
      setVoiceMode(false)
      setEditingMsg(msg)
      setEditText(msg.plainText)
      inputRef.current?.focus()
    },
    [addToast],
  )

  const canSendSession = decoyMode || (chatMode === 'group' ? Boolean(sharedKey) : peerOnline)

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      dragCounterRef.current = 0
      setDragActive(false)
      if (!canSendSession) return
      const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : []
      if (dropped.length > 0) loadFilesToPending(dropped)
    },
    [canSendSession, loadFilesToPending],
  )

  const jumpToMessage = useCallback((msgId: string) => {
    const el = chatRef.current?.querySelector(`[data-msg-id="${CSS.escape(msgId)}"]`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setHighlightedMsgId(msgId)
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedMsgId(null)
        highlightTimerRef.current = null
      }, 1800)
    }
  }, [])

  const nameMap = useMemo(() => {
    const map: Record<string, string> = {}
    const myTrimmed = displayName.trim()
    if (me && myTrimmed) map[me] = myTrimmed
    if (peerInfo?.displayName) map[peerInfo.agentId] = peerInfo.displayName
    for (const peer of peers) {
      if (peer.displayName) map[peer.agentId] = peer.displayName
    }
    return map
  }, [displayName, me, peerInfo, peers])

  const visible = useMemo(() => {
    let v = msgs.filter((m) => !m.destroyed)
    if (searchFilter !== 'all') {
      v = v.filter((m) => {
        if (m.system) return false
        if (searchFilter === 'image') return isImagePayload(m.plainText)
        if (searchFilter === 'file') return isFilePayload(m.plainText)
        if (searchFilter === 'voice') return isVoicePayload(m.plainText)
        if (searchFilter === 'link') {
          return (
            !isImagePayload(m.plainText) &&
            !isFilePayload(m.plainText) &&
            !isVoicePayload(m.plainText) &&
            /https?:\/\/\S+/i.test(m.plainText)
          )
        }
        return true
      })
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      v = v.filter((m) => {
        if (m.system) return false
        const senderLabel = (m.senderName || nameMap[m.sender] || m.sender).toLowerCase()
        return (
          summarizeMessageText(m.plainText, 4000).toLowerCase().includes(q) ||
          senderLabel.includes(q) ||
          m.sender.toLowerCase().includes(q)
        )
      })
    }
    return v
  }, [msgs, search, searchFilter, nameMap])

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

  const TABS: Array<[TabId, string]> = [
    ['chat', '💬 Chat'],
    ['encrypt', '🔐 Mã hóa'],
    ['mitm', '⚔️ Lab MITM'],
    ['log', '📋 Nhật ký'],
    ['keys', '🗝 Khóa'],
    ['ai', '🤖 AI'],
  ]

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
      <input ref={imageInputRef} type="file" accept="image/*" multiple onChange={handleFilePick} style={{ display: 'none' }} />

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
              📎 Thả tối đa 6 tệp hoặc hình ảnh để mã hóa E2E & gửi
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
                    if (soundOnRef.current) playPanic()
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

            {/* CHAT TAB */}
            {tab === 'chat' && (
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
                          onZoomImage={(src, name, caption, meta) => setLightboxImg({ src, name, caption, meta })}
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
                        <span>
                          {Math.min(100, Math.round((transferProgress.current / transferProgress.total) * 100))}% (
                          {transferProgress.current}/{transferProgress.total})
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
                              onClick={() => setPendingFiles([])}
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
                          const isImg = !pf.isFile && pf.type.startsWith('image/')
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
                                minWidth: 165,
                                maxWidth: 230,
                                flexShrink: 0,
                              }}
                            >
                              {isImg ? (
                                <img
                                  src={pf.data}
                                  alt={pf.name}
                                  style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                                />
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
                                  {pf.compressed && pf.originalSize
                                    ? `${fmtBytes(pf.originalSize)} → ${fmtBytes(pf.size)}`
                                    : fmtBytes(pf.size)}
                                  {pf.width && pf.height ? ` · ${pf.width}×${pf.height}` : ''}
                                </div>
                              </div>
                              <button
                                onClick={() => setPendingFiles((prev) => prev.filter((x) => x.id !== pf.id))}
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
                        title="Gửi hình ảnh (chọn nhiều ảnh, tự động nén hoặc HD)"
                        aria-label="Gửi hình ảnh"
                      >
                        🖼
                      </button>

                      <button
                        className="sc-composer-action"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={!canSendSession}
                        title="Đính kèm tệp hoặc kéo thả (tối đa 8MB, tối đa 6 tệp)"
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
                SecureChat v2.12 · Direct & Group E2E
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
