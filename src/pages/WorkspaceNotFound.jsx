import { AppBrandMark } from '../components/branding/AppBrandMark'
import { useAppBranding } from '../hooks/useAppBranding'

/**
 * Shown when the public branding endpoint returns 404 ("Workspace not found") —
 * typically an unknown subdomain / slug, or a deleted tenant.
 */
export function WorkspaceNotFoundPage() {
  const { name } = useAppBranding()
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 px-6 text-center">
      <AppBrandMark className="mb-8 h-10" />
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
        Workspace not found
      </h1>
      <p className="mt-3 max-w-md text-slate-600 dark:text-slate-400">
        This {name || 'CRM'} workspace does not exist, or the link you used is incorrect.
        Check the URL (subdomain) with your administrator, or open your company&apos;s
        workspace address.
      </p>
    </div>
  )
}
