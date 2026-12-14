/**
 * Classifier registry.
 *
 * Defaults to the clearly-labeled MockClassifier (local dev / testing).
 * A real provider (e.g. an AI API behind a key) would be registered here via
 * `setClassifier()` — the business logic never hardcodes one provider.
 */
import type { Classifier } from './types'
import { MockClassifier } from './mockClassifier'

let currentClassifier: Classifier = new MockClassifier()

export function getClassifier(): Classifier {
  return currentClassifier
}

export function setClassifier(classifier: Classifier): void {
  currentClassifier = classifier
}

export function resetClassifier(): void {
  currentClassifier = new MockClassifier()
}

export type { Classifier, ClassifyContext } from './types'
export { MockClassifier } from './mockClassifier'
