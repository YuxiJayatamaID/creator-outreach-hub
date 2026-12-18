import type { OutlookMessage } from '../services/outlookGraph'
import type { Thread } from './queue'
import { currentText } from './workflow'

export function threadsFromMail(messages: OutlookMessage[], mailbox: string) {
  const mine = mailbox.toLowerCase().trim()
  if (!mine) return []
  const records = new Map<string, Thread>()
  for (const item of [...messages].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const sender = item.sender?.trim().toLowerCase()
    if (!sender || !item.id || !Number.isFinite(Date.parse(item.at))) continue
    const inbound = sender !== mine
    if (!inbound && item.recipients?.length !== 1) continue
    if (inbound && sender.endsWith('@' + mine.split('@')[1]) && !sender.endsWith('@example.invalid')) continue
    const email = inbound ? sender : item.recipients?.[0]?.toLowerCase().trim()
    if (!email || email === mine) continue
    const id = JSON.stringify([item.conversationId || item.id, email])
    const thread: Thread = records.get(id) || {
      id,
      name: email.split('@')[0],
      email,
      subject: item.subject || '(No subject)',
      campaign: '',
      messages: [],
      unread: false,
    }
    if (thread.messages.some((m) => m.sourceId === item.id)) continue
    thread.messages.push({
      inbound,
      at: Date.parse(item.at),
      text: currentText(item.body || item.preview || ''),
      sourceId: item.id,
    })
    if (item.outlookLink) thread.link = item.outlookLink
    records.set(id, thread)
  }
  return [...records.values()].filter((t) => t.messages.some((m) => m.inbound))
}
