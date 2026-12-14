/**
 * EmailTemplate — composer data (ported from usee-email-composer/app.js).
 * Brand definitions, link pools, subject banks, and body segment builders.
 * Standalone: no database, no Supabase. All copy is produced client-side.
 */

export const OUTLOOK_BLUE = '#0563C1'

/* ---------- Segment builders ---------- */
export type Seg =
  | { t: 'p'; x: string }
  | { t: 'sp' }
  | { t: 'll'; x: LinkItem[] }
  | { t: 'lh'; h: string; x: LinkItem[] }

export interface LinkItem {
  l?: string
  u: string
  c?: string
}

export const P = (s: string): Seg => ({ t: 'p', x: s })
export const SP = (): Seg => ({ t: 'sp' })
export const L = (items: LinkItem[]): Seg => ({ t: 'll', x: items })
export const LH = (h: string, items: LinkItem[]): Seg => ({ t: 'lh', h, x: items })

/* ---------- Master link pool ---------- */
export const LINKPOOL: Record<string, LinkItem | LinkItem[]> = {
  medicube: { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJtdXe4gpyBh' },
  medicubeBonus: { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK2CCROfrC3E' },
  cosrx: { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJoWk2StXIJ3' },
  cosrxBonus: { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK2CCROfrC3E' },
  wonderskin: [
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK4q2vQ4r98p' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK4q2ISDxFOi' },
  ],
  wonderskinBonus: [
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK2CCROfrC3E' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJXXi4YyqLnE' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AK7hCdrfZLbr' },
  ],
}

export const GENERAL_TOP: LinkItem[] = [
  { l: "OFFICIAL d'Alba", u: 'https://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE', c: '24%' },
  { l: 'Dr Melaxin Bundle', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJe3yqLp39Ta', c: '21%' },
  { l: 'COSRX', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJoWk2StXIJ3', c: '29%' },
  { l: 'SKIN1004', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJs3r8v7eUXk', c: '24%' },
  { l: 'Epais', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJuVZyIgDSQo', c: '17%' },
  { l: 'Biodance', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJXR1XTd28IW', c: '16%' },
  { l: 'Phofay', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJSkxJHH6wRt', c: '13%' },
  { l: 'SACHEU', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJr5YDDx1qGl', c: '22%' },
  { l: 'Laura Geller', u: 'https://affiliate-us.tiktok.com/api/v1/share/AJr3tleYxpAy', c: '11%' },
]

export const GENERAL_TRENDING: Seg[] = [
  LH('[TOP Trending Black Friday Flash Sale Supported] Medicube Bundle', [
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE', c: '19%' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJoA9asRznQw', c: '19%' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJoAFjwc2w12', c: '19%' },
  ]),
  LH('[TOP Trending Black Friday Flash Sale Supported] Dr Melaxin Bundle', [
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJxX8hFZppAC', c: '30%' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJgq5E0NKOzE', c: '30%' },
    { u: 'https://affiliate-us.tiktok.com/api/v1/share/AJxXAy1SaI1H', c: '30%' },
  ]),
]

/* ---------- Brand definitions ---------- */
export interface BrandDef {
  key: string
  name: string
  tag: string
  sub: string
  subjects: string[]
  body: () => Seg[]
}

export const BRANDS: Record<string, BrandDef> = {
  general: {
    key: 'general',
    name: 'General',
    tag: 'Multi-brand campaign',
    sub: 'Long-form, product-list campaign template.',
    subjects: [
      'TODAY ONLY - COMMISION 34% higher above standard',
      'Black Friday Exclusive: 10+ Free Bundles + Paid Campaigns for Creators Like You!',
      'Super Brand Day x Black Friday: Exclusive Creator Opportunities',
      'TIktok Official Partner - UPDATE YOUR COMISSION NOW',
      'Super Brand Day & Black Friday: Free Products + Paid Collabs',
      "We'd Love to Support Your Next LIVE - TIktok Official Partner",
      "TIktok Official Partner- We'd Love to Support Your Next Tiktok Videos",
      'Medicube Super Brand Day',
      'Collab with us - Beauty Product + High Commission specially for you💰💕',
      "We're Launching a Paid Campaign for Creators Like You!",
    ],
    body() {
      return [
        P('Hi Dear, greetings from Alex, Creator Partnership at our company.'),
        P("We're currently launching our Black Friday & Cyber Monday campaigns, and I'd love for you to join! with ad-supported up to $200 for your videos/live PLUS opportunities for paid campaigns. No upfront payment is required."),
        P('Here are some of our current top-performing products that generated $100K last week through ads and flash sale promotions, based on TikTok data:'),
        SP(),
        LH('[TOP PRODUCT WITH HIGHEST COMMISION]', GENERAL_TOP),
        SP(),
        P('To get started:'),
        P('Add or update the selected product link in your TikTok Showcase.'),
        P('Reply to this email with \u201cYES UPDATED.\u201d'),
        P('After 24 hours, you can use the product link for your LIVE or video content.'),
        P("You can also request a free sample if you don't already have the product. Please let me know once you've requested a sample so I can help check its approval status."),
        P('Please note that these promotion links will be available for the next 7 days only, so feel free to reply before they expire.'),
        SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  medicube: {
    key: 'medicube',
    name: 'Medicube',
    tag: 'Single-brand · commission update',
    sub: 'Direct link-update template (19% higher commission).',
    subjects: [
      'TikTok Official Partner Medicube Collaboration: Please Update Your Link',
      'TikTok Official Partner - UPDATE YOUR COMISSION NOW',
      'Official Medicube Partner: Please Update Your Link',
      'TODAY ONLY - MEDICUBE COMMISION higher above standard',
    ],
    body() {
      const m = LINKPOOL.medicube as LinkItem
      const b = LINKPOOL.medicubeBonus as LinkItem
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a 19% higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this MEDICUBE product to your TikTok Shop Showcase with:'),
        L([m]),
        P('BONUS: Special Black Friday:'),
        L([b]),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  cosrx: {
    key: 'cosrx',
    name: 'Cosrx',
    tag: 'Single-brand · commission update',
    sub: 'Direct link-update template (26% higher commission).',
    subjects: [
      'TikTok Official Partner COSRX Collaboration: Please Update Your Link',
      'TikTok Official Partner - UPDATE YOUR COMISSION NOW',
      'Official COSRX Partner: Please Update Your Link',
      'TODAY ONLY - COSRX COMMISION higher above standard',
    ],
    body() {
      const c = LINKPOOL.cosrx as LinkItem
      const b = LINKPOOL.cosrxBonus as LinkItem
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a 26% higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this COSRX product to your TikTok Shop Showcase with:'),
        L([c]),
        P('BONUS: PRODUCT Special Black Friday:'),
        L([b]),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  wonderskin: {
    key: 'wonderskin',
    name: 'Wonderskin',
    tag: 'Single-brand · commission update',
    sub: 'Link-update template with multi-link bonus (up to 82% flash).',
    subjects: [
      'Wonderskin Love to Support Your Next LIVE - TIktok Official Partner',
      'TikTok Official Partner Wonderskin Collaboration: Please Update Your Link',
      'TikTok Official Partner - UPDATE YOUR COMISSION NOW',
      'Official Wonderskin Partner: Please Update Your Link',
      'TODAY ONLY - Wonderskin COMMISION higher above standard',
    ],
    body() {
      const w = LINKPOOL.wonderskin as LinkItem[]
      const b = LINKPOOL.wonderskinBonus as LinkItem[]
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a 19% higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this WONDERSKIN product to your TikTok Shop Showcase with:'),
        L(w),
        P('BONUS: PRODUCT Special Black Friday (up to 82% flash sale, high commission, ad supported):'),
        L(b),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  drmelaxin: {
    key: 'drmelaxin',
    name: 'Dr Melaxin',
    tag: 'No template yet (kosong)',
    sub: 'Dedicated template not provided — composes from the General campaign.',
    subjects: [
      'Dr Melaxin Partnership: Please Update Your Link',
      'Dr Melaxin x Black Friday: Exclusive Creator Opportunities',
      'TikTok Official Partner - UPDATE YOUR COMISSION NOW',
    ],
    body() {
      return []
    },
  },

  skin1004: {
    key: 'skin1004',
    name: 'Skin1004',
    tag: 'Single-brand · commission update',
    sub: 'Link-update template.',
    subjects: [
      'TikTok Official Partner Skin1004 Collaboration: Please Update Your Link',
      'Official Skin1004 Partner: Please Update Your Link',
      'TODAY ONLY - Skin1004 COMMISION higher above standard',
    ],
    body() {
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this SKIN1004 product to your TikTok Shop Showcase with:'),
        L([{ u: 'https://affiliate-us.tiktok.com/api/v1/share/AJs3r8v7eUXk' }]),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  dalba: {
    key: 'dalba',
    name: "D'Alba",
    tag: 'Single-brand · commission update',
    sub: 'Link-update template.',
    subjects: [
      'TikTok Official Partner dAlba Collaboration: Please Update Your Link',
      'Official dAlba Partner: Please Update Your Link',
      'TODAY ONLY - dAlba COMMISION higher above standard',
    ],
    body() {
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this dAlba product to your TikTok Shop Showcase with:'),
        L([{ u: 'https://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE' }]),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },

  biodance: {
    key: 'biodance',
    name: 'Biodance',
    tag: 'Single-brand · commission update',
    sub: 'Link-update template.',
    subjects: [
      'TikTok Official Partner Biodance Collaboration: Please Update Your Link',
      'Official Biodance Partner: Please Update Your Link',
      'TODAY ONLY - Biodance COMMISION higher above standard',
    ],
    body() {
      return [
        P('Hi there,'), SP(),
        P("I'm reaching out to help update your affiliate link to a higher commission than your current standard rates (plus Ads + Flash Sale Supported)"), SP(),
        P('1. Please add this BIODANCE product to your TikTok Shop Showcase with:'),
        L([{ u: 'https://affiliate-us.tiktok.com/api/v1/share/AJXR1XTd28IW' }]),
        P('2. Reply "Yes, Updated." + Your TikTok Username'),
        P("You can request a FREE product package, and we'll ship it out today."),
        P('Also, could you share your WhatsApp? We have monthly extra cash up to $1,200 exclusive for our creators.'),
        P('Note: This link expires 1 week after you receive this email, so secure your spots now.'), SP(),
        P('Best,\nAlex'),
      ]
    },
  },
}

export const GENERAL_VERSIONS: Record<string, () => Seg[]> = {
  campaign: () => BRANDS.general.body(),
  gifted: () => [
    P('Hi Dear,'),
    P('Greetings from Alex, Creator Partnership at our company.'),
    P('I recently came across your profile and really loved your content and overall vibe!'),
    P("I'd love to invite you to join a gifted product / barter partnership with our partner brands. Under this collaboration model, we'll provide free products in exchange for content, with no upfront payment required. You're welcome to create content in your own style, and I believe these products could be a great fit for your content and audience."),
    P('Some of the brands currently available include:'),
    P('Medicube\nBiodance\nDr. Melaxin\nSKIN1004\nCOSRX\nCentellian24\nBask and Lather Co\nNeuro Gum'),
    P('We also work with other beauty & personal care brands, so there are many products available depending on your content and audience.'),
    P("There's no minimum follower requirement, and you'll have full creative freedom to create content in your own style."),
    P("We'd be happy to support you with:"),
    P("• FREE sample products from global top-selling items (you can request more than one!)\n• No draft approval required — plus the flexibility to post as many videos as you'd like to maximize your commission\n• Commission rates between 10–35% (1 product sales average is $15)\n• FREE ad-boosting support for strong-performing content\n• Opportunities for future paid collaborations with multiple brands\n• A chance to earn additional cash rewards of up to $1,200 USD through our Creator Reward"),
    P("If you're interested, simply reply ‘YES’ with your TikTok username and message me on WhatsApp. I'll review your profile and share the products I think would be the best fit for you 😊"),
    SP(), P('Best,\nAlex'),
  ],
  paid: () => [
    P("We're Launching a Paid Campaign for Creators Like You!"),
    P('Hi dear,'),
    P('Greetings from Alex, Creator Partnership at our company, an Official Partner TikTok Agency.'),
    P('I recently came across your TikTok profile and really loved your content and overall vibe!'),
    P("I'd love to invite you to join our paid campaign this November, with total rewards of up to $1,200 based on your GMV, plus additional rewards for posting videos featuring selected products."),
    P("Whether you're focused on growing your GMV or creating more content, there's an opportunity for you to earn extra rewards this month!"),
    P('Please message me on WhatsApp here to get the campaign details and join our November Creator Rewards Campaign:'),
    L([{ u: '' }]),
    SP(), P('Best,\nAlex'),
  ],
}

/* ---------- Mix-ins ---------- */
export interface MixDef {
  id: string
  label: string
  desc: string
  build: () => Seg[]
}

export const MIX: MixDef[] = [
  {
    id: 'generalTop',
    label: 'Mix in · General TOP-products list',
    desc: '[TOP PRODUCT WITH HIGHEST COMMISION] + 9 brands',
    build: () => [LH('[TOP PRODUCT WITH HIGHEST COMMISION]', GENERAL_TOP)],
  },
  {
    id: 'generalTrending',
    label: 'Mix in · General Trending bundles',
    desc: 'Medicube + Dr Melaxin flash-sale bundles',
    build: () => GENERAL_TRENDING,
  },
]

/* ---------- Rendering helpers (HTML + plain) ---------- */
const esc = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function itemToHtml(it: LinkItem): string {
  if (!it.u) return ''
  const prefix = it.l && it.l !== it.u ? `<span>${esc(it.l)}: </span>` : ''
  const com = it.c ? ` <span style="color:#1a1a1a;">(${esc(it.c)})</span>` : ''
  return `<div style="margin:2px 0;">${prefix}<a href="${esc(it.u)}" target="_blank" rel="noopener" style="color:${OUTLOOK_BLUE};text-decoration:underline;">${esc(it.u)}</a>${com}</div>`
}

export function segToHtml(seg: Seg): string {
  switch (seg.t) {
    case 'sp':
      return '<div style="height:12px;"></div>'
    case 'p':
      return `<p style="margin:0 0 10px;">${esc(seg.x).replace(/\n/g, '<br>')}</p>`
    case 'll':
      return `<div>${seg.x.map(itemToHtml).join('')}</div>`
    case 'lh':
      return `<div><div style="font-weight:700;margin:6px 0 6px;font-size:13.5px;">${esc(seg.h)}</div><div>${seg.x.map(itemToHtml).join('')}</div></div>`
    default:
      return ''
  }
}

export function segToText(seg: Seg): string {
  switch (seg.t) {
    case 'sp':
      return '\n'
    case 'p':
      return seg.x + '\n\n'
    case 'll':
      return seg.x.map(itemToText).join('\n') + '\n\n'
    case 'lh':
      return seg.h + '\n' + seg.x.map(itemToText).join('\n') + '\n\n'
    default:
      return ''
  }
}

function itemToText(it: LinkItem): string {
  if (!it.u) return ''
  const prefix = it.l && it.l !== it.u ? `${it.l}: ` : ''
  const com = it.c ? ` (${it.c})` : ''
  return `  ${prefix}${it.u}${com}`
}

export function buildFullHtml(segments: Seg[]): string {
  return wrapBodyHtml(segments.map(segToHtml).join(''))
}

/** Wrap a body HTML fragment in the Outlook-friendly chrome (Segoe UI, blue links). */
export function wrapBodyHtml(bodyHtml: string): string {
  return (
    '<!DOCTYPE html><html><body style="font-family:\'Segoe UI\',Arial,sans-serif;font-size:14px;line-height:1.55;color:#1a1a1a;">' +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:14px 4px;">${bodyHtml}</td></tr></table>` +
    '</body></html>'
  )
}

export function buildPlainText(segments: Seg[]): string {
  return segments.map(segToText).join('').trim()
}

export function htmlToPlain(html: string): string {
  const el = document.createElement('div')
  el.innerHTML = html
  return el.textContent ?? ''
}
