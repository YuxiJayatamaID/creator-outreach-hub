import { useState } from 'react'
import { ArrowRight, Plus, RotateCcw, Check, Trash2 } from 'lucide-react'
import { type Workspace, personal, setup, compose, type Campaign } from './model'
import { defaults, modes, classify, type Settings, type Mode } from './workflow'
import { Modal, translator, Pill } from './parts'
import { type Thread } from './queue'

export function SettingsPanel({
  w,
  save,
  close,
  initial,
  providers,
}: {
  w: Workspace
  save: (next: Workspace) => void
  close: () => void
  initial: string
  providers: Record<string, string[]>
}) {
  const [s, set] = useState(() => setup(w.config)),
    [page, go] = useState(initial === 'Setup' ? 'Profile' : initial)
  const [campaigns, change] = useState(w.campaigns),
    [ci, choose] = useState(0)
  const [sample, tryText] = useState('I added the kit to my Showcase. Can I get a sample?')
  const tr = translator(s.language)
  const pages = [
    'Profile',
    'Writing',
    'Campaigns',
    'Rules',
    'Automation',
    'Test',
    'Templates',
    'Filters',
    'History',
  ]
  const titles = [
    'Profil',
    'Gaya tulis',
    'Campaign',
    'Klasifikasi',
    'Otomatisasi',
    'Simulasi',
    'Template',
    'Filter',
    'Riwayat',
  ]
  const timezones = ['Asia/Jakarta', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'UTC']
  const templateTitles = { reply: 'General reply', sample: 'Sample request', follow: 'Follow-up' }
  const c = campaigns[ci]
  const tweak = (fields: Partial<Settings>) => set({ ...s, ...fields })
  const field = (key: keyof Settings, label: string, values?: string[]) => (
    <label>
      {label}
      {values ? (
        <select value={String(s[key])} onChange={(e) => tweak({ [key]: e.target.value })}>
          {values.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      ) : (
        <input maxLength={100} value={String(s[key])} onChange={(e) => tweak({ [key]: e.target.value })} />
      )}
    </label>
  )
  const toggle = (key: keyof Settings, label: string) => (
    <label className="line">
      <input type="checkbox" checked={!!s[key]} onChange={(e) => tweak({ [key]: e.target.checked })} />
      {label}
    </label>
  )
  const number = (key: 'gap' | 'delay' | 'attempts' | 'history', label: string, min: number, max: number) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={s[key]}
        onChange={(e) => tweak({ [key]: Math.max(min, Math.min(max, Math.floor(+e.target.value))) })}
      />
    </label>
  )
  const updateCampaign = (v: Partial<Campaign>) =>
    change(campaigns.map((x, i) => (ci === i ? { ...x, ...v } : x)))
  const example: Thread = {
    name: 'Sky',
    email: 'sky@example.invalid',
    id: 'preview',
    campaign: c?.name || '',
    subject: 'Test',
    unread: true,
    messages: [{ text: sample, at: 1, inbound: true }],
  }
  const result = classify(sample, s)
  const idx = pages.indexOf(page)
  const wizard = initial === 'Setup'
  const error = !s.name.trim()
    ? tr('Add your name', 'Isi nama')
    : s.hours[0] >= s.hours[1]
      ? tr('End must follow start', 'Jam selesai harus setelah mulai')
      : s.rules.some((x) => !x.label.trim() || !x.words.trim()) ||
          new Set(s.rules.map((x) => x.label.toLowerCase().trim())).size !== s.rules.length
        ? tr('Use unique categories with keywords', 'Nama kategori harus unik dan memiliki kata kunci')
        : campaigns.some((x) => !x.name.trim()) ||
            new Set(campaigns.map((x) => x.name.trim().toLowerCase())).size !== campaigns.length
          ? tr('Campaigns need unique names', 'Nama campaign harus unik')
          : ''
  function commit() {
    if (error) return
    const config = personal(s)
    const versions = [{ at: Date.now(), config: w.config, campaigns: w.campaigns }, ...w.versions].slice(
      0,
      25,
    )
    save({ ...w, config, versions, campaigns, onboarded: true })
  }
  return (
    <Modal
      title={
        wizard ? tr('Make this inbox yours', 'Sesuaikan inbox') : tr('Settings center', 'Pusat pengaturan')
      }
      close={close}
    >
      <div className="tabs">
        {pages.map((x, i) => (
          <button key={x} className={x === page ? 'selected' : ''} onClick={() => go(x)}>
            {tr(x, titles[i])}
          </button>
        ))}
      </div>
      <div className="form" key={page}>
        {page === 'Profile' && (
          <>
            <p className="tip">
              {tr(
                'Start with the recommended defaults. You can change these at any time.',
                'Mulai dengan rekomendasi kami. Semua bisa diubah kapan saja.',
              )}
            </p>
            <div className="pair">
              {field('name', tr('Name', 'Nama'))}
              {field('role', tr('Position', 'Posisi'), ['ES Data', 'BD Data'])}
            </div>
            {field('language', tr('Interface language', 'Bahasa aplikasi'), ['EN', 'ID'])}
            {number(
              'history',
              tr('History in days · 30 recommended', 'Histori dalam hari · saran 30'),
              1,
              365,
            )}
            {toggle(
              'autoNext',
              tr('Open the next thread after replying', 'Buka percakapan berikutnya setelah membalas'),
            )}
          </>
        )}
        {page === 'Writing' && (
          <>
            <div className="pair">
              {field('tone', tr('Tone', 'Nada'), ['Friendly', 'Formal', 'Casual'])}
              {field('length', tr('Length', 'Panjang'), ['Short', 'Detailed'])}
            </div>
            <label>
              {tr('Signature', 'Tanda tangan')}
              <textarea
                placeholder={s.name}
                value={s.signature}
                onChange={(e) => tweak({ signature: e.target.value })}
              />
            </label>
            <label>
              {tr('Draft provider', 'Penyedia draft')}
              <select
                value={s.provider}
                onChange={(e) =>
                  tweak({ provider: e.target.value, model: providers[e.target.value]?.[0] || '' })
                }
              >
                <option value="Local">Local · {tr('rules', 'aturan')}</option>
                {['Groq', 'OpenAI'].map((k) => (
                  <option value={k} key={k} disabled={!providers[k]?.length}>
                    {k}
                    {!providers[k]?.length ? ' · IT' : ''}
                  </option>
                ))}
              </select>
            </label>
            {providers[s.provider]?.length ? field('model', 'Model', providers[s.provider]) : null}
            <label>
              {tr('AI instructions', 'Arahan AI')}
              <textarea
                maxLength={1000}
                value={s.instructions}
                onChange={(e) => tweak({ instructions: e.target.value })}
                placeholder="Use casual US English. No emojis."
              />
            </label>
            <p className="tip">
              {tr(
                'Local drafts use rules. Free-form instructions apply only to an IT-enabled AI provider.',
                'Draft lokal memakai aturan. Arahan bebas hanya berlaku jika AI diaktifkan IT.',
              )}
            </p>
          </>
        )}
        {page === 'Campaigns' && (
          <>
            <div className="line">
              <select aria-label="Campaign" value={ci} onChange={(e) => choose(+e.target.value)}>
                {campaigns.map((a, i) => (
                  <option key={i} value={i}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  change([
                    ...campaigns,
                    {
                      name: 'New campaign ' + (campaigns.length + 1),
                      product: '',
                      terms: '',
                      showcase: true,
                      faq: '',
                      forbidden: '',
                    },
                  ])
                  choose(campaigns.length)
                }}
              >
                <Plus /> {tr('Add', 'Tambah')}
              </button>
            </div>
            {c && (
              <>
                {(['name', 'product', 'terms', 'faq', 'forbidden'] as const).map((key, i) => (
                  <label key={key}>
                    {
                      [
                        tr('Name', 'Nama'),
                        tr('Product', 'Produk'),
                        tr('Approved terms & eligibility', 'Syarat & ketentuan'),
                        'FAQ',
                        tr('Never promise', 'Hindari janji'),
                      ][i]
                    }
                    <input
                      disabled={key === 'name' && w.threads.some((t) => t.campaign === c.name)}
                      value={c[key]}
                      onChange={(e) => updateCampaign({ [key]: e.target.value })}
                    />
                  </label>
                ))}
                <label className="line">
                  <input
                    type="checkbox"
                    checked={c.showcase}
                    onChange={(e) => updateCampaign({ showcase: e.target.checked })}
                  />
                  {tr('Campaign requires verified Showcase', 'Campaign wajib verifikasi Showcase')}
                </label>
              </>
            )}
            {toggle(
              'requireShowcase',
              tr('Ask about Showcase for paid inquiries', 'Tanya Showcase untuk tawaran berbayar'),
            )}
            {toggle(
              'requireHandle',
              tr('Ask for TikTok handle for samples', 'Minta akun TikTok untuk sampel'),
            )}
          </>
        )}
        {page === 'Rules' && (
          <>
            <p className="tip">
              {tr(
                'Use commas between phrases. The strictest review wins. Payment and contract commitments always require review.',
                'Pisahkan frasa dengan koma. Aturan paling ketat berlaku. Pembayaran dan kontrak selalu perlu pemeriksaan.',
              )}
            </p>
            {s.rules.map((r, i) => {
              const update = (v: Partial<typeof r>) =>
                tweak({ rules: s.rules.map((x, k) => (k === i ? { ...x, ...v } : x)) })
              return (
                <div className="rule" key={i}>
                  <div className="line">
                    <input
                      type="checkbox"
                      aria-label={'Enable ' + r.label}
                      checked={r.enabled}
                      onChange={(e) => update({ enabled: e.target.checked })}
                    />
                    <input
                      aria-label="Category"
                      value={r.label}
                      disabled={i < defaults.rules.length}
                      onChange={(e) => update({ label: e.target.value })}
                    />
                    <select
                      value={r.mode}
                      aria-label={r.label + ' mode'}
                      onChange={(e) => update({ mode: e.target.value as Mode })}
                    >
                      {modes.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    {i >= defaults.rules.length && (
                      <button
                        aria-label="Delete"
                        onClick={() => tweak({ rules: s.rules.filter((_, k) => k !== i) })}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                  <input
                    aria-label={r.label + ' keywords'}
                    value={r.words}
                    onChange={(e) => update({ words: e.target.value })}
                  />
                </div>
              )
            })}
            <button
              onClick={() =>
                tweak({
                  rules: [
                    ...s.rules,
                    { label: 'New category', words: 'your phrase', enabled: true, mode: 'Draft' },
                  ],
                })
              }
            >
              <Plus />
              {tr('Add category', 'Tambah kategori')}
            </button>
          </>
        )}
        {page === 'Automation' && (
          <>
            {toggle('paused', tr('Pause scheduled replies', 'Jeda balasan terjadwal'))}
            <div className="pair">
              {number('delay', tr('Days before follow-up', 'Hari sebelum follow-up'), 1, 90)}
              {number('attempts', tr('Maximum follow-ups', 'Batas follow-up'), 0, 10)}
            </div>
            {number('gap', tr('Batch interval in minutes', 'Jeda kirim dalam menit'), 2, 120)}
            {field('timezone', tr('Time zone', 'Zona waktu'), timezones)}
            <div className="pair">
              {s.hours.map((h, i) => (
                <label key={i}>
                  {i ? tr('Until', 'Sampai') : tr('From', 'Mulai')}
                  <select
                    value={h}
                    onChange={(e) => tweak({ hours: s.hours.map((a, j) => (j === i ? +e.target.value : a)) })}
                  >
                    {Array.from({ length: 25 }, (_, k) => (
                      <option key={k} value={k}>
                        {k}:00
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="tip">
              {tr(
                'Only simulated messages run in this preview. Close the tab to suspend its clock.',
                'Preview hanya memproses pesan simulasi. Jam berhenti saat tab ditutup.',
              )}
            </p>
          </>
        )}
        {page === 'Templates' && (
          <>
            <p className="tip">
              {tr(
                'Use {{name}} and {{campaign}}. Your signature is added automatically.',
                'Gunakan {{name}} dan {{campaign}}. Tanda tangan otomatis ditambahkan.',
              )}
            </p>
            {(Object.keys(templateTitles) as (keyof typeof templateTitles)[]).map((k) => (
              <label key={k}>
                {templateTitles[k]}
                <textarea
                  rows={4}
                  value={s.templates[k]}
                  onChange={(e) => tweak({ templates: { ...s.templates, [k]: e.target.value } })}
                />
              </label>
            ))}
          </>
        )}
        {page === 'Filters' &&
          s.rules.map((r) => (
            <div key={r.label} className="line">
              <strong>{r.label}</strong>
              {(['hidden', 'favorite'] as const).map((key) => (
                <label className="line" key={key}>
                  <input
                    type="checkbox"
                    checked={s[key].includes(r.label)}
                    onChange={(e) =>
                      tweak({
                        [key]: e.target.checked ? [...s[key], r.label] : s[key].filter((x) => x !== r.label),
                      })
                    }
                  />
                  {key === 'hidden' ? tr('Hide', 'Sembunyikan') : tr('Favorite', 'Favorit')}
                </label>
              ))}
            </div>
          ))}
        {page === 'History' && (
          <>
            <button
              onClick={() => {
                set({ ...defaults, name: s.name, role: s.role })
                go('Test')
              }}
            >
              <RotateCcw />
              {tr('Preview default settings', 'Coba pengaturan awal')}
            </button>
            {!w.versions.length && (
              <p>
                {tr(
                  'Previous versions appear here after saving.',
                  'Versi sebelumnya muncul setelah disimpan.',
                )}
              </p>
            )}
            {w.versions.map((v, i) => (
              <div className="rule" key={i}>
                <strong>{new Date(v.at).toLocaleString()}</strong>
                <p>
                  {Object.keys(defaults)
                    .filter(
                      (k) =>
                        JSON.stringify(s[k as keyof Settings]) !==
                        JSON.stringify(setup(v.config)[k as keyof Settings]),
                    )
                    .join(', ') || tr('No settings changes', 'Tidak ada perubahan')}
                </p>
                <button
                  onClick={() => {
                    set(setup(v.config))
                    if (v.campaigns) {
                      change(v.campaigns)
                      choose(0)
                    }
                    go('Test')
                  }}
                >
                  {tr('Preview restore', 'Pratinjau pemulihan')}
                </button>
              </div>
            ))}
          </>
        )}
        {page === 'Test' && (
          <label>
            {tr('Try a synthetic reply', 'Coba pesan contoh')}
            <textarea rows={3} value={sample} onChange={(e) => tryText(e.target.value)} />
          </label>
        )}
        {['Test', 'Writing', 'Rules'].includes(page) && (
          <section className="example">
            <div className="line wrap">
              {result.labels.map((l) => (
                <Pill key={l} text={l} />
              ))}
              <strong>{result.mode}</strong>
            </div>
            <p>{compose(example, s, c) || tr('No draft for this message', 'Tanpa draft untuk pesan ini')}</p>
          </section>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        {wizard && idx < 5 ? (
          <button onClick={() => go(pages[idx + 1])}>
            {tr('Next', 'Lanjut')}
            <ArrowRight />
          </button>
        ) : (
          <button onClick={close}>{tr('Cancel', 'Batal')}</button>
        )}
        <button className="primary" disabled={!!error} onClick={commit}>
          <Check />
          {wizard && idx === 0 ? tr('Quick setup', 'Atur cepat') : tr('Save settings', 'Simpan pengaturan')}
        </button>
      </footer>
    </Modal>
  )
}
