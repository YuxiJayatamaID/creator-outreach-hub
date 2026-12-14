import { Fragment, useEffect, useState } from 'react'
import { Check, ExternalLink, ListChecks, RotateCcw } from 'lucide-react'

type Task = {
  id: string
  text: string
  detail?: string
  href?: string
  actionLabel?: string
  actionKey?: string
}

type Chapter = { id: string; title: string; short: string; tasks: Task[] }

const CHAPTERS: Chapter[] = [
  {
    id: 'ch1',
    title: 'Custom Report & Follow-up',
    short: 'Report',
    tasks: [
      {
        id: 't1-0',
        text: 'Collect creator usernames + emails (exclude PAID)',
        detail: 'Pull unique creator pairs from Inbox data. Format: username + email, copy-paste ready for office master data. Exclude paid threads.',
        actionLabel: 'Generate report',
        actionKey: 'report',
      },
      {
        id: 't1-1',
        text: 'Check your custom report (yesterday)',
        detail: 'Take username only, from the activity log.',
        href: '',
      },
      {
        id: 't1-2',
        text: 'Follow up batch creators that didn\'t reply back',
        detail: 'Connect with the Inbox Needs-reply / Follow-up list.',
        actionLabel: 'Open Inbox',
        actionKey: 'inbox',
      },
    ],
  },
  {
    id: 'ch2',
    title: 'Business As Usual',
    short: 'BAU',
    tasks: [
      {
        id: 't2-1',
        text: 'Upload all Interested Creators',
        detail: 'Sync interested from Inbox. Format: username + email, copy-paste ready.',
        actionLabel: 'Open Inbox',
        actionKey: 'inbox',
      },
    ],
  },
  {
    id: 'ch3',
    title: 'Sent Email & Database',
    short: 'Email & DB',
    tasks: [
      {
        id: 't3-1',
        text: 'Send email to creators',
        detail: 'Recommended subject: “Re: rates for Creator Outreach”. Keep it short and clear.',
      },
      {
        id: 't3-2',
        text: 'Upload to database',
        detail: 'Record the outreach in the backend so it stays tracked.',
      },
    ],
  },
]

const STORAGE_KEY = 'coh.todo.checked.v1'
const DATE_KEY = 'coh.todo.date.v1'
const todayKey = () => new Date().toISOString().slice(0, 10)

export function TodoList({ onNavigate, onReport }: { onNavigate?: (k: string) => void; onReport?: () => void }) {
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<string>('auto') // 'auto' => follow first incomplete chapter

  // Daily reset: new day => start fresh.
  useEffect(() => {
    try {
      const savedDate = localStorage.getItem(DATE_KEY)
      if (savedDate !== todayKey()) {
        localStorage.setItem(DATE_KEY, todayKey())
        localStorage.removeItem(STORAGE_KEY)
        setChecked(new Set())
        return
      }
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) setChecked(new Set(JSON.parse(raw) as string[]))
    } catch {
      // ignore
    }
  }, [])

  const toggle = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem(DATE_KEY, todayKey())
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]))
      } catch {
        // ignore
      }
      return next
    })
  }

  const resetAll = () => {
    setChecked(new Set())
    setActive('auto')
    try {
      localStorage.setItem(DATE_KEY, todayKey())
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  const total = CHAPTERS.reduce((n, c) => n + c.tasks.length, 0)
  const done = Math.min(checked.size, total)
  const allDone = total > 0 && done === total
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  const firstIncomplete = CHAPTERS.find((c) => c.tasks.some((t) => !checked.has(t.id)))
  const current = active === 'auto' ? (firstIncomplete?.id ?? 'all-done') : active
  const currentChapter = CHAPTERS.find((c) => c.id === current) ?? null

  return (
    <section className="flex min-h-0 flex-col rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-gray-900">
            <ListChecks className="h-4 w-4 text-gray-400" />
            Today Checklist
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            {done} of {total} done · resets each morning
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 sm:block">
            <div className="h-full rounded-full bg-[#1352BF] transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          <button
            onClick={resetAll}
            title="Reset checklist"
            aria-label="Reset checklist"
            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chapter switcher — segments, not numbered steps */}
      <div className="flex items-center gap-1 border-b border-gray-100 px-4 py-2.5">
        {CHAPTERS.map((c) => {
          const chDone = c.tasks.filter((t) => checked.has(t.id)).length
          const isComplete = chDone === c.tasks.length
          const isCurrent = current === c.id
          return (
            <Fragment key={c.id}>
              <button
                onClick={() => setActive(c.id)}
                className={`inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  isCurrent
                    ? 'bg-gray-100 text-gray-900'
                    : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700'
                }`}
              >
                {isComplete ? <Check className="h-3.5 w-3.5 shrink-0 text-[#1352BF]" /> : null}
                <span className="truncate">{c.short}</span>
                <span className="tabular shrink-0 text-[11px] text-gray-400">
                  {chDone}/{c.tasks.length}
                </span>
              </button>
            </Fragment>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {allDone && (
          <div className="mb-2 rounded-lg bg-[#EAF1FF] px-3.5 py-3 text-sm font-medium text-[#0A2A6B]">
            All done for today. Nice work.
          </div>
        )}

        {!allDone && currentChapter && (
          <div key={currentChapter.id}>
            <p className="px-2 pb-1.5 pt-1 text-xs font-medium text-gray-400">{currentChapter.title}</p>
            {currentChapter.tasks.map((t) => {
              const isChecked = checked.has(t.id)
              return (
                <div
                  key={t.id}
                  className={`mb-1 rounded-lg px-2.5 py-2.5 transition ${
                    isChecked ? 'bg-gray-50' : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="flex w-full items-start gap-3 text-left">
                    <button
                      onClick={() => toggle(t.id)}
                      aria-label={isChecked ? `Mark "${t.text}" as not done` : `Mark "${t.text}" as done`}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        isChecked
                          ? 'border-[#1352BF] bg-[#1352BF] text-white'
                          : 'border-gray-300 bg-white hover:border-gray-400'
                      }`}
                    >
                      {isChecked ? <Check className="h-3.5 w-3.5" /> : null}
                    </button>
                    <div className="min-w-0 flex-1">
                      <button onClick={() => toggle(t.id)} className="w-full text-left">
                        <p
                          className={`text-sm font-medium leading-snug ${
                            isChecked ? 'text-gray-400 line-through' : 'text-gray-800'
                          }`}
                        >
                          {t.text}
                        </p>
                      </button>
                      {t.detail && <p className="mt-1 text-[13px] leading-relaxed text-gray-500">{t.detail}</p>}
                      {(t.href || (t.actionLabel && (onNavigate || onReport))) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {t.href && (
                            <a
                              href={t.href}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                            >
                              Open <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          {t.actionLabel && t.actionKey && (onNavigate || onReport) && (
                            <button
                              onClick={() => {
                                if (t.actionKey === 'report') onReport?.()
                                else onNavigate?.(t.actionKey!)
                              }}
                              className="rounded-lg bg-[#EAF1FF] px-2.5 py-1 text-xs font-semibold text-[#0A2A6B] transition hover:bg-[#DCE6FA]"
                            >
                              {t.actionLabel}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
