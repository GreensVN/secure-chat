import { normalizeRoomCode } from './crypto'
import type { ChatMessage, ChatMode } from './types'
import { safeStorageGet } from './utils'

export const MAX_SEEN_IDS = 2000
export const MAX_PENDING_FILES = 6
export const MAX_FILE_BYTES = 12 * 1024 * 1024
export const MAX_VIDEO_BYTES = 16 * 1024 * 1024
export const MAX_IMAGE_RAW_BYTES = 25 * 1024 * 1024
export const MAX_IMAGE_FINAL_BYTES = 5 * 1024 * 1024

export const scrubMessage = (m: ChatMessage): ChatMessage => ({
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

export const getInitialRoomFromUrl = (): string => {
  try {
    const params = new URLSearchParams(window.location.search)
    return normalizeRoomCode(params.get('room') || '')
  } catch {
    return ''
  }
}

export const getInitialChatMode = (): ChatMode => {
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

export const getDateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const formatDateDivider = (d: Date): string => {
  const now = new Date()
  if (getDateKey(d) === getDateKey(now)) return 'Hôm nay'
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (getDateKey(d) === getDateKey(yesterday)) return 'Hôm qua'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export const getInitialDarkMode = (): boolean => {
  const saved = safeStorageGet('sc-dark')
  if (saved === '1') return true
  if (saved === '0') return false
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

export const toggleReactionMap = (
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
