/**
 * Service gateway for Creator Outreach Hub.
 *
 * This is the single entry point the application uses to access data. It holds
 * no logic itself — it delegates to the active repository implementation. By
 * default it uses `MockRepository` (development). Swap in `SupabaseRepository`
 * in Phase 2 by calling `setOutreachService()`.
 */
import type { OutreachService } from '../types/outreach'
import { MockRepository } from './repositories/MockRepository'

let currentService: OutreachService = new MockRepository()

/** Return the active Outlook service implementation. */
export function getOutreachService(): OutreachService {
  return currentService
}

/** Override the active service (e.g. with SupabaseRepository in Phase 2). */
export function setOutreachService(service: OutreachService): void {
  currentService = service
}

/** Reset to default MockRepository (useful in tests). */
export function resetOutreachService(): void {
  currentService = new MockRepository()
}

// Re-export the interface + types so consumers import from one place.
export type { OutreachService } from '../types/outreach'
export * from '../types/outreach'
