import { useCallback, useEffect, useState } from 'react'
import type { DbPreset } from '../types'
import { getNewOverview } from '../services/api'
import type { NewOverviewData, SubjectInsight } from '../services/api'
import { LoadingState } from '../components/ui'
import { AreaTrend, Avatar, Funnel, Heatmap, Section } from '../components/charts'
import { Inbox } from '../components/Inbox'
import type { InboxBucket } from '../services/api'

function fmtTime(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  if (diff < 3600000) return `${Math.max(1, Math.round(diff / 60000))}m ago`
  if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`
  return d.toLocaleDateString()
}

function KpiRow({ kpis, onOpen }: { kpis: NewOverviewData['kpis']; onOpen: (p: DbPreset) => void }) {
  return (
    <div className="kpi-row">
      {kpis.map((k) => (
        <button key={k.key} type="button" className={`kpi-card kpi-${k.tone}`} onClick={() => onOpen(k.preset)}>
          <span className="kpi-label">{k.label}</span>
          <span className="kpi-value">{k.value}</span>
          <span className="kpi-hint">View list →</span>
        </button>
      ))}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="stat-box">
      <span className={`stat-value ${tone ? `t-${tone}` : ''}`}>{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  )
}

function OutreachInsights({ data }: { data: NewOverviewData }) {
  const i = data.insights
  return (
    <Section title="Outreach Insights" subtitle="CPS outreach performance this month" right={<span className="section-count">{i.replyRate}% reply rate</span>}>
      <div className="stat-grid">
        <Stat label="Emails sent" value={i.emailsSent} />
        <Stat label="Creators contacted" value={i.creatorsContacted} />
        <Stat label="Replies" value={i.replies} />
        <Stat label="Reply rate" value={`${i.replyRate}%`} tone="mint" />
      </div>
      <div className="insight-block">
        <div className="insight-title">Outreach activity</div>
        <AreaTrend points={i.trend} />
      </div>
      <div className="insight-block">
        <div className="insight-title">Outreach funnel</div>
        <Funnel stages={i.funnel} />
      </div>
      <div className="insight-block">
        <div className="insight-title">Campaign performance</div>
        <div className="camp-mini">
          {i.campaigns.map((c) => (
            <div key={String(c.id)} className="camp-mini-row">
              <div className="camp-mini-main">
                <strong>{c.name}</strong>
                <span className="muted">{c.brand}</span>
              </div>
              <span className="camp-mini-meta">{c.replied}/{c.sent} · {c.replyRate}%</span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  )
}

function SubjectHighlights({ highestReplies, highestRate }: { highestReplies: SubjectInsight | null; highestRate: SubjectInsight | null }) {
  const card = (title: string, sub: SubjectInsight | null, tone: string) => (
    <div className={`hi-banner hi-${tone}`}>
      <div className="hi-title">{title}</div>
      {sub ? (
        <>
          <div className="hi-subject">{sub.subject}</div>
          <div className="hi-meta">{sub.replied} replies · {sub.replyRate}% rate · {sub.sent} sent</div>
        </>
      ) : (
        <div className="hi-meta">No data yet</div>
      )}
    </div>
  )
  return (
    <div className="hi-grid">
      {card('Highest total replies', highestReplies, 'blue')}
      {card('Highest reply rate', highestRate, 'mint')}
    </div>
  )
}

function SubjectInsights({ data }: { data: NewOverviewData }) {
  return (
    <Section title="Subject Insights" subtitle="Which email subjects get the most replies">
      <SubjectHighlights highestReplies={data.subjects.highestReplies} highestRate={data.subjects.highestRate} />
      <div className="subject-insight-list">
        {data.subjects.rows.length === 0 && <div className="empty-inline">No subject data yet.</div>}
        {data.subjects.rows.map((s) => (
          <div key={s.subject} className="subject-insight-row">
            <div className="si-main">
              <span className="si-subject">{s.subject}</span>
              <span className="si-campaign muted">{s.campaignName}</span>
            </div>
            <div className="si-nums">
              <span>{s.sent} sent</span>
              <span>{s.uniqueCreators} creators replied</span>
              <strong>{s.replyRate}%</strong>
            </div>
          </div>
        ))}
      </div>
    </Section>
  )
}

function BestTime({ data }: { data: NewOverviewData }) {
  return (
    <Section title="Best Time to Reach Creators" subtitle="Weekly heatmap — reply rate by day & hour (US)">
      <div className="besttime-top">
        {data.topWindows.map((w, i) => (
          <div key={i} className="top-window">
            <span className="tw-rank">#{i + 1}</span>
            <div>
              <strong>{w.day} {String(w.hour).padStart(2, '0')}:00</strong>
              <div className="tw-meta muted">{w.sent} sent · {w.replied} replies · {w.rate}%</div>
            </div>
          </div>
        ))}
      </div>
      <Heatmap cells={data.heatmap} hours={data.hours} days={data.days} />
      <div className="heat-note">Top windows shown only where enough sends exist. Times bucketed in workspace/US time.</div>
    </Section>
  )
}

function CpsInsights({ data, onOpen }: { data: NewOverviewData; onOpen: (p: DbPreset) => void }) {
  return (
    <Section title="CPS Collaboration Insights" subtitle="Product-exchange / commission collaborations" right={<span className="section-count">{data.collaborators.length}</span>}>
      <div className="cps-list">
        {data.collaborators.length === 0 && <div className="empty-inline">No collaborators yet.</div>}
        {data.collaborators.slice(0, 6).map((c) => (
          <div key={String(c.creatorId)} className="cps-row">
            <Avatar name={c.username} />
            <div className="cps-main">
              <strong>{c.username}</strong>
              <span className="muted">{c.campaignName}</span>
            </div>
            <span className={`badge badge-${c.tone}`}>{c.status}</span>
            <span className="cps-when muted">{fmtTime(c.lastActivity)}</span>
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-ghost cps-all" onClick={() => onOpen({ journey: 'sample_flow' })}>View all collaborators →</button>
    </Section>
  )
}

function RecentActivity({ data }: { data: NewOverviewData }) {
  return (
    <Section title="Recent Activity" subtitle="Latest events across your creators">
      <div className="activity">
        {data.activity.map((a, i) => (
          <div key={i} className="activity-item">
            <span className="activity-dot" />
            <span className="activity-label">{a.label}</span>
            <span className="activity-creator">{a.creator}</span>
            <span className="activity-when muted">{fmtTime(a.at)}</span>
          </div>
        ))}
      </div>
    </Section>
  )
}

export function Overview(props: { onOpenCreators: (preset: DbPreset) => void }) {
  const [data, setData] = useState<NewOverviewData | null>(null)
  const load = useCallback(() => getNewOverview().then(setData), [])
  useEffect(() => { load() }, [load])

  if (!data) return <LoadingState />

  const countBy = Object.fromEntries(data.bucketCounts.map((b) => [b.key, b.count])) as Record<InboxBucket, number>

  return (
    <div className="overview">
      <header className="ov-header">
        <div>
          <h1 className="ov-greet">Good morning, Alex ✨</h1>
          <p className="ov-desc">Here's how your CPS outreach is doing today — product exchange & commissions only.</p>
        </div>
        <div className="ov-toolbar">
          <button type="button" className="date-range">Oct 1 – Oct 31, 2026 ▾</button>
          <button type="button" className="icon-btn" aria-label="Notifications">🔔</button>
          <Avatar name="Alex" size={32} />
        </div>
      </header>

      <KpiRow kpis={data.kpis} onOpen={props.onOpenCreators} />

      <div className="main-grid">
        <Inbox rows={data.inbox} countBy={countBy} />
        <OutreachInsights data={data} />
      </div>

      <div className="lower-grid">
        <SubjectInsights data={data} />
        <BestTime data={data} />
        <CpsInsights data={data} onOpen={props.onOpenCreators} />
        <RecentActivity data={data} />
      </div>
    </div>
  )
}