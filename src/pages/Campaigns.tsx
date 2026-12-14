import { useEffect, useMemo, useState } from 'react'
import type { Campaign, CreatorRow, TemplateVersion } from '../types'
import { listCampaigns, listTemplates, listWorkRows } from '../services/api'
import { DataTable } from '../components/DataTable'
import { StatusBadge } from '../components/StatusBadge'
import { Button, EmptyState, LoadingState, Select } from '../components/ui'
import type { Column } from '../components/DataTable'
import { journeyLabel, relationshipLabel, sampleLabel, paidLabel } from '../lib/status'

const campaignColumns: Column<Campaign>[] = [
  { key: 'name', header: 'Campaign' },
  { key: 'brand', header: 'Brand' },
  { key: 'offer', header: 'Offer', render: (r) => r.offer ?? '—' },
  { key: 'cta', header: 'CTA', render: (r) => r.ctaPhrase ?? '—' },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.status} /> },
  { key: 'sent', header: 'Sent', render: (r) => r.totalSent },
  { key: 'replied', header: 'Replied', render: (r) => r.replied },
  { key: 'rate', header: 'Reply rate', render: (r) => `${Math.round((r.replied / r.totalSent) * 100)}%` },
]

const templateColumns: Column<TemplateVersion>[] = [
  { key: 'name', header: 'Internal name', render: (r) => r.internalName },
  { key: 'campaign', header: 'Campaign', render: (r) => (r.campaignId != null ? `#${r.campaignId}` : 'Global') },
  { key: 'version', header: 'Version', render: (r) => r.version },
  { key: 'subject', header: 'Subject', render: (r) => r.subject },
]

async function copyEmails(emails: string[]) {
  const list = emails.filter(Boolean)
  if (list.length === 0) return
  const text = list.join(';')
  try { await navigator.clipboard.writeText(text) } catch { /* fallback below */ }
}

export function Campaigns() {
  const [tab, setTab] = useState('campaigns')
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [templates, setTemplates] = useState<TemplateVersion[] | null>(null)
  const [rows, setRows] = useState<CreatorRow[] | null>(null)
  const [selected, setSelected] = useState<Campaign | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    listCampaigns().then(setCampaigns)
    listTemplates().then(setTemplates)
    listWorkRows({}).then(setRows)
  }, [])

  const creatorsInCampaign = useMemo(() => {
    if (!rows || !selected) return []
    const cid = Number(selected.id)
    return rows.filter((r) => r.campaignIds.includes(cid))
  }, [rows, selected])

  if (!campaigns || !templates) return <LoadingState />

  const creatorCols: Column<CreatorRow>[] = [
    { key: 'username', header: 'Username', render: (r) => <strong>{r.username}</strong> },
    { key: 'email', header: 'Email', render: (r) => <span className="mono">{r.email}</span> },
    { key: 'journey', header: 'Journey', render: (r) => <StatusBadge label={journeyLabel(r)} /> },
    { key: 'interest', header: 'Interest', render: (r) => <StatusBadge label={relationshipLabel(r)} /> },
    { key: 'sample', header: 'Sample', render: (r) => <StatusBadge label={sampleLabel(r)} /> },
    { key: 'paid', header: 'Paid', render: (r) => <StatusBadge label={paidLabel(r)} /> },
  ]

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Campaigns</h1>
          <p className="page-subtitle">Campaigns, templates, and per-campaign creator progress.</p>
        </div>
        <Select
          value={tab}
          onChange={setTab}
          options={[
            { value: 'campaigns', label: 'Campaigns' },
            { value: 'templates', label: 'Templates' },
          ]}
        />
      </div>

      {tab === 'campaigns' ? (
        <div className="campaigns">
          <div className="campaigns-list">
            <DataTable
              columns={campaignColumns}
              rows={campaigns}
              rowKey={(r) => r.id}
              onRowClick={setSelected}
              emptyTitle="No campaigns"
            />
          </div>
          <aside className="side-panel">
            {selected ? (
              <>
                <div className="detail-head">
                  <div>
                    <strong>{selected.name}</strong>
                    <div className="mono muted">{selected.brand}</div>
                  </div>
                </div>
                <div className="detail-row"><span className="muted">Status:</span> <StatusBadge label={selected.status} /></div>
                <div className="detail-row"><span className="muted">Offer:</span> <span>{selected.offer ?? '—'}</span></div>
                <div className="detail-row"><span className="muted">CTA:</span> <span className="mono">{selected.ctaPhrase ?? '—'}</span></div>
                <div className="detail-row"><span className="muted">Commission:</span> <span>{selected.commission ?? '—'}</span></div>
                <div className="detail-row"><span className="muted">Sample eligibility:</span> <span>{selected.sampleEligibility ?? '—'}</span></div>
                <div className="detail-row"><span className="muted">Dates:</span> <span>{selected.startDate ?? '—'} → {selected.endDate ?? '—'}</span></div>
                <div className="detail-row"><span className="muted">Sent / Replied:</span> <span>{selected.totalSent} / {selected.replied}</span></div>
                {selected.description ? <div className="detail-row"><span className="muted">About:</span> <span>{selected.description}</span></div> : null}

                {selected.products?.length ? (
                  <>
                    <h4 className="panel-sub">Products ({selected.products.length})</h4>
                    <div className="product-list">
                      {selected.products.map((p) => (
                        <div key={p.name} className="product-chip">
                          <span>{p.name}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}

                <h4 className="panel-sub">Creator progress ({creatorsInCampaign.length})</h4>
                {creatorsInCampaign.length > 0 && (
                  <div className="campaign-copy">
                    <Button variant="ghost" onClick={() => { copyEmails(creatorsInCampaign.map((r) => r.email)); setCopied(true); }}>
                      {copied ? 'Copied!' : 'Copy all emails'}
                    </Button>
                  </div>
                )}
                {creatorsInCampaign.length > 0 ? (
                  <div className="table-wrap">
                    <table className="data-table compact">
                      <thead>
                        <tr>{creatorCols.map((c) => <th key={c.key}>{c.header}</th>)}</tr>
                      </thead>
                      <tbody>
                        {creatorsInCampaign.map((r) => (
                          <tr key={String(r.id)}>
                            {creatorCols.map((c) => <td key={c.key}>{c.render ? c.render(r) : String((r as unknown as Record<string, unknown>)[c.key] ?? '—')}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState title="No creators in this campaign" />
                )}
              </>
            ) : (
              <div className="muted">Select a campaign to see its creators and progress.</div>
            )}
          </aside>
        </div>
      ) : (
        <div className="table-wrap">
          <DataTable columns={templateColumns} rows={templates} rowKey={(r) => r.id} emptyTitle="No templates" />
        </div>
      )}
    </div>
  )
}
