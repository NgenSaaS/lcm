import { useState } from 'react'
import { useSettingsSection } from '../../components/settings/SettingsChanges'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { useAppStore } from '../../store/useAppStore'
import { toast } from 'sonner'

export function SettingsBulkImport({ readOnly = false }) {
  const bulkImportSyncLimit = useAppStore((s) => s.bulkImportSyncLimit)
  const bulkImportMaxRows = useAppStore((s) => s.bulkImportMaxRows)
  const bulkImportWorkerBatchSize = useAppStore((s) => s.bulkImportWorkerBatchSize)
  const setBulkImportSyncLimit = useAppStore((s) => s.setBulkImportSyncLimit)
  const setBulkImportMaxRows = useAppStore((s) => s.setBulkImportMaxRows)
  const setBulkImportWorkerBatchSize = useAppStore((s) => s.setBulkImportWorkerBatchSize)

  const [syncLimit, setSyncLimit] = useState(String(bulkImportSyncLimit ?? 50))
  const [maxRows, setMaxRows] = useState(String(bulkImportMaxRows ?? 10000))
  const [batchSize, setBatchSize] = useState(String(bulkImportWorkerBatchSize ?? 20))
  const [saving, setSaving] = useState(false)

  async function save() {
    const sync = parseInt(syncLimit, 10)
    const max = parseInt(maxRows, 10)
    const batch = parseInt(batchSize, 10)
    if (!Number.isFinite(sync) || sync < 1 || !Number.isFinite(max) || max < 1 || !Number.isFinite(batch) || batch < 1) {
      toast.error('Enter positive numbers for all fields')
      return false
    }
    setSaving(true)
    try {
      await setBulkImportSyncLimit(sync)
      await setBulkImportMaxRows(max)
      await setBulkImportWorkerBatchSize(batch)
      toast.success('Bulk import settings saved')
      return true
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || 'Could not save')
      return false
    } finally {
      setSaving(false)
    }
  }

  useSettingsSection('bulk-import', {
    title: 'Bulk import',
    order: 3,
    dirty:
      !readOnly &&
      (syncLimit !== String(bulkImportSyncLimit ?? 50) ||
        maxRows !== String(bulkImportMaxRows ?? 10000) ||
        batchSize !== String(bulkImportWorkerBatchSize ?? 20)),
    save,
    discard: () => {
      setSyncLimit(String(bulkImportSyncLimit ?? 50))
      setMaxRows(String(bulkImportMaxRows ?? 10000))
      setBatchSize(String(bulkImportWorkerBatchSize ?? 20))
    },
  })

  return (
    <Card
      title="Bulk import"
      subtitle="How big an import can be, and when large files run in the background"
      accent="from-violet-600 to-purple-800"
    >
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        Files up to the first number are imported straight away. Larger files wait in a background queue, so nobody else is slowed down.</p>
      <div className="grid max-w-lg gap-4 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Rows imported straight away (larger files run in the background)</span>
          <Input
            type="number"
            min={1}
            value={syncLimit}
            disabled={readOnly}
            onChange={(e) => setSyncLimit(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Max rows per file</span>
          <Input
            type="number"
            min={1}
            value={maxRows}
            disabled={readOnly}
            onChange={(e) => setMaxRows(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Worker batch size</span>
          <Input
            type="number"
            min={1}
            value={batchSize}
            disabled={readOnly}
            onChange={(e) => setBatchSize(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-4">
        <Button type="button" variant="primary" disabled={readOnly || saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Card>
  )
}
