import { useCallback, useEffect, useMemo } from 'react'
import type { ChangeEvent, Dispatch, DragEvent, MutableRefObject, RefObject, SetStateAction } from 'react'
import {
  MAX_FILE_BYTES,
  MAX_IMAGE_FINAL_BYTES,
  MAX_IMAGE_RAW_BYTES,
  MAX_PENDING_FILES,
  MAX_VIDEO_BYTES,
  scrubMessage,
  toggleReactionMap,
} from '../appHelpers'
import { buildAAD, buildSignatureInput, encryptAES, genId, signECDSA, verifyECDSA } from '../crypto'
import type { SecureTransport } from '../transport'
import type {
  AppPhase,
  ChatMessage,
  ChatMode,
  KeyBundle,
  LiveEncInfo,
  LogType,
  PeerInfo,
  PendingFile,
  SearchFilter,
  ToastType,
} from '../types'
import {
  compressImageFile,
  DECOY_REPLIES,
  extractVideoMetadata,
  fmtBytes,
  fmtDur,
  inferMimeFromFilename,
  isFilePayload,
  isImagePayload,
  isRasterImageFile,
  isVideoFile,
  isVideoPayload,
  isVoicePayload,
  playError,
  replaceExtForMime,
  summarizeMessageText,
} from '../utils'

export interface UseMessageActionsParams {
  addLog: (event: string, detail: string, type?: LogType) => void
  addToast: (msg: string, type?: ToastType) => void
  chatMode: ChatMode
  chatModeRef: MutableRefObject<ChatMode>
  chatRef: RefObject<HTMLDivElement | null>
  decoyMode: boolean
  decoyTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>
  destSecs: number
  displayName: string
  displayNameRef: MutableRefObject<string>
  dragCounterRef: MutableRefObject<number>
  editText: string
  editingMsg: ChatMessage | null
  hdImageModeRef: MutableRefObject<boolean>
  highlightTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>
  input: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  keyEpochRef: MutableRefObject<number>
  me: string | null
  meRef: MutableRefObject<string | null>
  msgs: ChatMessage[]
  myKeys: KeyBundle | null
  mySeqRef: MutableRefObject<number>
  peerInfo: PeerInfo | null
  peerInfoRef: MutableRefObject<PeerInfo | null>
  peerOnline: boolean
  peers: PeerInfo[]
  peersMapRef: MutableRefObject<Map<string, PeerInfo>>
  pendingFiles: PendingFile[]
  pendingFilesCountRef: MutableRefObject<number>
  phase: AppPhase
  replyTo: ChatMessage | null
  room: string | null
  roomRef: MutableRefObject<string | null>
  search: string
  searchFilter: SearchFilter
  sendingMediaRef: MutableRefObject<boolean>
  setAtBottom: Dispatch<SetStateAction<boolean>>
  setDragActive: Dispatch<SetStateAction<boolean>>
  setEditText: Dispatch<SetStateAction<string>>
  setEditingMsg: Dispatch<SetStateAction<ChatMessage | null>>
  setHighlightedMsgId: Dispatch<SetStateAction<string | null>>
  setInput: Dispatch<SetStateAction<string>>
  setIsSendingMedia: Dispatch<SetStateAction<boolean>>
  setLiveEnc: Dispatch<SetStateAction<LiveEncInfo | null>>
  setMsgs: Dispatch<SetStateAction<ChatMessage[]>>
  setPendingFiles: Dispatch<SetStateAction<PendingFile[]>>
  setReplyTo: Dispatch<SetStateAction<ChatMessage | null>>
  setSeqDisplay: Dispatch<SetStateAction<number>>
  setVoiceMode: Dispatch<SetStateAction<boolean>>
  sharedKey: CryptoKey | null
  soundOnRef: MutableRefObject<boolean>
  transportRef: MutableRefObject<SecureTransport | null>
  typingTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>
}

export function useMessageActions(params: UseMessageActionsParams) {
  const {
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
  } = params

  const removePendingFile = useCallback(
    (id: string) => {
      pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
      setPendingFiles((prev) => prev.filter((x) => x.id !== id))
    },
    [pendingFilesCountRef, setPendingFiles],
  )

  const clearPendingFiles = useCallback(() => {
    pendingFilesCountRef.current = 0
    setPendingFiles([])
  }, [pendingFilesCountRef, setPendingFiles])

  const loadFilesToPending = useCallback(
    (rawFiles: File[]) => {
      if (rawFiles.length === 0) return
      const availableSlots = Math.max(0, MAX_PENDING_FILES - pendingFilesCountRef.current)
      if (availableSlots === 0) {
        addToast(`⚠️ Hàng chờ đã đầy (tối đa ${MAX_PENDING_FILES} ảnh/video/tệp)`, 'warning')
        return
      }
      const files = rawFiles.slice(0, availableSlots)
      if (rawFiles.length > availableSlots) {
        addToast(`⚠️ Chỉ thêm được ${availableSlots} tệp (tối đa ${MAX_PENDING_FILES} tệp trong hàng chờ)`, 'warning')
      }
      const hdMode = hdImageModeRef.current

      const enqueueGenericFile = (file: File, resolvedMime: string, showSingleToast: boolean) => {
        if (file.size > MAX_FILE_BYTES) {
          pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
          addToast(`⚠️ Tệp "${file.name}" quá lớn (tối đa 12MB)`, 'warning')
          return
        }
        const reader = new FileReader()
        reader.onload = (ev) => {
          if (typeof ev.target?.result === 'string') {
            const item: PendingFile = {
              id: genId(),
              kind: 'file',
              data: ev.target.result,
              name: file.name || 'file',
              type: resolvedMime,
              size: file.size,
              isFile: true,
            }
            setPendingFiles((prev) => (prev.length >= MAX_PENDING_FILES ? prev : [...prev, item]))
            if (showSingleToast) {
              addToast(`📎 ${item.name} (${fmtBytes(item.size)}) đã sẵn sàng`, 'info')
            }
          } else {
            pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
          }
        }
        reader.onerror = () => {
          pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
          addToast(`⚠️ Không thể đọc tệp "${file.name}"`, 'error')
        }
        reader.readAsDataURL(file)
      }

      for (const file of files) {
        const resolvedMime = inferMimeFromFilename(file.name || '', file.type)
        const isImg = isRasterImageFile(file)
        const isVid = isVideoFile(file)

        if (isImg) {
          if (file.size > MAX_IMAGE_RAW_BYTES) {
            addToast(`⚠️ Ảnh "${file.name || 'image'}" quá lớn (tối đa 25MB trước khi nén)`, 'warning')
            continue
          }
          pendingFilesCountRef.current += 1
          void compressImageFile(file, { hdMode })
            .then(({ data, size, type, width, height, compressed }) => {
              if (size > MAX_IMAGE_FINAL_BYTES) {
                pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
                addToast(`⚠️ Ảnh "${file.name || 'image'}" vẫn vượt quá 5MB sau khi nén`, 'warning')
                return
              }
              const rawName = file.name || `image-${Date.now().toString().slice(-4)}.${type === 'image/webp' ? 'webp' : 'jpg'}`
              const finalName = compressed ? replaceExtForMime(rawName, type) : rawName
              const item: PendingFile = {
                id: genId(),
                kind: 'image',
                data,
                name: finalName,
                type,
                size,
                originalSize: file.size,
                width,
                height,
                compressed,
                isFile: false,
              }
              setPendingFiles((prev) => (prev.length >= MAX_PENDING_FILES ? prev : [...prev, item]))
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
              // Fallback: send undecodable image (e.g. HEIC on non-Safari) as a regular file if <= 12MB
              if (file.size <= MAX_FILE_BYTES) {
                addToast(`📎 Trình duyệt không giải mã được "${file.name}" — sẽ gửi dưới dạng tệp gốc`, 'info')
                enqueueGenericFile(file, resolvedMime, false)
              } else {
                pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
                addToast(`⚠️ Không thể đọc hoặc nén ảnh "${file.name || 'image'}"`, 'error')
              }
            })
          continue
        }

        if (isVid) {
          if (file.size > MAX_VIDEO_BYTES) {
            addToast(`⚠️ Video "${file.name}" quá lớn (tối đa 16MB)`, 'warning')
            continue
          }
          pendingFilesCountRef.current += 1
          const dataPromise = new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = (ev) => {
              if (typeof ev.target?.result === 'string') resolve(ev.target.result)
              else reject(new Error('empty'))
            }
            reader.onerror = () => reject(new Error('read_error'))
            reader.readAsDataURL(file)
          })
          void Promise.all([dataPromise, extractVideoMetadata(file)])
            .then(([rawDataUrl, meta]) => {
              // Ensure DataURL carries inferred video MIME when browser produced application/octet-stream
              const normalizedData = rawDataUrl.startsWith('data:application/octet-stream')
                ? rawDataUrl.replace('data:application/octet-stream', `data:${resolvedMime}`)
                : rawDataUrl
              const item: PendingFile = {
                id: genId(),
                kind: 'video',
                data: normalizedData,
                name: file.name || `video-${Date.now().toString().slice(-4)}.mp4`,
                type: resolvedMime,
                size: file.size,
                duration: meta.duration,
                width: meta.width,
                height: meta.height,
                poster: meta.poster,
                isFile: true,
              }
              setPendingFiles((prev) => (prev.length >= MAX_PENDING_FILES ? prev : [...prev, item]))
              if (files.length === 1) {
                const detail = [
                  meta.duration ? fmtDur(meta.duration) : '',
                  meta.width && meta.height ? `${meta.width}×${meta.height}` : '',
                  fmtBytes(file.size),
                ]
                  .filter(Boolean)
                  .join(' · ')
                addToast(`🎬 Video ${item.name} (${detail}) đã sẵn sàng`, 'info')
              }
            })
            .catch(() => {
              pendingFilesCountRef.current = Math.max(0, pendingFilesCountRef.current - 1)
              addToast(`⚠️ Không thể đọc video "${file.name}"`, 'error')
            })
          continue
        }

        if (file.size > MAX_FILE_BYTES) {
          addToast(`⚠️ Tệp "${file.name}" quá lớn (tối đa 12MB)`, 'warning')
          continue
        }
        pendingFilesCountRef.current += 1
        enqueueGenericFile(file, resolvedMime, files.length === 1)
      }
    },
    [addToast, hdImageModeRef, pendingFilesCountRef, setPendingFiles],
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
    [decoyMode, meRef, roomRef, setMsgs, transportRef],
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
    [sharedKey, myKeys, me, replyTo, destSecs, addLog, addToast, decoyMode, chatModeRef, displayNameRef, keyEpochRef, mySeqRef, peerInfoRef, peersMapRef, roomRef, setAtBottom, setMsgs, setReplyTo, setSeqDisplay, setVoiceMode, transportRef],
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
              if (pf.kind === 'image') {
                return JSON.stringify({
                  type: 'image',
                  data: pf.data,
                  name: pf.name,
                  size: pf.size,
                  width: pf.width,
                  height: pf.height,
                  ...(cap ? { caption: cap } : {}),
                })
              }
              if (pf.kind === 'video') {
                return JSON.stringify({
                  type: 'video',
                  data: pf.data,
                  name: pf.name,
                  mime: pf.type,
                  size: pf.size,
                  duration: pf.duration,
                  width: pf.width,
                  height: pf.height,
                  poster: pf.poster,
                  ...(cap ? { caption: cap } : {}),
                })
              }
              return JSON.stringify({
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
      pendingFilesCountRef.current = 0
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
            const payload =
              pf.kind === 'image'
                ? JSON.stringify({
                    type: 'image',
                    data: pf.data,
                    name: pf.name,
                    size: pf.size,
                    width: pf.width,
                    height: pf.height,
                    ...(cap ? { caption: cap } : {}),
                  })
                : pf.kind === 'video'
                  ? JSON.stringify({
                      type: 'video',
                      data: pf.data,
                      name: pf.name,
                      mime: pf.type,
                      size: pf.size,
                      duration: pf.duration,
                      width: pf.width,
                      height: pf.height,
                      poster: pf.poster,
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
    pendingFilesCountRef.current = 0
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
  }, [sharedKey, myKeys, input, me, replyTo, destSecs, addLog, editingMsg, editText, pendingFiles, addToast, decoyMode, chatModeRef, decoyTimerRef, displayNameRef, keyEpochRef, mySeqRef, peerInfoRef, peersMapRef, pendingFilesCountRef, roomRef, sendingMediaRef, setAtBottom, setEditText, setEditingMsg, setInput, setIsSendingMedia, setLiveEnc, setMsgs, setPendingFiles, setReplyTo, setSeqDisplay, transportRef, typingTimerRef])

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
  }, [meRef, roomRef, setInput, transportRef, typingTimerRef])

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
  }, [meRef, roomRef, setMsgs, transportRef])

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
  }, [meRef, roomRef, setMsgs, transportRef])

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
    [addLog, meRef, roomRef, setMsgs, transportRef],
  )

  const destroyMsg = useCallback(
    (id: string) => {
      setMsgs((p) => p.map((m) => (m.id === id ? scrubMessage(m) : m)))
      addLog('AUTODESTRUCT', 'Tin nhắn đã tự hủy ✓', 'warning')
    },
    [addLog, setMsgs],
  )

  const simulateReplay = useCallback(
    (msg: ChatMessage) => {
      const idShort = msg.id.slice(-8)
      addLog('ANTI_REPLAY', `[LAB] Chặn gói tin phát lại ID=${idShort}, Seq#${msg.seq ?? 0}!`, 'error')
      addToast(`🚫 Anti-Replay: Đã chặn gói tin phát lại Seq#${msg.seq ?? 0}!`, 'error')
      if (soundOnRef.current) playError()
    },
    [addLog, addToast, soundOnRef],
  )

  const clearChat = useCallback(() => {
    setMsgs([])
    setLiveEnc(null)
    setReplyTo(null)
    setEditingMsg(null)
    addLog('CLEAR_CHAT', 'Đã xóa lịch sử trò chuyện cục bộ', 'warning')
    addToast('🗑 Đã xóa lịch sử chat', 'info')
  }, [addLog, addToast, setEditingMsg, setLiveEnc, setMsgs, setReplyTo])

  const exportChat = useCallback(() => {
    if (!myKeys) return
    const data = JSON.stringify(
      {
        version: 'SecureChat-2.14',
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
  }, [msgs, myKeys, room, addLog, addToast, chatModeRef, displayNameRef])

  const startEdit = useCallback(
    (msg: ChatMessage) => {
      if (isImagePayload(msg.plainText) || isVideoPayload(msg.plainText) || isVoicePayload(msg.plainText) || isFilePayload(msg.plainText)) {
        addToast('Không thể chỉnh sửa tin nhắn media', 'warning')
        return
      }
      setVoiceMode(false)
      setEditingMsg(msg)
      setEditText(msg.plainText)
      inputRef.current?.focus()
    },
    [addToast, inputRef, setEditText, setEditingMsg, setVoiceMode],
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
    [canSendSession, loadFilesToPending, dragCounterRef, setDragActive],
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
  }, [chatRef, highlightTimerRef, setHighlightedMsgId])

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
        if (searchFilter === 'image') return Boolean(isImagePayload(m.plainText))
        if (searchFilter === 'video') {
          if (isVideoPayload(m.plainText)) return true
          const fp = isFilePayload(m.plainText)
          return Boolean(fp && inferMimeFromFilename(fp.name || '', fp.mime).startsWith('video/'))
        }
        if (searchFilter === 'file') {
          const fp = isFilePayload(m.plainText)
          return Boolean(fp && !inferMimeFromFilename(fp.name || '', fp.mime).startsWith('video/'))
        }
        if (searchFilter === 'voice') return Boolean(isVoicePayload(m.plainText))
        if (searchFilter === 'link') {
          return (
            !isImagePayload(m.plainText) &&
            !isVideoPayload(m.plainText) &&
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

  return {
    loadFilesToPending,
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
  }
}
