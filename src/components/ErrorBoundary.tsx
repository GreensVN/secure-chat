import { Component } from 'react'
import type { ReactNode } from 'react'

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Lỗi không xác định' }
  }

  private handleReload = () => {
    window.location.reload()
  }

  private handleWipeAndExit = () => {
    try {
      localStorage.clear()
      sessionStorage.clear()
    } catch {
      // Ignore storage errors
    }
    window.location.replace('https://www.google.com')
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div
        style={{
          width: '100%',
          height: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#141412',
          color: '#F0EFE9',
          padding: 20,
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 380,
            width: '100%',
            background: '#22211E',
            border: '0.5px solid rgba(255,255,255,0.12)',
            borderRadius: 14,
            padding: 22,
            textAlign: 'center',
            boxShadow: '0 16px 48px rgba(0,0,0,0.55)',
          }}
        >
          <div style={{ fontSize: 34, marginBottom: 10 }}>🛡️</div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
            Đã xảy ra sự cố hiển thị
          </div>
          <div style={{ fontSize: 11.5, color: '#A5A39C', lineHeight: 1.6, marginBottom: 16, wordBreak: 'break-word' }}>
            {this.state.message}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={this.handleReload}
              style={{
                flex: 1,
                padding: '9px 12px',
                borderRadius: 8,
                border: 'none',
                background: 'linear-gradient(135deg,#1D9E75,#0A7055)',
                color: 'white',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🔄 Tải lại
            </button>
            <button
              onClick={this.handleWipeAndExit}
              style={{
                flex: 1,
                padding: '9px 12px',
                borderRadius: 8,
                border: '0.5px solid #F09595',
                background: '#FCEBEB',
                color: '#A32D2D',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🚨 Xóa & Thoát
            </button>
          </div>
        </div>
      </div>
    )
  }
}
