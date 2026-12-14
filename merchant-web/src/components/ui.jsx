import { useEffect, useRef } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Inbox, Search, X } from 'lucide-react'
import { initials, number } from '../format'

export function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading">
    <div>
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {action && <div className="page-heading-actions">{action}</div>}
  </div>
}

export function Panel({ title, eyebrow, action, children, className = '', id }) {
  return <section className={`panel ${className}`.trim()} id={id}>
    {(title || action) && <div className="panel-head">
      <div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}{title && <h2>{title}</h2>}</div>
      {action}
    </div>}
    {children}
  </section>
}

export function StatCard({ label, value, note, icon: Icon, tone = 'neutral', trend, trendLabel }) {
  return <article className="metric-card">
    <div className="metric-top">
      {Icon && <span className={`metric-icon ${tone}`} aria-hidden="true"><Icon size={18} /></span>}
      {trend !== undefined && trend !== null && <span className={`trend ${trend >= 0 ? 'positive' : 'negative'}`}>
        {trend >= 0 ? '+' : ''}{Number(trend).toFixed(1).replace('.', ',')} %
      </span>}
    </div>
    <span className="metric-label">{label}</span>
    <strong className="metric-value">{value ?? '—'}</strong>
    {note && <span className="metric-note">{trendLabel || note}</span>}
  </article>
}

const BADGE_TONES = new Set(['neutral', 'good', 'warning', 'danger', 'info', 'brand'])

export function Badge({ tone = 'neutral', children }) {
  const safeTone = BADGE_TONES.has(tone) ? tone : 'neutral'
  return <span className={`badge ${safeTone}`}>{children}</span>
}

export function Avatar({ name = '', src = '', size = 36 }) {
  if (src) return <img className="avatar-img" style={{ width: size, height: size }} src={src} alt="" />
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.34 }} aria-hidden="true">{initials(name)}</span>
}

export function EmptyState({ title, text, icon: Icon = Inbox, action }) {
  return <div className="empty-state">
    <span className="empty-icon"><Icon size={22} /></span>
    <b>{title}</b>
    {text && <p>{text}</p>}
    {action}
  </div>
}

export function ErrorBanner({ message, onRetry }) {
  return <div className="error-banner" role="alert">
    <AlertTriangle size={16} />
    <span>{message}</span>
    {onRetry && <button type="button" className="link-button" onClick={onRetry}>Réessayer</button>}
  </div>
}

export function SuccessBanner({ message }) {
  return <div className="success-banner" role="status"><Check size={16} /><span>{message}</span></div>
}

export function LoadingLine({ label = 'Chargement…' }) {
  return <div className="loading-line" role="status"><span className="spinner" aria-hidden="true" />{label}</div>
}

export function Toolbar({ children, className = '' }) {
  return <div className={`toolbar ${className}`.trim()}>{children}</div>
}

export function SearchInput({ value, onChange, placeholder = 'Rechercher', label = 'Rechercher' }) {
  return <label className="search-input">
    <Search size={15} aria-hidden="true" />
    <input type="search" value={value} aria-label={label} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
  </label>
}

export function Select({ label, value, options, onChange, id }) {
  const inputId = id || `select-${String(label).toLowerCase().replace(/\s+/g, '-')}`
  return <label className="select-field" htmlFor={inputId}>
    <span className="sr-only">{label}</span>
    <select id={inputId} value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={String(option.value)} value={option.value}>{option.label}</option>)}
    </select>
  </label>
}

export function Pagination({ page = 1, pages = 1, total = 0, onChange }) {
  if (!pages || pages <= 1) {
    return <div className="pagination"><span>{number(total)} résultat{Number(total) > 1 ? 's' : ''}</span></div>
  }
  return <div className="pagination">
    <span>Page {number(page)} sur {number(pages)} · {number(total)} résultats</span>
    <div className="pagination-actions">
      <button type="button" className="icon-button" aria-label="Page précédente" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={16} /></button>
      <button type="button" className="icon-button" aria-label="Page suivante" disabled={page >= pages} onClick={() => onChange(page + 1)}><ChevronRight size={16} /></button>
    </div>
  </div>
}

export function Modal({ open, title, description, onClose, children, footer }) {
  const closeRef = useRef(null)
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    closeRef.current?.focus()
    function onKeyDown(event) {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusable = [...panelRef.current.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    document.body.classList.add('modal-open')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('modal-open')
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [open, onClose])

  if (!open) return null
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="modal" role="dialog" aria-modal="true" aria-label={title} ref={panelRef}>
      <header className="modal-head">
        <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
        <button ref={closeRef} type="button" className="icon-button" aria-label="Fermer" onClick={onClose}><X size={17} /></button>
      </header>
      <div className="modal-body">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </section>
  </div>
}

export function ProgressBar({ value = 0, max = 100, tone = 'brand', label }) {
  const safeMax = Number(max) > 0 ? Number(max) : 100
  const ratio = Math.max(0, Math.min(100, (Number(value) / safeMax) * 100))
  return <div className="progress" role="progressbar" aria-valuenow={Math.round(ratio)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
    <i className={tone} style={{ width: `${ratio}%` }} />
  </div>
}

export function Field({ label, hint, children, required, htmlFor }) {
  return <label className="field" htmlFor={htmlFor}>
    <span>{label}{required && <em aria-hidden="true"> *</em>}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
}
