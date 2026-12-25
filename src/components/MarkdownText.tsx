import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { copyText, isSafeUrl } from '../utils'

const renderInline = (txt: string, sent: boolean, key: string): ReactNode[] => {
  const re =
    /(\*\*(.+?)\*\*|~~(.+?)~~|\*(.+?)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)]+)\)|(https?:\/\/[^\s<>"]+))/g
  const parts: ReactNode[] = []
  let last = 0
  let i = 0
  let m: RegExpExecArray | null

  while ((m = re.exec(txt)) !== null) {
    if (m.index > last) {
      parts.push(<span key={`${key}-t${i++}`}>{txt.slice(last, m.index)}</span>)
    }
    if (m[2]) {
      parts.push(
        <strong key={`${key}-b${i++}`} style={{ fontWeight: 700 }}>
          {m[2]}
        </strong>,
      )
    } else if (m[3]) {
      parts.push(
        <del key={`${key}-s${i++}`} style={{ opacity: 0.75 }}>
          {m[3]}
        </del>,
      )
    } else if (m[4]) {
      parts.push(
        <em key={`${key}-i${i++}`} style={{ fontStyle: 'italic' }}>
          {m[4]}
        </em>,
      )
    } else if (m[5]) {
      parts.push(
        <code
          key={`${key}-c${i++}`}
          style={{
            fontFamily: 'ui-monospace, Consolas, monospace',
            fontSize: '0.88em',
            padding: '1px 5px',
            borderRadius: 4,
            background: sent ? 'rgba(0,0,0,0.22)' : 'var(--sc-bg3)',
            color: sent ? 'rgba(255,255,255,0.95)' : 'var(--sc-text1)',
          }}
        >
          {m[5]}
        </code>,
      )
    } else if (m[6] && m[7] && isSafeUrl(m[7])) {
      parts.push(
        <a
          key={`${key}-l${i++}`}
          href={m[7]}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: sent ? '#E6FFF7' : '#1D9E75', textDecoration: 'underline' }}
          onClick={(e) => e.stopPropagation()}
        >
          {m[6]}
        </a>,
      )
    } else if (m[8] && isSafeUrl(m[8])) {
      let cleanUrl = m[8]
      let trailing = ''
      while (cleanUrl.length > 0) {
        const lastCh = cleanUrl[cleanUrl.length - 1]
        if (/[.,!?;:]/.test(lastCh)) {
          trailing = lastCh + trailing
          cleanUrl = cleanUrl.slice(0, -1)
        } else if (lastCh === ')' && (cleanUrl.match(/\(/g)?.length ?? 0) < (cleanUrl.match(/\)/g)?.length ?? 0)) {
          trailing = lastCh + trailing
          cleanUrl = cleanUrl.slice(0, -1)
        } else if (lastCh === ']' && (cleanUrl.match(/\[/g)?.length ?? 0) < (cleanUrl.match(/\]/g)?.length ?? 0)) {
          trailing = lastCh + trailing
          cleanUrl = cleanUrl.slice(0, -1)
        } else {
          break
        }
      }
      parts.push(
        <a
          key={`${key}-u${i++}`}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: sent ? '#E6FFF7' : '#1D9E75',
            textDecoration: 'underline',
            wordBreak: 'break-all',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {cleanUrl}
        </a>,
      )
      if (trailing) {
        parts.push(<span key={`${key}-ut${i++}`}>{trailing}</span>)
      }
    } else {
      parts.push(<span key={`${key}-fb${i++}`}>{m[0]}</span>)
    }
    last = m.index + m[0].length
  }

  if (last < txt.length) {
    parts.push(<span key={`${key}-tz${i++}`}>{txt.slice(last)}</span>)
  }
  return parts.length ? parts : [<span key={`${key}-raw`}>{txt}</span>]
}

function CodeBlock({ lang, code, sent }: { lang: string; code: string; sent: boolean }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])
  const copy = (e: React.MouseEvent) => {
    e.stopPropagation()
    void copyText(code)
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      setCopied(false)
      timerRef.current = null
    }, 1800)
  }
  return (
    <div
      style={{
        margin: '4px 0',
        borderRadius: 7,
        overflow: 'hidden',
        border: `0.5px solid ${sent ? 'rgba(255,255,255,0.22)' : 'var(--sc-border1)'}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '3px 8px',
          fontSize: 9,
          fontFamily: 'ui-monospace, Consolas, monospace',
          background: sent ? 'rgba(0,0,0,0.28)' : 'var(--sc-bg3)',
          color: sent ? 'rgba(255,255,255,0.7)' : 'var(--sc-text3)',
        }}
      >
        <span>{lang || 'code'}</span>
        <button
          onClick={copy}
          style={{
            border: 'none',
            background: 'none',
            color: sent ? 'rgba(255,255,255,0.85)' : '#1D9E75',
            fontSize: 9,
            cursor: 'pointer',
            padding: 0,
            fontWeight: 600,
          }}
        >
          {copied ? '✓ Đã chép' : '📋 Chép'}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: '7px 10px',
          fontSize: 11,
          fontFamily: 'ui-monospace, Consolas, monospace',
          lineHeight: 1.55,
          overflowX: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          background: sent ? 'rgba(0,0,0,0.18)' : 'var(--sc-bg1)',
          color: sent ? 'rgba(255,255,255,0.95)' : 'var(--sc-text1)',
        }}
      >
        {code}
      </pre>
    </div>
  )
}

export function MarkdownText({ text, sent }: { text: string; sent: boolean }) {
  if (!text) return null
  const lines = text.split('\n')
  const elements: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (line.startsWith('```')) {
      const lang = line.slice(3).trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      elements.push(<CodeBlock key={`cb${i}`} lang={lang} code={codeLines.join('\n')} sent={sent} />)
      i++
      continue
    }

    if (line.startsWith('> ')) {
      elements.push(
        <div
          key={`bq${i}`}
          style={{
            borderLeft: `3px solid ${sent ? 'rgba(255,255,255,0.45)' : '#1D9E75'}`,
            paddingLeft: 8,
            margin: '2px 0',
            color: sent ? 'rgba(255,255,255,0.8)' : 'var(--sc-text2)',
            fontStyle: 'italic',
            fontSize: 12,
          }}
        >
          {renderInline(line.slice(2), sent, `bq${i}`)}
        </div>,
      )
      i++
      continue
    }

    const listMatch = line.match(/^[-*]\s+(.+)/)
    if (listMatch) {
      elements.push(
        <div key={`li${i}`} style={{ display: 'flex', gap: 6, lineHeight: 1.55, paddingLeft: 4 }}>
          <span style={{ opacity: 0.7 }}>•</span>
          <span>{renderInline(listMatch[1], sent, `li${i}`)}</span>
        </div>,
      )
      i++
      continue
    }

    const orderedMatch = line.match(/^(\d{1,2})\.\s+(.+)/)
    if (orderedMatch) {
      elements.push(
        <div key={`ol${i}`} style={{ display: 'flex', gap: 6, lineHeight: 1.55, paddingLeft: 4 }}>
          <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums', minWidth: 16 }}>
            {orderedMatch[1]}.
          </span>
          <span>{renderInline(orderedMatch[2], sent, `ol${i}`)}</span>
        </div>,
      )
      i++
      continue
    }

    const hm = line.match(/^(#{1,3})\s+(.+)/)
    if (hm) {
      const sz = [15, 13.5, 12.5][hm[1].length - 1]
      elements.push(
        <div
          key={`h${i}`}
          style={{
            fontWeight: 700,
            fontSize: sz,
            margin: '3px 0',
            lineHeight: 1.4,
            color: sent ? 'white' : 'var(--sc-text1)',
          }}
        >
          {renderInline(hm[2], sent, `h${i}`)}
        </div>,
      )
      i++
      continue
    }

    if (line.trim() === '') {
      if (i > 0) elements.push(<div key={`sp${i}`} style={{ height: 4 }} />)
    } else {
      elements.push(
        <div key={`l${i}`} style={{ lineHeight: 1.55 }}>
          {renderInline(line, sent, `l${i}`)}
        </div>,
      )
    }
    i++
  }

  return (
    <div style={{ fontSize: 13, wordBreak: 'break-word', color: sent ? 'white' : 'var(--sc-text1)' }}>
      {elements}
    </div>
  )
}
