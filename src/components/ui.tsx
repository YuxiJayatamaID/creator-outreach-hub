import type { ReactNode } from 'react'
import type { CSSProperties } from 'react'

// ---------------------------------------------------------------- Button
type ButtonVariant = 'primary' | 'ghost' | 'danger'
export function Button(props: {
  children: ReactNode
  variant?: ButtonVariant
  onClick?: () => void
  disabled?: boolean
  style?: CSSProperties
}) {
  const { children, variant = 'primary', onClick, disabled, style } = props
  return (
    <button
      className={`btn btn-${variant}`}
      onClick={onClick}
      disabled={disabled}
      style={style}
      type="button"
    >
      {children}
    </button>
  )
}

// ---------------------------------------------------------------- TextInput
export function TextInput(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  style?: CSSProperties
}) {
  return (
    <input
      className="input"
      type="text"
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.target.value)}
      style={props.style}
    />
  )
}

// ---------------------------------------------------------------- Select
export function Select(props: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  style?: CSSProperties
}) {
  return (
    <select
      className="input"
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      style={props.style}
    >
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

// ---------------------------------------------------------------- Badge
export function Badge(props: { tone?: string; children: ReactNode }) {
  return <span className={`badge ${props.tone ? `badge-${props.tone}` : ''}`}>{props.children}</span>
}

// ---------------------------------------------------------------- Empty state
export function EmptyState(props: { title: string; hint?: string }) {
  return (
    <div className="empty-state">
      <div className="empty-title">{props.title}</div>
      {props.hint ? <div className="empty-hint">{props.hint}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------- Loading state
export function LoadingState() {
  return <div className="loading-state">Loading…</div>
}

// ---------------------------------------------------------------- Panel
export function Panel(props: { title?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      {props.title || props.actions ? (
        <header className="panel-header">
          {props.title ? <h2 className="panel-title">{props.title}</h2> : <span />}
          {props.actions}
        </header>
      ) : null}
      <div className="panel-body">{props.children}</div>
    </section>
  )
}

// ---------------------------------------------------------------- Page header
export function PageHeader(props: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{props.title}</h1>
        {props.subtitle ? <p className="page-subtitle">{props.subtitle}</p> : null}
      </div>
      {props.actions}
    </div>
  )
}

// ---------------------------------------------------------------- Form field wrapper
export function Field(props: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      {props.children}
    </label>
  )
}
