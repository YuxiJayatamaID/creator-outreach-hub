import { empty, type Workspace } from './model'
import type { Thread } from './queue'
export function examples(now = Date.now()): Workspace {
  const spring = 'Field Notes',
    summer = 'Coastal Edit'
  function thread(
    id: string,
    name: string,
    subject: string,
    reply: string,
    minutes: number,
    options: Partial<Thread> = {},
  ): Thread {
    const at = now - minutes * 60000
    const handle = name.toLowerCase().replace(' ', '.')
    return {
      id,
      name,
      email: handle + '@example.invalid',
      handle: '@' + handle.replace('.', ''),
      subject,
      campaign: spring,
      unread: minutes < 50,
      messages: [
        {
          at: at - 9600000,
          inbound: false,
          text:
            'Hi ' +
            name.split(' ')[0] +
            '! Would you like to try the new travel kit for our Field Notes collection?',
        },
        ...(reply ? [{ at, inbound: true, text: reply }] : []),
      ],
      ...options,
    }
  }
  return {
    ...empty(),
    campaigns: [
      {
        name: spring,
        product: 'Travel kit',
        terms: 'Check eligibility before offering a kit.',
        showcase: true,
        faq: 'The kit includes three travel sizes.',
        forbidden: 'Do not promise a delivery date.',
      },
      {
        name: summer,
        product: 'Canvas tote',
        terms: 'Confirm color before placing the request.',
        showcase: false,
        faq: 'Available in sand and blue.',
        forbidden: 'No guaranteed fees.',
      },
    ],
    threads: [
      thread(
        'c1',
        'Maya Brooks',
        'Field Notes • Travel kit',
        'I added the travel kit to my Showcase this morning. Can I request a sample to use in my next video?',
        4,
        {
          unread: false,
          messages: [
            {
              at: now - 7920000,
              inbound: false,
              text: 'Hi Maya! Loved your weekend packing series. Would you be interested in trying our new travel kit?',
            },
            {
              at: now - 4300000,
              inbound: true,
              text: 'That sounds like a great fit for my carry-on series! How do I get started?',
            },
            {
              at: now - 2700000,
              inbound: false,
              text: 'Great! You can add the travel kit to your Showcase using the product link in the invitation.',
            },
            {
              at: now - 240000,
              inbound: true,
              text: 'I added the travel kit to my Showcase this morning. Can I request a sample to use in my next video?',
            },
          ],
        },
      ),
      thread(
        'c2',
        'Jules Rivera',
        'Spring partnership',
        'Do you have a paid collaboration budget for this series?',
        12,
      ),
      thread(
        'c3',
        'Avery Chen',
        'Affiliate invitation',
        'I would love to join! Which product links should I use?',
        27,
        { owner: 'Taylor · BD' },
      ),
      thread(
        'c4',
        'Drew Morgan',
        'Travel kit request',
        'I submitted my sample request yesterday. Is there anything else I need to do?',
        39,
      ),
      thread(
        'c5',
        'Nora Bell',
        'Content package',
        'I can offer a flat fee per video. Can you confirm the usage rights?',
        51,
      ),
      thread('c6', 'Sasha Kim', 'Studio session', 'Could we feature the set on our next live stream?', 68),
      thread('c7', 'Ada Hayes', 'Re: Invitation', 'All set, updated!', 112, { campaign: '' }),
      thread('c8', 'Owen Park', 'Summer colors', '', 5900, {
        campaign: summer,
        messages: [
          {
            at: now - 345600000,
            inbound: false,
            text: 'Hi Owen, would you like to see the colors in our new tote collection?',
          },
        ],
      }),
      thread('c9', 'Maya Brooks', 'Tote styling', '', 7800, {
        campaign: summer,
        messages: [
          { at: now - 420000000, inbound: false, text: 'Would you like a closer look at our new tote?' },
        ],
      }),
      thread('c10', 'Kai Lane', 'Creator invitation', 'Please remove me from promotional emails.', 150),
      thread(
        'c11',
        'Emery West',
        'Travel kit • Request',
        'The sample option is not available on my end.',
        178,
      ),
      thread('c12', 'Cam James', 'Product list', 'I’m interested in this collection!', 211),
    ],
  }
}
