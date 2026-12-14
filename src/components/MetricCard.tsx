import type { Metric } from '../types'

export function MetricCard(props: { metric: Metric }) {
  const { label, value, delta, tone = 'neutral' } = props.metric
  return (
    <div className={`metric-card metric-${tone}`}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {delta ? <div className="metric-delta">{delta}</div> : null}
    </div>
  )
}

export function MetricGrid(props: { metrics: Metric[] }) {
  return (
    <div className="metric-grid">
      {props.metrics.map((m) => (
        <MetricCard key={m.label} metric={m} />
      ))}
    </div>
  )
}
