import { describe, expect, it } from 'vitest'
import { parseBulkBrands, plainToBodyHtml } from './emailtemplateText'

describe('parseBulkBrands', () => {
  it('parses blank-line-separated brand blocks', () => {
    const input = [
      'Centellian24',
      'COMMISSION 34% higher above standard',
      'Black Friday exclusive creator offer',
      '',
      'Neuro Gum',
      'UPDATE YOUR COMMISSION NOW',
    ].join('\n')

    expect(parseBulkBrands(input)).toEqual([
      { name: 'Centellian24', subjects: ['COMMISSION 34% higher above standard', 'Black Friday exclusive creator offer'] },
      { name: 'Neuro Gum', subjects: ['UPDATE YOUR COMMISSION NOW'] },
    ])
  })

  it('skips empty blocks', () => {
    expect(parseBulkBrands('')).toEqual([])
    expect(parseBulkBrands('\n\n\n')).toEqual([])
  })

  it('trims whitespace around names and subjects', () => {
    const input = '  MediCube  \n  Link update  \n  Commission  '
    expect(parseBulkBrands(input)).toEqual([{ name: 'MediCube', subjects: ['Link update', 'Commission'] }])
  })
})

describe('plainToBodyHtml', () => {
  it('turns each non-empty line into a paragraph', () => {
    const html = plainToBodyHtml('Hi there\n\nBest,\nAlex')
    expect(html).toBe(
      '<p style="margin:0 0 10px;">Hi there</p><p style="margin:0 0 10px;">Best,</p><p style="margin:0 0 10px;">Alex</p>',
    )
  })

  it('makes pasted URLs clickable and escapes markup', () => {
    const html = plainToBodyHtml('See https://example.com/a?b=1&c=2 now & <ok>')
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('&amp;')
    expect(html).not.toContain('<ok>')
  })

  it('keeps trailing sentence punctuation outside the link text', () => {
    const html = plainToBodyHtml('Click https://shop.example/x!')
    expect(html).toContain('</a>!')
  })

  it('renders bullet lines as a <ul> list and paragraphs separately', () => {
    const html = plainToBodyHtml('Step 1:\n- Add the product\n- Reply "Yes, Updated"\n\nThen we ship.')
    expect(html).toContain('<ul')
    expect(html).toContain('<li style="margin:0 0 4px;">Add the product</li>')
    expect(html).toContain('<li style="margin:0 0 4px;">Reply "Yes, Updated"</li>')
    expect(html).toContain('<p style="margin:0 0 10px;">Step 1:</p>')
    expect(html).toContain('<p style="margin:0 0 10px;">Then we ship.</p>')
  })
})
