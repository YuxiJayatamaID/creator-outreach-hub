import { useState, useRef, useEffect } from 'react'
import {
  Inbox,
  AlarmClock,
  Users,
  FileText,
  Send,
  Settings,
  Search,
  ListFilter,
  PanelRight,
  CheckCheck,
  Sparkles,
  ChevronLeft,
  ArrowRight,
  FlaskConical,
  CircleHelp,
  MailCheck,
  Paperclip,
  ShieldCheck,
  MessageSquarePlus,
  LogOut,
  ArrowUpRight,
  TriangleAlert,
  Menu,
  Star,
} from 'lucide-react'
import { Avatar, Modal, Pill, translator, when } from './parts'
import { canReply, preview, latest, triage, due, advance, type Thread, type Job } from './queue'
import { type Workspace, setup, expand, compose } from './model'
import { SettingsPanel } from './settings'
import { Details } from './Details'
import type { PilotAccess } from './Pilot'

export function Hub({ initial, access }: { initial: Workspace; access?: PilotAccess }) {
  const [w, setW] = useState(initial),
    [view, viewAs] = useState('Inbox'),
    [search, find] = useState(''),
    [category, setCategory] = useState(''),
    [id, select] = useState(initial.threads[0]?.id || '')
  const [dialog, show] = useState(access && !initial.onboarded ? 'Setup' : ''),
    [selection, choose] = useState<string[]>([]),
    [batch, stage] = useState<Job[]>([])
  const [side, display] = useState(window.innerWidth >= 1140),
    [mobile, chat] = useState(false),
    [nav, drawer] = useState(false),
    [notice, say] = useState(''),
    [newText, setText] = useState(''),
    [template, format] = useState('smart'),
    [custom, write] = useState('')
  const [attachments, attach] = useState<string[]>([]),
    [working, busy] = useState(false),
    [quick, filter] = useState('All'),
    [showFilters, filters] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null),
    box = useRef<HTMLInputElement>(null),
    history = useRef<HTMLDivElement>(null)
  const now = Date.now() + w.offset,
    s = setup(w.config),
    tr = translator(s.language),
    pilot = !!access
  const navigation = ['Inbox', 'Follow-up', 'Review', 'Creators', 'Templates', 'Outbox', 'Settings']
  const icons = [Inbox, AlarmClock, ShieldCheck, Users, FileText, Send, Settings]
  const navName = (k: string) =>
    tr(
      k,
      ['Inbox', 'Follow-up', 'Tinjau', 'Creator', 'Template', 'Antrean', 'Pengaturan'][
        navigation.indexOf(k)
      ] || k,
    )
  const visible = w.threads
    .filter((t) => !triage(t, s).internal && latest(t).at >= now - s.history * 86400000)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || latest(b).at - latest(a).at)
  const dueNow = (x: Thread) =>
    due(x, s, now) &&
    !canReply(x, w.threads, s) &&
    !w.outbox.some((j) => j.thread === x.id && j.status === 'Queued')
  const needs = (x: Thread) => latest(x).inbound && !canReply(x, w.threads, s)
  const subset =
    view === 'Follow-up'
      ? visible.filter(dueNow)
      : view === 'Review'
        ? visible.filter((x) => triage(x, s).review)
        : view === 'Creators'
          ? visible.filter((x, i) => visible.findIndex((y) => x.email === y.email) === i)
          : visible
  const filtered = subset.filter(
    (x) =>
      [x.name, x.email, x.subject, x.handle, x.campaign, latest(x).text]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!category || triage(x, s).labels.includes(category) || triage(x, s).primary === category),
  )
  const tabs = [
    { key: 'All', name: tr('All', 'Semua'), match: () => true },
    { key: 'Needs', name: tr('Needs reply', 'Perlu balas'), match: needs },
    { key: 'Unread', name: tr('Unread', 'Belum dibaca'), match: (x: Thread) => x.unread },
  ]
  const list = filtered.filter(tabs.find((k) => k.key === quick)!.match)
  const t = visible.find((x) => x.id === id) || list[0]
  const info = t && triage(t, s),
    draft = w.drafts[t?.id] || ''
  const selected = list.filter((x) => selection.includes(x.id))
  const response = (x: Thread) =>
    compose(
      x,
      s,
      w.campaigns.find((c) => c.name === x.campaign),
    )
  const update = (fields: Partial<Workspace>) => setW((old) => ({ ...old, ...fields }))
  const change = (patch: Partial<Thread>) =>
    update({ threads: w.threads.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) })
  const setDraft = (body: string) => setW((old) => ({ ...old, drafts: { ...old.drafts, [t.id]: body } }))
  const close = () => show('')
  function navigate(k: string) {
    drawer(false)
    choose([])
    chat(false)
    filters(false)
    filter('All')
    setCategory('')
    find('')
    if (k === 'Templates' || k === 'Settings') {
      show(k === 'Settings' ? 'Profile' : k)
      return
    }
    select('')
    viewAs(k)
  }
  function open(target: string) {
    select(target)
    chat(true)
    attach([])
    if (window.innerWidth < 1140) display(false)
    setW((old) => ({
      ...old,
      threads: old.threads.map((x) => (x.id === target ? { ...x, unread: false } : x)),
    }))
  }
  function move(n: number) {
    const target = list[list.findIndex((x) => x.id === t?.id) + n]
    if (target) open(target.id)
  }
  async function generate() {
    close()
    if (s.provider !== 'Local' && access) {
      busy(true)
      try {
        setDraft(await access.generate(t, w))
      } catch {
        say(tr('AI unavailable. Manual reply still works.', 'AI belum tersedia. Kamu tetap bisa mengetik.'))
      } finally {
        busy(false)
      }
    } else {
      setDraft(response(t))
      input.current?.focus()
    }
  }
  function makeDraft() {
    if (t && !working && !canReply(t, w.threads, s)) {
      if (draft.trim()) show('Replace')
      else void generate()
    }
  }
  function review(single = false) {
    if (pilot) return
    const formatText = (x: Thread) =>
      template === 'smart'
        ? response(x)
        : expand(template === 'custom' ? custom : s.templates[template as keyof typeof s.templates], x, s)
    const jobs = preview(
      single ? [t] : selected,
      w.threads,
      s,
      w.outbox,
      single ? () => draft : formatText,
      single ? 'manual' : 'bulk',
      now,
    )
    if (single && jobs[0]) jobs[0].files = attachments
    stage(jobs)
    show('Preview')
  }
  function confirm() {
    if (pilot || !batch.length) return
    const result = advance(w.threads, [...w.outbox, ...batch], s, now)
    const drafts = { ...w.drafts }
    for (const j of result.outbox.slice(w.outbox.length))
      if (j.kind === 'manual' && j.status === 'Simulated') delete drafts[j.thread]
    update({ ...result, drafts })
    stage([])
    close()
    attach([])
    choose([])
    if (s.autoNext && batch.length === 1) move(1)
    say(
      tr(
        'Simulation recorded in Outbox. No email sent.',
        'Simulasi dicatat di antrean. Tidak ada email terkirim.',
      ),
    )
  }
  function receive() {
    if (!t || pilot || !newText.trim()) return
    const updated = {
      ...t,
      primary: undefined,
      reviewed: undefined,
      unread: false,
      messages: [...t.messages, { inbound: true, at: now, text: newText.trim() }],
    }
    const threads = w.threads.map((x) => (x.id === t.id ? updated : x))
    const state = advance(threads, w.outbox, s, now)
    const mode = triage(updated, s).mode
    const jobs =
      mode === 'Automatic' ? preview([updated], threads, s, state.outbox, response, 'auto', now + 60000) : []
    const drafts = { ...w.drafts }
    if (mode === 'Draft' && !drafts[t.id]) drafts[t.id] = response(updated)
    update({ threads: state.threads, outbox: [...state.outbox, ...jobs], drafts })
    setText('')
    close()
  }
  useEffect(() => {
    if (pilot) return
    try {
      localStorage.setItem('outreach:simulation:v1', JSON.stringify(w))
    } catch {
      say('Storage unavailable · session only')
    }
  }, [w, pilot])
  useEffect(() => {
    if (pilot) return
    const timer = window.setInterval(
      () =>
        setW((old) => {
          if (!old.outbox.some((j) => j.status === 'Queued')) return old
          const next = advance(old.threads, old.outbox, setup(old.config), Date.now() + old.offset)
          return next.outbox.some((j, i) => j !== old.outbox[i]) ? { ...old, ...next } : old
        }),
      10000,
    )
    return () => clearInterval(timer)
  }, [pilot])
  useEffect(() => {
    if (notice) {
      const x = setTimeout(() => say(''), 4500)
      return () => clearTimeout(x)
    }
  }, [notice])
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [t?.id, t?.messages.length, mobile])
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (dialog || e.altKey || e.metaKey || view === 'Outbox') return
      if (e.key === 'Escape') {
        display(false)
        chat(false)
        return
      }
      if (e.ctrlKey && e.key === 'Enter' && draft.trim() && t && !pilot) {
        review(true)
        return
      }
      if (e.ctrlKey || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return
      if (e.key === '/') {
        e.preventDefault()
        box.current?.focus()
      }
      if (!t) return
      if (e.key === 'j') move(1)
      if (e.key === 'k') move(-1)
      if (e.key === 'r') {
        e.preventDefault()
        input.current?.focus()
      }
      if (e.key === 'a') makeDraft()
      if (e.key === 't') show('Insert')
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })
  const counts = [
    visible.length,
    visible.filter(dueNow).length,
    visible.filter((x) => triage(x, s).review).length,
    0,
    0,
    w.outbox.filter((j) => j.status === 'Queued').length,
    0,
  ]
  const valid = batch.filter((j) => j.status === 'Queued')
  const onSave = async (next: Workspace) => {
    if (working) return
    try {
      busy(true)
      if (access) await access.save(next)
      setW(next)
      close()
      say(tr('Preferences saved', 'Pengaturan tersimpan'))
    } catch {
      say('Could not save. Refresh before retrying.')
    } finally {
      busy(false)
    }
  }
  async function older() {
    if (!access || working) return
    busy(true)
    try {
      const rows = await access.older()
      setW((old) => {
        const byId = new Map(old.threads.map((x) => [x.id, x]))
        return { ...old, threads: rows.map((x) => ({ ...x, ...byId.get(x.id), messages: x.messages })) }
      })
    } catch {
      say(tr('Could not load older mail.', 'Tidak bisa memuat pesan lama.'))
    } finally {
      busy(false)
    }
  }
  const [suggestion, suggest] = useState<{ id: string; labels: string[] }>()
  async function ask() {
    if (working || !access) return
    busy(true)
    try {
      const labels = await access.classify(t, w)
      suggest({ id: t.id, labels })
      show('Classify')
    } catch {
      say(tr('Classification unavailable. Check manually.', 'Klasifikasi belum tersedia. Tinjau manual.'))
    } finally {
      busy(false)
    }
  }
  const reviewReason = t ? canReply(t, w.threads, s) : ''
  return (
    <div
      className={'shell ' + (mobile ? 'chatOpen ' : '') + (side ? 'withSide ' : '') + (nav ? 'navOpen ' : '')}
    >
      {nav && <button className="veil" onClick={() => drawer(false)} aria-label="Close menu" />}
      <nav>
        <div className="brand" title="Outreach Hub">
          <Send />
        </div>
        {navigation.map((k, i) => {
          const Icon = icons[i]
          return (
            <button
              title={navName(k)}
              key={k}
              onClick={() => navigate(k)}
              className={view === k ? 'active' : ''}
            >
              <Icon />
              {navName(k)}
              {counts[i] > 0 && i !== 0 && <b>{counts[i]}</b>}
            </button>
          )
        })}
        <div className="spacer" />
        <button onClick={() => show('Help')}>
          <CircleHelp />
          {tr('Help', 'Bantuan')}
        </button>
        <button onClick={() => show('Setup')} className="identity">
          <Avatar name={s.name} />
          {tr('Profile', 'Profil')}
        </button>
      </nav>
      <div className="topbar">
        <button className="mobileOnly" onClick={() => drawer(true)}>
          <Menu />
        </button>
        <strong>Outreach Hub</strong>
        <span className="trail">/</span>
        <span className="crumb">{navName(view)}</span>
        <div className="spacer" />
        {access ? (
          <>
            <span className="badge">
              <ShieldCheck />
              Outlook · Read only
            </span>
            {access.hasMore() && (
              <button disabled={working} onClick={older}>
                {tr('Load earlier', 'Pesan lama')}
              </button>
            )}
            <button aria-label="Refresh" onClick={() => location.reload()}>
              <ArrowUpRight />
            </button>
            <button aria-label="Sign out" onClick={access.logout}>
              <LogOut />
            </button>
          </>
        ) : (
          <>
            <button className="badge" onClick={() => show('Help')}>
              <FlaskConical />
              {tr('Simulation', 'Simulasi')}
            </button>
            <button className="setup" onClick={() => show('Setup')}>
              {w.onboarded ? s.name : tr('Quick setup', 'Atur cepat')} <ArrowRight />
            </button>
          </>
        )}
      </div>
      {view === 'Outbox' ? (
        <section className="outbox scroll">
          <header>
            <h2>{tr('Outbox', 'Antrean')}</h2>
            {!pilot && (
              <button
                className="soft"
                onClick={() => {
                  const offset = w.offset + s.gap * 60000
                  update({ ...advance(w.threads, w.outbox, s, Date.now() + offset), offset })
                }}
              >
                +{s.gap} min
              </button>
            )}
          </header>
          <p>
            {pilot
              ? 'Read-only session'
              : tr(
                  'Simulation only. No messages leave this browser.',
                  'Simulasi saja. Tidak ada pesan keluar.',
                )}{' '}
            · {s.timezone} {s.hours.join(' – ')} ·{' '}
            {s.paused ? 'Paused' : new Date(now).toLocaleTimeString('en-GB', { timeZone: s.timezone })}
          </p>
          {!w.outbox.length && (
            <div className="empty">
              <Inbox />
              {tr('Your queue is empty', 'Antrean kosong')}
            </div>
          )}
          {[...w.outbox].reverse().map((j) => (
            <article key={j.id}>
              <div className="line">
                <Pill text={j.status} />
                <strong>{j.name}</strong>
                {j.reason}
                <span className="spacer" />
                {when(j.time)}
                {j.status === 'Queued' && (
                  <button
                    onClick={() =>
                      update({
                        outbox: w.outbox.map((q) =>
                          q.id === j.id ? { ...q, status: 'Cancelled', reason: 'Cancelled manually' } : q,
                        ),
                      })
                    }
                  >
                    {tr('Cancel', 'Batal')}
                  </button>
                )}
              </div>
              <small>
                {j.to} · {j.subject}
              </small>
              <p>{j.body}</p>
            </article>
          ))}
        </section>
      ) : (
        <>
          <section className="list">
            <header>
              <h1>
                {navName(view)} <small>{list.length}</small>
              </h1>
              <button
                aria-label="Filters"
                className={showFilters || category ? 'selected' : ''}
                onClick={() => filters(!showFilters)}
              >
                <ListFilter />
              </button>
            </header>
            <div className="search">
              <Search />
              <input
                ref={box}
                type="search"
                placeholder={tr('Search conversations', 'Cari percakapan')}
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              <kbd>/</kbd>
            </div>
            <div className="tabs">
              {tabs.map((a) => (
                <button
                  key={a.key}
                  className={quick === a.key ? 'selected' : ''}
                  onClick={() => filter(a.key)}
                >
                  {a.name} <small>{filtered.filter(a.match).length}</small>
                </button>
              ))}
            </div>
            {(showFilters || category) && (
              <div className="filter line wrap">
                <button className={!category ? 'selected' : ''} onClick={() => setCategory('')}>
                  {tr('All', 'Semua')}
                </button>
                {[...s.rules]
                  .filter((x) => x.enabled && !s.hidden.includes(x.label))
                  .sort((a, b) => Number(s.favorite.includes(b.label)) - Number(s.favorite.includes(a.label)))
                  .map(({ label: l }) => (
                    <button
                      key={l}
                      className={l === category ? 'selected' : ''}
                      onClick={() => setCategory(l === category ? '' : l)}
                    >
                      {l} {subset.filter((x) => triage(x, s).labels.includes(l)).length}
                    </button>
                  ))}
              </div>
            )}
            {!pilot && (
              <div className="multi">
                <label className="line">
                  <input
                    type="checkbox"
                    checked={!!list.length && selected.length === list.length}
                    onChange={(e) => choose(e.target.checked ? list.map((t) => t.id) : [])}
                  />
                  {selected.length
                    ? selected.length + ' ' + tr('selected', 'dipilih')
                    : tr('Select all', 'Pilih semua')}
                </label>
                {selected.length ? (
                  <button className="soft" onClick={() => show('Bulk')}>
                    {tr('Bulk reply', 'Balas massal')}
                    <ArrowRight />
                  </button>
                ) : (
                  <span>{tr('Recent first', 'Terbaru')}</span>
                )}
              </div>
            )}
            <div className="scroll contacts">
              {list.map((x) => {
                const item = triage(x, s)
                return (
                  <div
                    className={'person ' + (x.id === t?.id ? 'picked ' : '') + (x.unread ? 'unread' : '')}
                    key={x.id}
                  >
                    {!pilot && (
                      <input
                        type="checkbox"
                        aria-label={'Select ' + x.name}
                        checked={selection.includes(x.id)}
                        onChange={(e) =>
                          choose(
                            e.target.checked ? [...selection, x.id] : selection.filter((v) => v !== x.id),
                          )
                        }
                      />
                    )}
                    <button className="threadRow" onClick={() => open(x.id)}>
                      <Avatar name={x.name} />
                      <div>
                        <div className="rowTitle">
                          <strong>{x.name}</strong>
                          <time>{when(latest(x).at, now)}</time>
                        </div>
                        <p>
                          {latest(x).inbound ? '' : tr('You · ', 'Kamu · ')}
                          {latest(x).text}
                        </p>
                        <div className="line">
                          <Pill text={dueNow(x) ? 'Follow-up' : item.primary} />
                          {item.labels.length > 1 && <small>+{item.labels.length - 1}</small>}
                          {x.owner && <Users />}
                          {item.review && <TriangleAlert />}
                          {x.pinned && <Star />}
                          {x.unread && <i />}
                        </div>
                      </div>
                    </button>
                  </div>
                )
              })}
              {!list.length && (
                <div className="empty">
                  <Search />
                  {tr('No conversations match', 'Tidak ada percakapan')}
                </div>
              )}
            </div>
          </section>
          {t ? (
            <>
              <main>
                <header className="threadHead">
                  <button className="back" aria-label="Back" onClick={() => chat(false)}>
                    <ChevronLeft />
                  </button>
                  <Avatar name={t.name} />
                  <div className="title">
                    <h2>{t.name}</h2>
                    <p>{t.subject}</p>
                  </div>
                  <div className="spacer" />
                  <button
                    aria-label="Pin"
                    title="Pin"
                    className={t.pinned ? 'selected' : ''}
                    onClick={() => change({ pinned: !t.pinned })}
                  >
                    <Star />
                  </button>
                  <button
                    aria-label="Mark unread"
                    title="Toggle unread"
                    className={t.unread ? 'selected' : ''}
                    onClick={() => change({ unread: !t.unread })}
                  >
                    <MailCheck />
                  </button>
                  <button
                    aria-label="Creator details"
                    className={side ? 'selected' : ''}
                    onClick={() => display(!side)}
                  >
                    <PanelRight />
                  </button>
                </header>
                {t.owner && (
                  <div className="alert">
                    <Users />
                    {tr('Also handled by', 'Juga ditangani oleh')} {t.owner}
                  </div>
                )}
                {reviewReason && (
                  <div className="alert">
                    <TriangleAlert />
                    {reviewReason}
                    {!t.campaign && (
                      <button onClick={() => display(true)}>
                        {tr('Assign', 'Pilih')}
                        <ArrowRight />
                      </button>
                    )}
                  </div>
                )}
                <div className="scroll messages" ref={history}>
                  {t.messages.map((m, i) => (
                    <div key={i}>
                      {(i === 0 ||
                        new Date(m.at).toDateString() !== new Date(t.messages[i - 1].at).toDateString()) && (
                        <div className="date">
                          {new Date(m.at).toDateString() === new Date(now).toDateString()
                            ? tr('Today', 'Hari ini')
                            : new Date(m.at).toLocaleDateString()}
                        </div>
                      )}
                      <div className={'message ' + (m.inbound ? 'received' : 'sent')}>
                        {m.inbound && <Avatar name={t.name} />}
                        <div>
                          <div className="bubble">
                            {m.text}
                            {m.files?.map((f) => (
                              <div key={f}>
                                <Paperclip /> {f}
                              </div>
                            ))}
                          </div>
                          <time>
                            {when(m.at, now)} {!m.inbound && <CheckCheck />}
                          </time>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="composer">
                  <div className="line wrap assist">
                    <Sparkles />
                    {info.labels.map((x) => (
                      <Pill key={x} text={x} />
                    ))}
                    <span className="spacer" />
                    <small>{info.mode}</small>
                    {access && s.provider !== 'Local' && latest(t).inbound && (
                      <button className="smart" disabled={working || !!reviewReason} onClick={ask}>
                        {tr('AI classify', 'Klasifikasi AI')}
                      </button>
                    )}
                    {!pilot && (
                      <button
                        title="Simulate incoming reply"
                        aria-label="Simulate incoming reply"
                        onClick={() => show('Receive')}
                      >
                        <MessageSquarePlus />
                      </button>
                    )}
                  </div>
                  <div className="writebox">
                    <textarea
                      ref={input}
                      aria-label="Reply"
                      placeholder={tr('Write a reply…', 'Tulis balasan…')}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={3}
                      maxLength={12000}
                    />
                    {attachments.map((f) => (
                      <button key={f} onClick={() => attach(attachments.filter((x) => x !== f))}>
                        {f} ×
                      </button>
                    ))}
                    <div className="line actions">
                      <button aria-label="Insert template" onClick={() => show('Insert')}>
                        <FileText />
                        <span>Template</span>
                      </button>
                      <button className="smart" disabled={working || !!reviewReason} onClick={makeDraft}>
                        <Sparkles />
                        {s.provider === 'Local' ? tr('Suggest', 'Saran') : 'AI Draft'}
                      </button>
                      {!pilot && (
                        <label className="clip" title="Simulate attachment · filename only">
                          <Paperclip />
                          <input
                            type="file"
                            hidden
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              if (f) attach([...new Set([...attachments, f.name])])
                              e.target.value = ''
                            }}
                          />
                        </label>
                      )}
                      <div className="spacer" />
                      {pilot ? (
                        t.link && (
                          <a href={t.link} target="_blank" rel="noreferrer">
                            Outlook <ArrowUpRight />
                          </a>
                        )
                      ) : (
                        <button
                          className="primary"
                          disabled={!draft.trim() || !!reviewReason}
                          onClick={() => review(true)}
                        >
                          {tr('Review', 'Periksa')}
                          <Send />
                        </button>
                      )}
                    </div>
                  </div>
                  <small>
                    {pilot
                      ? tr('Draft stays in memory. Sending is off.', 'Draft hanya di memori. Kirim nonaktif.')
                      : tr('Simulation · No email is sent', 'Simulasi · Tidak mengirim email')}
                  </small>
                </div>
              </main>
              {side && (
                <aside>
                  <Details
                    key={t.id}
                    t={t}
                    w={w}
                    open={open}
                    change={change}
                    setWork={setW}
                    close={() => display(false)}
                    pilot={pilot}
                  />
                </aside>
              )}
            </>
          ) : (
            <div className="empty">
              <Inbox />
              {tr('No conversation selected', 'Pilih percakapan')}
            </div>
          )}
        </>
      )}
      {['Profile', 'Templates', 'Setup'].includes(dialog) && (
        <SettingsPanel
          initial={dialog}
          w={w}
          close={close}
          save={onSave}
          providers={access?.providers || {}}
        />
      )}
      {dialog === 'Help' && (
        <Modal close={close} title={tr('How it works', 'Cara kerja')}>
          <div className="form">
            <p className="tip">
              {pilot
                ? 'Microsoft · read only'
                : tr(
                    'Synthetic workspace. Do not enter real contact details. Data stays in this browser.',
                    'Data simulasi. Jangan masukkan data pribadi asli. Data disimpan di browser ini.',
                  )}
            </p>
            <h3>{tr('Your workflow', 'Alur kerja')}</h3>
            <p>
              {tr('Follow up after', 'Follow-up setelah')} {s.delay} {tr('days', 'hari')} · {s.attempts}× ·{' '}
              {s.gap} min · {s.timezone}
            </p>
            {s.rules
              .filter((x) => x.enabled)
              .map((x) => (
                <div key={x.label} className="metric">
                  <Pill text={x.label} />
                  {x.mode}
                </div>
              ))}
            <p>
              {tr(
                'Payment, contracts and unclear messages need review. Click the message-plus icon above the reply box to test an incoming message.',
                'Pembayaran, kontrak, dan pesan ambigu wajib diperiksa. Coba pesan masuk lewat ikon tambah pesan.',
              )}
            </p>
            <h3>Shortcuts</h3>
            <p>
              J / K · Next / Previous
              <br />R · Reply T · Template A · Suggest
              <br />/ · Search Esc · Back Ctrl + Enter · Review
            </p>
            <button className="soft" onClick={() => show('Setup')}>
              {tr('Edit settings', 'Ubah pengaturan')}
              <ArrowRight />
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'Replace' && (
        <Modal title={tr('Replace current draft?', 'Ganti draft sekarang?')} close={close}>
          <footer>
            <button onClick={close}>{tr('Keep', 'Pertahankan')}</button>
            <button className="primary" onClick={generate}>
              {tr('Replace', 'Ganti')}
            </button>
          </footer>
        </Modal>
      )}
      {dialog === 'Receive' && (
        <Modal title={tr('Simulate an incoming message', 'Simulasi pesan masuk')} close={close}>
          <div className="form">
            <label>
              {t.name}
              <textarea
                rows={5}
                value={newText}
                onChange={(e) => setText(e.target.value)}
                placeholder="Use fictional examples only"
              />
            </label>
            <button className="primary" disabled={!newText.trim()} onClick={receive}>
              {tr('Add message', 'Tambah pesan')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'Insert' && (
        <Modal title={tr('Choose a template', 'Pilih template')} close={close}>
          <div className="form">
            {Object.entries(s.templates).map(([k, v]) => (
              <button
                key={k}
                className="template"
                onClick={() => {
                  setDraft(draft + (draft ? '\n' : '') + expand(v, t, s))
                  close()
                  input.current?.focus()
                }}
              >
                <b>{k}</b>
                {expand(v, t, s)}
              </button>
            ))}
            <button onClick={() => show('Templates')}>
              <Settings />
              {tr('Manage templates', 'Atur template')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'Bulk' && (
        <Modal title={tr('Bulk reply', 'Balas massal')} close={close}>
          <div className="form">
            <label>
              {tr('Personalize for', 'Sesuaikan untuk')} {selected.length}{' '}
              <select value={template} onChange={(e) => format(e.target.value)}>
                {['smart', ...Object.keys(s.templates), 'custom'].map((k) => (
                  <option key={k} value={k}>
                    {k === 'smart' ? tr('Suggested for each thread', 'Saran per percakapan') : k}
                  </option>
                ))}
              </select>
            </label>
            {template === 'custom' && (
              <textarea placeholder="Hi {{name}}, …" value={custom} onChange={(e) => write(e.target.value)} />
            )}
            <button className="primary" onClick={() => review()}>
              {tr('Preview replies', 'Pratinjau balasan')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'Preview' && (
        <Modal title={tr('Check every reply', 'Periksa setiap balasan')} close={close}>
          <div className="form">
            <p className="tip">
              {valid.length} {tr('ready', 'siap')} · {batch.length - valid.length} {tr('skipped', 'dilewati')}{' '}
              · {tr('Simulation only', 'Hanya simulasi')}
            </p>
            {batch.map((j) => (
              <article key={j.id}>
                <strong>{j.to}</strong>
                <p>
                  {j.subject} · {when(j.time, now)}
                </p>
                {j.reason ? <Pill text={j.reason} /> : <p>{j.body}</p>}
                {j.files?.length ? <small>Filename only · {j.files.join(', ')}</small> : null}
              </article>
            ))}
          </div>
          <footer>
            <button onClick={close}>{tr('Back', 'Kembali')}</button>
            <button className="primary" disabled={!valid.length} onClick={confirm}>
              {tr('Approve simulation', 'Setujui simulasi')}
            </button>
          </footer>
        </Modal>
      )}
      {dialog === 'Classify' && suggestion && (
        <Modal close={close} title={tr('Suggested categories', 'Saran kategori')}>
          <div className="form">
            <p>
              {tr(
                'Select a primary label. Review requirements stay in effect.',
                'Pilih kategori utama. Pemeriksaan tetap berlaku.',
              )}
            </p>
            {!suggestion.labels.length && <p>{tr('No confident match', 'Belum ada kecocokan')}</p>}
            {suggestion.labels.map((l) => (
              <button
                className="soft"
                key={l}
                onClick={() => {
                  update({
                    threads: w.threads.map((x) => (x.id === suggestion.id ? { ...x, primary: l } : x)),
                  })
                  close()
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
