import { expect, it } from 'vitest'
import { threadsFromMail } from './mail'

it('does not merge different senders or their outgoing messages under one Outlook conversation ID', () => {
  const m = (sender: string, id: string, recipients: string[] = []) => ({
    id,
    sender,
    recipients,
    conversationId: 'same',
    subject: 'same',
    body: id,
    at: '2026-01-01T12:00:00Z',
    preview: '',
    outlookLink: null,
    hasAttachments: false,
  })
  const a = 'a@example.invalid',
    b = 'b@example.invalid',
    me = 'me@example.invalid'
  const threads = threadsFromMail(
    [m(a, 'a1'), m(b, 'b1'), m(me, 'a2', [a]), m(me, 'b2', [b]), m(me, 'shared', [b, a])],
    me,
  )
  expect(threads).toHaveLength(2)
  expect(threads.find((t) => t.email === a)?.messages.map((m) => m.text)).toEqual(['a1', 'a2'])
})
