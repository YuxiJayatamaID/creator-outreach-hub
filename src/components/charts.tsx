import type { CSSProperties, ReactNode } from 'react'

// Lightweight, dependency-free chart primitives driven by CSS variables.

// ---------------------------------------------------------------- Funnel
export function Funnel({ stages }: { stages: { stage: string; count: number }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.count))
  const colors = ['#3b5bfd', '#6a4ff0', '#a95cf0', '#f06a9a', '#f0a020', '#12b981', '#ff6b5e']
  return (
    <div className="funnel">
      {stages.map((s, i) => (
        <div key={s.stage} className="funnel-row">
          <div className="funnel-track">
            <div className="funnel-fill" style={{ width: `${(s.count / max) * 100}%`, background: colors[i % colors.length] }}>
              <span className="funnel-count">{s.count}</span>
            </div>
          </div>
          <div className="funnel-label">{s.stage}</div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Heatmap
export function Heatmap({ cells, hours, days }: { cells: { day: number; hour: number; sent: number; replied: number; rate: number }[]; hours: number[]; days: string[] }) {
  const intensity = (rate: number) => {
    if (rate <= 0) return 'rgba(59, 91, 253, 0.06)'
    return `rgba(59, 91, 253, ${0.1 + (Math.min(rate, 100) / 100) * 0.85})`
  }
  const byKey = new Map(cells.map((c) => [`${c.day}:${c.hour}`, c]))
  return (
    <div className="heatmap" style={{ '--cols': String(hours.length) } as CSSProperties}>
      <div className="heatmap-head">
        <span />
        {hours.map((h) => <span key={h} className="heat-hour">{String(h).padStart(2, '0')}</span>)}
      </div>
      {days.map((d, di) => (
        <div key={d} className="heatmap-row">
          <span className="heat-day">{d}</span>
          {hours.map((h) => {
            const c = byKey.get(`${di}:${h}`)
            const rep = c?.replied ?? 0
            const sent = c?.sent ?? 0
            const rate = c?.rate ?? 0
            return (
              <div
                key={h}
                className="heat-cell"
                style={{ background: intensity(rate) }}
                title={`${d} ${String(h).padStart(2, '0')}:00 — ${sent} sent, ${rep} replies (${rate}%)`}
              >
                {rep > 0 ? <span className="heat-rep">{rep}</span> : sent > 0 ? <span className="heat-sent" /> : null}
              </div>
            )
          })}
        </div>
      ))}
      <div className="heat-note">Times in UTC. Timezone-aware bucketing lands when per-creator tz data exists.</div>
    </div>
  )
}

// ---------------------------------------------------------------- Area trend
export function AreaTrend({ points }: { points: { date: string; sent: number; replied: number; interested: number }[] }) {
  const W = 520
  const H = 140
  const PAD = 6
  const max = Math.max(1, ...points.flatMap((p) => [p.sent, p.replied, p.interested]))
  const stepX = points.length > 1 ? (W - PAD * 2) / (points.length - 1) : 0
  const y = (v: number) => H - PAD - (v / max) * (H - PAD * 2)
  const line = (key: 'sent' | 'replied' | 'interested') =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'}${PAD + i * stepX},${y(p[key])}`).join(' ')
  const area = (key: 'sent' | 'replied' | 'interested') =>
    `${line(key)} L${PAD + (points.length - 1) * stepX},${H - PAD} L${PAD},${H - PAD} Z`
  const series = [
    { key: 'sent' as const, color: '#3b5bfd', label: 'Sent' },
    { key: 'replied' as const, color: '#a95cf0', label: 'Replies' },
    { key: 'interested' as const, color: '#12b981', label: 'Interested' },
  ]
  return (
    <div className="area-trend">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="area-svg">
        {series.map((s) => <path key={s.key} d={area(s.key)} fill={s.color} opacity="0.14" />)}
        {series.map((s) => <path key={s.key} d={line(s.key)} fill="none" stroke={s.color} strokeWidth="2" />)}
      </svg>
      <div className="area-legend">
        {series.map((s) => (
          <span key={s.key} className="legend-item"><span className="legend-dot" style={{ background: s.color }} />{s.label}</span>
        ))}
      </div>
      <div className="area-x">
        {points.length > 0 ? <span>{points[0].date}</span> : null}
        {points.length > 0 ? <span>{points[points.length - 1].date}</span> : null}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Subject bars
export function SubjectBars({ subjects }: { subjects: { subject: string; sent: number; replied: number; replyRate: number }[] }) {
  const maxRate = Math.max(1, ...subjects.map((s) => s.replyRate))
  const best = subjects.length ? subjects[0].replyRate : 0
  const worst = subjects.length ? subjects[subjects.length - 1].replyRate : 0
  return (
    <div className="subject-bars">
      {subjects.length === 0 && <div className="empty-inline">No subject data yet.</div>}
      {subjects.map((s) => {
        const isBest = s.replyRate === best && best > 0
        const isWorst = s.replyRate === worst && worst < best
        return (
          <div key={s.subject} className="subject-row">
            <div className="subject-main">
              <span className="subject-name">{s.subject}</span>
              <span className="subject-meta">{s.sent} sent · {s.replied} replies</span>
            </div>
            <div className="subject-track">
              <div className="subject-fill" style={{ width: `${(s.replyRate / maxRate) * 100}%`, background: isBest ? '#12b981' : isWorst ? '#ff6b5e' : '#3b5bfd' }} />
            </div>
            <span className={`subject-rate ${isBest ? 't-best' : ''} ${isWorst ? 't-worst' : ''}`}>{s.replyRate}%{isBest ? ' · best' : ''}{isWorst ? ' · lowest' : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- Deal pipeline
export function PipelineStages({ stages }: { stages: { label: string; count: number; tone: string }[] }) {
  return (
    <div className="pipeline">
      {stages.map((s) => (
        <div key={s.label} className={`pipeline-stage pipe-${s.tone}`}>
          <div className="pipeline-count">{s.count}</div>
          <div className="pipeline-label">{s.label}</div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Avatar / initials
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name.replace(/^@/, '').slice(0, 2).toUpperCase()
  const palette = ['#3b5bfd', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#ef4444']
  const h = Array.from(name).reduce((a, ch) => a + ch.charCodeAt(0), 0)
  return (
    <span className="avatar" style={{ width: size, height: size, background: palette[h % palette.length] }}>{initials}</span>
  )
}

export function Section({ title, subtitle, right, children }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="ov-section">
      <header className="ov-section-head">
        <div>
          <h3 className="ov-section-title">{title}</h3>
          {subtitle ? <div className="ov-section-sub">{subtitle}</div> : null}
        </div>
        {right ? <div className="ov-section-right">{right}</div> : null}
      </header>
      <div className="ov-section-body">{children}</div>
    </section>
  )
}
