import { useState } from 'react'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { useAppStore } from '../../store/useAppStore'
import { toast } from 'sonner'

export function SettingsBulkImport({ readOnly = false }) {
  const bulkImportSyncLimit = useAppStore((s) => s.bulkImportSyncLimit)
  const setBulkImportSyncLimit = useAppStore((s) => s.setBulkImportSyncLimit)
  const [value, setValue] = useState(String(bulkImportSyncLimit ?? 50))
  const [saving, setSaving] = useState(false)

  async function save() {
    const n = parseInt(value, 10)
    if (!Number.isFinite(n) || n < 1) {
      toast.error('Enter a positive number')
      return
    }
    setSaving(true)
    try {
      await setBulkImportSyncLimit(n)
      toast.success('Bulk import sync limit saved')
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card
      title="Bulk import"
      subtitle="Row limit for immediate (synchronous) processing"
      accent="from-violet-600 to-purple-800"
    >
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        Uploads with at most this many data rows are processed immediately in the request. Larger files are
        queued for the background worker.
      </p>
      <div className="flex max-w-xs flex-wrap items-end gap-3">
        <label className="block flex-1 text-sm">
          <span className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Sync row limit</span>
          <Input
            type="number"
            min={1}
            value={value}
            disabled={readOnly}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <Button type="button" variant="primary" disabled={readOnly || saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Card>
  )
}
