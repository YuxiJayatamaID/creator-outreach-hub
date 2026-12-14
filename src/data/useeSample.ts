/**
 * PLACEHOLDER SAMPLE DATA — sanitized for team/IT handover.
 *
 * The original file contained REAL creator contact details (personal emails,
 * phone numbers, handles) from a live internal database. That data is private
 * and is intentionally NOT included in this repository. This file keeps the
 * exact data shape so the UI (status chips, sample panel, event track) renders
 * and demoes identically, but every value here is FAKE — a clearly-invented
 * creator handle and an anonymous example.com email.
 *
 * To load real data, connect the real read-only data source and replace the
 * contents of `USEE_CREATOR_SAMPLE` with live rows (see ARCHITECTURE.md).
 */

export interface UseeCreatorSample {
  creator: string
  month?: string
  gmv: number
  /** Previous full month GMV (for month-over-month context). */
  prev_gmv?: number
  video_gmv: number
  live_gmv: number
  videos: number
  /** Previous full month videos. */
  prev_videos?: number
  live_streams: number
  showcase_products: number
  orders: number
  followers: number
  /** Optional matched outreach email (fake here). */
  contact?: string
}

export const USEE_CREATOR_SAMPLE: UseeCreatorSample[] = [
  {
    creator: 'creator_demo_001',
    month: '2026-12-01',
    gmv: 76.98,
    prev_gmv: 2547.31,
    video_gmv: 76.98,
    live_gmv: 0,
    videos: 0,
    prev_videos: 133,
    live_streams: 0,
    showcase_products: 8690,
    orders: 3,
    followers: 11276,
    contact: 'creator.demo.001@example.com',
  },
  {
    creator: 'creator_demo_002',
    month: '2026-12-01',
    gmv: 68.06,
    prev_gmv: 1659.82,
    video_gmv: 68.06,
    live_gmv: 0,
    videos: 0,
    prev_videos: 0,
    live_streams: 0,
    showcase_products: 90,
    orders: 3,
    followers: 80625,
    contact: 'creator.demo.002@example.com',
  },
  {
    creator: 'creator_demo_003',
    month: '2026-12-01',
    gmv: 57.96,
    prev_gmv: 1761.46,
    video_gmv: 57.96,
    live_gmv: 0,
    videos: 0,
    prev_videos: 6,
    live_streams: 0,
    showcase_products: 6880,
    orders: 2,
    followers: 2954,
    contact: '',
  },
  {
    creator: 'creator_demo_004',
    month: '2026-12-01',
    gmv: 44.02,
    prev_gmv: 812.4,
    video_gmv: 44.02,
    live_gmv: 0,
    videos: 1,
    prev_videos: 42,
    live_streams: 0,
    showcase_products: 120,
    orders: 2,
    followers: 15320,
    contact: 'creator.demo.004@example.com',
  },
  {
    creator: 'creator_demo_005',
    month: '2026-12-01',
    gmv: 31.5,
    prev_gmv: 410.12,
    video_gmv: 31.5,
    live_gmv: 0,
    videos: 0,
    prev_videos: 11,
    live_streams: 1,
    showcase_products: 45,
    orders: 1,
    followers: 4400,
    contact: 'creator.demo.005@example.com',
  },
  {
    creator: 'creator_demo_006',
    month: '2026-12-01',
    gmv: 22.17,
    prev_gmv: 290.77,
    video_gmv: 22.17,
    live_gmv: 0,
    videos: 0,
    prev_videos: 3,
    live_streams: 0,
    showcase_products: 18,
    orders: 1,
    followers: 1230,
    contact: '',
  },
  {
    creator: 'creator_demo_007',
    month: '2026-12-01',
    gmv: 15.0,
    prev_gmv: 0,
    video_gmv: 15.0,
    live_gmv: 0,
    videos: 0,
    prev_videos: 0,
    live_streams: 0,
    showcase_products: 0,
    orders: 0,
    followers: 890,
    contact: 'creator.demo.007@example.com',
  },
  {
    creator: 'creator_demo_008',
    month: '2026-12-01',
    gmv: 0,
    prev_gmv: 0,
    video_gmv: 0,
    live_gmv: 0,
    videos: 0,
    prev_videos: 0,
    live_streams: 0,
    showcase_products: 0,
    orders: 0,
    followers: 14500,
    contact: 'creator.demo.008@example.com',
  },
]
