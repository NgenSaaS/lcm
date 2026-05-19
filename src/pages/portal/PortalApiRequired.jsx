import { Card } from '../../components/ui/Card'

export function PortalApiRequired({ title = 'Client portal' }) {
  return (
    <Card title={title} accent="from-blue-600 to-slate-700">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        This area requires API mode (<code className="font-mono text-xs">VITE_API_BASE_URL</code>).
      </p>
    </Card>
  )
}
