import { useEffect, useState } from 'react'
import type { ChatMessage, EmojiItem, FilePayload, ImagePayload, LogType, VoicePayload } from './types'

export const EMOJI_LIST: EmojiItem[] = [
  { e: '👍', k: 'like ok good tot dong y thumbs up' },
  { e: '❤️', k: 'heart love tim yeu thich' },
  { e: '😂', k: 'laugh haha cuoi vui lol' },
  { e: '😮', k: 'wow ngac nhien omg surprised' },
  { e: '😢', k: 'sad cry buon khoc' },
  { e: '🔥', k: 'fire hot lua chay dinh' },
  { e: '🎉', k: 'party chuc mung celebrate' },
  { e: '👀', k: 'eyes look xem nhin' },
  { e: '🤔', k: 'think nghi suy nghi hmm' },
  { e: '💯', k: '100 perfect chuan diem' },
  { e: '🫡', k: 'salute chao san sang ro' },
  { e: '🙏', k: 'thanks cam on please pray' },
  { e: '✨', k: 'sparkle dep tuyet magic' },
  { e: '💪', k: 'strong co len muscle' },
  { e: '🤝', k: 'deal handshake hop tac' },
  { e: '⚡', k: 'fast flash nhanh dien' },
  { e: '🔒', k: 'lock secure bao mat khoa' },
  { e: '🛡️', k: 'shield protect bao ve' },
  { e: '😎', k: 'cool ngau sunglasses' },
  { e: '🥳', k: 'celebrate tiec vui' },
]

export const LOGCOL: Record<LogType, [string, string, string]> = {
  error: ['#FCEBEB', '#A32D2D', '#F09595'],
  warning: ['#FAEEDA', '#854F0B', '#EF9F27'],
  success: ['#E1F5EE', '#0F6E56', '#5DCAA5'],
  info: ['var(--sc-bg2)', 'var(--sc-text2)', 'var(--sc-border2)'],
}

export const QUICK_MSGS: string[] = [
  '👋 Xin chào! Kênh bảo mật đã sẵn sàng.',
  '🔒 Mọi tin nhắn đều được mã hóa AES-256-GCM.',
  '✅ So sánh Safety Number để xác minh danh tính nhé!',
  '🔄 Đề xuất xoay khóa PFS sau 5 phút.',
  '🛡️ Kênh an toàn, trao đổi tự do!',
]

export const DECOY_REPLIES: string[] = [
  'Ok nha, lát mình qua liền!',
  'Haha nghe hợp lý đó 👍',
  'Quán đó hôm nay có đông không?',
  'Nhớ mang theo áo khoác nha, trời hơi mát.',
  'Chốt vậy đi! Hẹn gặp lát nữa.',
]

export const createDecoyMessages = (): ChatMessage[] => [
  {
    id: 'd1',
    sender: 'Agent-DECOY',
    plainText: 'Hôm nay đi ăn trưa ở đâu nhỉ?',
    time: new Date(Date.now() - 300_000),
    sigOk: true,
    reactions: {},
    read: true,
    delivered: true,
    destroyed: false,
    edited: false,
    seq: 1,
  },
  {
    id: 'd2',
    sender: 'me-decoy',
    plainText: 'Mình đề xuất quán bún bò góc phố nhé, ngon lắm!',
    time: new Date(Date.now() - 250_000),
    sigOk: true,
    reactions: {},
    read: true,
    delivered: true,
    destroyed: false,
    edited: false,
    seq: 2,
  },
  {
    id: 'd3',
    sender: 'Agent-DECOY',
    plainText: 'Ok! Mấy giờ? Mình bận họp đến 12h.',
    time: new Date(Date.now() - 200_000),
    sigOk: true,
    reactions: {},
    read: true,
    delivered: true,
    destroyed: false,
    edited: false,
    seq: 3,
  },
  {
    id: 'd4',
    sender: 'me-decoy',
    plainText: '12h30 nha, đợi mình một tý.',
    time: new Date(Date.now() - 150_000),
    sigOk: true,
    reactions: {},
    read: true,
    delivered: true,
    destroyed: false,
    edited: false,
    seq: 4,
  },
  {
    id: 'd5',
    sender: 'Agent-DECOY',
    plainText: '👍 Deal!',
    time: new Date(Date.now() - 100_000),
    sigOk: true,
    reactions: { '👍': ['me-decoy'] },
    read: true,
    delivered: true,
    destroyed: false,
    edited: false,
    seq: 5,
  },
]

const AGENT_PALETTES = [
  { bg: 'linear-gradient(135deg,#B5D4F4,#85B7EB)', c: '#0C447C' },
  { bg: 'linear-gradient(135deg,#B8EDD5,#5DCAA5)', c: '#0F6E56' },
  { bg: 'linear-gradient(135deg,#CECBF6,#AFA9EC)', c: '#3C3489' },
  { bg: 'linear-gradient(135deg,#FAD4A4,#EF9F27)', c: '#854F0B' },
  { bg: 'linear-gradient(135deg,#F4B5C2,#EB8598)', c: '#7C0C2D' },
  { bg: 'linear-gradient(135deg,#B5E8F4,#85D3EB)', c: '#0C5E7C' },
  { bg: 'linear-gradient(135deg,#D4F4B5,#A5CA5D)', c: '#3A6E0F' },
  { bg: 'linear-gradient(135deg,#F4D4B5,#EBA985)', c: '#7C4A0C' },
]

export const hashStr = (s: string): number => {
  let h = 0
  for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

export const agentPal = (id: string) => AGENT_PALETTES[hashStr(id) % AGENT_PALETTES.length]
export const agentInit = (id: string): string => (id ? id.replace('Agent-', '').slice(0, 4) : '??')

export const DARK_THEME: Record<string, string> = {
  '--sc-bg1': '#181816',
  '--sc-bg2': '#22211E',
  '--sc-bg3': '#2B2A26',
  '--sc-text1': '#F0EFE9',
  '--sc-text2': '#A5A39C',
  '--sc-text3': '#72706A',
  '--sc-border1': 'rgba(255,255,255,0.12)',
  '--sc-border2': 'rgba(255,255,255,0.08)',
  '--sc-border3': 'rgba(255,255,255,0.04)',
  '--sc-shadow': 'rgba(0,0,0,0.55)',
  '--font-sans': "'Inter','SF Pro Text',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
}

export const LIGHT_THEME: Record<string, string> = {
  '--sc-bg1': '#FFFFFF',
  '--sc-bg2': '#F6F5F1',
  '--sc-bg3': '#ECEBE6',
  '--sc-text1': '#1A1917',
  '--sc-text2': '#5B5A55',
  '--sc-text3': '#8E8C86',
  '--sc-border1': 'rgba(0,0,0,0.11)',
  '--sc-border2': 'rgba(0,0,0,0.07)',
  '--sc-border3': 'rgba(0,0,0,0.04)',
  '--sc-shadow': 'rgba(0,0,0,0.12)',
  '--font-sans': "'Inter','SF Pro Text',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
}

export const toRelTime = (t: Date | string | number): string => {
  const date = t instanceof Date ? t : new Date(t)
  const s = Math.floor((Date.now() - date.getTime()) / 1000)
  if (s < 8) return 'vừa xong'
  if (s < 60) return `${s}s trước`
  if (s < 3600) return `${Math.floor(s / 60)}ph trước`
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}

export const isSafeUrl = (url: string): boolean => /^https?:\/\//i.test(url)

export const isImagePayload = (t?: string): ImagePayload | null => {
  if (!t || !t.startsWith('{')) return null
  try {
    const p = JSON.parse(t) as Partial<ImagePayload>
    return p.type === 'image' && typeof p.data === 'string' && p.data.startsWith('data:image/')
      ? (p as ImagePayload)
      : null
  } catch {
    return null
  }
}

export const isVoicePayload = (t?: string): VoicePayload | null => {
  if (!t || !t.startsWith('{')) return null
  try {
    const p = JSON.parse(t) as Partial<VoicePayload>
    return p.type === 'voice' && typeof p.data === 'string' && p.data.startsWith('data:audio/')
      ? (p as VoicePayload)
      : null
  } catch {
    return null
  }
}

export const isFilePayload = (t?: string): FilePayload | null => {
  if (!t || !t.startsWith('{')) return null
  try {
    const p = JSON.parse(t) as Partial<FilePayload>
    return p.type === 'file' && typeof p.data === 'string' && p.data.startsWith('data:')
      ? (p as FilePayload)
      : null
  } catch {
    return null
  }
}

export const summarizeMessageText = (plainText: string, maxLen = 100): string => {
  const img = isImagePayload(plainText)
  if (img) return `[🖼 Hình ảnh: ${img.name || 'image'}]`
  const voice = isVoicePayload(plainText)
  if (voice) return `[🎙 Tin nhắn thoại ${fmtDur(voice.duration || 0)}]`
  const file = isFilePayload(plainText)
  if (file) return `[📎 File: ${file.name || 'file'} (${fmtBytes(file.size || 0)})]`
  return plainText.length > maxLen ? `${plainText.slice(0, maxLen)}…` : plainText
}

export const fmtBytes = (b: number): string =>
  b < 1024 ? `${b}B` : b < 1048576 ? `${(b / 1024).toFixed(1)}KB` : `${(b / 1048576).toFixed(1)}MB`

export const fmtDur = (s: number): string => {
  const sec = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0))
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

export const compressImageFile = (
  file: File,
  maxDim = 1600,
  targetBytes = 2.5 * 1024 * 1024,
): Promise<{ data: string; size: number; type: string; compressed: boolean }> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh'))
    reader.onload = (ev) => {
      const rawData = typeof ev.target?.result === 'string' ? ev.target.result : ''
      if (!rawData) {
        reject(new Error('Dữ liệu hình ảnh trống'))
        return
      }
      if (file.size <= targetBytes || file.type === 'image/gif') {
        resolve({ data: rawData, size: file.size, type: file.type, compressed: false })
        return
      }
      const img = new Image()
      img.onerror = () => reject(new Error('Không thể giải mã hình ảnh để nén'))
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve({ data: rawData, size: file.size, type: file.type, compressed: false })
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        let quality = 0.84
        let out = canvas.toDataURL('image/jpeg', quality)
        while (out.length * 0.75 > targetBytes && quality > 0.45) {
          quality -= 0.12
          out = canvas.toDataURL('image/jpeg', quality)
        }
        const approxBytes = Math.round((out.length - out.indexOf(',') - 1) * 0.75)
        resolve({ data: out, size: approxBytes, type: 'image/jpeg', compressed: true })
      }
      img.src = rawData
    }
    reader.readAsDataURL(file)
  })

// ── Lazy global clock (only runs while subscribers exist) ──
const clockSubs = new Set<() => void>()
let clockInterval: ReturnType<typeof setInterval> | null = null

export const useGlobalClock = (): void => {
  const [, tick] = useState(0)
  useEffect(() => {
    const fn = () => tick((n) => n + 1)
    clockSubs.add(fn)
    if (!clockInterval) {
      clockInterval = setInterval(() => clockSubs.forEach((cb) => cb()), 20000)
    }
    return () => {
      clockSubs.delete(fn)
      if (clockSubs.size === 0 && clockInterval) {
        clearInterval(clockInterval)
        clockInterval = null
      }
    }
  }, [])
}

// ── Web Audio singleton (avoids leaking AudioContext instances) ──
let sharedAudioCtx: AudioContext | null = null

const getAudioCtx = (): AudioContext | null => {
  try {
    if (!sharedAudioCtx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtor) return null
      sharedAudioCtx = new AudioCtor()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume()
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export const playBeep = (freq = 880, dur = 0.1, vol = 0.1): void => {
  const ctx = getAudioCtx()
  if (!ctx) return
  try {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.connect(g)
    g.connect(ctx.destination)
    o.frequency.value = freq
    o.type = 'sine'
    g.gain.setValueAtTime(vol, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur)
    o.start()
    o.stop(ctx.currentTime + dur + 0.04)
  } catch {
    // Ignore audio policy errors when tab has not been interacted with
  }
}

export const playConnect = (): void => {
  playBeep(880, 0.08, 0.09)
  setTimeout(() => playBeep(1100, 0.08, 0.09), 100)
}
export const playMsg = (): void => playBeep(1040, 0.09, 0.07)
export const playError = (): void => playBeep(220, 0.2, 0.1)
export const playPanic = (): void => {
  playBeep(220, 0.12, 0.18)
  setTimeout(() => playBeep(180, 0.12, 0.18), 120)
}

export const safeStorageGet = (key: string, session = false): string | null => {
  try {
    return (session ? sessionStorage : localStorage).getItem(key)
  } catch {
    return null
  }
}

export const safeStorageSet = (key: string, val: string, session = false): void => {
  try {
    ;(session ? sessionStorage : localStorage).setItem(key, val)
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export const safeStorageRemove = (key: string, session = false): void => {
  try {
    ;(session ? sessionStorage : localStorage).removeItem(key)
  } catch {
    // Ignore storage restrictions
  }
}

export const copyText = async (text: string): Promise<boolean> => {
  if (!text) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
