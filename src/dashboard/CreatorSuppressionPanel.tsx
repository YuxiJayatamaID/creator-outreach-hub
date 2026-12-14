import { useCreatorSuppressions } from './useCreatorSuppressions'
import { suppressionModeLabel } from '../lib/creatorSuppression'
import { useState } from 'react'

/**
 * CreatorSuppressionPanel — manage hidden creators (Delete vs Block).
 *
 * Lists every suppressed creator, shows its mode/identity, and offers Restore
 * for soft-deleted (Deleted) rows. Blocked rows cannot be restored.
 */
export function CreatorSuppressionPanel() {
  const { suppressions, loading, error, restore } = useCreatorSuppressions()
  const [busyId, setBusyId] = useState<string | null>(null)

  const onRestore = async (id: string) => {
    setBusyId(id)
    try {
      await restore(id)
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <div className="muted">Loading hidden creators…</div>

  return (
    <div className="stack">
      <h3>Hidden Creators</h3>
      {error && <div className="alert alert-error">{error}</div>}
      {suppressions.length === 0 ? (
        <div className="muted">No creators are hidden.</div>
      ) : (
        <table className="data-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th>Mode</th>
              <th>Identity</th>
              <th>Reason</th>
              <th>Hidden at</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {suppressions.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className={s.mode === 'blocked' ? 'gz-pill-danger' : 'gz-pill-warn'}>
                    {suppressionModeLabel(s.mode)}
                  </span>
                </td>
                <td className="mono">
                  {s.normalizedEmail ?? s.normalizedTiktok ?? '—'}
                </td>
                <td>{s.reason || '—'}</td>
                <td>{new Date(s.createdAt).toLocaleDateString('en-GB')}</td>
                <td>
                  {s.mode === 'deleted' ? (
                    <button
                      className="btn btn-sm"
                      disabled={busyId === s.id}
                      onClick={() => void onRestore(s.id)}
                    >
                      {busyId === s.id ? 'Restoring…' : 'Restore'}
                    </button>
                  ) : (
                    <span className="muted" title="Blocked creators cannot be restored">
                      Permanent
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
