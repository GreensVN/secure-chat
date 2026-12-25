export type AppPhase = 'setup' | 'waiting' | 'ready'
export type TabId = 'chat' | 'encrypt' | 'mitm' | 'log' | 'keys' | 'ai'
export type LogType = 'error' | 'warning' | 'success' | 'info'
export type ToastType = 'success' | 'error' | 'warning' | 'info'
export type ChatMode = 'direct' | 'group'
export type SearchFilter = 'all' | 'image' | 'video' | 'file' | 'voice' | 'link'

export interface TransportStatus {
  state: 'connecting' | 'connected' | 'reconnecting'
  brokerName: string
  detail: string
}

export interface TransferProgress {
  id: string
  direction: 'send' | 'receive'
  current: number
  total: number
  bytes: number
}

export interface KeyBundle {
  ecdh: CryptoKeyPair
  ecdsa: CryptoKeyPair
  ecdhPubHex: string
  ecdsaPubHex: string
  fp: string
  sid: string
  agentId: string
}

export interface PeerInfo {
  agentId: string
  displayName?: string
  ecdhPubHex: string
  ecdsaPubHex: string
  fp: string
  sid: string
}

export interface KeyEpochRecord {
  sharedKey: CryptoKey
  myECDSAPub: CryptoKey
  peerECDSAPub?: CryptoKey
  peerPubKeys?: Record<string, CryptoKey>
}

export interface SafetyNumberInfo {
  numericCode: string
  emojis: string[]
  hexHash: string
}

export interface ReplyPreview {
  id: string
  sender: string
  senderName?: string
  text: string
}

export interface ImagePayload {
  type: 'image'
  data: string
  name?: string
  caption?: string
  size?: number
  width?: number
  height?: number
}

export interface VoicePayload {
  type: 'voice'
  data: string
  duration: number
  mime: string
}

export interface VideoPayload {
  type: 'video'
  data: string
  name: string
  mime: string
  size: number
  duration?: number
  width?: number
  height?: number
  poster?: string
  caption?: string
}

export interface FilePayload {
  type: 'file'
  data: string
  name: string
  mime: string
  size: number
  caption?: string
}

export type MediaPayload = ImagePayload | VideoPayload | VoicePayload | FilePayload

export interface ChatMessage {
  id: string
  sender: string
  senderName?: string
  plainText: string
  iv?: string
  ct?: string
  sig?: string
  aad?: string
  sigOk?: boolean
  time: Date
  reactions: Record<string, string[]>
  read: boolean
  delivered: boolean
  destroyed: boolean
  edited: boolean
  pinned?: boolean
  seq?: number
  keyEpoch?: number
  system?: boolean
  replyTo?: ReplyPreview | null
  destructAt?: number | null
  destructSecs?: number
}

export interface LiveEncInfo {
  plainText: string
  iv: string
  ct: string
  sig: string
  aad: string
  bytes: number
  sigOk: boolean
  seq: number
  keyEpoch: number
}

export interface LogEntry {
  id: string
  t: string
  event: string
  detail: string
  type: LogType
}

export interface ToastItem {
  id: string
  msg: string
  type: ToastType
}

export interface PendingFile {
  id: string
  kind: 'image' | 'video' | 'file'
  data: string
  name: string
  type: string
  size: number
  originalSize?: number
  width?: number
  height?: number
  duration?: number
  poster?: string
  compressed?: boolean
  isFile: boolean
}

export interface EmojiItem {
  e: string
  k: string
}

export interface WrappedGroupShare {
  iv: string
  ct: string
}

export type BroadcastPacket =
  | {
      type: 'PRESENCE'
      agentId: string
      displayName?: string
      ecdhPubHex: string
      ecdsaPubHex: string
      fp: string
      sid: string
      room: string
      chatMode?: ChatMode
    }
  | {
      type: 'MSG'
      id: string
      sender: string
      iv: string
      ct: string
      sig: string
      aad: string
      seq: number
      keyEpoch: number
      replyTo: ReplyPreview | null
      destructSecs: number
      time: string
      room: string
    }
  | {
      type: 'EDIT'
      msgId: string
      sender: string
      iv: string
      ct: string
      sig: string
      aad: string
      keyEpoch: number
      room: string
    }
  | {
      type: 'ACK'
      msgId: string
      sender: string
      room: string
    }
  | {
      type: 'READ'
      msgId: string
      sender: string
      room: string
    }
  | {
      type: 'TYPING'
      sender: string
      isTyping: boolean
      room: string
    }
  | {
      type: 'REACT'
      msgId: string
      emoji: string
      sender: string
      room: string
    }
  | {
      type: 'PIN'
      msgId: string
      pinned: boolean
      sender: string
      room: string
    }
  | {
      type: 'DELETE'
      msgId: string
      sender: string
      room: string
    }
  | {
      type: 'DISCONNECT'
      agentId: string
      room: string
    }
  | {
      type: 'KEY_ROTATE'
      sender: string
      agentId: string
      ecdhPubHex: string
      ecdsaPubHex: string
      fp: string
      sid: string
      keyEpoch: number
      sig?: string
      room: string
    }
  | {
      type: 'GROUP_KEY_ROTATE'
      sender: string
      senderEcdhPubHex: string
      keyEpoch: number
      sid: string
      shares: Record<string, WrappedGroupShare>
      sig: string
      isSync?: boolean
      room: string
    }
  | {
      type: 'PING'
      sender: string
      ts: number
      room: string
    }
  | {
      type: 'PONG'
      sender: string
      ts: number
      room: string
    }
