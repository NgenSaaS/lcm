import { useEffect, useRef, useState } from 'react'
import { apiSearchHsCodes } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Input } from '../ui/Input'
import { FormField } from '../forms/FormField'
import { useAppStore } from '../../store/useAppStore'
import { selectEnabledModules } from '../../utils/authSession'
import { isModuleEnabled } from '../../utils/tenantModules'

/**
 * HS code input with optional typeahead when compliance_toolkit module is on.
 */
export function HsCodeField({ id = 'hsCode', label = 'HS code', value, onChange, disabled }) {
  const enabledModules = useAppStore(selectEnabledModules)
  const toolkitOn = isModuleEnabled(enabledModules, 'compliance_toolkit')
  const [q, setQ] = useState(value || '')
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const boxRef = useRef(null)

  useEffect(() => {
    setQ(value || '')
  }, [value])

  useEffect(() => {
    if (!toolkitOn || !isApiMode()) return undefined
    const t = window.setTimeout(() => {
      void (async () => {
        try {
          const rows = await apiSearchHsCodes(q)
          setItems(rows)
        } catch {
          setItems([])
        }
      })()
    }, 220)
    return () => window.clearTimeout(t)
  }, [q, toolkitOn])

  useEffect(() => {
    function onDoc(e) {
      if (!boxRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  return (
    <FormField label={label} htmlFor={id}>
      <div className="relative" ref={boxRef}>
        <Input
          id={id}
          value={q}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value)
            onChange(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={toolkitOn ? 'Type code or keyword…' : undefined}
        />
        {toolkitOn && open && items.length > 0 ? (
          <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-auto border border-slate-200 bg-white text-left text-xs shadow-lg dark:border-slate-600 dark:bg-slate-900">
            {items.map((row) => (
              <li key={row.code}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                  onClick={() => {
                    onChange(row.code)
                    setQ(row.code)
                    setOpen(false)
                  }}
                >
                  <span className="font-mono font-semibold">{row.code}</span>
                  <span className="text-slate-500">{row.description}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </FormField>
  )
}
