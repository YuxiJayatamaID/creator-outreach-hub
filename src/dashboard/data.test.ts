import { describe, expect, test } from 'vitest'
import {
  DEFAULT_TEMPLATE_FOLDERS,
  EMAIL_TEMPLATES,
  REPLY_TEMPLATE_CATEGORIES,
} from './data'

describe('template defaults', () => {
  test('every category has a non-empty default template list', () => {
    for (const cat of REPLY_TEMPLATE_CATEGORIES) {
      const list = DEFAULT_TEMPLATE_FOLDERS[cat]
      expect(list, `missing default folder for category ${cat}`).toBeTruthy()
      expect(list.length, `empty default folder for category ${cat}`).toBeGreaterThan(0)
    }
  })

  test('every default template resolves to a subject and body', () => {
    for (const cat of REPLY_TEMPLATE_CATEGORIES) {
      for (const t of DEFAULT_TEMPLATE_FOLDERS[cat]) {
        expect(t.subject?.trim(), `empty subject in default template (${cat})`).toBeTruthy()
        expect(t.body?.trim(), `empty body in default template (${cat})`).toBeTruthy()
      }
    }
  })

  test('EMAIL_TEMPLATES covers every category', () => {
    for (const cat of REPLY_TEMPLATE_CATEGORIES) {
      expect(EMAIL_TEMPLATES[cat], `missing EMAIL_TEMPLATES entry for ${cat}`).toBeTruthy()
    }
  })
})
