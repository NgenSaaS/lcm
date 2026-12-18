import { useState } from 'react'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { isModuleEnabled } from '../../utils/tenantModules'
import { useAppStore } from '../../store/useAppStore'
import { selectEnabledModules } from '../../utils/authSession'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { FormField } from '../forms/FormField'
import { isStagingSoftHide } from '../../utils/demoMode'

/**
 * Market rates assist on enquiry — SeaRates indicative + optional CargoAi live.
 * Never auto-applies to invoices; operator copies amounts into a quotation.
 */
export function EnquiryMarketRatesPanel({ enquiry }) {
  const enabledModules = useAppStore(selectEnabledModules)
  const carrierOn = isModuleEnabled(enabledModules, 'carrier_intel')

  const [provider, setProvider] = useState('searates')
  const [shippingType, setShippingType] = useState('FCL')
  const [origin, setOrigin] = useState(enquiry?.originPort || enquiry?.pol || '')
  const [destination, setDestination] = useState(enquiry?.destinationPort || enquiry?.pod || '')
  const [weight, setWeight] = useState(enquiry?.chargeableWeight || enquiry?.grossWeight || '')
  const [loading, setLoading] = useState(false)
  const [quotes, setQuotes] = useState([])
  const [schedules, setSchedules] = useState([])
  const [message, setMessage] = useState('')
  const [bookQuoteId, setBookQuoteId] = useState('')
  const bookHidden = isStagingSoftHide()

  if (!isApiMode() || !carrierOn || !enquiry?.id) return null

  function searchRates() {
    if (!origin.trim() || !destination.trim()) {
      toast.error('Origin and destination required')
      return
    }
    setLoading(true)
    setMessage('')
    void (async () => {
      try {
        const data = await crmApi.apiRatesSearch({
          provider,
          shippingType: provider === 'searates' ? shippingType : 'AIR',
          origin: origin.trim(),
          destination: destination.trim(),
          weight: weight === '' ? null : Number(weight),
          enquiryId: enquiry.id,
        })
        setQuotes(data?.quotes || [])
        setMessage(
          data?.status === 'not_configured'
            ? data.message || 'Provider not configured'
            : data?.cached
              ? 'Cached rates'
              : data?.message || '',
        )
        if (data?.status === 'ok' && !(data.quotes || []).length) {
          toast.message('No rates returned')
        } else if (data?.status === 'ok') {
          toast.success(`${(data.quotes || []).length} rate option(s)`)
        } else if (data?.status === 'not_configured') {
          toast.message(data.message || 'Not configured')
        } else if (data?.status === 'error') {
          toast.error(data.message || 'Rate search failed')
        }
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Rate search failed')
      } finally {
        setLoading(false)
      }
    })()
  }

  function loadSchedules() {
    if (!origin.trim() || !destination.trim()) {
      toast.error('Origin and destination required')
      return
    }
    setLoading(true)
    void (async () => {
      try {
        const data = await crmApi.apiCargoAiSchedules({
          origin: origin.trim(),
          destination: destination.trim(),
          enquiryId: enquiry.id,
        })
        setSchedules(data?.schedules || [])
        if (data?.status === 'not_configured') {
          toast.message(data.message || 'CargoAi not configured')
        } else if (data?.status === 'error') {
          toast.error(data.message || 'Schedule search failed')
        } else {
          toast.success(`${(data.schedules || []).length} schedule(s)`)
        }
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Schedule search failed')
      } finally {
        setLoading(false)
      }
    })()
  }

  function bookSelected() {
    if (!bookQuoteId.trim()) {
      toast.error('Enter a CargoAi quote id to book')
      return
    }
    if (!window.confirm('Confirm CargoAi booking? This creates a live air booking.')) return
    setLoading(true)
    void (async () => {
      try {
        const data = await crmApi.apiCargoAiBook({
          quoteId: bookQuoteId.trim(),
          confirm: true,
          enquiryId: enquiry.id,
        })
        if (data?.providerResult?.status === 'ok') {
          toast.success(`Booked${data.booking?.awbNumber ? `: AWB ${data.booking.awbNumber}` : ''}`)
        } else {
          toast.error(data?.providerResult?.message || 'Booking failed')
        }
      } catch (e) {
        toast.error(e?.response?.data?.detail || e?.message || 'Booking failed')
      } finally {
        setLoading(false)
      }
    })()
  }

  return (
    <Card title="Market rates" subtitle="Indicative assist — confirm amounts on the quotation. Never auto-books." accent="from-sky-600 to-slate-800">
      <div className="grid max-w-3xl gap-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Provider" htmlFor="mr-provider">
            <Select id="mr-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="searates">SeaRates (indicative)</option>
              <option value="cargoai">CargoAi (live air)</option>
            </Select>
          </FormField>
          {provider === 'searates' ? (
            <FormField label="Mode" htmlFor="mr-mode">
              <Select id="mr-mode" value={shippingType} onChange={(e) => setShippingType(e.target.value)}>
                <option value="FCL">FCL</option>
                <option value="LCL">LCL</option>
                <option value="AIR">AIR</option>
              </Select>
            </FormField>
          ) : null}
          <FormField label="Origin" htmlFor="mr-origin">
            <Input id="mr-origin" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="CNSHA / SIN" />
          </FormField>
          <FormField label="Destination" htmlFor="mr-dest">
            <Input id="mr-dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="NLRTM / FRA" />
          </FormField>
        </div>
        <FormField label="Weight (optional)" htmlFor="mr-weight">
          <Input id="mr-weight" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="kg" />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="primary" disabled={loading} onClick={searchRates}>
            {loading ? 'Searching…' : 'Search rates'}
          </Button>
          {provider === 'cargoai' ? (
            <Button type="button" variant="outline" disabled={loading} onClick={loadSchedules}>
              Air schedules
            </Button>
          ) : null}
        </div>
        {message ? <p className="text-xs text-slate-500">{message}</p> : null}
        {quotes.length ? (
          <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-700">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-3 py-2">Carrier</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Transit</th>
                  <th className="px-3 py-2">Quote id</th>
                </tr>
              </thead>
              <tbody>
                {quotes.map((q, i) => (
                  <tr key={q.quoteId || i} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-2">{q.label || q.carrier || '—'}</td>
                    <td className="px-3 py-2">{q.mode || '—'}</td>
                    <td className="px-3 py-2">
                      {q.totalAmount != null ? `${q.currency || ''} ${q.totalAmount}` : '—'}
                    </td>
                    <td className="px-3 py-2">{q.transitDays != null ? `${q.transitDays}d` : '—'}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {q.quoteId ? (
                        <button
                          type="button"
                          className="text-[var(--color-va-blue)] underline"
                          onClick={() => setBookQuoteId(q.quoteId)}
                        >
                          {q.quoteId}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {schedules.length ? (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {schedules.length} schedule row(s) returned — use rates search for bookable quotes.
          </p>
        ) : null}
        {provider === 'cargoai' && !bookHidden ? (
          <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <FormField label="Book quote id (explicit confirm)" htmlFor="mr-book">
              <Input id="mr-book" value={bookQuoteId} onChange={(e) => setBookQuoteId(e.target.value)} />
            </FormField>
            <Button type="button" variant="outline" disabled={loading} onClick={bookSelected}>
              Book with confirm
            </Button>
          </div>
        ) : provider === 'cargoai' && bookHidden ? (
          <p className="border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700">
            Live CargoAi booking is disabled in this environment — copy rates into a quotation instead.
          </p>
        ) : null}
      </div>
    </Card>
  )
}
