import type { BroadcastPacket, TransferProgress, TransportStatus } from './types'
import { genId } from './crypto'

const bytesToHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

export interface BrokerEndpoint {
  name: string
  url: string
}

export const DEFAULT_BROKERS: BrokerEndpoint[] = [
  { name: 'EMQX Cloud', url: 'wss://broker.emqx.io:8084/mqtt' },
  { name: 'HiveMQ Cloud', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081' },
]

const CHUNK_SIZE = 32 * 1024 // 32 KB per chunk to stay well within public MQTT limits
const CHUNK_PACE_MS = 22 // Paced sending (~45 chunks/s) to avoid public MQTT broker flood drops
const WS_BACKPRESSURE_BYTES = 256 * 1024
const CHUNK_TTL_MS = 180_000
const MAX_CHUNKS_PER_MSG = 3500
const MAX_DEDUP_IDS = 1500
const MAX_PENDING_QUEUE = 6000
const MAX_CHUNK_BUFFERS = 32
const CONNECT_TIMEOUT_MS = 6500
const KEEPALIVE_SEC = 30
const PING_INTERVAL_MS = 20_000
const PONG_TIMEOUT_MS = 10_000

const te = new TextEncoder()
const td = new TextDecoder()

export const isValidRelayUrl = (raw: string): boolean => {
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    const u = new URL(trimmed)
    return u.protocol === 'wss:' || u.protocol === 'ws:'
  } catch {
    return false
  }
}

interface WireEnvelope {
  _pid: string
  _sid: string
  _p: BroadcastPacket
}

interface ChunkEnvelope {
  _chunk: true
  _cid: string
  _sid: string
  _i: number
  _n: number
  _d: string
}

interface QueuedTxItem {
  payloadStr: string
  progress?: TransferProgress
}

type RawWireMessage = WireEnvelope | ChunkEnvelope

// ═══════════════════════════════════════════════════════════════
// MQTT 3.1.1 BINARY PACKET ENCODER / DECODER (ZERO DEPENDENCIES)
// ═══════════════════════════════════════════════════════════════
export const encodeVarInt = (value: number): number[] => {
  const out: number[] = []
  let x = value
  do {
    let encodedByte = x % 128
    x = Math.floor(x / 128)
    if (x > 0) encodedByte |= 0x80
    out.push(encodedByte)
  } while (x > 0)
  return out
}

export const decodeVarInt = (buf: Uint8Array, offset: number): { value: number; bytesRead: number } | null => {
  let multiplier = 1
  let value = 0
  let bytesRead = 0
  while (offset + bytesRead < buf.length) {
    const encodedByte = buf[offset + bytesRead]
    bytesRead++
    value += (encodedByte & 0x7f) * multiplier
    if ((encodedByte & 0x80) === 0) {
      return { value, bytesRead }
    }
    multiplier *= 128
    if (bytesRead >= 4) return null
  }
  return null
}

const encodeMqttString = (str: string): Uint8Array => {
  const bytes = te.encode(str)
  const out = new Uint8Array(2 + bytes.length)
  out[0] = (bytes.length >> 8) & 0xff
  out[1] = bytes.length & 0xff
  out.set(bytes, 2)
  return out
}

const concatBytes = (...arrays: Uint8Array[]): Uint8Array => {
  const total = arrays.reduce((sum, a) => sum + a.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const a of arrays) {
    out.set(a, offset)
    offset += a.length
  }
  return out
}

export const buildConnectPacket = (clientId: string): Uint8Array => {
  const protoName = encodeMqttString('MQTT')
  const varHeader = concatBytes(
    protoName,
    new Uint8Array([
      0x04, // Protocol Level 4 (MQTT 3.1.1)
      0x02, // Clean Session
      (KEEPALIVE_SEC >> 8) & 0xff,
      KEEPALIVE_SEC & 0xff,
    ]),
  )
  const payload = encodeMqttString(clientId)
  const remaining = encodeVarInt(varHeader.length + payload.length)
  return concatBytes(new Uint8Array([0x10, ...remaining]), varHeader, payload)
}

export const buildSubscribePacket = (packetId: number, topic: string): Uint8Array => {
  const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])
  const topicBytes = encodeMqttString(topic)
  const qos = new Uint8Array([0x00])
  const remaining = encodeVarInt(varHeader.length + topicBytes.length + qos.length)
  return concatBytes(new Uint8Array([0x82, ...remaining]), varHeader, topicBytes, qos)
}

export const buildPublishPacket = (topic: string, payloadStr: string): Uint8Array => {
  const topicBytes = encodeMqttString(topic)
  const payloadBytes = te.encode(payloadStr)
  const remaining = encodeVarInt(topicBytes.length + payloadBytes.length)
  return concatBytes(new Uint8Array([0x30, ...remaining]), topicBytes, payloadBytes)
}

export const buildPingReqPacket = (): Uint8Array => new Uint8Array([0xc0, 0x00])
export const buildDisconnectPacket = (): Uint8Array => new Uint8Array([0xe0, 0x00])

export const parsePublishPayload = (packet: Uint8Array): { topic: string; payload: string } | null => {
  if (packet.length < 4) return null
  const headerByte = packet[0]
  const qos = (headerByte >> 1) & 0x03
  const varInt = decodeVarInt(packet, 1)
  if (!varInt) return null
  let pos = 1 + varInt.bytesRead
  if (pos + 2 > packet.length) return null
  const topicLen = (packet[pos] << 8) | packet[pos + 1]
  pos += 2
  if (pos + topicLen > packet.length) return null
  const topic = td.decode(packet.subarray(pos, pos + topicLen))
  pos += topicLen
  if (qos > 0) {
    pos += 2 // Skip Packet Identifier for QoS 1/2
  }
  if (pos > packet.length) return null
  const payload = td.decode(packet.subarray(pos))
  return { topic, payload }
}

export const computeTopicHash = async (roomCode: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', te.encode(`securechat-topic-v2.1:${roomCode}`))
  return `sc-v21/${bytesToHex(digest).slice(0, 32)}`
}

// ═══════════════════════════════════════════════════════════════
// HYBRID TRANSPORT: INTERNET RELAY (MQTT over WSS) + LOCAL SYNC
// ═══════════════════════════════════════════════════════════════
interface ChunkBuffer {
  chunks: Array<string | null>
  received: number
  bytes: number
  createdAt: number
}

export interface SecureTransportCallbacks {
  onPacket: (packet: BroadcastPacket) => void
  onStatus: (status: TransportStatus) => void
  onRelayReady?: () => void
  onTransferProgress?: (progress: TransferProgress | null) => void
}

export class SecureTransport {
  private readonly roomCode: string
  private readonly brokers: BrokerEndpoint[]
  private readonly callbacks: SecureTransportCallbacks
  private readonly transportId: string

  private bc: BroadcastChannel | null = null
  private ws: WebSocket | null = null
  private topic = ''
  private closed = false
  private brokerIdx = 0
  private retryDelayMs = 1500
  private relayConnected = false
  private rxBuf: Uint8Array = new Uint8Array(0)
  private packetIdCounter = 1

  private connectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private pongTimer: ReturnType<typeof setTimeout> | null = null
  private chunkSweepTimer: ReturnType<typeof setInterval> | null = null
  private txDrainTimer: ReturnType<typeof setTimeout> | null = null
  private onlineHandler: (() => void) | null = null
  private offlineHandler: (() => void) | null = null
  private visibilityHandler: (() => void) | null = null

  private seenPids = new Set<string>()
  private chunkBuffers = new Map<string, ChunkBuffer>()
  private controlTxQueue: QueuedTxItem[] = []
  private mediaTxQueue: QueuedTxItem[] = []
  private activeMediaCid: string | null = null

  constructor(
    roomCode: string,
    callbacks: SecureTransportCallbacks,
    customBrokerUrl?: string,
  ) {
    this.roomCode = roomCode
    this.callbacks = callbacks
    this.transportId = `tr_${genId()}`
    const trimmed = customBrokerUrl?.trim() || ''
    this.brokers = isValidRelayUrl(trimmed)
      ? [{ name: 'Custom Relay', url: trimmed }, ...DEFAULT_BROKERS]
      : DEFAULT_BROKERS
  }

  async start(): Promise<void> {
    this.topic = await computeTopicHash(this.roomCode)
    if (this.closed) return

    // 1. Background local BroadcastChannel for instant same-browser sync
    try {
      this.bc = new BroadcastChannel(`securechat-v2-${this.roomCode}`)
      this.bc.onmessage = (e: MessageEvent<RawWireMessage | BroadcastPacket>) => {
        if (!e.data) return
        if ('_pid' in e.data || '_chunk' in e.data) {
          this.handleWireMessage(e.data)
        } else {
          this.callbacks.onPacket(e.data)
        }
      }
    } catch {
      this.bc = null
    }

    // Periodic cleanup of incomplete chunks
    this.chunkSweepTimer = setInterval(() => {
      const now = Date.now()
      let swept = false
      for (const [cid, buf] of this.chunkBuffers.entries()) {
        if (now - buf.createdAt > CHUNK_TTL_MS) {
          this.chunkBuffers.delete(cid)
          swept = true
        }
      }
      if (swept && this.chunkBuffers.size === 0 && !this.activeMediaCid) {
        this.callbacks.onTransferProgress?.(null)
      }
    }, 15_000)

    // Reconnect immediately when device switches Wi-Fi/4G or regains network
    this.onlineHandler = () => {
      if (this.closed) return
      if (!this.relayConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.retryDelayMs = 1500
        this.connectNextBroker()
      }
    }
    window.addEventListener('online', this.onlineHandler)

    this.offlineHandler = () => {
      if (this.closed) return
      this.relayConnected = false
      this.callbacks.onTransferProgress?.(null)
      const broker = this.brokers[this.brokerIdx % this.brokers.length]
      this.callbacks.onStatus({
        state: 'reconnecting',
        brokerName: broker.name,
        detail: 'Mất kết nối mạng — đang chờ có mạng trở lại…',
      })
    }
    window.addEventListener('offline', this.offlineHandler)

    // Re-verify relay socket immediately when returning from background/sleep on mobile
    this.visibilityHandler = () => {
      if (this.closed || document.hidden) return
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.retryDelayMs = 1500
        this.connectNextBroker()
      } else if (this.relayConnected) {
        try {
          this.ws.send(buildPingReqPacket())
          if (this.pongTimer) clearTimeout(this.pongTimer)
          const activeWs = this.ws
          this.pongTimer = setTimeout(() => {
            if (!this.closed && this.ws === activeWs) {
              this.retryDelayMs = 1500
              this.connectNextBroker()
            }
          }, 5000)
        } catch {
          this.retryDelayMs = 1500
          this.connectNextBroker()
        }
      }
    }
    document.addEventListener('visibilitychange', this.visibilityHandler)

    // 2. Connect to Public WSS MQTT Relay for cross-device internet communication
    this.connectNextBroker()
  }

  private connectNextBroker(): void {
    if (this.closed) return
    this.cleanupWs()

    const broker = this.brokers[this.brokerIdx % this.brokers.length]
    this.callbacks.onStatus({
      state: 'connecting',
      brokerName: broker.name,
      detail: `Đang kết nối ${broker.name}…`,
    })

    let ws: WebSocket
    try {
      ws = new WebSocket(broker.url, 'mqtt')
      ws.binaryType = 'arraybuffer'
      this.ws = ws
    } catch {
      this.scheduleFailover()
      return
    }

    this.connectTimer = setTimeout(() => {
      if (!this.relayConnected && this.ws === ws) {
        ws.onopen = null
        ws.onmessage = null
        ws.onerror = null
        ws.onclose = null
        this.ws = null
        try {
          ws.close()
        } catch {
          // Ignore
        }
        this.scheduleFailover()
      }
    }, CONNECT_TIMEOUT_MS)

    ws.onopen = () => {
      if (this.closed || this.ws !== ws) return
      const clientId = `sc_${genId().slice(-14)}`
      try {
        ws.send(buildConnectPacket(clientId))
      } catch {
        try {
          ws.close()
        } catch {
          // Ignore
        }
      }
    }

    ws.onmessage = (ev: MessageEvent<ArrayBuffer | Blob>) => {
      if (this.closed || this.ws !== ws) return
      if (ev.data instanceof ArrayBuffer) {
        this.processIncomingBytes(new Uint8Array(ev.data))
      } else if (ev.data instanceof Blob) {
        void ev.data.arrayBuffer().then((ab) => {
          if (!this.closed && this.ws === ws) {
            this.processIncomingBytes(new Uint8Array(ab))
          }
        })
      }
    }

    ws.onerror = () => {
      // onclose will trigger failover
    }

    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return
      const wasConnected = this.relayConnected
      this.relayConnected = false
      this.clearTimers()
      if (wasConnected) {
        this.callbacks.onStatus({
          state: 'reconnecting',
          brokerName: broker.name,
          detail: 'Mất kết nối Relay — đang tự động kết nối lại…',
        })
      }
      this.scheduleFailover()
    }
  }

  private scheduleFailover(): void {
    if (this.closed) return
    this.clearTimers()
    this.brokerIdx = (this.brokerIdx + 1) % this.brokers.length
    const delay = this.retryDelayMs
    this.retryDelayMs = Math.min(this.retryDelayMs * 1.5, 6000)
    this.reconnectTimer = setTimeout(() => {
      this.connectNextBroker()
    }, delay)
  }

  private processIncomingBytes(chunk: Uint8Array): void {
    this.rxBuf = this.rxBuf.length > 0 ? concatBytes(this.rxBuf, chunk) : chunk

    while (this.rxBuf.length >= 2) {
      const varInt = decodeVarInt(this.rxBuf, 1)
      if (!varInt) {
        if (this.rxBuf.length >= 5) {
          this.rxBuf = new Uint8Array(0)
          try {
            this.ws?.close()
          } catch {
            // Ignore
          }
        }
        return
      }
      const totalLen = 1 + varInt.bytesRead + varInt.value
      if (this.rxBuf.length < totalLen) return

      const packet = this.rxBuf.subarray(0, totalLen)
      this.rxBuf = this.rxBuf.length === totalLen ? new Uint8Array(0) : this.rxBuf.subarray(totalLen)
      this.handleMqttPacket(packet)
    }
  }

  private handleMqttPacket(packet: Uint8Array): void {
    const packetType = packet[0] & 0xf0

    if (this.pongTimer) {
      clearTimeout(this.pongTimer)
      this.pongTimer = null
    }

    // PINGRESP (0xD0)
    if (packetType === 0xd0) {
      return
    }

    // CONNACK (0x20)
    if (packetType === 0x20) {
      const returnCode = packet[3] ?? 1
      if (returnCode === 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
        const pid = this.packetIdCounter++ & 0xffff
        try {
          this.ws.send(buildSubscribePacket(pid || 1, this.topic))
        } catch {
          try {
            this.ws.close()
          } catch {
            // Ignore
          }
        }
      } else {
        this.ws?.close()
      }
      return
    }

    // SUBACK (0x90)
    if (packetType === 0x90) {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer)
        this.connectTimer = null
      }
      this.relayConnected = true
      this.retryDelayMs = 1500
      const broker = this.brokers[this.brokerIdx % this.brokers.length]
      this.callbacks.onStatus({
        state: 'connected',
        brokerName: broker.name,
        detail: `Internet Relay (${broker.name})`,
      })

      if (this.pingTimer) clearInterval(this.pingTimer)
      this.pingTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(buildPingReqPacket())
          } catch {
            try {
              this.ws.close()
            } catch {
              // Ignore
            }
            return
          }
          if (this.pongTimer) clearTimeout(this.pongTimer)
          const activeWs = this.ws
          this.pongTimer = setTimeout(() => {
            if (!this.closed && this.ws === activeWs) {
              try {
                activeWs.close()
              } catch {
                // Ignore
              }
            }
          }, PONG_TIMEOUT_MS)
        }
      }, PING_INTERVAL_MS)

      this.scheduleTxDrain()
      this.callbacks.onRelayReady?.()
      return
    }

    // PUBLISH (0x30)
    if (packetType === 0x30) {
      const parsed = parsePublishPayload(packet)
      if (!parsed) return
      try {
        const msg = JSON.parse(parsed.payload) as RawWireMessage
        this.handleWireMessage(msg)
      } catch {
        // Ignore malformed packets from unrelated clients
      }
    }
  }

  private handleWireMessage(msg: RawWireMessage): void {
    if (!msg || typeof msg !== 'object') return
    if (msg._sid === this.transportId) return

    if ('_chunk' in msg && msg._chunk) {
      if (msg._n <= 0 || msg._n > MAX_CHUNKS_PER_MSG || msg._i < 0 || msg._i >= msg._n) return
      let buf = this.chunkBuffers.get(msg._cid)
      if (!buf) {
        if (this.chunkBuffers.size >= MAX_CHUNK_BUFFERS) {
          const oldestCid = this.chunkBuffers.keys().next().value
          if (oldestCid) this.chunkBuffers.delete(oldestCid)
        }
        buf = { chunks: new Array<string | null>(msg._n).fill(null), received: 0, bytes: 0, createdAt: Date.now() }
        this.chunkBuffers.set(msg._cid, buf)
      }
      if (buf.chunks[msg._i] === null) {
        buf.chunks[msg._i] = msg._d
        buf.received++
        buf.bytes += msg._d.length
      }
      if (buf.received === msg._n) {
        const fullJson = buf.chunks.join('')
        this.chunkBuffers.delete(msg._cid)
        if (!this.activeMediaCid) {
          this.callbacks.onTransferProgress?.(null)
        }
        try {
          const assembled = JSON.parse(fullJson) as WireEnvelope
          this.deliverEnvelope(assembled)
        } catch {
          // Ignore corrupted reassembly
        }
      } else if (msg._n >= 3) {
        this.callbacks.onTransferProgress?.({
          id: msg._cid,
          direction: 'receive',
          current: buf.received,
          total: msg._n,
          bytes: buf.bytes,
        })
      }
      return
    }

    if ('_pid' in msg) {
      this.deliverEnvelope(msg)
    }
  }

  private deliverEnvelope(env: WireEnvelope): void {
    if (!env._pid || !env._p) return
    if (env._sid === this.transportId) return
    if (this.seenPids.has(env._pid)) return

    if (this.seenPids.size >= MAX_DEDUP_IDS) {
      const oldest = this.seenPids.values().next().value
      if (oldest) this.seenPids.delete(oldest)
    }
    this.seenPids.add(env._pid)
    this.callbacks.onPacket(env._p)
  }

  private hasPendingTx(): boolean {
    return this.controlTxQueue.length > 0 || this.mediaTxQueue.length > 0
  }

  private scheduleTxDrain(delayMs = 0): void {
    if (this.closed || this.txDrainTimer || !this.hasPendingTx()) return
    this.txDrainTimer = setTimeout(() => {
      this.txDrainTimer = null
      this.drainTxQueue()
    }, delayMs)
  }

  private drainTxQueue(): void {
    if (this.closed || !this.hasPendingTx()) return
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.relayConnected) return

    // Respect WebSocket send buffer backpressure to avoid broker disconnects on large files/videos
    if (this.ws.bufferedAmount > WS_BACKPRESSURE_BYTES) {
      this.scheduleTxDrain(45)
      return
    }

    // Always prioritize small control packets (PING/PONG/PRESENCE/ACK/text) over media chunks
    const isControl = this.controlTxQueue.length > 0
    const item = isControl ? this.controlTxQueue.shift() : this.mediaTxQueue.shift()
    if (!item) return

    try {
      this.ws.send(buildPublishPacket(this.topic, item.payloadStr))
      if (item.progress) {
        this.activeMediaCid = item.progress.current >= item.progress.total ? null : item.progress.id
        if (item.progress.current >= item.progress.total) {
          this.callbacks.onTransferProgress?.(null)
        } else {
          this.callbacks.onTransferProgress?.(item.progress)
        }
      }
    } catch {
      if (isControl) this.controlTxQueue.unshift(item)
      else this.mediaTxQueue.unshift(item)
      return
    }

    if (this.hasPendingTx()) {
      const nextDelay = this.controlTxQueue.length > 0 ? 4 : CHUNK_PACE_MS
      this.scheduleTxDrain(nextDelay)
    }
  }

  private enqueueTx(item: QueuedTxItem, isMediaChunk = false): void {
    if (isMediaChunk) {
      if (this.mediaTxQueue.length >= MAX_PENDING_QUEUE) {
        const oldestCid = this.mediaTxQueue[0]?.progress?.id
        if (oldestCid) {
          this.mediaTxQueue = this.mediaTxQueue.filter((q) => q.progress?.id !== oldestCid)
        } else {
          this.mediaTxQueue.shift()
        }
      }
      this.mediaTxQueue.push(item)
    } else {
      if (this.controlTxQueue.length >= 400) {
        this.controlTxQueue.shift()
      }
      this.controlTxQueue.push(item)
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.relayConnected) {
      if (!this.txDrainTimer && !isMediaChunk && this.controlTxQueue.length === 1) {
        this.drainTxQueue()
      } else {
        this.scheduleTxDrain(0)
      }
    }
  }

  cancelActiveMediaTransfer(): boolean {
    if (this.mediaTxQueue.length === 0 && !this.activeMediaCid) return false
    const targetCid = this.activeMediaCid || this.mediaTxQueue[0]?.progress?.id
    if (targetCid) {
      this.mediaTxQueue = this.mediaTxQueue.filter((q) => q.progress?.id !== targetCid)
    } else {
      this.mediaTxQueue = []
    }
    this.activeMediaCid = null
    this.callbacks.onTransferProgress?.(null)
    if (this.mediaTxQueue.length > 0 && this.relayConnected) {
      this.scheduleTxDrain(CHUNK_PACE_MS)
    }
    return true
  }

  send(packet: BroadcastPacket): void {
    if (this.closed) return
    const env: WireEnvelope = {
      _pid: genId(),
      _sid: this.transportId,
      _p: packet,
    }

    // 1. Local sync
    if (this.bc) {
      try {
        this.bc.postMessage(env)
      } catch {
        // Ignore if closed
      }
    }

    // 2. Internet Relay (with automatic paced chunking if > 32 KB)
    const raw = JSON.stringify(env)
    if (raw.length <= CHUNK_SIZE) {
      this.enqueueTx({ payloadStr: raw })
      return
    }

    const totalChunks = Math.ceil(raw.length / CHUNK_SIZE)
    const cid = genId()
    for (let i = 0; i < totalChunks; i++) {
      const chunkMsg: ChunkEnvelope = {
        _chunk: true,
        _cid: cid,
        _sid: this.transportId,
        _i: i,
        _n: totalChunks,
        _d: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      }
      this.enqueueTx(
        {
          payloadStr: JSON.stringify(chunkMsg),
          progress:
            totalChunks >= 3
              ? {
                  id: cid,
                  direction: 'send',
                  current: i + 1,
                  total: totalChunks,
                  bytes: raw.length,
                }
              : undefined,
        },
        true,
      )
    }
  }

  private clearTimers(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer)
      this.connectTimer = null
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    if (this.pongTimer) {
      clearTimeout(this.pongTimer)
      this.pongTimer = null
    }
    if (this.txDrainTimer) {
      clearTimeout(this.txDrainTimer)
      this.txDrainTimer = null
    }
  }

  private cleanupWs(): void {
    this.clearTimers()
    if (this.ws) {
      const oldWs = this.ws
      this.ws = null
      oldWs.onopen = null
      oldWs.onmessage = null
      oldWs.onerror = null
      oldWs.onclose = null
      try {
        if (oldWs.readyState === WebSocket.OPEN) {
          oldWs.send(buildDisconnectPacket())
        }
        oldWs.close()
      } catch {
        // Ignore
      }
    }
    this.rxBuf = new Uint8Array(0)
    this.relayConnected = false
    if (this.activeMediaCid) {
      // Discard orphaned tail chunks of an interrupted transfer so a new broker doesn't receive half a file
      this.mediaTxQueue = this.mediaTxQueue.filter((q) => q.progress?.id !== this.activeMediaCid)
      this.activeMediaCid = null
    }
    if (this.mediaTxQueue.length > 0 || this.chunkBuffers.size > 0) {
      this.callbacks.onTransferProgress?.(null)
    }
  }

  close(): void {
    this.closed = true
    this.cleanupWs()
    if (this.onlineHandler) {
      window.removeEventListener('online', this.onlineHandler)
      this.onlineHandler = null
    }
    if (this.offlineHandler) {
      window.removeEventListener('offline', this.offlineHandler)
      this.offlineHandler = null
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler)
      this.visibilityHandler = null
    }
    if (this.chunkSweepTimer) {
      clearInterval(this.chunkSweepTimer)
      this.chunkSweepTimer = null
    }
    if (this.bc) {
      try {
        this.bc.close()
      } catch {
        // Ignore
      }
      this.bc = null
    }
    this.chunkBuffers.clear()
    this.controlTxQueue = []
    this.mediaTxQueue = []
    this.activeMediaCid = null
    this.callbacks.onTransferProgress?.(null)
  }
}
