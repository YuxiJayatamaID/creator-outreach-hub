import { useCallback, useEffect, useState } from 'react'
import { getOutreachService } from '../services/outreach.service'
import type { CreatorSuppression, CreatorSuppressionInput } from '../types/outreach'

/**
 * useCreatorSuppressions — load + mutate the list of hidden creators.
 *
 * Exposes the suppression list, a loading flag, and actions:
 *   - suppress(input)   -> Delete or Block a creator
 *   - restore(id)       -> undo a soft Delete (Blocked cannot be restored)
 *   - reload()          -> refetch after an external change
 */
export function useCreatorSuppressions() {
  const [suppressions, setSuppressions] = useState<CreatorSuppression[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const rows = await getOutreachService().listSuppressions()
      setSuppressions(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const suppress = useCallback(async (input: CreatorSuppressionInput): Promise<CreatorSuppression> => {
    const row = await getOutreachService().suppressCreator(input)
    setSuppressions((prev) => [row, ...prev])
    return row
  }, [])

  const restore = useCallback(async (id: string): Promise<void> => {
    await getOutreachService().restoreSuppression(id)
    setSuppressions((prev) => prev.filter((s) => s.id !== id))
  }, [])

  return { suppressions, loading, error, suppress, restore, reload }
}
