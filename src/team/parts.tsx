import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
export function Avatar({ name, big = false }: { name: string; big?: boolean }) {
  return (
    <span className={'avatar ' + (big ? 'big ' : '') + 'av' + (name.charCodeAt(0) % 6)}>
      {initials(name)}
    </span>
  )
}
export function Pill({ text }: { text: string }) {
  return (
    <span className="pill" data-value={text}>
      {text}
    </span>
  )
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogue">
        <header>
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export const when = (at: number, now = Date.now()) =>
  new Date(at).toLocaleString(
    'en-US',
    Math.abs(now - at) < 86400000
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric' },
  )
export const translator = (lang: string) => (en: string, id: string) => (lang === 'ID' ? id : en)
