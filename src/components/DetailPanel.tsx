import type { ReactNode } from 'react'
import { Panel } from './ui'

export interface DetailSection {
  title: string
  rows: { label: string; value?: ReactNode }[]
}

// Generic read-only detail panel rendered as stacked sections.
export function DetailPanel(props: { title: string; sections: DetailSection[]; footer?: ReactNode }) {
  return (
    <Panel title={props.title} actions={props.footer}>
      {props.sections.map((s) => (
        <div key={s.title} className="detail-section">
          <h3 className="detail-section-title">{s.title}</h3>
          <dl className="detail-list">
            {s.rows.map((r) => (
              <div key={r.label} className="detail-row">
                <dt>{r.label}</dt>
                <dd>{r.value ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </Panel>
  )
}
