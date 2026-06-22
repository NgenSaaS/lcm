import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Textarea } from '../../components/ui/Textarea'
import { FormField } from '../../components/forms/FormField'
import { CARGO_CATEGORIES } from './enquiryShared'
import {
  FreightModeSection,
  FreightRouteBannerSection,
  FreightCargoLinesSection,
  FreightServicesAndValiditySection,
} from './FreightDeskEnquiryChrome'
import { FreightOriginDestinationSection } from './FreightOriginDestinationSection'

/** Cargo details — route, locations, cargo lines, services, and classification (§2). */
export function EnquiryCargoDetailsCard({
  sectionNum,
  form,
  setForm,
  templateUi,
  sectionAccent,
  setField,
  locationCtx,
  errors,
}) {
  return (
    <Card
      tone="freight"
      title={`${sectionNum}. Cargo details`}
      subtitle="Route, origin & destination, mode, line cargo, services, then HS code and classification — line totals roll up on save."
      accent={sectionAccent}
    >
      <div className="mb-8 space-y-8 border-b border-slate-200 pb-8 dark:border-slate-700">
        <section className="space-y-4">
          <FreightModeSection form={form} setForm={setForm} modeTypeHint={templateUi.modeTypeHint} />
        </section>
        <FreightRouteBannerSection form={form} />
        {locationCtx ? (
          <FreightOriginDestinationSection
            form={form}
            setForm={setForm}
            setField={setField}
            templateUi={templateUi}
            {...locationCtx}
          />
        ) : null}
        <section className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Cargo lines</p>
          <FreightCargoLinesSection
            form={form}
            setForm={setForm}
            commodityError={errors?.commodityDescription}
          />
        </section>
        <FreightServicesAndValiditySection form={form} setForm={setForm} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <FormField label="HS code" htmlFor="hsCode">
          <Input id="hsCode" value={form.hsCode} onChange={(e) => setField('hsCode', e.target.value)} />
        </FormField>
        <FormField label="Cargo type" htmlFor="cargoCategory">
          <Select id="cargoCategory" value={form.cargoCategory} onChange={(e) => setField('cargoCategory', e.target.value)}>
            {CARGO_CATEGORIES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </FormField>
        {templateUi.showAirImportExtras ? (
          <FormField label="Weight per package (kg)" htmlFor="weightPerPackageKg">
            <Input
              id="weightPerPackageKg"
              type="number"
              min="0"
              step="0.01"
              value={form.weightPerPackageKg}
              onChange={(e) => setField('weightPerPackageKg', e.target.value)}
            />
          </FormField>
        ) : null}
        {templateUi.showDimensionsText ? (
          <div className="md:col-span-2">
            <FormField
              label="Dimensions (as stated)"
              htmlFor="dimensionsDescription"
              hint="Optional shipment-level note alongside per-line dimensions in the grid."
            >
              <Textarea
                id="dimensionsDescription"
                rows={2}
                value={form.dimensionsDescription}
                onChange={(e) => setField('dimensionsDescription', e.target.value)}
              />
            </FormField>
          </div>
        ) : null}
        {templateUi.showGrossWeightTons ? (
          <FormField label="Gross weight (metric tons)" htmlFor="grossWeightTons" hint="Optional; Excel-style weight in tons.">
            <Input
              id="grossWeightTons"
              type="number"
              min="0"
              step="0.001"
              value={form.grossWeightTons}
              onChange={(e) => setField('grossWeightTons', e.target.value)}
            />
          </FormField>
        ) : null}
        <FormField label="Net weight (kg)" htmlFor="netWeightKg">
          <Input id="netWeightKg" type="number" min="0" step="0.01" value={form.netWeightKg} onChange={(e) => setField('netWeightKg', e.target.value)} />
        </FormField>
        <div className="md:col-span-2">
          <FormField label="Remarks" htmlFor="enquiryRemarks" hint="General enquiry remarks (Excel REMARKS).">
            <Textarea id="enquiryRemarks" rows={2} value={form.enquiryRemarks} onChange={(e) => setField('enquiryRemarks', e.target.value)} />
          </FormField>
        </div>
      </div>
    </Card>
  )
}
