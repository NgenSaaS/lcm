/**
 * Guards and UX helpers for Brevo sends (demo CRM often uses non-mailbox addresses).
 */

const DEMO_MAILBOX_SUFFIXES = ['@demo.com', '@demo-logistics.local', '@demo-logistics.invalid', '.invalid']

/** @param {string} email */
export function isNonMailboxEmail(email) {
  const e = String(email || '')
    .trim()
    .toLowerCase()
  if (!e) return true
  if (e.endsWith('@example.com') || e.endsWith('.example')) return true
  return DEMO_MAILBOX_SUFFIXES.some((s) => e.endsWith(s))
}

/** @param {string} email */
export function isUnverifiedFriendlySender(email) {
  const e = String(email || '')
    .trim()
    .toLowerCase()
  if (!e) return true
  if (e.includes('demo-logistics')) return true
  if (e.endsWith('.local')) return true
  return isNonMailboxEmail(e)
}

/**
 * @param {{ senderEmail?: string, apiKey?: string }} brevoSettings
 * @param {string[]} recipients
 * @param {{ apiMode?: boolean }} [opts]
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function validateBrevoSendReady(brevoSettings, recipients, opts = {}) {
  const sender = String(brevoSettings?.senderEmail || '').trim()
  if (!sender) {
    return { ok: false, error: 'Set a sender email in Settings → Brevo (must be verified in your Brevo account).' }
  }
  if (isUnverifiedFriendlySender(sender)) {
    return {
      ok: false,
      error:
        'Sender email cannot be a demo address (.local / demo-logistics). In Brevo, add and verify a real sender, then paste that email in Settings → Brevo.',
    }
  }
  if (!opts.apiMode) {
    const key = String(brevoSettings?.apiKey || '').trim()
    const keySet = Boolean(brevoSettings?.apiKeySet)
    if (!key && !keySet) {
      return { ok: false, error: 'Brevo API key is empty. Add it in Settings → Brevo.' }
    }
  }
  const list = (recipients || []).map((x) => String(x).trim()).filter(Boolean)
  if (!list.length) {
    return { ok: false, error: 'Add at least one recipient email.' }
  }
  const bad = list.filter((e) => isNonMailboxEmail(e))
  if (bad.length) {
    return {
      ok: false,
      error: `Cannot deliver to demo/fake addresses (${bad.join(', ')}). Use your real inbox (Gmail, Outlook, etc.).`,
    }
  }
  return { ok: true }
}

/** @param {unknown} brevoResponse */
export function formatBrevoSentToast(brevoResponse) {
  const id = brevoResponse?.messageId || brevoResponse?.message_id
  const base = id
    ? `Accepted by Brevo (messageId: ${id}). Check spam/promotions if missing.`
    : 'Accepted by Brevo. Check spam/promotions; verify sender in Brevo → Senders.'
  return `${base} Logs: https://app.brevo.com/transactional/email/logs`
}
