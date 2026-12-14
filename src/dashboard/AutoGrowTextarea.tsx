import { useLayoutEffect, useRef } from 'react'

/**
 * Textarea that grows with its content, so template bodies are never shown
 * clipped mid-sentence. Stops growing at `maxHeight` and scrolls after that.
 */
export function AutoGrowTextarea({
  value,
  onChange,
  minRows = 5,
  maxHeight = 420,
  className = '',
}: {
  value: string
  onChange: (value: string) => void
  minRows?: number
  maxHeight?: number
  className?: string
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
  }, [value, maxHeight])

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={minRows}
      className={`${className} resize-none overflow-y-auto`}
    />
  )
}
