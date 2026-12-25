import { useEffect, useMemo, useState } from 'react'
import type { ChatMessage, EmojiItem, FilePayload, ImagePayload, LogType, VideoPayload, VoicePayload } from './types'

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
  '--sc-bg1': '#14181D',
  '--sc-bg2': '#1B2129',
  '--sc-bg3': '#242C36',
  '--sc-chat-bg': '#0F1318',
  '--sc-chat-dot': 'rgba(255,255,255,0.04)',
  '--sc-bubble-in': '#1E2630',
  '--sc-accent': '#10B981',
  '--sc-accent-soft': 'rgba(16,185,129,0.16)',
  '--sc-accent-ring': 'rgba(16,185,129,0.22)',
  '--sc-text1': '#F1F5F9',
  '--sc-text2': '#94A3B8',
  '--sc-text3': '#64748B',
  '--sc-border1': 'rgba(255,255,255,0.11)',
  '--sc-border2': 'rgba(255,255,255,0.07)',
  '--sc-border3': 'rgba(255,255,255,0.04)',
  '--sc-shadow': 'rgba(0,0,0,0.58)',
  '--font-sans': "'Inter','SF Pro Text',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
}

export const LIGHT_THEME: Record<string, string> = {
  '--sc-bg1': '#FFFFFF',
  '--sc-bg2': '#F8FAFC',
  '--sc-bg3': '#EEF2F6',
  '--sc-chat-bg': '#F1F5F9',
  '--sc-chat-dot': 'rgba(15,23,42,0.055)',
  '--sc-bubble-in': '#FFFFFF',
  '--sc-accent': '#059669',
  '--sc-accent-soft': 'rgba(16,185,129,0.12)',
  '--sc-accent-ring': 'rgba(16,185,129,0.18)',
  '--sc-text1': '#0F172A',
  '--sc-text2': '#475569',
  '--sc-text3': '#94A3B8',
  '--sc-border1': 'rgba(15,23,42,0.11)',
  '--sc-border2': 'rgba(15,23,42,0.07)',
  '--sc-border3': 'rgba(15,23,42,0.04)',
  '--sc-shadow': 'rgba(15,23,42,0.12)',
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

const hasControlChars = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

export const isSafeUrl = (url: string): boolean => {
  const trimmed = url.trim()
  return /^https?:\/\/\S+$/i.test(trimmed) && !hasControlChars(trimmed)
}

const EXT_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  zip: 'application/zip',
}

export const inferMimeFromFilename = (name: string, fallbackMime?: string): string => {
  const m = (fallbackMime || '').trim().toLowerCase()
  if (m && m !== 'application/octet-stream') return m
  const ext = (name.split('.').pop() || '').toLowerCase()
  return EXT_MIME_MAP[ext] || m || 'application/octet-stream'
}

export const isRasterImageFile = (file: File): boolean => {
  const mime = inferMimeFromFilename(file.name || '', file.type)
  return mime.startsWith('image/') && mime !== 'image/svg+xml'
}

export const isVideoFile = (file: File): boolean => {
  const mime = inferMimeFromFilename(file.name || '', file.type)
  return mime.startsWith('video/')
}

export const replaceExtForMime = (filename: string, mime: string): string => {
  const extMap: Record<string, string> = {
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
  }
  const targetExt = extMap[mime.toLowerCase()]
  if (!targetExt) return filename
  const clean = filename || `image.${targetExt}`
  const dot = clean.lastIndexOf('.')
  if (dot > 0 && dot < clean.length - 1) {
    return `${clean.slice(0, dot)}.${targetExt}`
  }
  return `${clean}.${targetExt}`
}

export const isImagePayload = (t?: string): ImagePayload | null => {
  if (!t || !t.startsWith('{')) return null
  try {
    const p = JSON.parse(t) as Partial<ImagePayload>
    return p.type === 'image' &&
      typeof p.data === 'string' &&
      p.data.startsWith('data:image/') &&
      !p.data.startsWith('data:image/svg+xml')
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

export const isVideoPayload = (t?: string): VideoPayload | null => {
  if (!t || !t.startsWith('{')) return null
  try {
    const p = JSON.parse(t) as Partial<VideoPayload>
    return p.type === 'video' && typeof p.data === 'string' && p.data.startsWith('data:')
      ? (p as VideoPayload)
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
  if (img) {
    const base = `[🖼 Hình ảnh: ${img.name || 'image'}]`
    const full = img.caption ? `${base} ${img.caption}` : base
    return full.length > maxLen ? `${full.slice(0, maxLen)}…` : full
  }
  const vid = isVideoPayload(plainText)
  if (vid) {
    const meta = [vid.duration ? fmtDur(vid.duration) : '', vid.size ? fmtBytes(vid.size) : ''].filter(Boolean).join(' · ')
    const base = `[🎬 Video: ${vid.name || 'video'}${meta ? ` (${meta})` : ''}]`
    const full = vid.caption ? `${base} ${vid.caption}` : base
    return full.length > maxLen ? `${full.slice(0, maxLen)}…` : full
  }
  const voice = isVoicePayload(plainText)
  if (voice) return `[🎙 Tin nhắn thoại ${fmtDur(voice.duration || 0)}]`
  const file = isFilePayload(plainText)
  if (file) {
    const base = `[📎 File: ${file.name || 'file'} (${fmtBytes(file.size || 0)})]`
    const full = file.caption ? `${base} ${file.caption}` : base
    return full.length > maxLen ? `${full.slice(0, maxLen)}…` : full
  }
  return plainText.length > maxLen ? `${plainText.slice(0, maxLen)}…` : plainText
}

export const fmtBytes = (b: number): string =>
  b < 1024 ? `${b}B` : b < 1048576 ? `${(b / 1024).toFixed(1)}KB` : `${(b / 1048576).toFixed(1)}MB`

export const fmtDur = (s: number): string => {
  const sec = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0))
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

export const getFileMeta = (name: string, mime: string): { icon: string; label: string } => {
  const ext = (name.split('.').pop() || '').toLowerCase()
  const m = (mime || '').toLowerCase()
  if (m === 'application/pdf' || ext === 'pdf') return { icon: '📕', label: 'PDF' }
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext) || m.includes('wordprocessingml') || m === 'application/msword') {
    return { icon: '📘', label: 'Word' }
  }
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext) || m.includes('spreadsheetml') || m === 'application/vnd.ms-excel') {
    return { icon: '📗', label: ext === 'csv' ? 'CSV' : 'Excel' }
  }
  if (['ppt', 'pptx', 'odp'].includes(ext) || m.includes('presentationml')) {
    return { icon: '📙', label: 'Slide' }
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || m.includes('zip') || m.includes('compressed')) {
    return { icon: '📦', label: ext ? ext.toUpperCase() : 'Archive' }
  }
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) {
    return { icon: '🎬', label: 'Video' }
  }
  if (m.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return { icon: '🎵', label: 'Audio' }
  }
  if (ext === 'svg' || m === 'image/svg+xml') return { icon: '🎨', label: 'SVG' }
  if (m.startsWith('image/')) return { icon: '🖼', label: ext ? ext.toUpperCase() : 'Image' }
  if (['js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'rs', 'go', 'html', 'css', 'sh', 'sql'].includes(ext)) {
    return { icon: '💻', label: ext.toUpperCase() }
  }
  if (['json', 'xml', 'yaml', 'yml', 'toml'].includes(ext) || m.includes('json')) {
    return { icon: '📋', label: ext ? ext.toUpperCase() : 'JSON' }
  }
  if (m.startsWith('text/') || ['txt', 'md', 'log'].includes(ext)) {
    return { icon: '📄', label: ext ? ext.toUpperCase() : 'Text' }
  }
  return { icon: '📎', label: ext ? ext.toUpperCase() : 'Tệp' }
}

export const dataUrlToBlob = (dataUrl: string, overrideMime?: string): Blob | null => {
  try {
    const commaIdx = dataUrl.indexOf(',')
    if (commaIdx < 0) return null
    const header = dataUrl.slice(0, commaIdx)
    const body = dataUrl.slice(commaIdx + 1)
    const mimeMatch = /^data:([^;,]+)/i.exec(header)
    const parsedMime = mimeMatch?.[1] || 'application/octet-stream'
    const mime =
      overrideMime && (parsedMime === 'application/octet-stream' || !parsedMime)
        ? overrideMime
        : parsedMime
    if (header.includes(';base64')) {
      const binStr = atob(body)
      const bytes = new Uint8Array(binStr.length)
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i)
      }
      return new Blob([bytes], { type: mime })
    }
    return new Blob([decodeURIComponent(body)], { type: mime })
  } catch {
    return null
  }
}

export const useMediaObjectUrl = (dataUrl?: string, fallbackMime?: string): string | undefined => {
  const objUrl = useMemo(() => {
    if (!dataUrl || !dataUrl.startsWith('data:')) return undefined
    const blob = dataUrlToBlob(dataUrl, fallbackMime)
    return blob ? URL.createObjectURL(blob) : undefined
  }, [dataUrl, fallbackMime])

  useEffect(() => {
    if (!objUrl) return
    return () => {
      URL.revokeObjectURL(objUrl)
    }
  }, [objUrl])

  return objUrl || dataUrl
}

export const extractVideoMetadata = (
  file: File,
): Promise<{ duration?: number; width?: number; height?: number; poster?: string }> =>
  new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const video = document.createElement('video')
    let settled = false

    const finish = (meta: { duration?: number; width?: number; height?: number; poster?: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.onloadedmetadata = null
      video.onseeked = null
      video.onerror = null
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(objectUrl)
      resolve(meta)
    }

    const timer = setTimeout(() => {
      finish({
        duration: Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      })
    }, 4500)

    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'

    video.onerror = () => finish({})

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined
      const width = video.videoWidth || undefined
      const height = video.videoHeight || undefined
      if (!width || !height) {
        finish({ duration, width, height })
        return
      }
      try {
        video.currentTime = duration ? Math.min(0.8, Math.max(0.05, duration * 0.15)) : 0.05
      } catch {
        finish({ duration, width, height })
      }
    }

    video.onseeked = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined
      const width = video.videoWidth || undefined
      const height = video.videoHeight || undefined
      let poster: string | undefined
      try {
        if (width && height) {
          const maxPosterW = 360
          const scale = Math.min(1, maxPosterW / Math.max(width, height))
          const cw = Math.max(1, Math.round(width * scale))
          const ch = Math.max(1, Math.round(height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = cw
          canvas.height = ch
          const ctx = canvas.getContext('2d')
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch)
            const outMime = supportsWebPEncode() ? 'image/webp' : 'image/jpeg'
            const data = canvas.toDataURL(outMime, 0.72)
            if (data.startsWith('data:image/')) poster = data
          }
        }
      } catch {
        // Ignore poster draw errors
      }
      finish({ duration, width, height, poster })
    }

    video.src = objectUrl
  })

export const sanitizeFilename = (name: string): string => {
  let out = ''
  for (const ch of name || '') {
    const code = ch.charCodeAt(0)
    if (code < 32 || code === 127 || '\\/:*?"<>|'.includes(ch)) {
      out += '_'
    } else {
      out += ch
    }
  }
  const cleaned = out.replace(/^\.+/, '').trim()
  return cleaned.slice(0, 180) || 'securechat-file'
}

export const downloadDataUrl = (dataUrl: string, filename: string): boolean => {
  const blob = dataUrlToBlob(dataUrl)
  if (!blob) return false
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = sanitizeFilename(filename)
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return true
}

export const copyImageDataUrl = async (dataUrl: string): Promise<boolean> => {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Không thể tải ảnh'))
      el.src = dataUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || img.width || 1
    canvas.height = img.naturalHeight || img.height || 1
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    ctx.drawImage(img, 0, 0)
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!pngBlob) return false
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
    return true
  } catch {
    return false
  }
}

const supportsWebPEncode = (() => {
  let cached: boolean | null = null
  return (): boolean => {
    if (cached !== null) return cached
    try {
      const c = document.createElement('canvas')
      c.width = 1
      c.height = 1
      cached = c.toDataURL('image/webp').startsWith('data:image/webp')
    } catch {
      cached = false
    }
    return cached
  }
})()

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh'))
    reader.onload = (ev) => {
      const res = typeof ev.target?.result === 'string' ? ev.target.result : ''
      if (!res) reject(new Error('Dữ liệu hình ảnh trống'))
      else resolve(res)
    }
    reader.readAsDataURL(file)
  })

export const compressImageFile = (
  file: File,
  options?: { hdMode?: boolean; maxDim?: number; targetBytes?: number },
): Promise<{
  data: string
  size: number
  type: string
  width: number
  height: number
  compressed: boolean
}> => {
  const hdMode = Boolean(options?.hdMode)
  const maxDim = options?.maxDim ?? (hdMode ? 2560 : 1600)
  const targetBytes = options?.targetBytes ?? (hdMode ? 2.4 * 1024 * 1024 : 650 * 1024)
  const detectedMime = inferMimeFromFilename(file.name || '', file.type)

  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onerror = () => {
      URL.revokeObjectURL(objUrl)
      reject(new Error('Không thể giải mã hình ảnh'))
    }
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 1
      const origH = img.naturalHeight || img.height || 1
      const needsResize = Math.max(origW, origH) > maxDim

      const finishRaw = () => {
        URL.revokeObjectURL(objUrl)
        void readFileAsDataUrl(file)
          .then((rawData) =>
            resolve({
              data: rawData,
              size: file.size,
              type: detectedMime,
              width: origW,
              height: origH,
              compressed: false,
            }),
          )
          .catch(reject)
      }

      if (detectedMime === 'image/gif' || (!needsResize && file.size <= targetBytes)) {
        finishRaw()
        return
      }

      const renderAtDim = (dimLimit: number) => {
        const scale = Math.min(1, dimLimit / Math.max(origW, origH))
        const w = Math.max(1, Math.round(origW * scale))
        const h = Math.max(1, Math.round(origH * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        const useWebP = supportsWebPEncode()
        const outMime = useWebP ? 'image/webp' : 'image/jpeg'
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        if (!useWebP) {
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(0, 0, w, h)
        }
        ctx.drawImage(img, 0, 0, w, h)
        let quality = hdMode ? 0.9 : 0.84
        let out = canvas.toDataURL(outMime, quality)
        while ((out.length - out.indexOf(',') - 1) * 0.75 > targetBytes && quality > 0.42) {
          quality -= 0.1
          out = canvas.toDataURL(outMime, quality)
        }
        const approxBytes = Math.round((out.length - out.indexOf(',') - 1) * 0.75)
        return { out, approxBytes, outMime, w, h }
      }

      let result = renderAtDim(maxDim)
      if (!result) {
        finishRaw()
        return
      }
      if (result.approxBytes > targetBytes * 1.4 && Math.max(origW, origH) > 1280) {
        const smaller = renderAtDim(1280)
        if (smaller && smaller.approxBytes < result.approxBytes) {
          result = smaller
        }
      }

      if (result.approxBytes >= file.size && !needsResize) {
        finishRaw()
        return
      }

      URL.revokeObjectURL(objUrl)
      resolve({
        data: result.out,
        size: result.approxBytes,
        type: result.outMime,
        width: result.w,
        height: result.h,
        compressed: true,
      })
    }
    img.src = objUrl
  })
}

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
