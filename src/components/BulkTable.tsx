import { useEffect, useMemo, useState } from 'react'
import type { Column } from './DataTable'
import { Button } from './ui'

type Key = string | number

// Reusable bulk-selection table (primary feature).
// Selection operates on the FULL `rows` set: "select all" covers every
// matching record across pages. Copy works for selected OR all matching.
export function BulkTable<T>(props: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => Key
  getEmail: (row: T) => string
  getUsername?: (row: T) => string
  defaultPageSize?: number
  pageSizes?: number[]
  csvName?: string
  toCsvRow: (row: T) => Record<string, string | number>
  onRowClick?: (row: T) => void
}) {
  const { rows, columns, rowKey, getEmail } = props
  const pageSizes = props.pageSizes ?? [10, 25, 50, 100]
  const pageSize = props.defaultPageSize ?? 10
  const [perPage, setPerPage] = useState(pageSize)
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<Key>>(new Set())
  const [notice, setNotice] = useState('')

  const rowsSignature = rows.map(rowKey).join('|')
  useEffect(() => {
    setSelected((prev) => {
      const keys = new Set(rows.map(rowKey))
      const next = new Set<Key>()
      prev.forEach((k) => {
        if (keys.has(k)) next.add(k)
      })
      return next
    })
    setPage(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsSignature])

  const totalPages = Math.max(1, Math.ceil(rows.length / perPage))
  const safePage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(safePage * perPage, safePage * perPage + perPage)

  const selectedRows = useMemo(() => rows.filter((r) => selected.has(rowKey(r))), [rows, selected, rowKey])

  const pageKeys = pageRows.map(rowKey)
  const allPageSelected = pageKeys.length > 0 && pageKeys.every((k) => selected.has(k))

  function toggleRow(key: Key) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allPageSelected) pageKeys.forEach((k) => next.delete(k))
      else pageKeys.forEach((k) => next.add(k))
      return next
    })
  }

  function selectAllMatching() {
    setSelected(new Set(rows.map(rowKey)))
    setNotice(`Selected all ${rows.length} matching records.`)
  }

  function clearSelection() {
    setSelected(new Set())
    setNotice('')
  }

  async function copyEmails(source: T[]) {
    const emails = source.map(getEmail).filter(Boolean)
    if (emails.length === 0) {
      setNotice('No emails to copy.')
      return
    }
    const text = emails.join(';')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setNotice(`Copied ${emails.length} email${emails.length === 1 ? '' : 's'} (semicolon-separated).`)
  }

  async function copyUsernames(source: T[]) {
    if (!props.getUsername) return
    const names = source.map(props.getUsername).filter(Boolean)
    if (names.length === 0) {
      setNotice('No usernames to copy.')
      return
    }
    const text = names.join(';')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setNotice(`Copied ${names.length} username${names.length === 1 ? '' : 's'} (semicolon-separated).`)
  }

  function exportCsv() {
    if (selectedRows.length === 0) {
      setNotice('Nothing selected to export.')
      return
    }
    const header = Object.keys(props.toCsvRow(selectedRows[0]))
    const lines = [
      header.join(','),
      ...selectedRows.map((r) => {
        const row = props.toCsvRow(r)
        return header.map((h) => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(',')
      }),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${props.csvName ?? 'selection'}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setNotice(`Exported ${selectedRows.length} record${selectedRows.length === 1 ? '' : 's'} to CSV.`)
  }

  const showBulk = selectedRows.length > 0 || rows.length > 0

  return (
    <div className="bulk">
      {showBulk ? (
        <div className="bulk-toolbar">
          <span className="bulk-count">
            Selected <strong>{selectedRows.length}</strong> of {rows.length}
          </span>
          <div className="bulk-actions">
            {rows.length > 0 ? (
              <>
                <Button variant="ghost" onClick={togglePage}>
                  {allPageSelected ? 'Deselect page' : 'Select page'}
                </Button>
                <Button variant="ghost" onClick={selectAllMatching}>Select all matching</Button>
                <Button variant="ghost" onClick={() => copyEmails(rows)}>Copy all matching</Button>
              </>
            ) : null}
            {selectedRows.length > 0 ? (
              <>
                <Button onClick={() => copyEmails(selectedRows)}>Copy selected</Button>
                {props.getUsername ? <Button variant="ghost" onClick={() => copyUsernames(selectedRows)}>Copy usernames</Button> : null}
                <Button variant="ghost" onClick={exportCsv}>Export CSV</Button>
                <Button variant="ghost" onClick={clearSelection}>Clear</Button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {notice ? <div className="bulk-notice">{notice}</div> : null}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: '34px' }}>
                <input type="checkbox" checked={allPageSelected} onChange={togglePage} aria-label="select page" />
              </th>
              {columns.map((c) => (
                <th key={c.key} style={c.width ? { width: c.width } : undefined}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const key = rowKey(row)
              const checked = selected.has(key)
              const rowClick = props.onRowClick
              return (
                <tr
                  key={key}
                  className={`${checked ? 'selected' : ''}${rowClick ? ' clickable' : ''}`}
                  onClick={rowClick ? () => rowClick(row) : undefined}
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={checked} onChange={() => toggleRow(key)} aria-label="select row" />
                  </td>
                  {columns.map((c) => (
                    <td key={c.key}>{c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '—')}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span>
          Showing {pageRows.length ? safePage * perPage + 1 : 0}–{safePage * perPage + pageRows.length} of {rows.length}
        </span>
        <div className="pager-right">
          <select className="input page-size" value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(0); }}>
            {pageSizes.map((s) => (
              <option key={s} value={s}>{s} / page</option>
            ))}
          </select>
          <Button variant="ghost" onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0}>Prev</Button>
          <Button variant="ghost" onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))} disabled={safePage >= totalPages - 1}>Next</Button>
        </div>
      </div>
    </div>
  )
}
