import { useEffect, useRef, useState } from 'react'
import { fmtDur } from '../utils'

interface VoiceSendData {
  type: 'voice'
  data: string
  duration: number
  mime: string
}

interface VoiceRecorderProps {
  onSend: (data: VoiceSendData) => void
  onCancel?: () => void
  disabled?: boolean
  onError?: (msg: string) => void
}

const MAX_VOICE_SECS = 180

const pickAudioMime = (): string | undefined => {
  if (typeof MediaRecorder === 'undefined') return undefined
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return candidates.find((c) => MediaRecorder.isTypeSupported(c))
}

export function VoiceRecorder({ onSend, onCancel, disabled, onError }: VoiceRecorderProps) {
  const [state, setState] = useState<'idle' | 'recording' | 'preview'>('idle')
  const [duration, setDur] = useState(0)
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const mrRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const blobRef = useRef<Blob | null>(null)
  const cancelledRef = useRef(false)
  const startingRef = useRef(false)
  const durRef = useRef(0)
  const blobUrlRef = useRef<string | null>(null)

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  const cleanup = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current)
      blobUrlRef.current = null
    }
    stopTracks()
    setBlobUrl(null)
    blobRef.current = null
    setState('idle')
    setDur(0)
  }

  useEffect(() => {
    return () => {
      cancelledRef.current = true
      if (mrRef.current && mrRef.current.state !== 'inactive') {
        try {
          mrRef.current.stop()
        } catch {
          // Ignore already stopped recorder
        }
      }
      if (timerRef.current) clearInterval(timerRef.current)
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const startRec = async () => {
    if (startingRef.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError?.('Trình duyệt không hỗ trợ ghi âm MediaRecorder')
      return
    }
    startingRef.current = true
    try {
      cancelledRef.current = false
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (cancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const mimeType = pickAudioMime()
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      mr.onstop = () => {
        stopTracks()
        if (cancelledRef.current) {
          chunksRef.current = []
          return
        }
        const finalMime = mr.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: finalMime })
        blobRef.current = blob
        const url = URL.createObjectURL(blob)
        blobUrlRef.current = url
        setBlobUrl(url)
        setState('preview')
      }

      mr.start(100)
      mrRef.current = mr
      setState('recording')
      durRef.current = 0
      setDur(0)
      timerRef.current = setInterval(() => {
        const next = durRef.current + 1
        durRef.current = next
        setDur(next)
        if (next >= MAX_VOICE_SECS) {
          if (timerRef.current) {
            clearInterval(timerRef.current)
            timerRef.current = null
          }
          if (mrRef.current && mrRef.current.state !== 'inactive') {
            mrRef.current.stop()
          }
        }
      }, 1000)
    } catch (e) {
      stopTracks()
      if (!cancelledRef.current) {
        const errName = e instanceof DOMException ? e.name : ''
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          onError?.('Bạn chưa cấp quyền microphone. Hãy cho phép quyền micro trên trình duyệt rồi thử lại.')
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          onError?.('Không tìm thấy thiết bị microphone trên máy.')
        } else {
          const msg = e instanceof Error ? e.message : String(e)
          onError?.(`Không thể truy cập microphone: ${msg}`)
        }
      }
    } finally {
      startingRef.current = false
    }
  }

  const stopRec = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (mrRef.current && mrRef.current.state !== 'inactive') {
      mrRef.current.stop()
    }
  }

  const cancelRec = () => {
    cancelledRef.current = true
    if (mrRef.current && mrRef.current.state !== 'inactive') {
      try {
        mrRef.current.stop()
      } catch {
        // Ignore
      }
    }
    cleanup()
    onCancel?.()
  }

  const send = () => {
    const blob = blobRef.current
    if (!blob || sending) return
    if (blob.size > 4 * 1024 * 1024) {
      onError?.('Tin nhắn thoại vượt quá giới hạn 4MB')
      return
    }
    setSending(true)
    const reader = new FileReader()
    reader.onload = (ev) => {
      if (cancelledRef.current) return
      setSending(false)
      if (typeof ev.target?.result === 'string') {
        onSend({
          type: 'voice',
          data: ev.target.result,
          duration: Math.max(1, duration),
          mime: blob.type || 'audio/webm',
        })
        cleanup()
      }
    }
    reader.onerror = () => {
      if (cancelledRef.current) return
      setSending(false)
      onError?.('Không thể đọc dữ liệu ghi âm')
    }
    reader.readAsDataURL(blob)
  }

  if (state === 'idle') {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 10px',
          background: 'var(--sc-bg1)',
          border: '0.5px solid var(--sc-border1)',
          borderRadius: 9,
        }}
      >
        <button
          onClick={() => void startRec()}
          disabled={disabled}
          style={{
            padding: '6px 12px',
            borderRadius: 7,
            border: 'none',
            background: disabled ? 'var(--sc-bg3)' : 'linear-gradient(135deg,#E24B4A,#A32D2D)',
            color: disabled ? 'var(--sc-text3)' : 'white',
            cursor: disabled ? 'not-allowed' : 'pointer',
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          🎙 Bắt đầu ghi âm
        </button>
        <span style={{ fontSize: 10, color: 'var(--sc-text3)', flex: 1 }}>
          Mã hóa AES-256-GCM trước khi gửi
        </span>
        <button
          onClick={cancelRec}
          style={{
            padding: '4px 8px',
            borderRadius: 6,
            border: '0.5px solid var(--sc-border1)',
            background: 'none',
            color: 'var(--sc-text2)',
            fontSize: 10,
            cursor: 'pointer',
          }}
        >
          ✕ Đóng
        </button>
      </div>
    )
  }

  if (state === 'recording') {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 10px',
          background: 'rgba(239,68,68,0.12)',
          border: '0.5px solid rgba(239,68,68,0.4)',
          borderRadius: 9,
        }}
      >
        <div
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: '#E24B4A',
            animation: 'scPulse 0.8s ease-in-out infinite',
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 11,
            fontFamily: 'ui-monospace, Consolas, monospace',
            color: '#EF4444',
            fontWeight: 700,
            minWidth: 36,
          }}
        >
          {fmtDur(duration)}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, height: 16, flex: 1 }}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              style={{
                width: 3,
                height: '100%',
                borderRadius: 2,
                background: '#E24B4A',
                animation: `scWave 0.7s ease-in-out ${idx * 0.08}s infinite`,
              }}
            />
          ))}
        </div>
        <button
          onClick={stopRec}
          style={{
            padding: '4px 10px',
            borderRadius: 6,
            border: 'none',
            background: '#A32D2D',
            color: 'white',
            fontSize: 10,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          ⏹ Dừng
        </button>
        <button
          onClick={cancelRec}
          title="Hủy ghi âm"
          style={{
            padding: '4px 8px',
            borderRadius: 6,
            border: '0.5px solid rgba(239,68,68,0.4)',
            background: 'var(--sc-bg1)',
            color: '#EF4444',
            fontSize: 10,
            cursor: 'pointer',
          }}
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 10px',
        background: 'var(--sc-bg1)',
        border: '0.5px solid var(--sc-border1)',
        borderRadius: 9,
        flexWrap: 'wrap',
      }}
    >
      {blobUrl && <audio controls src={blobUrl} style={{ height: 30, flex: 1, minWidth: 150 }} />}
      <span
        style={{
          fontSize: 10,
          color: 'var(--sc-text3)',
          fontFamily: 'ui-monospace, Consolas, monospace',
        }}
      >
        {fmtDur(duration)}
      </span>
      <button
        onClick={send}
        disabled={sending}
        style={{
          padding: '5px 11px',
          borderRadius: 6,
          border: 'none',
          background: sending ? 'var(--sc-bg3)' : 'linear-gradient(135deg,#1D9E75,#0A7055)',
          color: sending ? 'var(--sc-text3)' : 'white',
          fontSize: 10,
          fontWeight: 600,
          cursor: sending ? 'not-allowed' : 'pointer',
        }}
      >
        {sending ? '⏳ Đang gửi…' : '🔒 Gửi'}
      </button>
      <button
        onClick={cancelRec}
        style={{
          padding: '5px 8px',
          borderRadius: 6,
          border: '0.5px solid var(--sc-border1)',
          background: 'none',
          color: 'var(--sc-text2)',
          fontSize: 10,
          cursor: 'pointer',
        }}
      >
        ✕ Hủy
      </button>
    </div>
  )
}
