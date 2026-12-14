import type { OutreachService } from '../types/outreach'

/**
 * readOnlyService — staging-only guard.
 *
 * Wraps a real repository (SupabaseRepository) so every READ is live from the
 * production DB, but every WRITE is blocked (no-op + warning). This is how
 * staging renders the EXACT production Inbox UI against real data without ever
 * touching production data.
 *
 * Write methods return a benign value; the Inbox UI treats them as fire-and-
 * forget, so it previews fine. Nothing is persisted.
 */

const WRITE_METHODS = new Set<string>([
  'addMessage',
  'deleteThread',
  'setThreadArchived',
  'setThreadManualCategory',
  'setThreadGoal',
  'addCreatorMemory',
  'addClassificationCandidates',
  'decideCandidate',
  'ensureWorkflow',
  'recordStatusEvent',
  'createFollowupTask',
  'updateFollowupTask',
  'createCampaign',
  'updateCampaign',
  'importMessages',
  'createOutboxDraft',
  'approveOutbox',
  'cancelOutbox',
  'requeueStaleOutbox',
  'retryFailedOutbox',
  'saveReplyTemplates',
  'createReplyTemplate',
  'updateReplyTemplate',
  'deleteReplyTemplate',
  'suppressCreator',
  'restoreSuppression',
])

export const READ_ONLY_SERVICE = Symbol('read-only-service')

/** True when `svc` is wrapped in the staging read-only guard. */
export function isReadOnlyService(svc: OutreachService): boolean {
  return Boolean((svc as unknown as Record<PropertyKey, unknown>)[READ_ONLY_SERVICE])
}

export function makeReadOnlyService(base: OutreachService): OutreachService {
  return new Proxy(base, {
    get(target, prop, receiver) {
      if (prop === READ_ONLY_SERVICE) return true
      const key = String(prop)
      if (WRITE_METHODS.has(key)) {
        return () => {
          if (import.meta.env.DEV) console.warn(`[staging read-only] blocked write: ${key}`)
          return Promise.resolve(undefined)
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
