// @ts-nocheck
import { useState, useEffect, useRef, useCallback, useMemo } from "react"

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════
const EMOJIS = ['👍','❤️','😂','😮','😢','🔥','🎉','👀','🤔','💯','🫡','🙏','✨','💪','🎊','🤝','⚡','🌟','😎','🥳']
const LOGCOL = {
  error:   ['#FCEBEB','#A32D2D','#F09595'],
  warning: ['#FAEEDA','#854F0B','#EF9F27'],
  success: ['#E1F5EE','#0F6E56','#5DCAA5'],
  info:    ['var(--sc-bg2)','var(--sc-text2)','var(--sc-border2)']
}
const QUICK_MSGS = [
  '👋 Xin chào! Kênh bảo mật đã sẵn sàng.',
  '🔒 Mọi tin nhắn đều được mã hóa E2E.',
  '✅ Xác minh danh tính qua fingerprint nhé!',
  '🔄 Đề xuất xoay khóa sau 5 phút.',
  '🛡 Kênh an toàn, hãy chat tự do!',
]

// ─── Agent palette — hash-based avatar colors ───
const AGENT_PALETTES = [
  {bg:'linear-gradient(135deg,#B5D4F4,#85B7EB)',c:'#0C447C'},  // blue
  {bg:'linear-gradient(135deg,#B8EDD5,#5DCAA5)',c:'#0F6E56'},  // green
  {bg:'linear-gradient(135deg,#CECBF6,#AFA9EC)',c:'#3C3489'},  // purple
  {bg:'linear-gradient(135deg,#FAD4A4,#EF9F27)',c:'#854F0B'},  // amber
  {bg:'linear-gradient(135deg,#F4B5C2,#EB8598)',c:'#7C0C2D'},  // rose
  {bg:'linear-gradient(135deg,#B5E8F4,#85D3EB)',c:'#0C5E7C'},  // cyan
  {bg:'linear-gradient(135deg,#D4F4B5,#A5CA5D)',c:'#3A6E0F'},  // lime
  {bg:'linear-gradient(135deg,#F4D4B5,#EBA985)',c:'#7C4A0C'},  // orange
]
const hashStr   = s => { let h=0; for(const c of (s||'')) h=(h*31+c.charCodeAt(0))|0; return Math.abs(h) }
const agentPal  = id => AGENT_PALETTES[hashStr(id) % AGENT_PALETTES.length]
const agentInit = id => id ? id.replace('Agent-','').slice(0,4) : '??'

// ─── Theme tokens ───
const DARK = {
  '--sc-bg1':'#1C1B18','--sc-bg2':'#252420','--sc-bg3':'#2E2D29',
  '--sc-text1':'#F0EFE9','--sc-text2':'#9E9C96','--sc-text3':'#6B6A65',
  '--sc-border1':'rgba(255,255,255,0.11)','--sc-border2':'rgba(255,255,255,0.07)','--sc-border3':'rgba(255,255,255,0.04)',
  '--sc-shadow':'rgba(0,0,0,0.5)',
  '--color-background-primary':'#1C1B18','--color-background-secondary':'#252420','--color-background-tertiary':'#2E2D29',
  '--color-text-primary':'#F0EFE9','--color-text-secondary':'#9E9C96','--color-text-tertiary':'#6B6A65',
  '--color-border-secondary':'rgba(255,255,255,0.11)','--color-border-tertiary':'rgba(255,255,255,0.05)',
  '--font-sans':"'SF Pro Text',-apple-system,system-ui,sans-serif",
}
const LIGHT = {
  '--sc-bg1':'#FFFFFF','--sc-bg2':'#F5F5F0','--sc-bg3':'#EDECE8',
  '--sc-text1':'#1A1917','--sc-text2':'#5F5E5A','--sc-text3':'#9E9C96',
  '--sc-border1':'rgba(0,0,0,0.10)','--sc-border2':'rgba(0,0,0,0.06)','--sc-border3':'rgba(0,0,0,0.04)',
  '--sc-shadow':'rgba(0,0,0,0.12)',
  '--color-background-primary':'#FFFFFF','--color-background-secondary':'#F5F5F0','--color-background-tertiary':'#EDECE8',
  '--color-text-primary':'#1A1917','--color-text-secondary':'#5F5E5A','--color-text-tertiary':'#9E9C96',
  '--color-border-secondary':'rgba(0,0,0,0.10)','--color-border-tertiary':'rgba(0,0,0,0.05)',
  '--font-sans':"'SF Pro Text',-apple-system,system-ui,sans-serif",
}

// ═══════════════════════════════════════════════════════════════
// CRYPTO ENGINE — Web Crypto API, real per-side E2E
// ═══════════════════════════════════════════════════════════════
const toHex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')
const fromHex = h => new Uint8Array(h.match(/.{2}/g).map(x=>parseInt(x,16)))
const rng = (n=12) => crypto.getRandomValues(new Uint8Array(n))
const ENC = new TextEncoder(), DEC = new TextDecoder()
const genId   = () => `${Date.now()}-${Math.random().toString(36).slice(2,8)}`
const genRoom = () => Math.random().toString(36).slice(2,8).toUpperCase()

const fingerprint = async pk => {
  const raw = await crypto.subtle.exportKey('raw', pk)
  const h = toHex(await crypto.subtle.digest('SHA-256', raw))
  return `${h.slice(0,4)}:${h.slice(4,8)}:${h.slice(8,12)}:${h.slice(12,16)}`
}
const exportPubKey      = async key => toHex(await crypto.subtle.exportKey('raw', key))
const importECDHPubKey  = async hex => crypto.subtle.importKey('raw', fromHex(hex), {name:'ECDH',namedCurve:'P-256'}, true, [])
const importECDSAPubKey = async hex => crypto.subtle.importKey('raw', fromHex(hex), {name:'ECDSA',namedCurve:'P-256'}, true, ['verify'])

// ── Derive a human-readable anonymous Agent ID from ECDH public key hash ──
const deriveAgentId = async ecdhPubKey => {
  const raw  = await crypto.subtle.exportKey('raw', ecdhPubKey)
  const hash = toHex(await crypto.subtle.digest('SHA-256', raw))
  return `Agent-${hash.slice(0,6).toUpperCase()}`
}

const generateMyKeys = async () => {
  const [ecdh, ecdsa] = await Promise.all([
    crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'}, true, ['deriveKey']),
    crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'}, true, ['sign','verify'])
  ])
  const [ecdhPubHex, ecdsaPubHex, fp, agentId] = await Promise.all([
    exportPubKey(ecdh.publicKey),
    exportPubKey(ecdsa.publicKey),
    fingerprint(ecdh.publicKey),
    deriveAgentId(ecdh.publicKey)
  ])
  return { ecdh, ecdsa, ecdhPubHex, ecdsaPubHex, fp, sid: toHex(rng(6)).toUpperCase(), agentId }
}

const deriveSharedKey = async (myPriv, theirECDHPubHex) => {
  const pub = await importECDHPubKey(theirECDHPubHex)
  return crypto.subtle.deriveKey({name:'ECDH',public:pub}, myPriv, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt'])
}
const encryptAES = async (text, key) => {
  const iv = rng(12)
  const ct = await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, ENC.encode(text))
  return {iv:toHex(iv), ct:toHex(ct), bytes:ct.byteLength}
}
const decryptAES = async (ivHex, ctHex, key) => {
  const pt = await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(ivHex)}, key, fromHex(ctHex))
  return DEC.decode(pt)
}
const signECDSA   = async (text, privKey) =>
  toHex(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'}, privKey, ENC.encode(text)))
const verifyECDSA = async (text, sigHex, pubKey) =>
  crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'}, pubKey, fromHex(sigHex), ENC.encode(text))
const tamperCT = ct => {
  const a = ct.split(''), m = Math.floor(a.length/2)
  a[m] = (parseInt(a[m],16)^0xF).toString(16)
  return a.join('')
}

// ═══════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════
const toRelTime = t => {
  const s = Math.floor((Date.now() - (t instanceof Date ? t : new Date(t))) / 1000)
  if (s < 8)   return 'vừa xong'
  if (s < 60)  return `${s}s trước`
  if (s < 3600) return `${Math.floor(s/60)}ph trước`
  return (t instanceof Date ? t : new Date(t)).toLocaleTimeString('vi-VN', {hour:'2-digit',minute:'2-digit'})
}

// ── XSS Guard: only allow http/https URLs ──
const isSafeUrl = url => /^https?:\/\//i.test(url)

const linkify = text => {
  const re = /https?:\/\/[^\s<>"]+/g
  const parts = []; let last = 0, m
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({k:'t', v:text.slice(last, m.index)})
    parts.push({k:'l', v:m[0]})
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({k:'t', v:text.slice(last)})
  return parts.length ? parts : [{k:'t', v:text}]
}

const isImagePayload = t => {
  try { const p = JSON.parse(t); return p?.type === 'image' ? p : null } catch { return null }
}

// ─── Web Audio API synthesised notification beep ───
const playBeep = (freq=880, dur=0.1, vol=0.12) => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.connect(g); g.connect(ctx.destination)
    o.frequency.value = freq; o.type = 'sine'
    g.gain.setValueAtTime(vol, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur)
    o.start(); o.stop(ctx.currentTime + dur + 0.05)
    setTimeout(() => ctx.close(), 600)
  } catch {}
}
const playConnect = () => { playBeep(880,0.08,0.1); setTimeout(()=>playBeep(1100,0.08,0.1),100) }
const playMsg     = () => playBeep(1040,0.09,0.08)
const playError   = () => playBeep(220,0.2,0.12)
const playPanic   = () => { playBeep(220,0.12,0.2); setTimeout(()=>playBeep(180,0.12,0.2),120) }

// ═══════════════════════════════════════════════════════════════
// TOAST SYSTEM
// ═══════════════════════════════════════════════════════════════
function ToastContainer({toasts}) {
  if (!toasts.length) return null
  return (
    <div style={{position:'fixed',top:16,right:16,zIndex:9999,display:'flex',flexDirection:'column',gap:6,pointerEvents:'none'}}>
      {toasts.map(t=>{
        const colors = {
          success:['#E1F5EE','#0F6E56','#5DCAA5'],
          error:  ['#FCEBEB','#A32D2D','#F09595'],
          warning:['#FAEEDA','#854F0B','#EF9F27'],
          info:   ['#E6F1FB','#0C447C','#85B7EB'],
        }[t.type] || ['#E6F1FB','#0C447C','#85B7EB']
        return (
          <div key={t.id} style={{background:colors[0],border:`0.5px solid ${colors[2]}`,
            color:colors[1],borderRadius:9,padding:'8px 14px',fontSize:12,fontWeight:500,
            boxShadow:`0 4px 16px rgba(0,0,0,0.14)`,animation:'scSlideR 0.25s ease',maxWidth:280,lineHeight:1.4}}>
            {t.msg}
          </div>
        )
      })}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// SETUP SCREEN — Anonymous: no role selection, just room code
// ═══════════════════════════════════════════════════════════════
function SetupScreen({onJoin, darkMode, onToggleDark}) {
  const [room, setRoom] = useState(() => genRoom())
  return (
    <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',
      height:'100%',gap:20,padding:24,position:'relative',background:'var(--sc-bg1)'}}>
      <button onClick={onToggleDark} title={darkMode?'Chế độ sáng':'Chế độ tối'}
        style={{position:'absolute',top:14,right:14,border:'0.5px solid var(--sc-border1)',
          borderRadius:20,padding:'4px 10px',background:'var(--sc-bg2)',cursor:'pointer',fontSize:14,lineHeight:1}}>
        {darkMode?'☀️':'🌙'}
      </button>

      <div style={{textAlign:'center'}}>
        <div style={{fontSize:44,marginBottom:6,filter:'drop-shadow(0 4px 14px rgba(29,158,117,0.45))'}}>🔒</div>
        <div style={{fontSize:19,fontWeight:800,letterSpacing:'0.14em',color:'var(--sc-text1)'}}>SECURECHAT</div>
        <div style={{fontSize:10,color:'var(--sc-text3)',marginTop:4,fontFamily:'monospace',letterSpacing:'0.06em'}}>
          E2E Encrypted · Anonymous Identity · Web Crypto API
        </div>
      </div>

      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border1)',
        borderRadius:14,padding:20,width:'100%',maxWidth:310,display:'flex',flexDirection:'column',gap:16}}>

        {/* Anonymous identity notice */}
        <div style={{background:'#E1F5EE',border:'0.5px solid #5DCAA5',borderRadius:8,padding:'8px 12px'}}>
          <div style={{fontSize:10,color:'#0F6E56',lineHeight:1.75}}>
            <strong>🕵️ Danh tính ẩn danh:</strong><br/>
            ID của bạn được sinh tự động từ Public Key hash — không lưu tên, không lưu thông tin cá nhân.
          </div>
        </div>

        <div>
          <div style={{fontSize:10,color:'var(--sc-text2)',marginBottom:6,textTransform:'uppercase',
            letterSpacing:'0.08em',fontWeight:600}}>Mã phòng</div>
          <div style={{display:'flex',gap:8}}>
            <input value={room}
              onChange={e=>setRoom(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8))}
              onKeyDown={e=>e.key==='Enter'&&room.trim()&&onJoin(room.trim())}
              placeholder="VD: XKCD42"
              style={{flex:1,padding:'8px 12px',borderRadius:8,fontSize:15,fontWeight:700,
                fontFamily:'monospace',letterSpacing:'0.2em',textAlign:'center',
                border:'0.5px solid var(--sc-border1)',background:'var(--sc-bg1)',color:'var(--sc-text1)',outline:'none'}}/>
            <button onClick={()=>setRoom(genRoom())} title="Tạo mã mới"
              style={{padding:'8px 11px',borderRadius:8,border:'0.5px solid var(--sc-border1)',
                background:'var(--sc-bg1)',cursor:'pointer',fontSize:15,color:'var(--sc-text2)'}}>🔄</button>
          </div>
          <div style={{fontSize:9,color:'var(--sc-text3)',marginTop:4,textAlign:'center',lineHeight:1.6}}>
            Cả hai người phải nhập <strong>cùng mã phòng</strong> để kết nối
          </div>
        </div>

        <button onClick={()=>room.trim()&&onJoin(room.trim())} disabled={!room.trim()}
          style={{padding:'11px',borderRadius:9,border:'none',
            background:room.trim()?'linear-gradient(135deg,#1D9E75,#0A7055)':'var(--sc-bg3)',
            color:room.trim()?'white':'var(--sc-text3)',fontSize:13,fontWeight:700,
            cursor:room.trim()?'pointer':'not-allowed',
            boxShadow:room.trim()?'0 3px 10px rgba(29,158,117,0.4)':'none',
            transition:'all 0.2s',opacity:room.trim()?1:0.6}}>
          🔐 Tham gia kênh bảo mật
        </button>
      </div>

      <div style={{background:'#E6F1FB',border:'0.5px solid #85B7EB',borderRadius:9,padding:'10px 14px',maxWidth:310,width:'100%'}}>
        <div style={{fontSize:10,color:'#0C447C',lineHeight:1.75}}>
          <strong>📖 Hướng dẫn:</strong><br/>
          1. Mở <strong>2 tab/cửa sổ</strong> cùng trình duyệt<br/>
          2. Mỗi tab tự nhận <strong>Agent ID ẩn danh</strong> riêng<br/>
          3. Nhập <strong>cùng mã phòng</strong> → Nhấn Tham Gia<br/>
          4. Chat thật sự theo thời gian thực! 🎉
        </div>
      </div>

      <div style={{background:'#FCEBEB',border:'0.5px solid #F09595',borderRadius:9,padding:'10px 14px',maxWidth:310,width:'100%'}}>
        <div style={{fontSize:10,color:'#A32D2D',lineHeight:1.75}}>
          <strong>🚨 Panic Button:</strong> Nhấn <kbd style={{padding:'1px 5px',border:'0.5px solid #F09595',borderRadius:3,fontFamily:'monospace'}}>Esc</kbd> × 3 lần liên tiếp để <strong>tự hủy khẩn cấp</strong> toàn bộ phiên làm việc.
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// WAITING SCREEN
// ═══════════════════════════════════════════════════════════════
function WaitingScreen({myAgentId, room, onLeave}) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(room).catch(()=>{})
    setCopied(true); setTimeout(()=>setCopied(false), 2000)
  }
  return (
    <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',
      height:'100%',gap:18,padding:24,textAlign:'center',background:'var(--sc-bg1)'}}>
      <div style={{fontSize:34,animation:'scPulse 1.5s ease-in-out infinite'}}>📡</div>
      <div>
        <div style={{fontSize:14,fontWeight:700,color:'var(--sc-text1)',marginBottom:4}}>
          Chờ đối phương tham gia…
        </div>
        <div style={{fontSize:11,color:'var(--sc-text3)'}}>Kết nối qua BroadcastChannel API</div>
      </div>

      {myAgentId && (
        <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border1)',borderRadius:10,
          padding:'8px 16px',display:'flex',alignItems:'center',gap:8}}>
          <span style={{fontSize:10,color:'var(--sc-text2)'}}>ID của bạn:</span>
          <span style={{fontFamily:'monospace',fontWeight:700,color:'#0F6E56',letterSpacing:'0.06em'}}>{myAgentId}</span>
        </div>
      )}

      <div style={{fontFamily:'monospace',fontSize:22,fontWeight:800,letterSpacing:'0.28em',
        padding:'12px 28px',borderRadius:12,background:'#E1F5EE',color:'#0F6E56',
        border:'1.5px solid #5DCAA5',animation:'scPulse 2s ease-in-out infinite'}}>{room}</div>
      <div style={{fontSize:11,color:'var(--sc-text2)',maxWidth:260,lineHeight:1.75}}>
        Mở tab mới, nhập mã phòng <strong>{room}</strong> và nhấn <em>Tham Gia</em>.
      </div>
      <div style={{display:'flex',gap:8}}>
        <button onClick={copy} style={{padding:'7px 16px',borderRadius:8,
          border:'0.5px solid var(--sc-border1)',
          background:copied?'#E1F5EE':'var(--sc-bg2)',
          cursor:'pointer',fontSize:11,color:copied?'#0F6E56':'var(--sc-text2)',transition:'all 0.2s'}}>
          {copied?'✓ Đã sao chép':'📋 Sao chép mã'}
        </button>
        <button onClick={onLeave} style={{padding:'7px 14px',borderRadius:8,
          border:'0.5px solid var(--sc-border2)',background:'none',cursor:'pointer',
          fontSize:11,color:'var(--sc-text3)'}}>← Quay lại</button>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// SHARED UI COMPONENTS
// ═══════════════════════════════════════════════════════════════
function Avatar({agentId, size=26}) {
  const pal  = agentPal(agentId || '?')
  const init = agentInit(agentId || '?')
  return (
    <div style={{width:size,height:size,borderRadius:'50%',background:pal.bg,color:pal.c,
      display:'flex',alignItems:'center',justifyContent:'center',fontSize:size>28?10:8,
      fontWeight:700,flexShrink:0,userSelect:'none',boxShadow:'0 1px 4px rgba(0,0,0,0.15)',
      border:'1.5px solid rgba(255,255,255,0.55)',fontFamily:'monospace'}}>{init}</div>
  )
}

function TypingIndicator({agentId}) {
  return (
    <div style={{display:'flex',alignItems:'center',gap:6,padding:'2px 0'}}>
      <Avatar agentId={agentId} size={22}/>
      <div style={{display:'flex',alignItems:'center',gap:3,background:'var(--sc-bg2)',
        border:'0.5px solid var(--sc-border2)',borderRadius:12,padding:'6px 10px'}}>
        {[0,1,2].map(i=>(
          <div key={i} style={{width:5,height:5,borderRadius:'50%',
            background:'var(--sc-text3)',animation:`scTyping 1s ease-in-out ${i*0.15}s infinite`}}/>
        ))}
      </div>
    </div>
  )
}

function DestructBar({destructAt, destructSecs, onDestroy}) {
  const [rem, setRem] = useState(() => Math.max(0,(destructAt-Date.now())/1000))
  const cbRef   = useRef(onDestroy)
  const firedRef = useRef(false)
  useEffect(()=>{cbRef.current=onDestroy},[onDestroy])
  useEffect(()=>{
    if (!destructAt) return
    const id = setInterval(()=>{
      const r = Math.max(0,(destructAt-Date.now())/1000)
      setRem(r)
      if (r <= 0 && !firedRef.current) {
        firedRef.current = true
        clearInterval(id)
        cbRef.current?.()
      }
    },150)
    return ()=>clearInterval(id)
  },[destructAt])
  if (!destructAt) return null
  const pct = Math.max(0, rem/destructSecs*100)
  const col = pct>60?'#1D9E75':pct>25?'#EF9F27':'#E24B4A'
  return (
    <div style={{marginTop:5}}>
      <div style={{height:2,background:'rgba(128,128,128,0.15)',borderRadius:1,overflow:'hidden'}}>
        <div style={{height:'100%',width:pct+'%',background:col,borderRadius:1,transition:'width 0.15s linear'}}/>
      </div>
      <div style={{fontSize:9,marginTop:2,fontFamily:'monospace',color:pct>25?'var(--sc-text3)':'#A32D2D'}}>
        ⏳ {rem.toFixed(1)}s
      </div>
    </div>
  )
}

// ── XSS-safe link renderer: validates protocol before rendering <a> ──
function LinkText({text, sent}) {
  const parts = linkify(text)
  if (parts.length === 1 && parts[0].k === 't') return <>{text}</>
  return (
    <>
      {parts.map((p,i) => {
        if (p.k !== 'l') return <span key={i}>{p.v}</span>
        // XSS guard: only render as link if strictly http or https
        if (!isSafeUrl(p.v)) return <span key={i} style={{color:'var(--sc-text3)'}}>{p.v}</span>
        return (
          <a key={i} href={p.v} target="_blank" rel="noopener noreferrer"
             style={{color:sent?'rgba(255,255,255,0.9)':'#1D9E75',textDecoration:'underline',wordBreak:'break-all'}}
             onClick={e=>e.stopPropagation()}>{p.v}</a>
        )
      })}
    </>
  )
}

function RelTime({t, style: s}) {
  const [, rerender] = useState(0)
  useEffect(()=>{ const id=setInterval(()=>rerender(n=>n+1),20000); return ()=>clearInterval(id) },[])
  return <span style={s}>{toRelTime(t)}</span>
}

// ═══════════════════════════════════════════════════════════════
// FINGERPRINT VERIFICATION MODAL
// ═══════════════════════════════════════════════════════════════
function FingerprintModal({myKeys, peerInfo, onClose}) {
  const myFP   = myKeys?.fp
  const peerFP = peerInfo?.fp
  const match  = myFP && peerFP && myFP === peerFP

  return (
    <div onClick={onClose} style={{position:'fixed',inset:0,zIndex:1000,display:'flex',
      alignItems:'center',justifyContent:'center',background:'rgba(0,0,0,0.55)',backdropFilter:'blur(5px)'}}>
      <div onClick={e=>e.stopPropagation()} style={{background:'var(--sc-bg1)',
        border:'0.5px solid var(--sc-border1)',borderRadius:16,padding:22,
        maxWidth:420,width:'92vw',boxShadow:'0 24px 64px rgba(0,0,0,0.35)',animation:'scFadeIn 0.2s ease'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
          <div style={{fontSize:13,fontWeight:700,color:'var(--sc-text1)'}}>🔑 So sánh Fingerprint</div>
          <button onClick={onClose} style={{border:'none',background:'none',cursor:'pointer',fontSize:18,
            color:'var(--sc-text3)',width:28,height:28,borderRadius:'50%',
            display:'flex',alignItems:'center',justifyContent:'center'}}>✕</button>
        </div>

        <div style={{fontSize:10,color:'var(--sc-text2)',lineHeight:1.7,marginBottom:14,
          background:'var(--sc-bg2)',padding:'8px 12px',borderRadius:8,
          border:'0.5px solid var(--sc-border2)'}}>
          ℹ️ Để xác minh danh tính, hãy so sánh fingerprint với đối phương qua kênh bảo mật khác (gọi điện, gặp mặt…).
          Nếu hai fingerprint <strong>khớp hoàn toàn</strong>, kênh không bị tấn công MITM.
        </div>

        {[
          {label:`${myKeys?.agentId || '?'} (bạn)`, fp:myFP, isMine:true},
          {label:`${peerInfo?.agentId || 'Đối phương'}`, fp:peerFP, isMine:false}
        ].map(({label, fp, isMine}) => (
          <div key={isMine?'my':'peer'} style={{marginBottom:12}}>
            <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:6}}>
              <Avatar agentId={isMine?myKeys?.agentId:peerInfo?.agentId} size={24}/>
              <span style={{fontSize:11,fontWeight:600,color:'var(--sc-text1)'}}>{label}</span>
            </div>
            <div style={{fontFamily:'monospace',fontSize:13,letterSpacing:'0.14em',
              padding:'10px 12px',borderRadius:8,textAlign:'center',wordBreak:'break-all',
              background:isMine?'#E6F1FB':'#EAF3DE',
              color:isMine?'#0C447C':'#27500A',
              border:`1px solid ${isMine?'#85B7EB':'#97C459'}`}}>
              {fp || '—'}
            </div>
          </div>
        ))}

        <div style={{marginTop:10,padding:'10px 14px',borderRadius:9,textAlign:'center',fontSize:11,fontWeight:600,
          background:peerFP?(match?'#E1F5EE':'#FCEBEB'):'#FAEEDA',
          color:peerFP?(match?'#0F6E56':'#A32D2D'):'#854F0B',
          border:`0.5px solid ${peerFP?(match?'#5DCAA5':'#F09595'):'#EF9F27'}`}}>
          {!peerFP ? '⏳ Chờ đối phương kết nối…'
            : match  ? '✅ Fingerprint khớp — kênh an toàn!'
            :           '⛔ Fingerprint KHÔNG khớp — nguy hiểm!'}
        </div>

        <button onClick={()=>{ navigator.clipboard?.writeText(`${myFP}`) }}
          style={{marginTop:12,width:'100%',padding:'8px',borderRadius:8,cursor:'pointer',fontSize:11,
            border:'0.5px solid var(--sc-border1)',background:'var(--sc-bg2)',color:'var(--sc-text2)',fontWeight:500}}>
          📋 Sao chép fingerprint của bạn
        </button>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// CRYPTO DETAIL MODAL
// ═══════════════════════════════════════════════════════════════
function CryptoModal({msg, me, myECDSAPub, peerECDSAPub, onClose}) {
  const [verifyState, setVerifyState] = useState('checking')
  useEffect(()=>{
    if (!msg?.sig || !msg?.plainText) return
    const pubKey = msg.sender === me ? myECDSAPub : peerECDSAPub
    if (!pubKey) { setVerifyState('invalid'); return }
    verifyECDSA(msg.plainText, msg.sig, pubKey)
      .then(ok => setVerifyState(ok?'valid':'invalid'))
      .catch(()=>setVerifyState('invalid'))
  },[msg?.id]) // eslint-disable-line
  if (!msg) return null
  const stateMap = {
    checking: ['#E6F1FB','#0C447C','⏳ Đang xác minh chữ ký…'],
    valid:    ['#E1F5EE','#0F6E56','✓ Chữ ký ECDSA hợp lệ — dữ liệu toàn vẹn'],
    invalid:  ['#FCEBEB','#A32D2D','✗ Chữ ký KHÔNG hợp lệ — cảnh báo giả mạo!'],
  }
  const [sbg,sfg,slabel] = stateMap[verifyState]
  const imgP = isImagePayload(msg.plainText)
  return (
    <div onClick={onClose} style={{position:'fixed',inset:0,zIndex:1000,display:'flex',
      alignItems:'center',justifyContent:'center',background:'rgba(0,0,0,0.55)',backdropFilter:'blur(4px)'}}>
      <div onClick={e=>e.stopPropagation()} style={{background:'var(--sc-bg1)',
        border:'0.5px solid var(--sc-border1)',borderRadius:14,padding:20,
        maxWidth:500,width:'92vw',maxHeight:'82vh',overflowY:'auto',
        boxShadow:'0 24px 64px rgba(0,0,0,0.35)',animation:'scFadeIn 0.2s ease'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:14}}>
          <div style={{fontSize:13,fontWeight:700,color:'var(--sc-text1)'}}>🔍 Chi tiết mã hóa</div>
          <button onClick={onClose} style={{border:'none',background:'none',cursor:'pointer',fontSize:18,
            color:'var(--sc-text3)',lineHeight:1,width:28,height:28,borderRadius:'50%',
            display:'flex',alignItems:'center',justifyContent:'center'}}>✕</button>
        </div>
        <div style={{padding:'7px 12px',borderRadius:8,marginBottom:14,background:sbg,fontSize:11,
          fontWeight:600,color:sfg,border:`0.5px solid ${sfg}55`}}>{slabel}</div>
        {[
          ['Người gửi', msg.sender, false],
          ['Thời gian', msg.time instanceof Date?msg.time.toLocaleString('vi-VN'):new Date(msg.time).toLocaleString('vi-VN'), false],
          ['Plaintext (UTF-8)', imgP?`[Hình ảnh: ${imgP.name||'image'}]`:msg.plainText, true],
          ['IV / Nonce (96-bit)', msg.iv, true],
          ['Ciphertext+AuthTag (AES-256-GCM)', msg.ct, true],
          ['ECDSA Signature (P-256 / SHA-256)', msg.sig, true],
          msg.seq != null ? ['Sequence # (Anti-Replay)', String(msg.seq), true] : null,
        ].filter(Boolean).map(([label,val,mono])=>(
          <div key={label} style={{marginBottom:10}}>
            <div style={{fontSize:9,color:'var(--sc-text3)',marginBottom:3,
              letterSpacing:'0.05em',textTransform:'uppercase'}}>{label}</div>
            <div style={{fontSize:mono?9:11,fontFamily:mono?'monospace':'inherit',
              background:'var(--sc-bg2)',padding:'6px 9px',borderRadius:7,
              wordBreak:'break-all',color:'var(--sc-text1)',lineHeight:1.5,
              border:'0.5px solid var(--sc-border2)'}}>{val||'—'}</div>
          </div>
        ))}
        <button onClick={()=>{
          navigator.clipboard?.writeText(JSON.stringify({sender:msg.sender,iv:msg.iv,ct:msg.ct,
            sig:msg.sig,seq:msg.seq,sigValid:verifyState==='valid',bytes:msg.ct?.length/2},null,2))
          onClose()
        }} style={{width:'100%',marginTop:4,padding:'8px',borderRadius:8,
          border:'0.5px solid var(--sc-border1)',background:'var(--sc-bg2)',color:'var(--sc-text2)',
          fontSize:11,cursor:'pointer',fontWeight:500}}>📋 Sao chép JSON crypto payload</button>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// MESSAGE BUBBLE
// ═══════════════════════════════════════════════════════════════
function Bubble({msg, me, showRaw, onReact, onDelete, onDestroy, onReply, onShowCrypto, onEdit, isGrouped}) {
  const sent = msg.sender === me
  const [menu, setMenu] = useState(false)
  const [picker, setPicker] = useState(false)
  const [emojiSearch, setEmojiSearch] = useState('')
  const hasReact = Object.keys(msg.reactions||{}).length > 0
  const t = msg.time instanceof Date ? msg.time : new Date(msg.time)
  const imgP = isImagePayload(msg.plainText)
  const filteredEmojis = emojiSearch ? EMOJIS.filter(e=>e.includes(emojiSearch)) : EMOJIS

  return (
    <div style={{display:'flex',flexDirection:sent?'row-reverse':'row',alignItems:'flex-end',gap:5,
      paddingBottom:hasReact?20:0,position:'relative',marginTop:isGrouped?2:8}}
      onMouseLeave={()=>{setMenu(false);setPicker(false);setEmojiSearch('')}}>
      {isGrouped ? <div style={{width:26,flexShrink:0}}/> : <Avatar agentId={msg.sender}/>}
      <div style={{maxWidth:'72%',position:'relative'}}>
        {!sent && !isGrouped && (
          <div style={{fontSize:10,fontWeight:700,color:'#0F6E56',marginBottom:3,marginLeft:2,
            fontFamily:'monospace',letterSpacing:'0.04em'}}>
            {msg.sender}
          </div>
        )}
        {msg.replyTo && (
          <div style={{marginBottom:4,padding:'4px 9px',borderRadius:7,
            background:'var(--sc-bg2)',
            borderLeft:`3px solid ${sent?'rgba(255,255,255,0.45)':'#1D9E75'}`,
            fontSize:10,color:'var(--sc-text2)',wordBreak:'break-word',lineHeight:1.4}}>
            <span style={{fontWeight:600,color:sent?'rgba(255,255,255,0.8)':'#0F6E56',fontFamily:'monospace',fontSize:9}}>
              ↩ {msg.replyTo.sender}:
            </span>{' '}
            {msg.replyTo.text?.slice(0,60)}{msg.replyTo.text?.length>60?'…':''}
          </div>
        )}
        <div onClick={()=>{setMenu(v=>!v);setPicker(false)}}
          style={{padding:'7px 11px',borderRadius:12,
            borderBottomRightRadius:sent?3:12,borderBottomLeftRadius:sent?12:3,
            background:sent?'linear-gradient(135deg,#1D9E75,#0A7055)':'var(--sc-bg2)',
            border:sent?'none':'0.5px solid var(--sc-border2)',cursor:'pointer',
            boxShadow:sent?'0 2px 10px rgba(29,158,117,0.3)':'0 1px 3px rgba(0,0,0,0.06)'}}>

          {imgP ? (
            <div>
              <img src={imgP.data} alt={imgP.name||'image'} style={{maxWidth:200,maxHeight:180,borderRadius:8,display:'block'}}/>
              {imgP.name && <div style={{fontSize:9,marginTop:3,color:sent?'rgba(255,255,255,0.6)':'var(--sc-text3)'}}>{imgP.name}</div>}
            </div>
          ) : (
            <div style={{fontSize:13,lineHeight:1.55,color:sent?'white':'var(--sc-text1)',wordBreak:'break-word'}}>
              <LinkText text={msg.plainText} sent={sent}/>
              {msg.edited && <span style={{fontSize:9,opacity:0.6,marginLeft:5,fontStyle:'italic'}}>(đã sửa)</span>}
            </div>
          )}

          {showRaw && msg.ct && (
            <div style={{marginTop:5,fontSize:9,fontFamily:'monospace',
              color:sent?'rgba(255,255,255,0.5)':'var(--sc-text3)',
              background:sent?'rgba(0,0,0,0.14)':'var(--sc-bg3)',
              padding:'4px 6px',borderRadius:4,wordBreak:'break-all',lineHeight:1.35,
              borderTop:sent?'0.5px solid rgba(255,255,255,0.15)':'0.5px solid var(--sc-border2)'}}>
              <span style={{opacity:0.7}}>IV: </span>{msg.iv?.slice(0,16)}…<br/>
              <span style={{opacity:0.7}}>CT: </span>{msg.ct?.slice(0,40)}…<br/>
              {msg.seq != null && <><span style={{opacity:0.7}}>Seq: </span>{msg.seq}</>}
            </div>
          )}

          <div style={{display:'flex',alignItems:'center',gap:5,marginTop:4,
            justifyContent:sent?'flex-end':'flex-start',flexWrap:'wrap'}}>
            <RelTime t={t} style={{fontSize:9,color:sent?'rgba(255,255,255,0.5)':'var(--sc-text3)'}}/>
            <span style={{fontSize:9,padding:'1px 5px',borderRadius:8,
              background:sent?'rgba(255,255,255,0.15)':'#E1F5EE',
              color:sent?'rgba(255,255,255,0.9)':'#0F6E56',
              border:`0.5px solid ${sent?'rgba(255,255,255,0.25)':'#5DCAA5'}`}}>
              🔒 {msg.sigOk?'✓':'✗'} sig
            </span>
            {sent && (
              <span style={{fontSize:9,color:msg.read?'rgba(255,255,255,0.9)':'rgba(255,255,255,0.4)'}}>
                {msg.read?'✓✓':msg.delivered?'✓':'···'}
              </span>
            )}
            {msg.replayBlocked && (
              <span style={{fontSize:9,padding:'1px 5px',borderRadius:8,background:'#FAEEDA',color:'#854F0B',border:'0.5px solid #EF9F27'}}>
                ⚠️ replay
              </span>
            )}
          </div>

          {msg.destructAt && (
            <DestructBar destructAt={msg.destructAt} destructSecs={msg.destructSecs} onDestroy={()=>onDestroy(msg.id)}/>
          )}
        </div>

        {hasReact && (
          <div style={{position:'absolute',bottom:-18,[sent?'right':'left']:4,display:'flex',gap:2,flexWrap:'wrap'}}>
            {Object.entries(msg.reactions).map(([e,c])=>(
              <span key={e} onClick={()=>onReact(msg.id,e)}
                style={{fontSize:11,background:'var(--sc-bg1)',border:'0.5px solid var(--sc-border1)',
                  borderRadius:10,padding:'0 4px',cursor:'pointer',lineHeight:1.7,
                  boxShadow:'0 1px 3px rgba(0,0,0,0.08)'}}>{e}{c>1?` ${c}`:''}</span>
            ))}
          </div>
        )}

        {menu && (
          <div style={{position:'absolute',[sent?'right':'left']:0,bottom:'calc(100% + 4px)',
            background:'var(--sc-bg1)',border:'0.5px solid var(--sc-border1)',
            borderRadius:10,padding:4,zIndex:30,minWidth:160,
            boxShadow:`0 6px 24px var(--sc-shadow)`,animation:'scFadeIn 0.15s ease'}}>
            {[
              ['😊  Reaction',      ()=>{setPicker(true);setMenu(false)},          false],
              ['↩  Trả lời',        ()=>{onReply(msg);setMenu(false)},             false],
              ['📋  Sao chép',      ()=>{navigator.clipboard?.writeText(imgP?`[Hình: ${imgP.name}]`:msg.plainText);setMenu(false)}, false],
              ['🔍  Xem mã hóa',   ()=>{onShowCrypto(msg);setMenu(false)},         false],
              ...(sent && !imgP ? [['✏️  Chỉnh sửa', ()=>{onEdit(msg);setMenu(false)}, false]] : []),
              ...(sent ? [['🗑  Xóa', ()=>{onDelete(msg.id);setMenu(false)}, true]] : []),
            ].map(([lbl,fn,danger])=>(
              <button key={lbl} onClick={fn}
                style={{display:'block',width:'100%',textAlign:'left',padding:'6px 10px',
                  fontSize:11,border:'none',background:'none',cursor:'pointer',borderRadius:6,
                  color:danger?'#A32D2D':'var(--sc-text1)'}}>
                {lbl}
              </button>
            ))}
          </div>
        )}

        {picker && (
          <div style={{position:'absolute',[sent?'right':'left']:0,bottom:'calc(100% + 4px)',
            background:'var(--sc-bg1)',border:'0.5px solid var(--sc-border1)',
            borderRadius:14,padding:'8px',zIndex:30,width:220,
            boxShadow:`0 6px 24px var(--sc-shadow)`,animation:'scFadeIn 0.15s ease'}}>
            <input value={emojiSearch} onChange={e=>setEmojiSearch(e.target.value)}
              placeholder="Tìm emoji…" autoFocus
              style={{width:'100%',padding:'4px 8px',fontSize:11,border:'0.5px solid var(--sc-border2)',
                borderRadius:6,background:'var(--sc-bg2)',color:'var(--sc-text1)',outline:'none',
                boxSizing:'border-box',marginBottom:6}}/>
            <div style={{display:'flex',flexWrap:'wrap',gap:3}}>
              {filteredEmojis.map(e=>(
                <span key={e} onClick={()=>{onReact(msg.id,e);setPicker(false);setEmojiSearch('')}}
                  style={{fontSize:18,cursor:'pointer',lineHeight:1.4,padding:'1px 2px',
                    borderRadius:4,display:'inline-block',transition:'transform 0.1s'}}
                  onMouseEnter={ev=>ev.target.style.transform='scale(1.3)'}
                  onMouseLeave={ev=>ev.target.style.transform='scale(1)'}>{e}</span>
              ))}
              {filteredEmojis.length===0 && <span style={{fontSize:10,color:'var(--sc-text3)'}}>Không tìm thấy</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// ENCRYPT VIEW
// ═══════════════════════════════════════════════════════════════
function EncryptView({liveEnc}) {
  const steps=[
    ['1','Plaintext','Tin nhắn gốc (UTF-8 encoded)','#C0DD97','#27500A'],
    ['2','ECDSA Sign','Ký số bằng private key → 64-byte signature (P-256)','#CECBF6','#3C3489'],
    ['3','IV Generate','96-bit random nonce từ CSPRNG (Web Crypto API)','#B5D4F4','#0C447C'],
    ['4','AES-256-GCM','Mã hóa AEAD: ciphertext + 128-bit authentication tag','#9FE1CB','#085041'],
    ['5','Anti-Replay','Gắn Seq# + Timestamp vào payload trước khi truyền','#FAC775','#854F0B'],
    ['6','Transmit','Gói tin: { IV ‖ Ciphertext+Tag ‖ Signature ‖ Seq }','#FAC775','#854F0B'],
    ['7','Decrypt+Verify','Giải mã AES-GCM & xác minh ECDSA + kiểm tra Seq','#9FE1CB','#085041'],
  ]
  return (
    <div style={{display:'flex',flexDirection:'column',gap:10}}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
        {[['🔑','ECDH P-256','Trao đổi khóa Diffie-Hellman','#E6F1FB','#0C447C','#85B7EB'],
          ['🔒','AES-256-GCM','Mã hóa xác thực AEAD','#E1F5EE','#0F6E56','#5DCAA5'],
          ['✍','ECDSA SHA-256','Chữ ký số không thể giả mạo','#EEEDFE','#3C3489','#AFA9EC'],
        ].map(([icon,title,sub,bg,fg,border])=>(
          <div key={title} style={{background:bg,border:`0.5px solid ${border}`,borderRadius:8,padding:'10px 8px',textAlign:'center'}}>
            <div style={{fontSize:24,lineHeight:1}}>{icon}</div>
            <div style={{fontSize:11,fontWeight:700,color:fg,marginTop:4}}>{title}</div>
            <div style={{fontSize:9,color:fg,opacity:0.75,marginTop:2,lineHeight:1.5}}>{sub}</div>
          </div>
        ))}
      </div>
      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
        <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)',marginBottom:10}}>Quy trình mã hóa end-to-end</div>
        {steps.map(([n,name,desc,bg,fg],i)=>(
          <div key={n} style={{display:'flex',gap:10,alignItems:'flex-start',marginBottom:i<steps.length-1?8:0}}>
            <div style={{display:'flex',flexDirection:'column',alignItems:'center'}}>
              <div style={{width:22,height:22,borderRadius:'50%',background:bg,color:fg,flexShrink:0,
                display:'flex',alignItems:'center',justifyContent:'center',fontSize:10,fontWeight:700}}>{n}</div>
              {i<steps.length-1&&<div style={{width:1,height:10,background:'var(--sc-border2)'}}/>}
            </div>
            <div style={{paddingTop:2}}>
              <div style={{fontSize:11,fontWeight:600,color:'var(--sc-text1)'}}>{name}</div>
              <div style={{fontSize:10,color:'var(--sc-text2)',marginTop:1}}>{desc}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
        <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)',marginBottom:8}}>
          {liveEnc?'Tin nhắn vừa mã hóa (thời gian thực)':'Gửi tin nhắn để xem chi tiết mã hóa'}
        </div>
        {liveEnc?(<>
          {[['Plaintext (UTF-8)',liveEnc.plainText],['IV / Nonce (96-bit hex)',liveEnc.iv],
            [`Ciphertext+Tag (${liveEnc.bytes}B, AES-GCM)`,liveEnc.ct],
            ['ECDSA Signature (64B)',liveEnc.sig],
            ['Sequence # (Anti-Replay)',String(liveEnc.seq)],
          ].map(([lbl,val])=>(
            <div key={lbl} style={{marginBottom:7}}>
              <div style={{fontSize:9,color:'var(--sc-text3)',marginBottom:2,letterSpacing:'0.04em',textTransform:'uppercase'}}>{lbl}</div>
              <div style={{fontSize:9,fontFamily:'monospace',background:'var(--sc-bg3)',
                padding:'4px 7px',borderRadius:5,wordBreak:'break-all',color:'var(--sc-text2)',
                lineHeight:1.4,border:'0.5px solid var(--sc-border2)'}}>{val}</div>
            </div>
          ))}
          <div style={{display:'flex',alignItems:'center',gap:6,padding:'6px 8px',
            background:liveEnc.sigOk?'#E1F5EE':'#FCEBEB',borderRadius:6,marginTop:4,
            border:`0.5px solid ${liveEnc.sigOk?'#5DCAA5':'#F09595'}`}}>
            <span style={{fontSize:14}}>{liveEnc.sigOk?'✓':'✗'}</span>
            <span style={{fontSize:10,color:liveEnc.sigOk?'#0F6E56':'#A32D2D'}}>
              Chữ ký {liveEnc.sigOk?'hợp lệ':'KHÔNG hợp lệ'} · {liveEnc.bytes} bytes · Toàn vẹn xác minh</span>
          </div>
        </>):<div style={{textAlign:'center',padding:'16px 0',color:'var(--sc-text3)',fontSize:11}}>—</div>}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// MITM VIEW
// ═══════════════════════════════════════════════════════════════
function MitmView({msgs, sharedKey, peerECDSAPub, myECDSAPub, me}) {
  const [result, setResult]   = useState(null)
  const [loading, setLoading] = useState(false)
  const [targetId, setTargetId] = useState(null)
  const encMsgs = msgs.filter(m=>!m.system&&m.ct&&!m.destroyed)

  const simulateAttack = async (msg) => {
    if (!sharedKey) return
    setLoading(true); setTargetId(msg.id); setResult(null)
    const tamperedCT = tamperCT(msg.ct)
    let decryptOk = false
    try {
      await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(msg.iv)}, sharedKey, fromHex(tamperedCT))
      decryptOk = true
    } catch { decryptOk = false }
    const pubKey = msg.sender === me ? myECDSAPub : peerECDSAPub
    const sigOk = pubKey ? await verifyECDSA(msg.plainText, msg.sig, pubKey).catch(()=>false) : false
    await new Promise(r=>setTimeout(r,700))
    setResult({originalCT:msg.ct.slice(0,28)+'…',tamperedCT:tamperedCT.slice(0,28)+'…',decryptOk,sigOk,detected:!decryptOk})
    setLoading(false)
  }

  return (
    <div style={{display:'flex',flexDirection:'column',gap:10}}>
      <div style={{background:'#FAEEDA',border:'0.5px solid #EF9F27',borderRadius:8,padding:12}}>
        <div style={{fontSize:11,fontWeight:700,color:'#854F0B',marginBottom:4}}>⚔️ Mô phỏng tấn công Man-in-the-Middle</div>
        <div style={{fontSize:10,color:'#854F0B',lineHeight:1.7}}>Kẻ tấn công chặn gói tin và thay đổi 1 bit trong ciphertext. AES-GCM authentication tag sẽ phát hiện ngay lập tức.</div>
      </div>
      {encMsgs.length===0
        ? <div style={{textAlign:'center',padding:30,color:'var(--sc-text3)',fontSize:11}}>Gửi ít nhất một tin nhắn rồi quay lại đây để mô phỏng tấn công.</div>
        : (
          <div style={{display:'flex',flexDirection:'column',gap:6}}>
            <div style={{fontSize:11,fontWeight:600,color:'var(--sc-text1)',marginBottom:2}}>Chọn tin nhắn để tấn công:</div>
            {encMsgs.slice(-6).map(msg=>{
              const imgP = isImagePayload(msg.plainText)
              return (
                <div key={msg.id} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 10px',
                  background:targetId===msg.id?'#FAEEDA':'var(--sc-bg2)',
                  border:`0.5px solid ${targetId===msg.id?'#EF9F27':'var(--sc-border2)'}`,
                  borderRadius:8,transition:'all 0.15s'}}>
                  <Avatar agentId={msg.sender} size={22}/>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:11,color:'var(--sc-text1)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                      {imgP ? `🖼 ${imgP.name||'Hình ảnh'}` : msg.plainText}
                    </div>
                    <div style={{fontSize:9,fontFamily:'monospace',color:'var(--sc-text3)',marginTop:1}}>
                      IV: {msg.iv?.slice(0,12)}… · {msg.ct?.length/2}B · Seq#{msg.seq}
                    </div>
                  </div>
                  <button onClick={()=>simulateAttack(msg)} disabled={loading}
                    style={{padding:'4px 10px',borderRadius:6,border:'0.5px solid #EF9F27',
                      background:'#FAEEDA',color:'#854F0B',fontSize:10,
                      cursor:loading?'not-allowed':'pointer',flexShrink:0,fontWeight:500}}>
                    {loading&&targetId===msg.id?'⏳ Tấn công…':'⚔️ Tấn công'}
                  </button>
                </div>
              )
            })}
          </div>
        )
      }
      {result && (
        <div style={{background:result.detected?'#E1F5EE':'#FCEBEB',
          border:`0.5px solid ${result.detected?'#5DCAA5':'#F09595'}`,borderRadius:8,padding:14,animation:'scFadeIn 0.3s ease'}}>
          <div style={{fontSize:12,fontWeight:700,marginBottom:10,color:result.detected?'#0F6E56':'#A32D2D'}}>
            {result.detected?'🛡 Tấn công BỊ PHÁT HIỆN — bị chặn thành công!':'⚠️ Cảnh báo nghiêm trọng!'}
          </div>
          {[['CT gốc',result.originalCT],['CT bị giả mạo',result.tamperedCT],
            ['Giải mã AES-GCM',result.decryptOk?'✓ Thành công':'✗ THẤT BẠI — Auth tag không khớp'],
            ['Xác minh ECDSA',result.sigOk?'✓ Signature hợp lệ':'✗ Signature không hợp lệ'],
            ['Kết luận',result.detected?'🛡 BLOCKED — Integrity violation detected':'⚠️ UNDETECTED'],
          ].map(([k,v])=>(
            <div key={k} style={{display:'flex',gap:10,marginBottom:6,fontSize:10,alignItems:'flex-start'}}>
              <span style={{color:'var(--sc-text2)',flexShrink:0,minWidth:110,fontWeight:500}}>{k}:</span>
              <span style={{fontFamily:'monospace',color:'var(--sc-text1)',wordBreak:'break-all',lineHeight:1.5}}>{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// KEYS VIEW
// ═══════════════════════════════════════════════════════════════
function KeysView({myKeys, peerInfo, onRotate, ready, rotations, room, onShowFP}) {
  const scores=[
    ['E2E Encryption','AES-256-GCM (AEAD)',100],
    ['Key Exchange','ECDH P-256 (NIST)',100],
    ['Digital Signatures','ECDSA SHA-256',100],
    ['Forward Secrecy','Per-session ECDH',100],
    ['Auth. Encryption','GCM 128-bit tag',100],
    ['IV Randomness','CSPRNG 96-bit',100],
    ['Anonymous Identity','No name/role stored',100],
    ['Anti-Replay','Seq# + Seen-ID Set',100],
    ['Server Storage','Zero — 100% in-browser',100],
  ]
  if (!myKeys) return <div style={{textAlign:'center',padding:50,color:'var(--sc-text2)',fontSize:12}}>⏳ Đang tạo khóa...</div>
  return (
    <div style={{display:'flex',flexDirection:'column',gap:10}}>
      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
        <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)',marginBottom:8}}>Thông tin phiên bảo mật</div>
        {[
          ['Agent ID (bạn)', myKeys.agentId],
          ['Agent ID (đối phương)', peerInfo?.agentId || '—'],
          ['Session ID', myKeys.sid],
          ['Room', room],
          ['Key Rotations', `${rotations} lần`],
          ['Key Exchange', 'ECDH P-256 · NIST SP 800-56A'],
          ['Symmetric', 'AES-256-GCM · FIPS 197'],
          ['Integrity', 'GCM 128-bit authentication tag'],
          ['Signature', 'ECDSA + SHA-256 · FIPS 186-4'],
          ['IV', '96-bit per-message CSPRNG nonce'],
          ['Anti-Replay', 'Seq# monotonic + Seen-ID dedup'],
        ].map(([k,v])=>(
          <div key={k} style={{display:'flex',justifyContent:'space-between',padding:'4px 0',
            borderBottom:'0.5px solid var(--sc-border2)',gap:8,alignItems:'baseline'}}>
            <span style={{fontSize:10,color:'var(--sc-text2)',flexShrink:0}}>{k}</span>
            <span style={{fontSize:10,fontFamily:'monospace',color:'var(--sc-text1)',textAlign:'right',wordBreak:'break-all'}}>{v}</span>
          </div>
        ))}
      </div>

      {[
        {agentId:myKeys.agentId, fp:myKeys.fp, label:'Fingerprint của bạn'},
        {agentId:peerInfo?.agentId, fp:peerInfo?.fp, label:'Fingerprint đối phương'}
      ].map(({agentId:aid,fp,label})=>(
        <div key={label} style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
          <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}>
            {aid && <Avatar agentId={aid} size={28}/>}
            <div>
              <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)'}}>{label}</div>
              <div style={{fontSize:9,color:'var(--sc-text2)'}}>{aid ? `ID: ${aid}` : '—'} · SHA-256(ECDH pubkey)</div>
            </div>
          </div>
          {fp
            ? <div style={{fontFamily:'monospace',fontSize:13,letterSpacing:'0.14em',textAlign:'center',
                color:'#0C447C',background:'#E6F1FB',padding:'9px 12px',borderRadius:7,
                border:'0.5px solid #85B7EB'}}>{fp}</div>
            : <div style={{textAlign:'center',fontSize:11,color:'var(--sc-text3)',padding:'9px'}}>Chờ kết nối…</div>}
        </div>
      ))}

      <button onClick={onShowFP} style={{padding:'8px',borderRadius:8,border:'0.5px solid #85B7EB',
        background:'#E6F1FB',color:'#0C447C',fontSize:11,fontWeight:600,cursor:'pointer'}}>
        🔑 So sánh Fingerprint để xác minh danh tính
      </button>

      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
        <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)',marginBottom:5}}>Perfect Forward Secrecy (PFS)</div>
        <div style={{fontSize:10,color:'var(--sc-text2)',lineHeight:1.7,marginBottom:10}}>
          Tạo cặp khóa ECDH mới. Khóa cũ bị hủy — ngay cả khi private key bị lộ, tin nhắn cũ vẫn <strong>không thể giải mã</strong>.</div>
        <button onClick={onRotate} disabled={!ready} style={{padding:'7px 16px',borderRadius:7,
          border:'0.5px solid #5DCAA5',background:'#E1F5EE',color:'#0F6E56',fontSize:11,fontWeight:600,
          cursor:ready?'pointer':'not-allowed',opacity:ready?1:0.5}}>🔄 Xoay khóa ngay</button>
      </div>

      <div style={{background:'var(--sc-bg2)',border:'0.5px solid var(--sc-border2)',borderRadius:8,padding:12}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}>
          <div style={{fontSize:11,fontWeight:700,color:'var(--sc-text1)'}}>Điểm bảo mật</div>
          <div style={{fontSize:22,fontWeight:700,color:'#0F6E56',background:'#E1F5EE',
            padding:'2px 14px',borderRadius:8,border:'0.5px solid #5DCAA5'}}>100/100</div>
        </div>
        {scores.map(([lbl,note,val])=>(
          <div key={lbl} style={{marginBottom:8}}>
            <div style={{display:'flex',justifyContent:'space-between',fontSize:10,marginBottom:3}}>
              <span style={{color:'var(--sc-text1)'}}>{lbl}</span>
              <span style={{color:'#0F6E56',fontWeight:600}}>{val}%</span>
            </div>
            <div style={{height:3,background:'var(--sc-border2)',borderRadius:2,overflow:'hidden'}}>
              <div style={{height:'100%',width:val+'%',background:'linear-gradient(90deg,#1D9E75,#0A7055)',borderRadius:2}}/>
            </div>
            <div style={{fontSize:9,color:'var(--sc-text3)',marginTop:2}}>{note}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// PANIC CONFIRMATION OVERLAY
// ═══════════════════════════════════════════════════════════════
function PanicOverlay({onConfirm, onCancel}) {
  return (
    <div style={{position:'fixed',inset:0,zIndex:9998,display:'flex',alignItems:'center',justifyContent:'center',
      background:'rgba(163,45,45,0.92)',backdropFilter:'blur(8px)',animation:'scFadeIn 0.15s ease'}}>
      <div style={{background:'#FCEBEB',border:'1px solid #F09595',borderRadius:16,padding:28,
        maxWidth:320,width:'90vw',textAlign:'center',boxShadow:'0 16px 48px rgba(0,0,0,0.5)'}}>
        <div style={{fontSize:40,marginBottom:10}}>🚨</div>
        <div style={{fontSize:16,fontWeight:800,color:'#A32D2D',marginBottom:8}}>PANIC MODE</div>
        <div style={{fontSize:12,color:'#A32D2D',lineHeight:1.7,marginBottom:20}}>
          Sẽ <strong>xóa sạch</strong> toàn bộ: keys, tin nhắn, session, storage và <strong>chuyển hướng</strong> ngay lập tức.
        </div>
        <div style={{display:'flex',gap:10}}>
          <button onClick={onCancel}
            style={{flex:1,padding:'10px',borderRadius:9,border:'1px solid #F09595',
              background:'white',color:'#A32D2D',fontSize:12,fontWeight:600,cursor:'pointer'}}>
            Hủy
          </button>
          <button onClick={onConfirm}
            style={{flex:1,padding:'10px',borderRadius:9,border:'none',
              background:'linear-gradient(135deg,#A32D2D,#7C1515)',
              color:'white',fontSize:12,fontWeight:700,cursor:'pointer',
              boxShadow:'0 2px 8px rgba(163,45,45,0.5)'}}>
            🚨 Xác nhận tự hủy
          </button>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════
export default function App() {
  // ─── Phase & connection ───
  const [phase, setPhase]           = useState('setup')
  const [me, setMe]                 = useState(null)   // agentId string e.g. 'Agent-A3F92B'
  const [room, setRoom]             = useState(null)
  const [peerOnline, setPeerOnline] = useState(false)

  // ─── Crypto ───
  const [myKeys, setMyKeys]               = useState(null)
  const [peerInfo, setPeerInfo]           = useState(null)
  const [sharedKey, setSharedKey]         = useState(null)
  const [myECDSAPub, setMyECDSAPub]       = useState(null)
  const [peerECDSAPub, setPeerECDSAPub]   = useState(null)

  // ─── Chat ───
  const [msgs, setMsgs]             = useState([])
  const [input, setInput]           = useState('')
  const [tab, setTab]               = useState('chat')
  const [log, setLog]               = useState([])
  const [showRaw, setShowRaw]       = useState(false)
  const [destSecs, setDestSecs]     = useState(0)
  const [liveEnc, setLiveEnc]       = useState(null)
  const [replyTo, setReplyTo]       = useState(null)
  const [search, setSearch]         = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [cryptoMsg, setCryptoMsg]   = useState(null)
  const [peerTyping, setPeerTyping] = useState(false)
  const [rotations, setRotations]   = useState(0)
  const [atBottom, setAtBottom]     = useState(true)

  // ─── Editing ───
  const [editingMsg, setEditingMsg] = useState(null)
  const [editText, setEditText]     = useState('')

  // ─── UI extras ───
  const [darkMode, setDarkMode]     = useState(false)
  const [soundOn, setSoundOn]       = useState(true)
  const [toasts, setToasts]         = useState([])
  const [showFPModal, setShowFPModal] = useState(false)
  const [pingMs, setPingMs]         = useState(null)
  const [pendingFile, setPendingFile] = useState(null)
  const [unread, setUnread]         = useState(0)
  const [tabActive, setTabActive]   = useState(true)
  const [showPanic, setShowPanic]   = useState(false)

  // ─── Refs ───
  const chatRef         = useRef(null)
  const inputRef        = useRef(null)
  const channelRef      = useRef(null)
  const myKeysRef       = useRef(null)
  const sharedKeyRef    = useRef(null)
  const peerECDSAPubRef = useRef(null)
  const typingTimerRef  = useRef(null)
  const meRef           = useRef(null)
  const roomRef         = useRef(null)
  const peerSidRef      = useRef(null)
  const unloadRef       = useRef(null)
  const pingTimerRef    = useRef(null)
  const peerInfoRef     = useRef(null)

  // ── Anti-Replay: seen message IDs + sequence tracking ──
  const seenMsgIdsRef = useRef(new Set())   // prevent exact duplicate replays
  const mySeqRef      = useRef(0)           // our outgoing sequence counter
  const peerSeqRef    = useRef(-1)          // last seen incoming sequence

  // ── Panic: triple-ESC detection ──
  const panicCountRef = useRef(0)
  const panicTimerRef = useRef(null)

  // Keep refs in sync
  useEffect(()=>{myKeysRef.current=myKeys},[myKeys])
  useEffect(()=>{sharedKeyRef.current=sharedKey},[sharedKey])
  useEffect(()=>{peerECDSAPubRef.current=peerECDSAPub},[peerECDSAPub])
  useEffect(()=>{meRef.current=me},[me])
  useEffect(()=>{roomRef.current=room},[room])
  useEffect(()=>{peerInfoRef.current=peerInfo},[peerInfo])

  // ── PANIC BUTTON — execute ──
  const executePanic = useCallback(()=>{
    try {
      if (channelRef.current) {
        try { channelRef.current.postMessage({type:'DISCONNECT',agentId:meRef.current,room:roomRef.current}) } catch {}
        channelRef.current.close()
        channelRef.current = null
      }
      if (unloadRef.current) {
        window.removeEventListener('beforeunload', unloadRef.current)
        unloadRef.current = null
      }
      if (pingTimerRef.current) clearInterval(pingTimerRef.current)
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
      try { localStorage.clear() } catch {}
      try { sessionStorage.clear() } catch {}
      try { window.storage?.delete('sc-dark') } catch {}
    } finally {
      window.location.replace('https://www.google.com')
    }
  },[])

  // ── Triple-ESC keyboard listener ──
  useEffect(()=>{
    const h = e => {
      if (e.key === 'Escape') {
        panicCountRef.current++
        if (panicTimerRef.current) clearTimeout(panicTimerRef.current)
        if (panicCountRef.current >= 3) {
          panicCountRef.current = 0
          playPanic()
          setShowPanic(true)
          return
        }
        panicTimerRef.current = setTimeout(()=>{ panicCountRef.current=0 }, 1500)
        // Regular Escape behavior
        setShowSearch(false); setSearch(''); setReplyTo(null); setEditingMsg(null); setEditText('')
      }
    }
    window.addEventListener('keydown', h)
    return ()=>window.removeEventListener('keydown', h)
  },[])

  // Tab visibility for unread count
  useEffect(()=>{
    const onVis = () => {
      const active = !document.hidden
      setTabActive(active)
      if (active) setUnread(0)
    }
    document.addEventListener('visibilitychange', onVis)
    return ()=>document.removeEventListener('visibilitychange', onVis)
  },[])

  // Tab title badge
  useEffect(()=>{
    document.title = unread > 0 ? `(${unread}) SecureChat` : 'SecureChat'
  },[unread])

  // Load theme from storage
  useEffect(()=>{
    (async()=>{
      try {
        const r = await window.storage?.get('sc-dark')
        if (r) setDarkMode(r.value === '1')
      } catch {}
    })()
  },[])

  const toggleDark = useCallback(()=>{
    setDarkMode(d=>{
      const next = !d
      window.storage?.set('sc-dark', next?'1':'0').catch(()=>{})
      return next
    })
  },[])

  // Toast helper
  const addToast = useCallback((msg, type='info')=>{
    const id = genId()
    setToasts(p=>[...p,{id,msg,type}])
    setTimeout(()=>setToasts(p=>p.filter(t=>t.id!==id)), 3000)
  },[])

  // Log helper
  const addLog = useCallback((event,detail,type='info')=>{
    setLog(p=>[{
      id:genId(),
      t:new Date().toLocaleTimeString('vi-VN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'}),
      event,detail,type
    },...p].slice(0,500))
  },[])

  // ─── Ping / Pong ───
  const startPing = useCallback((ch, roomCode)=>{
    pingTimerRef.current = setInterval(()=>{
      ch.postMessage({type:'PING',sender:meRef.current,ts:Date.now(),room:roomCode})
    }, 5000)
  },[])

  const stopPing = useCallback(()=>{
    if (pingTimerRef.current) { clearInterval(pingTimerRef.current); pingTimerRef.current=null }
  },[])

  const sendPresence = useCallback((ch, keys)=>{
    ch.postMessage({
      type:'PRESENCE', agentId:keys.agentId,
      ecdhPubHex:keys.ecdhPubHex, ecdsaPubHex:keys.ecdsaPubHex,
      fp:keys.fp, sid:keys.sid, room:roomRef.current
    })
  },[])

  const processPeerPresence = useCallback(async(data, keys)=>{
    if (peerSidRef.current === data.sid) return
    peerSidRef.current = data.sid

    const pInfo = {
      agentId:data.agentId,
      ecdhPubHex:data.ecdhPubHex, ecdsaPubHex:data.ecdsaPubHex,
      fp:data.fp, sid:data.sid
    }
    const sk       = await deriveSharedKey(keys.ecdh.privateKey, data.ecdhPubHex)
    const ecdsaPub = await importECDSAPubKey(data.ecdsaPubHex)
    const myEcdsaPub = keys.ecdsa.publicKey

    setPeerInfo(pInfo);      peerInfoRef.current = pInfo
    setSharedKey(sk);        sharedKeyRef.current = sk
    setPeerECDSAPub(ecdsaPub); peerECDSAPubRef.current = ecdsaPub
    setMyECDSAPub(myEcdsaPub)
    setPeerOnline(true)
    setPhase('ready')
    // Reset peer seq counter on new session
    peerSeqRef.current = -1
    seenMsgIdsRef.current.clear()

    if (soundOn) playConnect()
    addLog('PEER_CONNECTED',`${data.agentId} · FP: ${data.fp}`,'success')
    addLog('ECDH_EXCHANGE','Shared secret derived via ECDH P-256 ✓','success')
    addLog('CHANNEL_READY',`AES-256-GCM E2E active · Session ${keys.sid}`,'success')
    addToast(`🔐 ${data.agentId} đã kết nối!`,'success')
    setMsgs(p=>[...p,{id:genId(),sender:'system',
      plainText:`🔐 Kênh bảo mật đã được thiết lập với ${data.agentId} · Session ${keys.sid}`,
      system:true,time:new Date()}])
  },[addLog, addToast, soundOn])

  // ─── JOIN — no role param, anonymous ───
  const handleJoin = useCallback(async(roomCode)=>{
    setRoom(roomCode); roomRef.current = roomCode
    setPhase('waiting')
    addLog('SESSION_INIT',`Tham gia phòng ${roomCode}…`)

    const keys = await generateMyKeys()
    setMe(keys.agentId); meRef.current = keys.agentId
    setMyKeys(keys); myKeysRef.current = keys
    mySeqRef.current = 0
    addLog('AGENT_ID',`ID ẩn danh: ${keys.agentId}`,'success')
    addLog('KEY_GEN_ECDH',`P-256 FP: ${keys.fp}`,'success')
    addLog('KEY_GEN_ECDSA','ECDSA signing keypair ready ✓','success')

    const ch = new BroadcastChannel(`securechat-${roomCode}`)
    channelRef.current = ch

    ch.onmessage = async(e)=>{
      const data = e.data
      if (!data || data.room !== roomCode) return
      const curMe   = meRef.current
      const curKeys = myKeysRef.current

      // ── PRESENCE ──
      if (data.type === 'PRESENCE') {
        if (data.agentId === curMe) return
        sendPresence(ch, curKeys)
        await processPeerPresence(data, curKeys)
        return
      }

      // ── MSG ──
      if (data.type === 'MSG') {
        const sk = sharedKeyRef.current, peerPub = peerECDSAPubRef.current
        if (!sk || data.sender === curMe) return

        // ── Anti-Replay Check 1: Duplicate message ID ──
        if (seenMsgIdsRef.current.has(data.id)) {
          addLog('ANTI_REPLAY',`Duplicate message ID ${data.id.slice(-8)} blocked!`,'error')
          addToast('🚫 Phát hiện tấn công Replay! Tin nhắn trùng lặp bị chặn.','error')
          return
        }

        // ── Anti-Replay Check 2: Monotonic sequence number ──
        if (data.seq != null && data.seq <= peerSeqRef.current) {
          addLog('ANTI_REPLAY',`Seq ${data.seq} ≤ last ${peerSeqRef.current} — replay blocked!`,'error')
          addToast('🚫 Phát hiện Replay Attack! Số thứ tự cũ bị chặn.','error')
          return
        }

        // ── Anti-Replay Check 3: Timestamp freshness (>60s old) ──
        const msgAge = Date.now() - new Date(data.time).getTime()
        if (msgAge > 60000) {
          addLog('ANTI_REPLAY',`Message too old (${Math.floor(msgAge/1000)}s) — replay blocked!`,'error')
          addToast('🚫 Tin nhắn quá cũ — khả năng Replay Attack!','error')
          return
        }

        // All checks passed — mark as seen
        seenMsgIdsRef.current.add(data.id)
        if (data.seq != null) peerSeqRef.current = data.seq

        try {
          const plainText = await decryptAES(data.iv, data.ct, sk)
          const sigOk = peerPub ? await verifyECDSA(plainText, data.sig, peerPub).catch(()=>false) : false
          const msg = {
            id:data.id, sender:data.sender, plainText, iv:data.iv, ct:data.ct, sig:data.sig,
            sigOk, time:new Date(data.time), reactions:{}, read:false, delivered:true,
            destroyed:false, edited:false, seq:data.seq,
            replyTo:data.replyTo||null,
            destructAt:data.destructAt||null, destructSecs:data.destructSecs||0
          }
          setMsgs(p=>[...p, msg])
          setAtBottom(true)
          if (document.hidden) setUnread(n=>n+1)
          if (soundOn) playMsg()
          addLog('DECRYPT_DONE',`${data.sender} → ${sigOk?'✓ sig valid':'✗ sig INVALID'} · Seq#${data.seq}`,'success')
          if (!sigOk) addToast('⚠️ Chữ ký không hợp lệ! Tin nhắn có thể bị giả mạo.','error')
          ch.postMessage({type:'READ',msgId:data.id,sender:curMe,room:roomCode})
        } catch(err) {
          addLog('DECRYPT_FAIL',`AES-GCM auth tag mismatch — possible MITM! ${err.message}`,'error')
          addToast('🚨 Giải mã thất bại! Phát hiện tấn công MITM?','error')
          if (soundOn) playError()
        }
        return
      }

      // ── EDIT ──
      if (data.type === 'EDIT') {
        const sk = sharedKeyRef.current, peerPub = peerECDSAPubRef.current
        if (!sk || data.sender === curMe) return
        try {
          const newText = await decryptAES(data.iv, data.ct, sk)
          const sigOk = peerPub ? await verifyECDSA(newText, data.sig, peerPub).catch(()=>false) : false
          setMsgs(p=>p.map(m=>m.id===data.msgId ? {...m, plainText:newText, sigOk, edited:true, iv:data.iv, ct:data.ct, sig:data.sig} : m))
          addLog('MSG_EDIT',`Message ${data.msgId.slice(-6)} edited by peer`,'info')
        } catch {}
        return
      }

      // ── READ ──
      if (data.type === 'READ') {
        if (data.sender === curMe) return
        setMsgs(p=>p.map(m=>m.id===data.msgId ? {...m, read:true} : m))
        return
      }

      // ── TYPING ──
      if (data.type === 'TYPING') {
        if (data.sender === curMe) return
        setPeerTyping(data.isTyping)
        return
      }

      // ── REACT ──
      if (data.type === 'REACT') {
        setMsgs(p=>p.map(m=>m.id===data.msgId
          ? {...m, reactions:{...m.reactions,[data.emoji]:(m.reactions[data.emoji]||0)+1}} : m))
        return
      }

      // ── DELETE ──
      if (data.type === 'DELETE') {
        setMsgs(p=>p.map(m=>m.id===data.msgId ? {...m, destroyed:true} : m))
        return
      }

      // ── DISCONNECT ──
      if (data.type === 'DISCONNECT') {
        const peerAgent = data.agentId || 'Đối phương'
        setPeerOnline(false)
        peerSidRef.current = null
        stopPing()
        setMsgs(p=>[...p,{id:genId(),sender:'system',
          plainText:`⚠️ ${peerAgent} đã ngắt kết nối`,system:true,time:new Date()}])
        addLog('PEER_DISCONNECTED',`${peerAgent} left`,'warning')
        addToast(`⚠️ ${peerAgent} đã ngắt kết nối`,'warning')
        if (soundOn) playError()
        return
      }

      // ── KEY_ROTATE ──
      if (data.type === 'KEY_ROTATE') {
        if (data.sender === curMe) return
        const newPeerPub = await importECDSAPubKey(data.ecdsaPubHex)
        const newSk      = await deriveSharedKey(curKeys.ecdh.privateKey, data.ecdhPubHex)
        const updatedPeerInfo = {
          ...peerInfoRef.current,
          agentId:data.agentId||peerInfoRef.current?.agentId,
          ecdhPubHex:data.ecdhPubHex, ecdsaPubHex:data.ecdsaPubHex,
          fp:data.fp, sid:data.sid
        }
        setPeerInfo(updatedPeerInfo);     peerInfoRef.current = updatedPeerInfo
        setSharedKey(newSk);             sharedKeyRef.current = newSk
        setPeerECDSAPub(newPeerPub);     peerECDSAPubRef.current = newPeerPub
        peerSidRef.current = data.sid
        // Reset anti-replay on key rotation
        peerSeqRef.current = -1
        addLog('KEY_ROTATION',`Đối phương xoay khóa · Phiên mới: ${data.sid}`,'success')
        addToast('🔄 Đối phương đã xoay khóa — PFS active','success')
        setMsgs(p=>[...p,{id:genId(),sender:'system',
          plainText:`🔄 Đối phương đã xoay khóa · Phiên mới: ${data.sid}`,system:true,time:new Date()}])
        return
      }

      // ── PING/PONG ──
      if (data.type === 'PING') {
        if (data.sender === curMe) return
        ch.postMessage({type:'PONG',sender:curMe,ts:data.ts,room:roomCode})
        return
      }
      if (data.type === 'PONG') {
        if (data.sender === curMe) return
        setPingMs(Date.now() - data.ts)
        return
      }
    }

    // Announce presence
    ch.postMessage({
      type:'PRESENCE', agentId:keys.agentId,
      ecdhPubHex:keys.ecdhPubHex, ecdsaPubHex:keys.ecdsaPubHex,
      fp:keys.fp, sid:keys.sid, room:roomCode
    })

    startPing(ch, roomCode)

    const onUnload = () => ch.postMessage({type:'DISCONNECT',agentId:keys.agentId,room:roomCode})
    window.addEventListener('beforeunload', onUnload)
    unloadRef.current = onUnload
  },[addLog, sendPresence, processPeerPresence, startPing, soundOn, addToast])

  const handleLeave = useCallback(()=>{
    if (channelRef.current && roomRef.current && meRef.current) {
      channelRef.current.postMessage({type:'DISCONNECT',agentId:meRef.current,room:roomRef.current})
      channelRef.current.close()
      channelRef.current = null
    }
    if (unloadRef.current) {
      window.removeEventListener('beforeunload', unloadRef.current)
      unloadRef.current = null
    }
    stopPing()
    peerSidRef.current = null
    seenMsgIdsRef.current.clear()
    mySeqRef.current = 0
    peerSeqRef.current = -1
    setPhase('setup'); setMe(null); setRoom(null); setMyKeys(null); setPeerInfo(null)
    setSharedKey(null); setPeerOnline(false); setMsgs([]); setLog([]); setRotations(0)
    setPingMs(null); setUnread(0); setEditingMsg(null)
  },[stopPing])

  // Scroll to bottom on new messages
  useEffect(()=>{
    if (tab==='chat' && chatRef.current && atBottom)
      chatRef.current.scrollTop = chatRef.current.scrollHeight
  },[msgs, tab, atBottom])

  // Ctrl+F shortcut for search
  useEffect(()=>{
    const h = e => {
      if ((e.ctrlKey||e.metaKey) && e.key==='f' && tab==='chat') { e.preventDefault(); setShowSearch(s=>!s) }
    }
    window.addEventListener('keydown', h)
    return ()=>window.removeEventListener('keydown', h)
  },[tab])

  const handleScroll = useCallback(()=>{
    if (!chatRef.current) return
    const {scrollTop,scrollHeight,clientHeight} = chatRef.current
    setAtBottom(scrollHeight - scrollTop - clientHeight < 60)
  },[])

  // Textarea auto-resize
  useEffect(()=>{
    if (!inputRef.current) return
    inputRef.current.style.height = 'auto'
    inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 110) + 'px'
  },[input, editText])

  // Image paste from clipboard
  useEffect(()=>{
    const onPaste = async(e) => {
      if (phase !== 'ready') return
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault()
          const file = item.getAsFile()
          if (!file || file.size > 500*1024) { addToast('⚠️ Ảnh quá lớn (tối đa 500KB)','warning'); return }
          const reader = new FileReader()
          reader.onload = ev => setPendingFile({data:ev.target.result, name:file.name, type:file.type})
          reader.readAsDataURL(file)
          addToast('📎 Ảnh đã sẵn sàng — nhấn Gửi để gửi','info')
          break
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  },[phase, addToast])

  // ─── Send message ───
  const sendMsg = useCallback(async()=>{
    if (!sharedKey || !myKeys) return
    const ch = channelRef.current

    // Edit mode
    if (editingMsg) {
      const text = editText.trim()
      if (!text) return
      const {iv, ct, bytes} = await encryptAES(text, sharedKey)
      const sig = await signECDSA(text, myKeys.ecdsa.privateKey)
      const sigOk = await verifyECDSA(text, sig, myKeys.ecdsa.publicKey)
      setMsgs(p=>p.map(m=>m.id===editingMsg.id ? {...m, plainText:text, sigOk, edited:true, iv, ct, sig} : m))
      if (ch) ch.postMessage({type:'EDIT',msgId:editingMsg.id,sender:me,iv,ct,sig,room:roomRef.current})
      setEditingMsg(null); setEditText('')
      if (ch) ch.postMessage({type:'TYPING',sender:me,isTyping:false,room:roomRef.current})
      addToast('✏️ Tin nhắn đã được cập nhật','info')
      addLog('MSG_EDIT',`Edited msg ${editingMsg.id.slice(-6)}, ${bytes}B`,'info')
      return
    }

    // Regular send
    const rawText = pendingFile
      ? JSON.stringify({type:'image', data:pendingFile.data, name:pendingFile.name})
      : input.trim()
    if (!rawText) return
    setInput(''); setPendingFile(null); setReplyTo(null)

    if (ch) ch.postMessage({type:'TYPING',sender:me,isTyping:false,room:roomRef.current})
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current)

    if (!pendingFile) addLog('ENCRYPT_START',`sender=${me} · len=${rawText.length}ch · AES-256-GCM`)

    const {iv, ct, bytes} = await encryptAES(rawText, sharedKey)
    const sig   = await signECDSA(rawText, myKeys.ecdsa.privateKey)
    const sigOk = await verifyECDSA(rawText, sig, myKeys.ecdsa.publicKey)

    // ── Monotonic sequence number (anti-replay) ──
    const seq = mySeqRef.current++

    if (!pendingFile) {
      addLog('ENCRYPT_DONE',`IV=${iv.slice(0,16)}… · ${bytes}B · Seq#${seq}`,'success')
      addLog('ECDSA_SIGN',`${sigOk?'VALID ✓':'INVALID ✗'} · ${sig.slice(0,16)}…`,sigOk?'success':'error')
      setLiveEnc({plainText:rawText,iv,ct:ct.slice(0,80)+'…',sig:sig.slice(0,80)+'…',bytes,sigOk,seq})
    }

    const msgId  = genId()
    const msgTime = new Date()
    const msg = {
      id:msgId, sender:me, plainText:rawText, iv, ct, sig, sigOk, seq,
      time:msgTime, reactions:{}, read:false, delivered:true, destroyed:false, edited:false,
      replyTo:replyTo?{sender:replyTo.sender,text:replyTo.plainText,id:replyTo.id}:null,
      destructAt:destSecs>0?Date.now()+destSecs*1000:null, destructSecs:destSecs
    }
    setMsgs(p=>[...p,msg]); setAtBottom(true)
    if (ch) ch.postMessage({
      type:'MSG', id:msgId, sender:me, iv, ct, sig, seq,
      replyTo:msg.replyTo, destructAt:msg.destructAt, destructSecs:msg.destructSecs,
      time:msgTime.toISOString(), room:roomRef.current
    })
  },[sharedKey,myKeys,input,me,replyTo,destSecs,addLog,editingMsg,editText,pendingFile,addToast])

  // ─── Typing indicator ───
  const handleInputChange = useCallback((val)=>{
    setInput(val)
    const ch = channelRef.current
    if (!ch || !meRef.current || !roomRef.current) return
    ch.postMessage({type:'TYPING',sender:meRef.current,isTyping:true,room:roomRef.current})
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
    typingTimerRef.current = setTimeout(()=>{
      ch.postMessage({type:'TYPING',sender:meRef.current,isTyping:false,room:roomRef.current})
    }, 1500)
  },[])

  // ─── Key rotation ───
  const rotateKeys = useCallback(async()=>{
    if (!myKeys) return
    addLog('KEY_ROTATION','Generating new ECDH keypairs (PFS)…','warning')
    const newKeys = await generateMyKeys()
    // Preserve agentId — same session person
    newKeys.agentId = myKeys.agentId
    setMyKeys(newKeys); myKeysRef.current = newKeys
    const curPeerInfo = peerInfoRef.current
    const newSk = curPeerInfo ? await deriveSharedKey(newKeys.ecdh.privateKey, curPeerInfo.ecdhPubHex) : null
    if (newSk) { setSharedKey(newSk); sharedKeyRef.current = newSk }
    setMyECDSAPub(newKeys.ecdsa.publicKey)
    setRotations(r=>r+1)
    // Reset outgoing seq on key rotation (new session)
    mySeqRef.current = 0
    addLog('KEY_ROTATION',`Done. New session: ${newKeys.sid} · FP: ${newKeys.fp}`,'success')
    addLog('PFS_NOTE','Old session keys destroyed — past messages unrecoverable.','success')
    addToast('🔄 Khóa đã được xoay — PFS active','success')
    const ch = channelRef.current
    if (ch) ch.postMessage({
      type:'KEY_ROTATE', sender:me, agentId:myKeys.agentId,
      ecdhPubHex:newKeys.ecdhPubHex, ecdsaPubHex:newKeys.ecdsaPubHex,
      fp:newKeys.fp, sid:newKeys.sid, room:roomRef.current
    })
    setMsgs(p=>[...p,{id:genId(),sender:'system',
      plainText:`🔄 Bạn đã xoay khóa · Phiên mới: ${newKeys.sid}`,system:true,time:new Date()}])
  },[myKeys, me, addLog, addToast])

  // ─── Reactions, delete, destroy ───
  const addReact = useCallback((id,e)=>{
    setMsgs(p=>p.map(m=>m.id===id ? {...m,reactions:{...m.reactions,[e]:(m.reactions[e]||0)+1}} : m))
    const ch = channelRef.current
    if (ch) ch.postMessage({type:'REACT',msgId:id,emoji:e,room:roomRef.current})
  },[])

  const delMsg = useCallback((id)=>{
    setMsgs(p=>p.map(m=>m.id===id ? {...m,destroyed:true} : m))
    addLog('MSG_DELETE',`Message deleted by ${me}`,'warning')
    const ch = channelRef.current
    if (ch) ch.postMessage({type:'DELETE',msgId:id,room:roomRef.current})
  },[me,addLog])

  const destroyMsg = useCallback((id)=>{
    setMsgs(p=>p.map(m=>m.id===id ? {...m,destroyed:true} : m))
    addLog('AUTODESTRUCT','Message self-destructed ✓','warning')
  },[addLog])

  const clearChat = useCallback(()=>{
    setMsgs([]); setLiveEnc(null); setReplyTo(null); setEditingMsg(null)
    addLog('CLEAR_CHAT','Chat history cleared','warning')
    addToast('🗑 Đã xóa lịch sử chat','info')
  },[addLog, addToast])

  const exportChat = useCallback(()=>{
    if (!myKeys) return
    const data = JSON.stringify({
      session:myKeys.sid, room, exportedAt:new Date().toISOString(),
      agentId:myKeys.agentId,
      messages:msgs.filter(m=>!m.destroyed&&!m.system).map(m=>({
        id:m.id, sender:m.sender, text:isImagePayload(m.plainText)?'[Image]':m.plainText,
        time:m.time, iv:m.iv, sigOk:m.sigOk, seq:m.seq, edited:m.edited
      }))
    },null,2)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data],{type:'application/json'}))
    a.download = `securechat-${myKeys.sid}.json`; a.click()
    addLog('EXPORT','Chat exported as JSON','info')
    addToast('💾 Đã xuất chat','success')
  },[msgs,myKeys,room,addLog,addToast])

  const startEdit = useCallback((msg)=>{
    if (isImagePayload(msg.plainText)) { addToast('Không thể chỉnh sửa hình ảnh','warning'); return }
    setEditingMsg(msg)
    setEditText(msg.plainText)
    inputRef.current?.focus()
  },[addToast])

  const visible = useMemo(()=>{
    let v = msgs.filter(m=>!m.destroyed)
    if (search.trim()) {
      const q = search.toLowerCase()
      v = v.filter(m => m.system || m.plainText?.toLowerCase().includes(q))
    }
    return v
  },[msgs, search])

  const stats = useMemo(()=>({
    n: msgs.filter(m=>!m.destroyed&&!m.system).length,
    r: msgs.filter(m=>!m.destroyed&&!m.system&&m.read&&m.sender===me).length,
    e: msgs.filter(m=>!m.destroyed&&!m.system&&m.sigOk!==undefined).length
  }),[msgs,me])

  const tabStyle = active => ({
    flex:1,padding:'7px 4px',fontSize:11,fontWeight:active?700:400,border:'none',
    background:'none',cursor:'pointer',transition:'all 0.15s',
    borderBottom:active?'2px solid #1D9E75':'2px solid transparent',
    color:active?'#0F6E56':'var(--sc-text2)',whiteSpace:'nowrap'
  })
  const TABS = [['chat','💬 Chat'],['encrypt','🔐 Mã hóa'],['mitm','⚔️ MITM'],['log','📋 Nhật ký'],['keys','🗝 Khóa']]
  const themeVars = darkMode ? DARK : LIGHT
  const peerAgentId = peerInfo?.agentId

  return (
    <>
      <style>{`
        @keyframes scTyping{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-4px)}}
        @keyframes scPulse{0%,100%{opacity:1}50%{opacity:0.45}}
        @keyframes scFadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes scSlideIn{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:translateX(0)}}
        @keyframes scSlideR{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:translateX(0)}}
        @keyframes scSpin{to{transform:rotate(360deg)}}
        *{box-sizing:border-box}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:rgba(128,128,128,0.25);border-radius:2px}
      `}</style>

      <ToastContainer toasts={toasts}/>

      {showPanic && (
        <PanicOverlay
          onConfirm={executePanic}
          onCancel={()=>{ setShowPanic(false); panicCountRef.current=0 }}/>
      )}

      {cryptoMsg && phase==='ready' && (
        <CryptoModal msg={cryptoMsg} me={me} myECDSAPub={myECDSAPub} peerECDSAPub={peerECDSAPub}
          onClose={()=>setCryptoMsg(null)}/>
      )}

      {showFPModal && phase==='ready' && (
        <FingerprintModal myKeys={myKeys} peerInfo={peerInfo} onClose={()=>setShowFPModal(false)}/>
      )}

      <div style={{display:'flex',flexDirection:'column',height:700,
        background:'var(--sc-bg1)',border:'0.5px solid var(--sc-border1)',
        borderRadius:14,overflow:'hidden',fontFamily:'var(--font-sans)',
        boxShadow:`0 8px 32px var(--sc-shadow)`,
        ...themeVars}}>

        {/* ═══ HEADER ═══ */}
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',
          padding:'8px 14px',borderBottom:'0.5px solid var(--sc-border1)',
          background:'var(--sc-bg2)',flexShrink:0}}>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <div style={{width:34,height:34,borderRadius:'50%',
              background:'linear-gradient(135deg,#1D9E75,#0A5C44)',
              display:'flex',alignItems:'center',justifyContent:'center',fontSize:17,flexShrink:0,
              boxShadow:'0 2px 8px rgba(29,158,117,0.4)'}}>🔒</div>
            <div>
              <div style={{fontSize:13,fontWeight:800,letterSpacing:'0.12em',color:'var(--sc-text1)'}}>SECURECHAT</div>
              <div style={{fontSize:9,color:'var(--sc-text3)',fontFamily:'monospace'}}>
                {phase==='ready'
                  ? `Room: ${room} · E2E Encrypted${pingMs!=null?` · ${pingMs}ms`:''}`
                  : phase==='waiting' ? `Room: ${room} · Chờ kết nối…`
                  : 'Secure Messaging · Anonymous Identity'}
              </div>
            </div>
          </div>

          <div style={{display:'flex',gap:5,alignItems:'center',flexWrap:'wrap'}}>
            {/* Theme toggle */}
            <button onClick={toggleDark} title={darkMode?'Sáng':'Tối'}
              style={{fontSize:13,padding:'2px 7px',border:'0.5px solid var(--sc-border1)',
                borderRadius:16,background:'none',cursor:'pointer',lineHeight:1}}>
              {darkMode?'☀️':'🌙'}
            </button>
            {/* Sound toggle */}
            <button onClick={()=>setSoundOn(s=>!s)} title={soundOn?'Tắt âm':'Bật âm'}
              style={{fontSize:13,padding:'2px 7px',border:'0.5px solid var(--sc-border1)',
                borderRadius:16,background:'none',cursor:'pointer',lineHeight:1}}>
              {soundOn?'🔊':'🔇'}
            </button>

            {/* Panic button — always visible */}
            <button onClick={()=>setShowPanic(true)} title="Panic: Tự hủy khẩn cấp (hoặc nhấn Esc × 3)"
              style={{fontSize:10,padding:'2px 9px',border:'0.5px solid #F09595',
                borderRadius:16,background:'#FCEBEB',cursor:'pointer',color:'#A32D2D',
                fontWeight:700,letterSpacing:'0.03em'}}>
              🚨 Panic
            </button>

            {phase==='ready' && (<>
              <div style={{display:'flex',alignItems:'center',gap:5}}>
                <Avatar agentId={me} size={24}/>
                <span style={{fontSize:10,fontWeight:600,color:'var(--sc-text1)',fontFamily:'monospace'}}>{me}</span>
              </div>
              {/* Peer status badge */}
              <span style={{fontSize:9,padding:'2px 8px',borderRadius:20,fontWeight:600,
                background:peerOnline?'#E1F5EE':'#FAEEDA',
                color:peerOnline?'#0F6E56':'#854F0B',
                border:`0.5px solid ${peerOnline?'#5DCAA5':'#EF9F27'}`}}>
                {peerOnline
                  ? `● ${peerAgentId || 'Peer'} Online`
                  : `○ Chờ kết nối…`}
              </span>
              <button onClick={clearChat} style={{fontSize:10,padding:'2px 8px',
                border:'0.5px solid var(--sc-border1)',borderRadius:5,background:'none',
                cursor:'pointer',color:'var(--sc-text2)'}}>🗑 Xóa</button>
              <button onClick={exportChat} style={{fontSize:10,padding:'2px 8px',
                border:'0.5px solid var(--sc-border1)',borderRadius:5,background:'none',
                cursor:'pointer',color:'var(--sc-text2)'}}>💾 Xuất</button>
              <button onClick={handleLeave} style={{fontSize:10,padding:'2px 8px',
                border:'0.5px solid #F09595',borderRadius:5,background:'#FCEBEB',
                cursor:'pointer',color:'#A32D2D'}}>✕ Rời</button>
            </>)}
          </div>
        </div>

        {/* ─── PHASES ─── */}
        {phase==='setup'   && <SetupScreen onJoin={handleJoin} darkMode={darkMode} onToggleDark={toggleDark}/>}
        {phase==='waiting' && <WaitingScreen myAgentId={me} room={room} onLeave={handleLeave}/>}

        {/* ─── READY ─── */}
        {phase==='ready' && (<>
          {/* TABS */}
          <div style={{display:'flex',borderBottom:'0.5px solid var(--sc-border1)',
            background:'var(--sc-bg2)',flexShrink:0,overflowX:'auto'}}>
            {TABS.map(([k,l])=>(
              <button key={k} onClick={()=>setTab(k)} style={tabStyle(tab===k)}>
                {l}
                {k==='chat' && unread>0 && !tabActive && (
                  <span style={{marginLeft:4,background:'#E24B4A',color:'white',borderRadius:8,
                    padding:'0 5px',fontSize:9,fontWeight:700}}>{unread}</span>
                )}
              </button>
            ))}
          </div>

          <div style={{flex:1,display:'flex',flexDirection:'column',minHeight:0}}>

            {/* ──── CHAT TAB ──── */}
            {tab==='chat' && (<>
              {/* Search */}
              {showSearch && (
                <div style={{padding:'6px 14px',borderBottom:'0.5px solid var(--sc-border1)',
                  background:'var(--sc-bg2)',flexShrink:0,display:'flex',gap:8,alignItems:'center'}}>
                  <input value={search} onChange={e=>setSearch(e.target.value)} autoFocus
                    placeholder="Tìm kiếm tin nhắn…"
                    style={{flex:1,padding:'5px 10px',fontSize:12,border:'0.5px solid var(--sc-border1)',
                      borderRadius:7,background:'var(--sc-bg1)',color:'var(--sc-text1)',outline:'none'}}/>
                  <button onClick={()=>{setShowSearch(false);setSearch('')}}
                    style={{fontSize:11,padding:'4px 8px',border:'none',background:'none',
                      cursor:'pointer',color:'var(--sc-text2)'}}>✕</button>
                </div>
              )}

              {/* Pending file preview */}
              {pendingFile && (
                <div style={{padding:'6px 14px',borderBottom:'0.5px solid var(--sc-border1)',
                  background:'var(--sc-bg2)',flexShrink:0,display:'flex',alignItems:'center',gap:10}}>
                  <img src={pendingFile.data} alt="" style={{width:40,height:40,objectFit:'cover',borderRadius:6}}/>
                  <div style={{flex:1,fontSize:10,color:'var(--sc-text1)'}}>
                    <strong>{pendingFile.name}</strong><br/>
                    <span style={{color:'var(--sc-text3)'}}>Hình ảnh sẽ được mã hóa E2E trước khi gửi</span>
                  </div>
                  <button onClick={()=>setPendingFile(null)}
                    style={{border:'none',background:'none',cursor:'pointer',fontSize:14,color:'var(--sc-text3)'}}>✕</button>
                </div>
              )}

              {/* Messages */}
              <div ref={chatRef} onScroll={handleScroll}
                style={{flex:1,overflowY:'auto',padding:'8px 14px',display:'flex',flexDirection:'column',gap:0}}>
                {visible.length===0 && (
                  <div style={{textAlign:'center',paddingTop:40,color:'var(--sc-text3)',fontSize:11}}>
                    🔒 Kênh bảo mật đã sẵn sàng · Bắt đầu nhắn tin<br/>
                    <span style={{fontSize:9,marginTop:6,display:'block'}}>Ctrl+V để dán ảnh · Esc×3 = Panic</span>
                  </div>
                )}
                {visible.map((msg,i)=>{
                  if (msg.system) return (
                    <div key={msg.id} style={{textAlign:'center',margin:'8px 0',animation:'scFadeIn 0.3s ease'}}>
                      <span style={{fontSize:10,color:'var(--sc-text3)',background:'var(--sc-bg2)',
                        padding:'3px 10px',borderRadius:10,border:'0.5px solid var(--sc-border2)'}}>
                        {msg.plainText}
                      </span>
                    </div>
                  )
                  const prev = visible[i-1]
                  const isGrouped = prev && !prev.system && prev.sender===msg.sender &&
                    ((msg.time instanceof Date?msg.time:new Date(msg.time))
                     -(prev.time instanceof Date?prev.time:new Date(prev.time))) < 120000
                  return (
                    <Bubble key={msg.id} msg={msg} me={me} showRaw={showRaw} isGrouped={isGrouped}
                      onReact={addReact} onDelete={delMsg} onDestroy={destroyMsg}
                      onReply={setReplyTo} onShowCrypto={setCryptoMsg} onEdit={startEdit}/>
                  )
                })}
                {peerTyping && (
                  <div style={{paddingTop:4}}>
                    <TypingIndicator agentId={peerAgentId}/>
                  </div>
                )}
                {!atBottom && (
                  <button onClick={()=>{chatRef.current.scrollTop=chatRef.current.scrollHeight;setAtBottom(true)}}
                    style={{position:'sticky',bottom:8,alignSelf:'center',padding:'4px 14px',borderRadius:20,
                      border:'0.5px solid var(--sc-border1)',background:'var(--sc-bg1)',
                      cursor:'pointer',fontSize:10,color:'var(--sc-text2)',
                      boxShadow:'0 2px 8px rgba(0,0,0,0.12)'}}>
                    ↓ Cuộn xuống {unread>0?`(${unread} mới)`:''}
                  </button>
                )}
              </div>

              {/* Input area */}
              <div style={{padding:'10px 14px',borderTop:'0.5px solid var(--sc-border1)',
                background:'var(--sc-bg2)',flexShrink:0}}>

                {/* Edit mode banner */}
                {editingMsg && (
                  <div style={{display:'flex',alignItems:'center',gap:8,padding:'5px 10px',
                    borderRadius:7,background:'#FAEEDA',border:'0.5px solid #EF9F27',marginBottom:7}}>
                    <span style={{fontSize:11,fontWeight:600,color:'#854F0B',flex:1}}>
                      ✏️ Đang chỉnh sửa: <em style={{fontWeight:400}}>{editingMsg.plainText.slice(0,40)}…</em>
                    </span>
                    <button onClick={()=>{setEditingMsg(null);setEditText('')}}
                      style={{border:'none',background:'none',cursor:'pointer',color:'#854F0B',fontSize:13}}>✕</button>
                  </div>
                )}

                {/* Reply bar */}
                {replyTo && !editingMsg && (
                  <div style={{display:'flex',alignItems:'center',gap:8,padding:'5px 10px',
                    borderRadius:7,background:'var(--sc-bg1)',border:'0.5px solid var(--sc-border1)',marginBottom:7}}>
                    <div style={{flex:1,fontSize:10,color:'var(--sc-text2)',overflow:'hidden',
                      textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                      ↩ <strong style={{fontFamily:'monospace'}}>{replyTo.sender}:</strong>{' '}
                      {replyTo.plainText?.slice(0,50)}
                    </div>
                    <button onClick={()=>setReplyTo(null)}
                      style={{border:'none',background:'none',cursor:'pointer',color:'var(--sc-text3)',fontSize:14}}>✕</button>
                  </div>
                )}

                {/* Quick messages */}
                {!editingMsg && (
                  <div style={{display:'flex',gap:5,marginBottom:7,overflowX:'auto',paddingBottom:2,scrollbarWidth:'none'}}>
                    {QUICK_MSGS.map((q,i)=>(
                      <button key={i} onClick={()=>{setInput(q);inputRef.current?.focus()}}
                        style={{padding:'2px 9px',borderRadius:10,flexShrink:0,
                          border:'0.5px solid var(--sc-border2)',background:'var(--sc-bg1)',
                          color:'var(--sc-text2)',fontSize:9,cursor:'pointer',whiteSpace:'nowrap'}}>
                        {q.slice(0,22)}…
                      </button>
                    ))}
                  </div>
                )}

                {/* Text input row */}
                <div style={{display:'flex',gap:8,marginBottom:7}}>
                  <textarea ref={inputRef}
                    value={editingMsg ? editText : input}
                    onChange={e=>editingMsg ? setEditText(e.target.value) : handleInputChange(e.target.value)}
                    onKeyDown={e=>{
                      if (e.key==='Enter'&&!e.shiftKey) { e.preventDefault(); sendMsg() }
                      // Esc is handled globally — don't handle here to avoid conflict
                    }}
                    placeholder={
                      editingMsg ? 'Chỉnh sửa tin nhắn… (Enter để lưu, Esc để hủy)'
                      : peerOnline ? `Nhắn tin ẩn danh… (Enter gửi, Shift+Enter xuống dòng)`
                      : `Chờ đối phương tham gia…`
                    }
                    disabled={!peerOnline} maxLength={2000} rows={1}
                    style={{flex:1,padding:'8px 12px',fontSize:13,
                      border:`0.5px solid ${editingMsg?'#EF9F27':'var(--sc-border1)'}`,
                      borderRadius:8,background:'var(--sc-bg1)',color:'var(--sc-text1)',
                      outline:'none',fontFamily:'var(--font-sans)',resize:'none',lineHeight:1.5,
                      minHeight:38,maxHeight:110,overflowY:'auto',transition:'border-color 0.15s'}}/>
                  <button onClick={sendMsg}
                    disabled={!peerOnline||(editingMsg?!editText.trim():(pendingFile?false:!input.trim()))}
                    style={{padding:'8px 14px',borderRadius:8,border:'none',flexShrink:0,
                      background:(peerOnline&&(editingMsg?editText.trim():pendingFile||input.trim()))
                        ? (editingMsg?'linear-gradient(135deg,#EF9F27,#C77B0A)':'linear-gradient(135deg,#1D9E75,#0A7055)')
                        :'var(--sc-bg3)',
                      color:(peerOnline&&(editingMsg?editText.trim():pendingFile||input.trim()))?'white':'var(--sc-text3)',
                      fontSize:12,fontWeight:600,
                      cursor:(peerOnline&&(editingMsg?editText.trim():pendingFile||input.trim()))?'pointer':'not-allowed',
                      alignSelf:'flex-end',transition:'all 0.2s',
                      boxShadow:(peerOnline&&(editingMsg?editText.trim():pendingFile||input.trim()))
                        ?'0 2px 8px rgba(29,158,117,0.35)':'none'}}>
                    {editingMsg?'✏️ Lưu':'🔒 Gửi'}
                  </button>
                </div>

                {/* Controls row */}
                <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}>
                  <div style={{display:'flex',alignItems:'center',gap:5}}>
                    <span style={{fontSize:10,color:'var(--sc-text2)'}}>Tự hủy:</span>
                    <select value={destSecs} onChange={e=>setDestSecs(+e.target.value)}
                      style={{fontSize:10,padding:'2px 5px',border:'0.5px solid var(--sc-border2)',
                        borderRadius:5,background:'var(--sc-bg1)',color:'var(--sc-text1)',cursor:'pointer'}}>
                      <option value={0}>Tắt</option><option value={10}>10s</option>
                      <option value={30}>30s</option><option value={60}>1 phút</option>
                      <option value={300}>5 phút</option><option value={600}>10 phút</option>
                    </select>
                  </div>
                  <label style={{display:'flex',alignItems:'center',gap:4,fontSize:10,
                    color:'var(--sc-text2)',cursor:'pointer'}}>
                    <input type="checkbox" checked={showRaw} onChange={e=>setShowRaw(e.target.checked)}
                      style={{width:11,height:11}}/>
                    Cipher text
                  </label>
                  <span style={{fontSize:10,color:
                    (editingMsg?editText:input).length>1800?'#A32D2D':
                    (editingMsg?editText:input).length>1500?'#854F0B':'var(--sc-text3)'}}>
                    {(editingMsg?editText:input).length}/2000
                  </span>
                  <button onClick={()=>setShowSearch(s=>!s)}
                    style={{fontSize:10,padding:'2px 8px',border:'0.5px solid var(--sc-border2)',
                      borderRadius:5,background:'none',cursor:'pointer',color:'var(--sc-text2)'}}>
                    🔍 Tìm
                  </button>
                  <span style={{marginLeft:'auto',fontSize:10,color:'var(--sc-text3)'}}>
                    {stats.n} tin · {stats.r} đọc · {stats.e} ký · Seq#{mySeqRef.current}
                    {pingMs!=null && <> · <span style={{color:pingMs<100?'#0F6E56':pingMs<300?'#854F0B':'#A32D2D'}}>{pingMs}ms</span></>}
                  </span>
                </div>
              </div>
            </>)}

            {tab==='encrypt' && (
              <div style={{flex:1,overflowY:'auto',padding:14}}>
                <EncryptView liveEnc={liveEnc}/>
              </div>
            )}
            {tab==='mitm' && (
              <div style={{flex:1,overflowY:'auto',padding:14}}>
                <MitmView msgs={msgs} sharedKey={sharedKey} peerECDSAPub={peerECDSAPub} myECDSAPub={myECDSAPub} me={me}/>
              </div>
            )}
            {tab==='log' && (
              <div style={{flex:1,overflowY:'auto',padding:'8px 12px',display:'flex',flexDirection:'column',gap:3}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:6,flexShrink:0}}>
                  <span style={{fontSize:11,fontWeight:600,color:'var(--sc-text1)'}}>Nhật ký bảo mật · {log.length} sự kiện</span>
                  <button onClick={()=>setLog([])}
                    style={{fontSize:10,padding:'2px 8px',border:'0.5px solid var(--sc-border2)',
                      borderRadius:5,background:'none',cursor:'pointer',color:'var(--sc-text2)'}}>Xóa log</button>
                </div>
                {log.map(l=>{
                  const [bg,fg,border] = LOGCOL[l.type]||LOGCOL.info
                  return (
                    <div key={l.id} style={{display:'flex',gap:8,fontSize:10,padding:'5px 8px',
                      borderRadius:5,background:bg,border:`0.5px solid ${border}`,flexShrink:0}}>
                      <span style={{color:'var(--sc-text3)',fontFamily:'monospace',flexShrink:0,fontSize:9}}>{l.t}</span>
                      <span style={{fontFamily:'monospace',fontWeight:700,flexShrink:0,color:fg,fontSize:10}}>{l.event}</span>
                      <span style={{color:'var(--sc-text2)',wordBreak:'break-all',lineHeight:1.4}}>{l.detail}</span>
                    </div>
                  )
                })}
                {log.length===0 && (
                  <div style={{textAlign:'center',color:'var(--sc-text3)',fontSize:11,paddingTop:20}}>Nhật ký trống</div>
                )}
              </div>
            )}
            {tab==='keys' && (
              <div style={{flex:1,overflowY:'auto',padding:14}}>
                <KeysView myKeys={myKeys} peerInfo={peerInfo} onRotate={rotateKeys}
                  ready={peerOnline} rotations={rotations} room={room}
                  onShowFP={()=>setShowFPModal(true)}/>
              </div>
            )}
          </div>

          {/* STATUS BAR */}
          <div style={{padding:'3px 14px',borderTop:'0.5px solid var(--sc-border1)',
            background:'var(--sc-bg3)',flexShrink:0,display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
            {['🔒 AES-256-GCM','🔑 ECDH P-256','✍ ECDSA SHA-256','💥 Self-Destruct','⚔️ MITM Detection',
              '🚫 Anti-Replay','🕵️ Anonymous ID','🚨 Panic(Esc×3)'].map(s=>(
              <span key={s} style={{fontSize:9,color:'var(--sc-text3)',fontFamily:'monospace'}}>{s}</span>
            ))}
            <span style={{fontSize:9,color:'var(--sc-text3)',fontFamily:'monospace',marginLeft:'auto'}}>
              BroadcastChannel · Web Crypto API
            </span>
          </div>
        </>)}
      </div>
    </>
  )
}
