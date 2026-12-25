import type { KeyBundle, PeerInfo, SafetyNumberInfo } from './types'

const ENC = new TextEncoder()
const DEC = new TextDecoder()

const SAS_EMOJIS = [
  '🔒', '🛡️', '🔑', '🌿', '🦊', '🐬', '⚡', '🌙',
  '🔥', '💎', '🧭', '🦉', '🌊', '🍀', '🎯', '🪐',
  '🦅', '🐝', '🌋', '🏔️', '🧲', '🪁', '🧊', '🌵',
  '🐋', '🦋', '🔮', '⚓', '🧬', '🛰️', '🌈', '⭐',
]

export const toHex = (buf: ArrayBuffer | Uint8Array): string =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')

export const fromHex = (hex: string): Uint8Array<ArrayBuffer> => {
  const clean = (hex || '').trim()
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex string')
  }
  const bytes = new Uint8Array(new ArrayBuffer(clean.length / 2))
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

export const rng = (n = 12): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)))

export const genId = (): string => `${Date.now()}-${toHex(rng(4))}`

export const genRoom = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = rng(6)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export const normalizeRoomCode = (raw: string): string =>
  raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)

export const fingerprint = async (pk: CryptoKey): Promise<string> => {
  const raw = await crypto.subtle.exportKey('raw', pk)
  const h = toHex(await crypto.subtle.digest('SHA-256', raw))
  return `${h.slice(0, 4)}:${h.slice(4, 8)}:${h.slice(8, 12)}:${h.slice(12, 16)}`.toUpperCase()
}

export const exportPubKey = async (key: CryptoKey): Promise<string> =>
  toHex(await crypto.subtle.exportKey('raw', key))

export const importECDHPubKey = async (hex: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', fromHex(hex), { name: 'ECDH', namedCurve: 'P-256' }, true, [])

export const importECDSAPubKey = async (hex: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', fromHex(hex), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])

export const deriveAgentId = async (ecdhPubKey: CryptoKey): Promise<string> => {
  const raw = await crypto.subtle.exportKey('raw', ecdhPubKey)
  const hash = toHex(await crypto.subtle.digest('SHA-256', raw))
  return `Agent-${hash.slice(0, 6).toUpperCase()}`
}

export const generateMyKeys = async (): Promise<KeyBundle> => {
  const [ecdh, ecdsa] = await Promise.all([
    crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
  ])
  const [ecdhPubHex, ecdsaPubHex, fp, agentId] = await Promise.all([
    exportPubKey(ecdh.publicKey),
    exportPubKey(ecdsa.publicKey),
    fingerprint(ecdh.publicKey),
    deriveAgentId(ecdh.publicKey),
  ])
  return {
    ecdh,
    ecdsa,
    ecdhPubHex,
    ecdsaPubHex,
    fp,
    sid: toHex(rng(6)).toUpperCase(),
    agentId,
  }
}

/**
 * NIST SP 800-56A compliant key derivation:
 * ECDH P-256 shared secret -> HKDF-SHA-256 (salted by room code) -> AES-256-GCM key.
 */
export const deriveSharedKey = async (
  myPriv: CryptoKey,
  theirECDHPubHex: string,
  roomCode: string,
): Promise<CryptoKey> => {
  const pub = await importECDHPubKey(theirECDHPubHex)
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, myPriv, 256)
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: ENC.encode(`SecureChat-v2-salt:${roomCode}`),
      info: ENC.encode('SecureChat-AES-256-GCM-E2E'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * Group E2E key derivation (Epoch 0):
 * PBKDF2-SHA-256 (100,000 iterations) from room code + optional group passphrase -> AES-256-GCM key.
 */
export const deriveGroupKey = async (
  roomCode: string,
  passphrase = '',
): Promise<CryptoKey> => {
  const secretMaterial = `${roomCode}::${passphrase.trim()}`
  const baseKey = await crypto.subtle.importKey('raw', ENC.encode(secretMaterial), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: ENC.encode(`SecureChat-v2.8-group-salt:${roomCode}`),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * Group PFS key derivation (Epoch >= 1):
 * HKDF-SHA-256 from freshly rotated 256-bit random epoch secret -> AES-256-GCM key.
 */
export const deriveGroupEpochKey = async (
  secretHex: string,
  roomCode: string,
  epoch: number,
): Promise<CryptoKey> => {
  const hkdfKey = await crypto.subtle.importKey('raw', fromHex(secretHex), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: ENC.encode(`SecureChat-group-epoch:${roomCode}:${epoch}`),
      info: ENC.encode('SecureChat-Group-AES-256-GCM'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export const buildGroupKeyRotateInput = (
  room: string,
  sender: string,
  keyEpoch: number,
  sid: string,
  recipientIds: string[],
): string => `GROUP_KEY_ROTATE|${room}|${sender}|${keyEpoch}|${sid}|${[...recipientIds].sort().join(',')}`

/**
 * Computes a symmetric Shared Safety Number (SAS) identical on both peers' devices
 * by canonically sorting both ECDH and ECDSA public keys before hashing with SHA-256.
 */
export const computeSafetyNumber = async (
  myKeys: KeyBundle,
  peerInfo: PeerInfo,
  roomCode: string,
): Promise<SafetyNumberInfo> => {
  const ecdhPair = [myKeys.ecdhPubHex, peerInfo.ecdhPubHex].sort().join('|')
  const ecdsaPair = [myKeys.ecdsaPubHex, peerInfo.ecdsaPubHex].sort().join('|')
  const material = `SAS-v2|${roomCode}|${ecdhPair}|${ecdsaPair}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', ENC.encode(material)))
  const hexHash = toHex(digest).toUpperCase()
  const blocks: string[] = []
  for (let i = 0; i < 8; i++) {
    blocks.push(hexHash.slice(i * 4, i * 4 + 4))
  }
  const emojis: string[] = []
  for (let i = 0; i < 6; i++) {
    emojis.push(SAS_EMOJIS[digest[i] % SAS_EMOJIS.length])
  }
  return {
    numericCode: `${blocks.slice(0, 4).join(' ')}\n${blocks.slice(4, 8).join(' ')}`,
    emojis,
    hexHash,
  }
}

export const buildAAD = (room: string, sender: string, id: string, seq: number): string =>
  `${room}|${sender}|${id}|${seq}`

export const buildSignatureInput = (iv: string, ct: string, aad: string): string =>
  `${aad}|${iv}|${ct}`

export const buildKeyRotateInput = (
  room: string,
  sender: string,
  ecdhPubHex: string,
  ecdsaPubHex: string,
  keyEpoch: number,
  sid: string,
): string => `KEY_ROTATE|${room}|${sender}|${keyEpoch}|${sid}|${ecdhPubHex}|${ecdsaPubHex}`

export const encryptAES = async (
  text: string,
  key: CryptoKey,
  aad?: string,
): Promise<{ iv: string; ct: string; bytes: number }> => {
  const iv = rng(12)
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: ENC.encode(aad) }
    : { name: 'AES-GCM', iv }
  const ct = await crypto.subtle.encrypt(params, key, ENC.encode(text))
  return { iv: toHex(iv), ct: toHex(ct), bytes: ct.byteLength }
}

export const decryptAES = async (
  ivHex: string,
  ctHex: string,
  key: CryptoKey,
  aad?: string,
): Promise<string> => {
  const iv = fromHex(ivHex)
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: ENC.encode(aad) }
    : { name: 'AES-GCM', iv }
  const pt = await crypto.subtle.decrypt(params, key, fromHex(ctHex))
  return DEC.decode(pt)
}

export const signECDSA = async (data: string, privKey: CryptoKey): Promise<string> =>
  toHex(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privKey, ENC.encode(data)))

export const verifyECDSA = async (
  data: string,
  sigHex: string,
  pubKey: CryptoKey,
): Promise<boolean> => {
  try {
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      fromHex(sigHex),
      ENC.encode(data),
    )
  } catch {
    return false
  }
}

export const hashDecoyPhrase = async (phrase: string): Promise<string> => {
  const norm = normalizeRoomCode(phrase)
  if (!norm) return ''
  const digest = await crypto.subtle.digest('SHA-256', ENC.encode(`SecureChat-decoy:${norm}`))
  return toHex(digest)
}

export const tamperHex = (hex: string): string => {
  if (!hex || hex.length < 2) return hex
  const arr = hex.split('')
  const mid = Math.floor(arr.length / 2)
  const nibble = parseInt(arr[mid], 16)
  arr[mid] = ((Number.isNaN(nibble) ? 0 : nibble) ^ 0xf).toString(16)
  return arr.join('')
}
