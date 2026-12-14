import { Select, TextInput } from './ui'

export interface FilterOption {
  value: string
  label: string
}

// Lightweight search bar: free-text query + optional selects.
export function SearchFilter(props: {
  query: string
  onQuery: (value: string) => void
  queryPlaceholder?: string
  filters?: { key: string; label: string; options: FilterOption[]; value: string; onChange: (value: string) => void }[]
}) {
  return (
    <div className="search-filter">
      <TextInput value={props.query} onChange={props.onQuery} placeholder={props.queryPlaceholder ?? 'Search…'} />
      {props.filters?.map((f) => (
        <Select key={f.key} value={f.value} onChange={f.onChange} options={f.options} />
      ))}
    </div>
  )
}
