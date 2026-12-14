import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CreatorRow } from '../types'
import { listWorkRows } from '../services/api'
import type { Column } from '../components/DataTable'
import { BulkTable } from '../components/BulkTable'
import { SearchFilter, type FilterOption } from '../components/SearchFilter'
import { DetailPanel, type DetailSection } from '../components/DetailPanel'
import { StatusBadge } from '../components/StatusBadge'
import { PageHeader, LoadingState } from '../components/ui'
import { journeyLabel, paidLabel, relationshipLabel, sampleLabel } from '../lib/status'
import { CreatorSuppressionPanel } from '../dashboard/CreatorSuppressionPanel'
import { useCreatorSuppressions } from '../dashboard/useCreatorSuppressions'
import { normalizeEmail } from '../lib/email'

const creatorColumns: Column<CreatorRow>[] = [
  { key: 'username', header: 'Creator', render: (r) => <strong>{r.username}</strong> },
  { key: 'email', header: 'Email', render: (r) => <span className="mono">{r.email}</span> },
  { key: 'journey', header: 'Journey', render: (r) => <StatusBadge label={journeyLabel(r)} /> },
  { key: 'interest', header: 'Interest', render: (r) => <StatusBadge label={relationshipLabel(r)} /> },
  { key: 'sample', header: 'Sample', render: (r) => <StatusBadge label={sampleLabel(r)} /> },
  { key: 'paid', header: 'Paid', render: (r) => <StatusBadge label={paidLabel(r)} /> },
]

const statusOptions: FilterOption[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'interested', label: 'Interested' },
  { value: 'sample_requested', label: 'Sample requested' },
  { value: 'sample_approved', label: 'Sample approved' },
  { value: 'paid_negotiating', label: 'Paid negotiating' },
  { value: 'paid_completed', label: 'Paid completed' },
]

export function CreatorsPage() {
  const [rows, setRows] = useState<CreatorRow[] | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [selected, setSelected] = useState<CreatorRow | null>(null)
  const { suppressions, suppress } = useCreatorSuppressions()
  const [busyEmail, setBusyEmail] = useState<string | null>(null)

  useEffect(() => {
    listWorkRows({}).then(setRows)
  }, [])

  const suppressedEmails = useMemo(() => {
    const s = new Set<string>()
    for (const sup of suppressions) {
      if (sup.normalizedEmail) s.add(sup.normalizedEmail.toLowerCase())
      if (sup.normalizedTiktok) s.add(sup.normalizedTiktok.toLowerCase())
    }
    return s
  }, [suppressions])

  const filtered = useMemo(() => {
    if (!rows) return []
    let out = rows.filter(
      (r) => !suppressedEmails.has(r.email.toLowerCase()) && !suppressedEmails.has(`@${r.username.toLowerCase()}`),
    )
    if (status !== 'all') {
      out = out.filter((r) => matchesStatus(r, status))
    }
    if (query.trim()) {
      const q = query.toLowerCase()
      out = out.filter((r) => r.username.toLowerCase().includes(q) || r.email.toLowerCase().includes(q))
    }
    return out
  }, [rows, query, status, suppressedEmails])

  const doSuppress = async (r: CreatorRow, mode: 'deleted' | 'blocked') => {
    setBusyEmail(r.email)
    try {
      await suppress({
        mode,
        normalizedEmail: normalizeEmail(r.email),
        normalizedTiktok: r.username.startsWith('@') ? r.username : `@${r.username}`,
        reason: mode === 'blocked' ? 'Blocked from Creators page' : 'Deleted from Creators page',
      })
      setSelected(null)
    } finally {
      setBusyEmail(null)
    }
  }

  const actionColumns: Column<CreatorRow>[] = useMemo(
    () => [
      ...creatorColumns,
      {
        key: 'actions',
        header: 'Actions',
        render: (r) => (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn btn-sm"
              disabled={busyEmail === r.email}
              onClick={() => void doSuppress(r, 'deleted')}
            >
              Delete
            </button>
            <button
              className="btn btn-sm"
              disabled={busyEmail === r.email}
              onClick={() => void doSuppress(r, 'blocked')}
            >
              Block
            </button>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busyEmail, suppressions],
  )

  const sections = useCallback((r: CreatorRow): DetailSection[] => {
    return [
      {
        title: 'Overview',
        rows: [
          { label: 'Username', value: r.username },
          { label: 'Email', value: <span className="mono">{r.email}</span> },
          { label: 'Journey', value: <StatusBadge label={journeyLabel(r)} /> },
          { label: 'Interest', value: <StatusBadge label={relationshipLabel(r)} /> },
          { label: 'Sample', value: <StatusBadge label={sampleLabel(r)} /> },
          { label: 'Paid', value: <StatusBadge label={paidLabel(r)} /> },
          { label: 'Next action', value: r.nextAction || '—' },
          { label: 'Last activity', value: r.lastActivity ? new Date(r.lastActivity).toLocaleString() : '—' },
        ],
      },
    ]
  }, [])

  if (!rows) return <LoadingState />

  return (
    <div className="stack">
      <PageHeader title="Creators" subtitle="Creator workspace with bulk actions. Use Delete (soft, restorable) or Block (permanent)." />
      <SearchFilter
        query={query}
        onQuery={setQuery}
        queryPlaceholder="Search by name or email…"
        filters={[
          { key: 'status', label: 'Status', options: statusOptions, value: status, onChange: setStatus },
        ]}
      />
      <div className="workspace-grid">
        <div className="table-wrap">
          <BulkTable
            rows={filtered}
            columns={actionColumns}
            rowKey={(r) => r.id}
            getEmail={(r) => r.email}
            getUsername={(r) => r.username}
            csvName="creators"
            toCsvRow={(r) => ({
              id: r.id,
              username: r.username,
              email: r.email,
              journey: journeyLabel(r),
              interest: relationshipLabel(r),
              sample: sampleLabel(r),
              paid: paidLabel(r),
            })}
            onRowClick={setSelected}
          />
        </div>
        {selected ? (
          <DetailPanel
            title={selected.username}
            sections={sections(selected)}
          />
        ) : (
          <aside className="side-panel">
            <div className="muted">Select a creator to see details.</div>
          </aside>
        )}
      </div>
      <hr />
      <CreatorSuppressionPanel />
    </div>
  )
}

function matchesStatus(r: CreatorRow, status: string): boolean {
  switch (status) {
    case 'interested':
      return r.interest === 'interested'
    case 'sample_requested':
      return r.sample === 'requested'
    case 'sample_approved':
      return r.sample === 'approved'
    case 'paid_negotiating':
      return r.deal === 'negotiating'
    case 'paid_completed':
      return r.deal === 'completed'
    default:
      return true
  }
}
