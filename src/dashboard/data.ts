// Shared types, templates and static display constants for the dashboard.
//
// Live rows come from `useOverviewData` (Supabase or Mock repository). Nothing
// in this file is fake data anymore — only copy that never changes.

import type { ReplyTemplate } from '../types/outreach'

export type InboxCategory = 'needs_reply' | 'follow_up' | 'showcase' | 'samples' | 'deal' | 'paid'

/** Reply-template categories — the inbox filter categories plus the two paid bot templates. */
export type ReplyTemplateCategory = InboxCategory | 'paid_offer' | 'paid_showcase' | 'follow_up_day3' | 'follow_up_day7' | 'follow_up_day10' | 'posting' | 'gmv'

export type EmailTemplate = { subject: string; body: string }

// Ready-to-use reply templates, one per category. `{name}` and `{campaign}`
// are filled in from the row when copied. Designed to be copied and pasted
// straight into Outlook.
export const EMAIL_TEMPLATES: Record<ReplyTemplateCategory, EmailTemplate> = {
  needs_reply: {
    subject: 'Re: Your interest in {campaign}',
    body: 'Hi {name},\n\nThanks for your interest in {campaign}! I\'d love to get you set up. Could you confirm the best email to reach you and your current audience size? We\'ll send the product list and next steps right after.\n\nBest,\nAlex',
  },
  follow_up: {
    subject: 'Following up on {campaign}',
    body: 'Hi {name},\n\nJust checking in on my last message about {campaign} — still keen? Happy to send over details whenever you\'re ready.\n\nBest,\nAlex',
  },
  follow_up_day3: {
    subject: 'Following up on {campaign}',
    body: 'Hey {name}, it\'s been {days_phrase} since we last spoke. Just wanted to make sure everything\'s okay on your end.\n\nbtw {name}, I have had several creators hit $15K/week working with me on {campaign}, and I would love to help you do the same, to grow your content, increase your GMV, and build a personalized TikTok strategy.\n\nHere\'s what I offer if you\'re interested in joining our campaign (live/videos too):\n- Higher commission up to 34%\n- Free PR packages from top brands\n- Flash sale vouchers\n- Ad boosts\n- Paid collabs for top performers\n\nJust let me know when you are interested!\n\nBest,\nAlex',
  },
  follow_up_day7: {
    subject: 'Still thinking about {campaign}?',
    body: 'Hey {name}, following up — it\'s been {days_phrase} since we last spoke. I want to make sure you got my last message about {campaign}.\n\nI have had several creators hit $15K/week working with me, and I\'d love to help you do the same — grow your content, increase your GMV, and build a personalized TikTok strategy.\n\nHere\'s what I offer if you\'re interested in joining our campaign (live/videos too):\n- Higher commission up to 34%\n- Free PR packages from top brands\n- Flash sale vouchers\n- Ad boosts\n- Paid collabs for top performers\n\nJust let me know when you are interested!\n\nBest,\nAlex',
  },
  follow_up_day10: {
    subject: 'Re: {campaign} — don\'t miss out',
    body: 'Hey {name}, it\'s been {days_phrase} since we last spoke — I don\'t want you to miss out on {campaign}.\n\nI have had several creators hit $15K/week working with me, and I\'d love to help you do the same — grow your content, increase your GMV, and build a personalized TikTok strategy.\n\nHere\'s what I offer if you\'re interested in joining our campaign (live/videos too):\n- Higher commission up to 34%\n- Free PR packages from top brands\n- Flash sale vouchers\n- Ad boosts\n- Paid collabs for top performers\n\nJust let me know when you are interested!\n\nBest,\nAlex',
  },
  showcase: {
    subject: 'Hi {name}, opportunity to get $15K GMV/week + 34% high commission',
    body:
      'Hi {name}, it\'s Alex from our company — together we\'ve generated over $15K average per creator per week.\n\n' +
      'Thank you so much for updating your showcase. I wanted to let you know our link is different from anywhere else: we spend $100–200 per video/live, plus you can get high commission, flash sale access, and special pricing for your next videos/lives.\n\n' +
      'To unlock your high commission, flash sale, and ad support, you can start creating content using our product links (if you already have the product). This helps you unlock higher commissions, flash sale opportunities, ad support, and exclusive pricing for your videos.\n\n' +
      'In case you need the links again, here they are:\n\n' +
      'Medicube: https://affiliate-us.tiktok.com/api/v1/share/AJtdXe4gpyBh\n\n' +
      'Dr Melaxin Bundle (21%): https://affiliate-us.tiktok.com/api/v1/share/AJe3yqLp39Ta\n\n' +
      'COSRX (29%): https://affiliate-us.tiktok.com/api/v1/share/AJoWk2StXIJ3\n\n' +
      'SKIN1004 (24%): https://affiliate-us.tiktok.com/api/v1/share/AJs3r8v7eUXk\n\n' +
      'Epais (21%): https://affiliate-us.tiktok.com/api/v1/share/AK7hCdrfZLbr\n\n' +
      'Biodance (16%): https://affiliate-us.tiktok.com/api/v1/share/AJXR1XTd28IW\n\n' +
      'Phofay (13%): https://affiliate-us.tiktok.com/api/v1/share/AJSkxJHH6wRt\n\n' +
      'Laura Geller (11%): https://affiliate-us.tiktok.com/api/v1/share/AJr3tleYxpAy\n\n' +
      'Once your video is live, please share your Ad Code with me so I can help boost your content.\n\n' +
      'Best,\nAlex',
  },
  posting: {
    subject: 'Hi {name}, interested in $15K GMV/week with your TikTok content?',
    body: 'Hi {name}, it\'s Alex from our company — thank you so much for posting your video.\n\nI wanted to let you know our link is different from anywhere else: we spend $100–200 per video/live, plus you can get high commission, flash sale access, and special pricing for your next videos/lives.\n\nAnd since you\'re posting, why not share your Ad Code? Our team will help boost your video to grow your views and generate more GMV.\n\nWe\'re also launching several campaigns right now (Christmas Haul, Holiday Haul, and more), with $100–200 per video/live plus high commission and flash sale support.\n\nTo unlock these, please create your videos/lives using our product links — otherwise the $100–200, high commission, and other perks won\'t be usable.\n\nBest,\nAlex',
  },
  gmv: {
    subject: 'Hi {name}, let\'s keep your momentum going',
    body: 'Hi {name}, it\'s Alex from our company — you\'ve been killing it, and I wanted to make sure you\'re getting the most out of it.\n\nOur links are different from anywhere else: we spend $100–200 per video/live, plus you get high commission, flash sale access, and special pricing for your next videos/lives.\n\nTo keep unlocking higher commissions, flash sales, ad support, and exclusive pricing, just keep using our product links in your content.\n\nOnce your video is live, share your Ad Code with me so I can help boost it.\n\nBest,\nAlex',
  },
  samples: {
    subject: 'Sample confirmation — {campaign}',
    body: 'Hi {name},\n\nGreat — samples approved for {campaign}. Confirming shipping details now, will send tracking once out.\n\nBest,\nAlex',
  },
  deal: {
    subject: 'Terms confirmed — {campaign}',
    body: 'Hi {name},\n\nLove it — let\'s lock it in. Terms as discussed: {terms}. Sending over the contract and deliverables now.\n\nBest,\nAlex',
  },
  paid: {
    subject: 'Re: Paid Collaboration Opportunity',
    body: 'Hi dear,\n\nThanks for sharing your rates! Yes, we do have paid opportunities available.\n\nAfter reviewing your TikTok account, I discussed your profile with my manager and the brand team, and we\'d love to move forward with you. As the initial step toward our paid collaboration, please add the products below to your TikTok Showcase (these products offer the highest commission rates):\n\n1. Add to your TikTok Shop Showcase:\n\nMedicube Hero #1\n19% + GMV Max\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjMy0rko\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjloBuHn\n\nDr.Melaxin Trending #2\n29% + vouchers + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5EFZQ8Bi\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5IrF29AQ\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5MTnOTen\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5RwaCKBk\n\nD\'Alba Piedmont\n29% + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtidFClp9lT\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE\n\nOnce added, please reply "DONE" or send your Showcase link/screenshot. I\'ll then share the next steps for the paid opportunity.\n\nBest,\nAlex',
  },
  paid_offer: {
    subject: 'Re: Paid Collaboration Opportunity',
    body: 'Hi dear,\n\nThanks for sharing your rates! Yes, we do have paid opportunities available.\n\nAfter reviewing your TikTok account, I discussed your profile with my manager and the brand team, and we\'d love to move forward with you. As the initial step toward our paid collaboration, please add the products below to your TikTok Showcase (these products offer the highest commission rates):\n\n1. Add to your TikTok Shop Showcase:\n\nMedicube Hero #1\n19% + GMV Max\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjMy0rko\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjloBuHn\n\nDr.Melaxin Trending #2\n29% + vouchers + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5EFZQ8Bi\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5IrF29AQ\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5MTnOTen\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5RwaCKBk\n\nD\'Alba Piedmont\n29% + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtidFClp9lT\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE\n\nOnce added, please reply "DONE" or send your Showcase link/screenshot. I\'ll then share the next steps for the paid opportunity.\n\nBest,\nAlex',
  },
  paid_showcase: {
    subject: 'Re: Showcase Confirmation',
    body: 'Thanks so much for confirming! Great to hear you\'ve added the products to your TikTok Showcase.\n\nCould you share your Showcase link or a quick screenshot so I can verify everything looks right? Once confirmed, I\'ll send over the next steps for the paid collaboration.\n\nLooking forward to working together!',
  },
}

export type InboxItem = {
  id: string
  user: string
  username?: string // For display, e.g., @sarahbeauty
  email: string
  verified: boolean
  campaign: string
  snippet: string
  category: InboxCategory
  time: string
  avatarColor: string // e.g., 'from-sky-400 to-blue-500'
}

export const STATUS_META: Record<InboxCategory, { label: string; badge: string; action: string }> = {
  needs_reply: { label: 'Needs Review', badge: 'bg-rose-50 text-rose-700', action: 'Reply' },
  follow_up: { label: 'Follow-up', badge: 'bg-amber-50 text-amber-700', action: 'Follow Up' },
  showcase: { label: 'Showcase', badge: 'bg-sky-50 text-sky-700', action: 'Review' },
  samples: { label: 'Samples', badge: 'bg-stone-100 text-stone-700', action: 'View' },
  deal: { label: 'Deal', badge: 'bg-emerald-50 text-emerald-700', action: 'View' },
  paid: { label: 'Paid', badge: 'bg-teal-50 text-teal-700', action: 'View' },
}

/** Labels/badges for reply templates (used in Admin + composer). */
export const TEMPLATE_META: Record<ReplyTemplateCategory, { label: string; badge: string }> = {
  needs_reply: { label: 'Needs Review', badge: 'bg-rose-50 text-rose-700' },
  follow_up: { label: 'Follow-up', badge: 'bg-amber-50 text-amber-700' },
  follow_up_day3: { label: 'Follow-up · Day 3', badge: 'bg-amber-50 text-amber-700' },
  follow_up_day7: { label: 'Follow-up · Day 7', badge: 'bg-amber-50 text-amber-700' },
  follow_up_day10: { label: 'Follow-up · Day 10+', badge: 'bg-amber-100 text-amber-800' },
  showcase: { label: 'Showcase', badge: 'bg-sky-50 text-sky-700' },
  posting: { label: 'Posting', badge: 'bg-indigo-50 text-indigo-700' },
  gmv: { label: 'GMV', badge: 'bg-emerald-50 text-emerald-700' },
  samples: { label: 'Samples', badge: 'bg-stone-100 text-stone-700' },
  deal: { label: 'Deal', badge: 'bg-emerald-50 text-emerald-700' },
  paid: { label: 'Paid', badge: 'bg-teal-50 text-teal-700' },
  paid_offer: { label: 'Paid Offer (A)', badge: 'bg-teal-50 text-teal-700' },
  paid_showcase: { label: 'Paid Showcase (B)', badge: 'bg-teal-50 text-teal-700' },
}

/** Reply-template categories editable in Admin and offered in the composer. */
export const REPLY_TEMPLATE_CATEGORIES: ReplyTemplateCategory[] = [
  'needs_reply',
  'follow_up',
  'follow_up_day3',
  'follow_up_day7',
  'follow_up_day10',
  'showcase',
  'posting',
  'gmv',
  'samples',
  'paid',
  'paid_offer',
  'paid_showcase',
]

/** Extra "Needs Review" templates — seeded alongside the generic one. */
const NEEDS_REVIEW_EXTRA_TEMPLATES: Omit<ReplyTemplate, 'category'>[] = [
  {
    name: 'Needs Review — 3 Free Products',
    subject: 'Re: Your interest in {campaign}',
    body:
      'Hi dear! 🥰 Thanks for your interest in our campaign!\n\n' +
      'As a little thank you, you can request up to 3 free products from different brands using the links I shared. Just add them to your Showcase and follow the attached guide to request your samples.\n\n' +
      'FYI, some of our creators earn up to $15K this week By going LIVE, you can get up to 34% commission, free PR packages, flash sale vouchers, ad support all of these are available until the end of this month, so now is a great time to boost your sales!\n\n' +
      'Once you’ve requested your samples, reply with “Done + Your TikTok Username” so I can prioritize your requests.\n\n' +
      'I’d also love to help you grow your account!  if you don\'t mind would you share your WhatsApp number so I can send you updates on paid opportunities, new products, and LIVE support from our official TikTok account managers. I can also help create a personalized strategy to grow your GMV and sales😊\n\n' +
      'If your samples are pending or you want to prioritize certain products, message me on WhatsApp: [your WhatsApp contact link]',
    attachments: [],
  },
  {
    name: 'Needs Review — Product List',
    subject: 'Re: Your interest in {campaign}',
    body:
      'Hi dear! 🥰 Thanks for your interest in our campaign!\n\n' +
      'As a little thank you, you can request up to 3 free products from different brands using the links I shared. Just add them to your Showcase and follow the attached guide to request your samples.\n\n' +
      'Medicube Hero #1\n19% + GMV Max\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJoAFjMy0rko\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJoAFjloBuHn\n\n' +
      'Dr.Melaxin Trending #2\n29% + vouchers + special pricing + paid boost\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJgq5EFZQ8Bi\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJgq5IrF29AQ\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJgq5MTnOTen\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJgq5RwaCKBk\n\n' +
      'D’Alba Piedmont\n29% + special pricing + paid boost\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJtidFClp9lT\n' +
      'https://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE\n\n' +
      'For this collaboration, we\'d love you to create 2-3 videos featuring the  products you request.\n\n' +
      'Once you’ve requested your samples, reply with “Done + Your TikTok Username” so I can prioritize your requests.\n\n' +
      'I’d also love to help you grow your account!  if you don\'t mind would you share your WhatsApp number so I can send you updates on paid opportunities, new products, and LIVE support from our official TikTok account managers. I can also help create a personalized strategy to grow your GMV and sales😊\n\n' +
      'If your samples are pending or you want to prioritize certain products, message me on WhatsApp: [your WhatsApp contact link] 💕',
    attachments: [],
  },
]

const STEP_BY_STEP_IMAGE = {
  name: 'Step by Step Request Sample.png',
  mime: 'image/png',
  url: '', // Attach your own asset here; no external/private link is hardcoded.
}

/** Sample-related quick templates — seeded into the DB and shown in the composer's Quick section. */
const SAMPLE_QUICK_TEMPLATES: Omit<ReplyTemplate, 'category'>[] = [
  {
    name: 'Sample Request Not Found',
    subject: 'Re: Your Sample Request',
    body:
      'Hi Dear! Thank you so much for your interest in collaborating with us and for requesting the samples 🥰✨\n\n' +
      'However, after checking our system, I couldn\'t find your sample request. To fix this, please follow these steps:\n\n' +
      '1. Withdraw your current sample request.\n' +
      '2. Follow the step-by-step instructions in the attached images is must.\n' +
      '3. You\'re all set! You can then submit your sample request again.\n\n' +
      'Thank you for your cooperation! 💕',
    attachments: [STEP_BY_STEP_IMAGE],
  },
  {
    name: 'Samples Approved — Go Live',
    subject: 'Re: Samples Approved',
    body:
      'Great news, I just approved your samples!\n\n' +
      'It should land at your way in 4-5 days, so please aim to post your videos within 1 to 3 days after you receive the samples, dear.\n\n' +
      'Anyway, several of our creators have hit $15K/week with me. Here’s what we offer our creators if you go live too: higher commission (up to 34%), free PR packages from top brands, flash sale vouchers, ad boosts, and paid collabs for top performers 🔥\n\n' +
      'I’d love to help you do it too. You in? Please share your Whatsapp number for faster communication, I\'ll help to grow your account!🙂',
    attachments: [],
  },
]

/**
 * Universal "quick" templates shown in the reply composer regardless of the
 * conversation's category (Showcase, Needs Reply, Samples, Follow-up). Includes
 * the 3-free-products and product-list pitches, plus the sample troubleshooting
 * and sample-approval messages.
 */
export const QUICK_TEMPLATES: Omit<ReplyTemplate, 'category'>[] = [
  ...NEEDS_REVIEW_EXTRA_TEMPLATES,
  ...SAMPLE_QUICK_TEMPLATES,
]

/** Default folder contents — one template per scenario, seeded from `EMAIL_TEMPLATES`. */
export const DEFAULT_TEMPLATE_FOLDERS: Record<ReplyTemplateCategory, ReplyTemplate[]> = Object.fromEntries(
  REPLY_TEMPLATE_CATEGORIES.map((cat) => [
    cat,
    [
      {
        category: cat,
        name: TEMPLATE_META[cat].label,
        subject: EMAIL_TEMPLATES[cat].subject,
        body: EMAIL_TEMPLATES[cat].body,
        attachments: [],
      },
      ...(cat === 'needs_reply'
        ? NEEDS_REVIEW_EXTRA_TEMPLATES.map((t) => ({ ...t, category: cat }))
        : []),
    ],
  ]),
) as unknown as Record<ReplyTemplateCategory, ReplyTemplate[]>

export type Metric = {
  label: string
  value: string
  delta: string
  deltaTone: 'up' | 'down' | 'flat'
  spark: number[]
  accent: 'blue' | 'indigo' | 'purple' | 'violet'
  /** Short business insight line shown under the value. */
  note?: string
}

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

// Rotated every 3 hours, purely client-side (no backend needed).
export const MOTIVATION_QUOTES: { text: string; author: string }[] = [
  { text: 'The best way to predict the future is to invent it.', author: 'Alan Kay' },
  { text: 'Done is better than perfect.', author: 'Sheryl Sandberg' },
  { text: "Don't watch the clock; do what it does. Keep going.", author: 'Sam Levenson' },
  { text: 'Success is not final, failure is not fatal: it is the courage to continue that counts.', author: 'Winston Churchill' },
  { text: 'Move fast and break things — as long as you learn.', author: 'Mark Zuckerberg' },
  { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
  { text: 'People ignore design that ignores people.', author: 'Frank Chimero' },
  { text: 'Creativity is intelligence having fun.', author: 'Albert Einstein' },
  { text: 'Dream big, start small, act now.', author: 'Robin Sharma' },
  { text: "Hard work beats talent when talent doesn't work hard.", author: 'Tim Notke' },
]
