import { useId, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Droplets,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import { useAuth } from '../../auth/AuthContext'
import './LoginPage.css'

const QUICK_DEMO_ACCOUNTS = [
  {
    key: 'admin',
    label: 'Quản trị viên',
    email: 'admin@gmail.com',
    password: ['okok', '@@', '123123'].join(''),
    icon: ShieldCheck,
  },
  {
    key: 'tech',
    label: 'Kỹ thuật viên',
    email: 'tech@gmail.com',
    password: ['okok', '@@', '123123'].join(''),
    icon: Wrench,
  },
] as const

/** Lightweight animated flowing water currents layered over the GIS map background. */
function WaterFlowOverlay() {
  return (
    <svg
      className="login-water-flow"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="wf-cyan" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0" />
          <stop offset="50%" stopColor="#67e8f9" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#99f6e4" stopOpacity="0" />
        </linearGradient>
        <filter id="wf-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Flowing water current paths */}
      <g filter="url(#wf-glow)" strokeLinecap="round">
        <path
          className="wf-stream wf-stream-1"
          d="M-60 660 C 210 540, 340 600, 560 440 S 940 310, 1180 260 S 1460 150, 1680 90"
          stroke="url(#wf-cyan)"
          strokeWidth="3"
        />
        <path
          className="wf-stream wf-stream-2"
          d="M-80 220 C 180 260, 360 160, 620 270 S 980 490, 1260 430 S 1480 510, 1680 420"
          stroke="url(#wf-cyan)"
          strokeWidth="2.5"
        />
        <path
          className="wf-stream wf-stream-3"
          d="M140 940 C 310 740, 480 680, 680 560 S 1020 420, 1240 240 S 1430 120, 1580 -40"
          stroke="#5eead4"
          strokeOpacity="0.85"
          strokeWidth="2.2"
        />
        <path
          className="wf-stream wf-stream-4"
          d="M1660 760 C 1410 660, 1240 720, 1020 570 S 680 430, 420 500 S 140 420, -60 490"
          stroke="#38bdf8"
          strokeOpacity="0.8"
          strokeWidth="2.2"
        />
        <path
          className="wf-stream wf-stream-5"
          d="M420 -40 C 480 180, 610 280, 740 420 S 980 650, 1190 940"
          stroke="#67e8f9"
          strokeOpacity="0.7"
          strokeWidth="2"
        />
      </g>

      {/* Soft concentric water ripples at key network junctions */}
      {[
        { cx: 245, cy: 595, delay: '0s' },
        { cx: 1290, cy: 390, delay: '1.6s' },
        { cx: 615, cy: 735, delay: '3.1s' },
        { cx: 1020, cy: 175, delay: '4.4s' },
      ].map((node, index) => (
        <g key={index}>
          <circle
            className="wf-ripple"
            cx={node.cx}
            cy={node.cy}
            r="8"
            stroke="#67e8f9"
            strokeWidth="1.6"
            style={{ animationDelay: node.delay, transformOrigin: `${node.cx}px ${node.cy}px` }}
          />
          <circle cx={node.cx} cy={node.cy} r="3.5" fill="#99f6e4" fillOpacity="0.85" />
        </g>
      ))}
    </svg>
  )
}

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Email hoặc mật khẩu không đúng.'
  if (/email not confirmed/i.test(message)) return 'Email chưa xác nhận. Liên hệ quản trị viên.'
  if (/failed to fetch|network/i.test(message)) return 'Lỗi kết nối máy chủ. Vui lòng thử lại.'
  if (/too many requests|rate limit/i.test(message)) return 'Thử quá nhiều lần. Vui lòng đợi một lúc.'
  return 'Đăng nhập thất bại. Vui lòng thử lại.'
}

export default function LoginPage() {
  const { configured, signIn } = useAuth()
  const id = useId()
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [quickKey, setQuickKey] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})

  const performSignIn = async (nextEmail: string, nextPassword: string, modeKey: string | null = null) => {
    if (inFlight.current) return
    inFlight.current = true
    setSubmitting(true)
    setQuickKey(modeKey)
    setError('')
    setFieldErrors({})
    try {
      await signIn(nextEmail, nextPassword)
    } catch (reason) {
      setError(friendlyAuthError(reason instanceof Error ? reason.message : ''))
    } finally {
      inFlight.current = false
      setSubmitting(false)
      setQuickKey(null)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current) return
    const nextErrors: typeof fieldErrors = {}
    if (!email.trim()) nextErrors.email = 'Vui lòng nhập email.'
    else if (emailRef.current?.validity.typeMismatch) nextErrors.email = 'Email không hợp lệ.'
    if (!password) nextErrors.password = 'Vui lòng nhập mật khẩu.'
    setFieldErrors(nextErrors)
    setError('')
    if (nextErrors.email || nextErrors.password) {
      if (nextErrors.email) emailRef.current?.focus()
      else passwordRef.current?.focus()
      return
    }

    await performSignIn(email.trim(), password, null)
  }

  const handleQuickLogin = (account: (typeof QUICK_DEMO_ACCOUNTS)[number]) => {
    if (inFlight.current) return
    setEmail(account.email)
    setPassword(account.password)
    void performSignIn(account.email, account.password, account.key)
  }

  return (
    <main className="login-page" aria-labelledby={`${id}-title`}>
      <div className="login-bg-image" aria-hidden="true" />
      <div className="login-water-shimmer" aria-hidden="true" />
      <WaterFlowOverlay />
      <div className="login-bg-overlay" aria-hidden="true" />

      {/* Minimal Top Bar */}
      <header className="login-topbar">
        <div className="login-brand">
          <span className="login-brand-mark" aria-hidden="true">
            <Droplets size={20} strokeWidth={2.2} />
          </span>
          <div>
            <span className="login-brand-name">WebGIS</span>
            <span className="login-brand-sub">Hạ tầng cấp nước</span>
          </div>
        </div>
      </header>

      {/* Centered High-Contrast Card */}
      <section className="login-center">
        <div className="login-card">
          <header className="login-card-header">
            <span className="login-card-emblem" aria-hidden="true">
              <Droplets size={24} strokeWidth={2.2} />
            </span>
            <h1 id={`${id}-title`}>Đăng nhập</h1>
          </header>

          {!configured && (
            <div className="login-error" role="status">
              <AlertCircle size={18} aria-hidden="true" />
              <span>
                Đăng nhập chưa được cấu hình trên máy này. Chạy <code>npm run setup:auth</code> trong thư mục dự án rồi khởi động lại ứng dụng.
              </span>
            </div>
          )}

          {error && (
            <div id={`${id}-error`} className="login-error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form hidden={!configured} onSubmit={handleSubmit} noValidate aria-busy={submitting} className="login-form">
            <div className="login-field">
              <label htmlFor={`${id}-email`}>Email</label>
              <div className="login-input-wrap">
                <Mail className="login-input-icon" size={17} strokeWidth={1.9} aria-hidden="true" />
                <input
                  id={`${id}-email`}
                  ref={emailRef}
                  type="email"
                  name="email"
                  autoComplete="username"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  readOnly={submitting}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    setFieldErrors((current) => ({ ...current, email: undefined }))
                    setError('')
                  }}
                  placeholder="admin@gmail.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? `${id}-email-error` : error ? `${id}-error` : undefined}
                />
              </div>
              {fieldErrors.email && (
                <p id={`${id}-email-error`} className="login-field-error" role="alert">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="login-field">
              <label htmlFor={`${id}-password`}>Mật khẩu</label>
              <div className="login-input-wrap">
                <LockKeyhole className="login-input-icon" size={17} strokeWidth={1.9} aria-hidden="true" />
                <input
                  id={`${id}-password`}
                  ref={passwordRef}
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  required
                  readOnly={submitting}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    setFieldErrors((current) => ({ ...current, password: undefined }))
                    setError('')
                  }}
                  onKeyDown={(event) => setCapsLock(event.getModifierState('CapsLock'))}
                  onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
                  onBlur={() => setCapsLock(false)}
                  placeholder="Nhập mật khẩu"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    [fieldErrors.password ? `${id}-password-error` : '', capsLock ? `${id}-caps` : '', error ? `${id}-error` : '']
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                />
                <button
                  type="button"
                  className="login-password-toggle"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  aria-pressed={showPassword}
                  aria-controls={`${id}-password`}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff size={17} strokeWidth={1.9} aria-hidden="true" /> : <Eye size={17} strokeWidth={1.9} aria-hidden="true" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p id={`${id}-password-error`} className="login-field-error" role="alert">
                  {fieldErrors.password}
                </p>
              )}
              {capsLock && (
                <p id={`${id}-caps`} className="login-caps-hint" role="status">
                  Caps Lock đang bật.
                </p>
              )}
            </div>

            <button type="submit" disabled={submitting} className="login-submit">
              <span>
                {submitting ? (
                  <>
                    <LoaderCircle className="login-spinner" size={18} aria-hidden="true" />
                    Đang đăng nhập…
                  </>
                ) : (
                  <>
                    Đăng nhập
                    <ArrowRight size={18} aria-hidden="true" />
                  </>
                )}
              </span>
            </button>
            <span className="login-sr-only" role="status">
              {submitting ? 'Đang đăng nhập, vui lòng chờ.' : ''}
            </span>
          </form>

          {configured && (
            <div className="login-quick-section" aria-label="Đăng nhập nhanh">
              <div className="login-divider">
                <span>Đăng nhập nhanh</span>
              </div>
              <div className="login-quick-grid">
                {QUICK_DEMO_ACCOUNTS.map((account) => {
                  const Icon = account.icon
                  const isBusy = submitting && quickKey === account.key
                  return (
                    <button
                      key={account.key}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickLogin(account)}
                      className={`login-quick-btn login-quick-${account.key}`}
                    >
                      <span className="login-quick-icon" aria-hidden="true">
                        {isBusy ? <LoaderCircle className="login-spinner" size={16} /> : <Icon size={16} />}
                      </span>
                      <span className="login-quick-text">
                        <strong>{account.label}</strong>
                        <small>{account.email}</small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {!configured && (
            <a className="login-local-link" href="/">
              Mở bản đồ chế độ local <ArrowRight size={15} aria-hidden="true" />
            </a>
          )}
        </div>
      </section>
    </main>
  )
}
