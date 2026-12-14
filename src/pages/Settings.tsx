import { useEffect, useState } from 'react'
import { listImports, listResolutions, listSuppressions, listTeam } from '../services/api'
import type { IdentityResolution, ImportBatch, Suppression, TeamMember } from '../types'
import { DataTable } from '../components/DataTable'
import { StatusBadge } from '../components/StatusBadge'
import { LoadingState, Panel } from '../components/ui'
import type { Column } from '../components/DataTable'

const teamColumns: Column<TeamMember>[] = [
  { key: 'name', header: 'Display name', render: (r) => r.displayName },
  { key: 'id', header: 'User ID', render: (r) => r.userId },
]

const importColumns: Column<ImportBatch>[] = [
  { key: 'file', header: 'File', render: (r) => r.filename },
  { key: 'count', header: 'Records', render: (r) => r.recordCount },
  { key: 'at', header: 'Imported', render: (r) => new Date(r.importedAt).toLocaleString() },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.status} /> },
]

const resolutionColumns: Column<IdentityResolution>[] = [
  { key: 'email', header: 'Email', render: (r) => r.email ?? '—' },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.status} /> },
  { key: 'resolved', header: 'Resolved to', render: (r) => (r.resolvedCreatorId != null ? `#${r.resolvedCreatorId}` : '—') },
]

const suppressionColumns: Column<Suppression>[] = [
  { key: 'creator', header: 'Creator', render: (r) => (r.creatorId != null ? `#${r.creatorId}` : '—') },
  { key: 'campaign', header: 'Campaign', render: (r) => (r.campaignId != null ? `#${r.campaignId}` : 'Global') },
  { key: 'email', header: 'Email', render: (r) => r.normalizedEmail ?? '—' },
  { key: 'reason', header: 'Reason', render: (r) => <StatusBadge label={r.reason} /> },
  { key: 'until', header: 'Effective until', render: (r) => r.effectiveUntil ?? 'Indefinite' },
]

export function Settings() {
  const [team, setTeam] = useState<TeamMember[] | null>(null)
  const [imports, setImports] = useState<ImportBatch[] | null>(null)
  const [resolutions, setResolutions] = useState<IdentityResolution[] | null>(null)
  const [suppressions, setSuppressions] = useState<Suppression[] | null>(null)

  useEffect(() => {
    listTeam().then(setTeam)
    listImports().then(setImports)
    listResolutions().then(setResolutions)
    listSuppressions().then(setSuppressions)
  }, [])

  if (!team || !imports || !resolutions || !suppressions) return <LoadingState />

  return (
    <div className="stack">
      <Panel title="Team members (allowlist)">
        <DataTable columns={teamColumns} rows={team} rowKey={(r) => r.userId} emptyTitle="No members" />
      </Panel>
      <Panel title="Import batches">
        <DataTable columns={importColumns} rows={imports} rowKey={(r) => r.id} emptyTitle="No imports" />
      </Panel>
      <Panel title="Identity resolutions">
        <DataTable columns={resolutionColumns} rows={resolutions} rowKey={(r) => r.id} emptyTitle="No resolutions" />
      </Panel>
      <Panel title="Suppressions">
        <DataTable columns={suppressionColumns} rows={suppressions} rowKey={(r) => r.id} emptyTitle="No suppressions" />
      </Panel>
    </div>
  )
}
