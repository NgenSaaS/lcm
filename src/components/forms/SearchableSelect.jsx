import { useEffect, useMemo, useRef, useState } from 'react'
import { Input } from '../ui/Input'

/**
 * Filterable combobox — type to search, click to select.
 * @param {{ id?: string, value: string, onChange: (value: string) => void, options: { value: string, label: string, searchText?: string }[], placeholder?: string, error?: boolean, disabled?: boolean, emptyLabel?: string }} props
 */
export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Search…',
  error,
  disabled,
  emptyLabel = 'No matches',
}) {
  const wrapRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [pickedLabel, setPickedLabel] = useState('')

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value])

  useEffect(() => {
    if (selected?.label) setPickedLabel(selected.label)
    if (!value) setPickedLabel('')
  }, [selected?.label, value])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) => {
      const hay = `${o.label} ${o.searchText || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [options, query])

  useEffect(() => {
    function onDocDown(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [])

  function pick(nextValue) {
    const opt = options.find((o) => o.value === nextValue)
    if (opt?.label) setPickedLabel(opt.label)
    onChange(nextValue)
    setOpen(false)
    setQuery('')
  }

  function clear() {
    onChange('')
    setQuery('')
    setPickedLabel('')
    setOpen(false)
  }

  const closedLabel = selected?.label || pickedLabel || ''

  return (
    <div ref={wrapRef} className="relative">
      <Input
        id={id}
        value={open ? query : closedLabel}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => {
          setOpen(true)
          setQuery(closedLabel || query)
        }}
        placeholder={placeholder}
        error={error}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {value && !disabled ? (
        <button
          type="button"
          className="absolute right-2 top-1/2 -translate-y-1/2 px-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          onClick={clear}
          tabIndex={-1}
          aria-label="Clear selection"
        >
          ×
        </button>
      ) : null}
      {open && !disabled ? (
        <ul
          className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto border border-slate-200 bg-white shadow-lg dark:border-slate-600 dark:bg-[#1a1d2e]"
          role="listbox"
        >
          {filtered.length ? (
            filtered.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  className={`w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-va-blue-soft)] dark:hover:bg-slate-700 ${
                    o.value === value ? 'bg-[var(--color-va-sidebar-active)] font-medium' : ''
                  }`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o.value)}
                >
                  {o.label}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm text-slate-500">{emptyLabel}</li>
          )}
        </ul>
      ) : null}
    </div>
  )
}
