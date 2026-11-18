import { LocationSelectWithAdd } from '../../components/locations/LocationSelectWithAdd'
import { CityInputWithAdd } from '../../components/locations/CityInputWithAdd'
import { PortCodeInputWithAdd } from '../../components/locations/PortCodeInputWithAdd'
import { FormField } from '../../components/forms/FormField'
import { Select } from '../../components/ui/Select'
import { Textarea } from '../../components/ui/Textarea'
import { PICKUP_DELIVERY_TYPES } from './enquiryShared'
import {
  addCustomCityAsync,
  addCustomCountry,
  addCustomStateAsync,
} from '../../services/locationRegistry'
import { toast } from 'sonner'

/** Origin + destination fields (formerly §4), embedded in Cargo details. */
export function FreightOriginDestinationSection({
  form,
  setForm,
  setField,
  templateUi,
  countryOptions,
  originStateOptions,
  destStateOptions,
  originCitySuggestions,
  destCitySuggestions,
  originPortOpts,
  destPortOpts,
  setOriginCountry,
  setDestCountry,
  refresh,
}) {
  return (
    <>
      <section className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Origin</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Choose country, then state and city. Add a port or city if it is missing.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <LocationSelectWithAdd
            id="originCountry"
            label="Country"
            value={form.originCountry}
            onChange={setOriginCountry}
            options={countryOptions}
            placeholder="Select country…"
            addTitle="Add country"
            addInputLabel="Country name"
            onAddCustom={async (name) => {
              const r = addCustomCountry(name)
              if (!r) return false
              refresh()
              setForm((f) => ({
                ...f,
                originCountry: r.code,
                originState: '',
                originCity: '',
                originPortCode: '',
              }))
              return true
            }}
          />
          <LocationSelectWithAdd
            id="originState"
            label="State / province"
            value={form.originState}
            onChange={(v) => setField('originState', v)}
            options={originStateOptions}
            placeholder={form.originCountry ? 'Select state…' : 'Select country first'}
            addTitle="Add state / province"
            addInputLabel="State or province name"
            disabled={!form.originCountry}
            onAddCustom={
              form.originCountry
                ? async (name) => {
                    try {
                      const r = await addCustomStateAsync(form.originCountry, name)
                      if (!r) {
                        toast.error('Could not add state (empty, missing country, or duplicate)')
                        return false
                      }
                      refresh()
                      setField('originState', r.name)
                      toast.success('State added')
                      return true
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || e?.message || 'Failed to add state')
                      return false
                    }
                  }
                : undefined
            }
          />
          <CityInputWithAdd
            id="originCity"
            label="City"
            value={form.originCity}
            onChange={(v) => setField('originCity', v)}
            suggestions={originCitySuggestions}
            disabled={!form.originCountry}
            onAddCustom={
              form.originCountry
                ? async (cityName) => {
                    try {
                      const r = await addCustomCityAsync(form.originCountry, cityName)
                      if (!r) {
                        toast.error('Could not add city (empty, missing country, or duplicate)')
                        return false
                      }
                      refresh()
                      setField('originCity', cityName)
                      toast.success('City added')
                      return true
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || e?.message || 'Failed to add city')
                      return false
                    }
                  }
                : undefined
            }
          />
          <PortCodeInputWithAdd
            id="originPortCode"
            label={templateUi.originPortLabel}
            hint="Sea: 5-letter port code, e.g. INNSA (Nhava Sheva). Air: 3-letter airport code, e.g. MAA (Chennai)."
            value={form.originPortCode}
            onChange={(v) => setField('originPortCode', v)}
            portOptions={originPortOpts}
            countryCode={form.originCountry}
            onRefresh={refresh}
            disabled={!form.originCountry}
          />
          <FormField label="Pickup type" htmlFor="pickupType">
            <Select id="pickupType" value={form.pickupType} onChange={(e) => setField('pickupType', e.target.value)}>
              {PICKUP_DELIVERY_TYPES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Pickup address" htmlFor="pickupAddress">
              <Textarea id="pickupAddress" rows={2} value={form.pickupAddress} onChange={(e) => setField('pickupAddress', e.target.value)} />
            </FormField>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Destination</p>
        <div className="grid gap-4 md:grid-cols-2">
          <LocationSelectWithAdd
            id="destCountry"
            label="Country"
            value={form.destCountry}
            onChange={setDestCountry}
            options={countryOptions}
            placeholder="Select country…"
            addTitle="Add country"
            addInputLabel="Country name"
            onAddCustom={async (name) => {
              const r = addCustomCountry(name)
              if (!r) return false
              refresh()
              setForm((f) => ({
                ...f,
                destCountry: r.code,
                destState: '',
                destCity: '',
                destPortCode: '',
              }))
              return true
            }}
          />
          <LocationSelectWithAdd
            id="destState"
            label="State / province"
            value={form.destState}
            onChange={(v) => setField('destState', v)}
            options={destStateOptions}
            placeholder={form.destCountry ? 'Select state…' : 'Select country first'}
            addTitle="Add state / province"
            addInputLabel="State or province name"
            disabled={!form.destCountry}
            onAddCustom={
              form.destCountry
                ? async (name) => {
                    try {
                      const r = await addCustomStateAsync(form.destCountry, name)
                      if (!r) {
                        toast.error('Could not add state (empty, missing country, or duplicate)')
                        return false
                      }
                      refresh()
                      setField('destState', r.name)
                      toast.success('State added')
                      return true
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || e?.message || 'Failed to add state')
                      return false
                    }
                  }
                : undefined
            }
          />
          <CityInputWithAdd
            id="destCity"
            label="City"
            value={form.destCity}
            onChange={(v) => setField('destCity', v)}
            suggestions={destCitySuggestions}
            disabled={!form.destCountry}
            onAddCustom={
              form.destCountry
                ? async (name) => {
                    try {
                      const r = await addCustomCityAsync(form.destCountry, name)
                      if (!r) {
                        toast.error('Could not add city (empty, missing country, or duplicate)')
                        return false
                      }
                      refresh()
                      setField('destCity', name)
                      toast.success('City added')
                      return true
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || e?.message || 'Failed to add city')
                      return false
                    }
                  }
                : undefined
            }
          />
          <PortCodeInputWithAdd
            id="destPortCode"
            label={templateUi.destPortLabel}
            hint="Sea: 5-letter port code. Air: 3-letter airport code."
            value={form.destPortCode}
            onChange={(v) => setField('destPortCode', v)}
            portOptions={destPortOpts}
            countryCode={form.destCountry}
            onRefresh={refresh}
            disabled={!form.destCountry}
          />
          <FormField label="Delivery type" htmlFor="deliveryType">
            <Select id="deliveryType" value={form.deliveryType} onChange={(e) => setField('deliveryType', e.target.value)}>
              {PICKUP_DELIVERY_TYPES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Delivery address" htmlFor="deliveryAddress">
              <Textarea
                id="deliveryAddress"
                rows={2}
                value={form.deliveryAddress}
                onChange={(e) => setField('deliveryAddress', e.target.value)}
              />
            </FormField>
          </div>
        </div>
      </section>
    </>
  )
}
