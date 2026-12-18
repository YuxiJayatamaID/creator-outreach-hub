import { useState } from 'react'
import { ArrowUpRight, Check, Mail, X, History, StickyNote, UserRound, PencilLine } from 'lucide-react'
import { Avatar, Pill, translator, when } from './parts'
import { latest, triage, type Thread } from './queue'
import { setup, type Workspace } from './model'
export function Details({
  w,
  t,
  change,
  setWork,
  open,
  close,
  pilot,
}: {
  w: Workspace
  t: Thread
  change: (v: Partial<Thread>) => void
  setWork: (w: Workspace) => void
  open: (id: string) => void
  close: () => void
  pilot: boolean
}) {
  const [tab, setTab] = useState(0),
    [note, edit] = useState(''),
    [shared, share] = useState(false)
  const s = setup(w.config),
    tr = translator(s.language),
    info = triage(t, s),
    c = w.campaigns.find((c) => c.name === t.campaign)
  const contact = w.threads.filter((x) => x.email === t.email)
  const notes = w.notes.filter((x) => x.email === t.email)
  return (
    <>
      <header>
        <h3>{tr('Creator details', 'Detail creator')}</h3>
        <button aria-label="Close details" onClick={close}>
          <X />
        </button>
      </header>
      <div className="profile">
        <Avatar name={t.name} big />
        <h2>{t.name}</h2>
        {t.handle && <span>{t.handle}</span>}
        <div className="email">
          <Mail />
          {t.email}
        </div>
      </div>
      <div className="tabs profileTabs">
        {[UserRound, History, StickyNote].map((Icon, i) => (
          <button onClick={() => setTab(i)} className={i === tab ? 'selected' : ''} key={i}>
            <Icon />
            {[tr('Details', 'Profil'), tr('History', 'Riwayat'), tr('Notes', 'Catatan')][i]}
          </button>
        ))}
      </div>
      <div className="scroll sidebody">
        {tab === 0 && (
          <>
            <section>
              <h4>{tr('Collaboration', 'Kolaborasi')}</h4>
              <label>
                Campaign
                <select
                  value={t.campaign}
                  onChange={(e) => change({ campaign: e.target.value, reviewed: undefined })}
                >
                  <option value="">{tr('Choose campaign', 'Pilih campaign')}</option>
                  {w.campaigns.map((x) => (
                    <option key={x.name}>{x.name}</option>
                  ))}
                </select>
              </label>
              {c && (
                <div className="knowledge">
                  <strong>{c.product}</strong>
                  <p>{c.terms}</p>
                  {c.showcase && (
                    <small>{tr('Showcase verification required', 'Wajib verifikasi Showcase')}</small>
                  )}
                  <details>
                    <summary>{tr('Campaign guide', 'Panduan campaign')}</summary>
                    <p>{c.faq}</p>
                    <p>{c.forbidden}</p>
                  </details>
                </div>
              )}
            </section>
            <section>
              <h4>{tr('Progress', 'Progres')}</h4>
              {['Showcase', 'Sample', 'Paid', 'LIVE'].map((label, i) => (
                <div key={label} className="metric">
                  <span>{label}</span>
                  <Pill
                    text={
                      [info.progress.showcase, info.progress.sample, info.progress.paid, info.progress.live][
                        i
                      ]
                    }
                  />
                </div>
              ))}
              {info.contextual && (
                <p>
                  {tr(
                    'Short reply after Showcase instructions. Confirm what changed.',
                    'Jawaban singkat setelah instruksi Showcase. Cek apa yang berubah.',
                  )}
                </p>
              )}
              {!pilot && (t.verified || info.progress.showcase === 'Claimed') && (
                <button className="soft" onClick={() => change({ verified: !t.verified })}>
                  <Check />
                  {t.verified
                    ? tr('Undo test verification', 'Batalkan simulasi')
                    : tr('Simulate verification', 'Simulasi verifikasi')}
                </button>
              )}
            </section>
            <section>
              <h4>{tr('Classification', 'Klasifikasi')}</h4>
              <div className="line wrap">
                {info.labels.map((x) => (
                  <Pill key={x} text={x} />
                ))}
              </div>
              <label>
                {tr('Primary category', 'Kategori utama')}
                <select value={t.primary || ''} onChange={(e) => change({ primary: e.target.value })}>
                  <option value="">Auto · {info.labels[0]}</option>
                  {s.rules.map((x) => (
                    <option key={x.label}>{x.label}</option>
                  ))}
                </select>
              </label>
              <small>
                {tr('Reply mode', 'Mode balas')} · {info.mode}
              </small>
              {info.review && t.campaign && !info.stop && !info.declined && (
                <button className="soft" onClick={() => change({ reviewed: latest(t).at })}>
                  <Check />
                  {tr('Mark reviewed', 'Sudah ditinjau')}
                </button>
              )}
            </section>
          </>
        )}
        {tab === 1 && (
          <>
            {contact.map((x) => (
              <button className="historyRow" onClick={() => open(x.id)} key={x.id}>
                <ArrowUpRight />
                {x.subject}
              </button>
            ))}
            <h4>{tr('Activity', 'Aktivitas')}</h4>
            {contact
              .flatMap((x) => x.messages)
              .sort((a, b) => b.at - a.at)
              .map((m, i) => (
                <section key={i}>
                  <small>
                    {when(m.at)} · {m.inbound ? t.name : s.name}
                  </small>
                  <p>{m.text}</p>
                </section>
              ))}
          </>
        )}
        {tab === 2 && (
          <>
            <label>
              {tr('Internal note', 'Catatan internal')}
              <textarea rows={5} maxLength={1500} value={note} onChange={(e) => edit(e.target.value)} />
            </label>
            {!pilot && (
              <label className="line">
                <input type="checkbox" checked={shared} onChange={(e) => share(e.target.checked)} />
                {tr('Team · demo only', 'Tim · simulasi')}
              </label>
            )}
            <button
              className="primary"
              disabled={!note.trim()}
              onClick={() => {
                setWork({
                  ...w,
                  notes: [
                    {
                      text: note,
                      at: Date.now(),
                      email: t.email,
                      scope: shared ? 'Team' : 'Personal',
                      author: s.name,
                    },
                    ...w.notes,
                  ],
                })
                edit('')
              }}
            >
              <PencilLine />
              {tr('Add note', 'Simpan')}
            </button>
            {notes.map((n, i) => (
              <section key={i}>
                <small>
                  {n.scope} · {n.author} · {when(n.at)}
                </small>
                <p>{n.text}</p>
              </section>
            ))}
          </>
        )}
      </div>
    </>
  )
}
