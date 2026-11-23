import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  apiCreatePlatformWorkspace,
  apiGetPlatformWorkspace,
} from "../../services/crmApi";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";

function errorMessage(e, fallback) {
  return e?.response?.data?.detail || e?.message || fallback;
}

/**
 * The platform's own CRM workspace. Its first admin (the platform admin who creates it, same
 * e-mail) is its super admin, and every module is always on there.
 */
export function PlatformWorkspaceCard({ onCreated }) {
  const id = useId();
  const [state, setState] = useState({ loading: true, workspace: null });
  const [slug, setSlug] = useState("ngensaas");
  const [name, setName] = useState("NgenSaaS");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await apiGetPlatformWorkspace();
      setState({ loading: false, workspace: data?.workspace || null });
    } catch {
      setState({ loading: false, workspace: null, error: true });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await apiCreatePlatformWorkspace({
        slug: slug.trim().toLowerCase(),
        name: name.trim(),
      });
      setCreated(result);
      setState({ loading: false, workspace: result.workspace });
      toast.success("Platform workspace created");
      await onCreated?.();
    } catch (e) {
      toast.error(errorMessage(e, "Could not create the platform workspace"));
    } finally {
      setBusy(false);
    }
  }

  if (state.loading || state.error) return null;
  const ws = state.workspace;

  return (
    <div data-testid="platform-workspace-card">
      <Card
        title="Platform workspace"
        subtitle="Your own CRM workspace. You are its super admin and every module is on."
      >
        {ws ? (
          <div className="space-y-3 text-sm">
            <p>
              <span className="font-medium">{ws.name}</span>{" "}
              <span className="text-[var(--lcm-text-muted)]">({ws.slug})</span>
            </p>
            <p>
              Sign in at{" "}
              <a
                className="font-mono text-[var(--lcm-link)] underline"
                href={ws.loginUrl}
              >
                {ws.loginUrl}
              </a>{" "}
              with your platform e-mail.
            </p>
            {created?.adminPassword ? (
              <div className="border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                <p className="font-medium">
                  Save this one-time password now — you will be asked to change
                  it.
                </p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-[var(--lcm-text-muted)]">E-mail</dt>
                  <dd className="font-mono select-all">{created.adminEmail}</dd>
                  <dt className="text-[var(--lcm-text-muted)]">Password</dt>
                  <dd
                    className="font-mono select-all"
                    data-testid="platform-workspace-password"
                  >
                    {created.adminPassword}
                  </dd>
                </dl>
              </div>
            ) : null}
          </div>
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={create}
          >
            <div>
              <label
                htmlFor={`${id}-slug`}
                className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]"
              >
                Workspace address
              </label>
              <Input
                id={`${id}-slug`}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </div>
            <div>
              <label
                htmlFor={`${id}-name`}
                className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]"
              >
                Workspace name
              </label>
              <Input
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy || !slug.trim()}>
              {busy ? "Creating…" : "Create platform workspace"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
