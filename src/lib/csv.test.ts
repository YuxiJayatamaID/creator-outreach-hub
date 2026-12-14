import { describe, expect, it } from 'vitest'
import { parseCSV } from './csv'

describe('parseCSV', () => {
  it('parses simple rows', () => {
    expect(parseCSV('a,b,c\n1,2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ])
  })

  it('handles quoted fields with commas and quotes', () => {
    const out = parseCSV('from,subject,body\nalice@x.com,"Hi, there","He said ""hello"""')
    expect(out[1]).toEqual(['alice@x.com', 'Hi, there', 'He said "hello"'])
  })

  it('handles quoted newlines, CRLF and drops blank rows', () => {
    const out = parseCSV('a,b\r\n"line1\nline2",x\r\n\r\n')
    expect(out[0]).toEqual(['a', 'b'])
    expect(out[1]).toEqual(['line1\nline2', 'x'])
    expect(out.length).toBe(2)
  })

  it('strips BOM', () => {
    const out = parseCSV('\uFEFFa,b\n1,2')
    expect(out[0]).toEqual(['a', 'b'])
  })
})
