# Bulk import sample workbooks

Ready-to-upload `.xlsx` files for testing **Import → Upload** (`/import/upload`).

## Upload order (required)

1. `bulk_import_sample_clients.xlsx`
2. `bulk_import_sample_enquiries.xlsx` — `clientId` accepts **email** or record id; `enquiryId` auto-generated if blank
3. `bulk_import_sample_quotations.xlsx` — replace `<ENQ-from-step-2>` with the **ENQ-…** code from step 2
4. `bulk_import_sample_invoices.xlsx` — replace `<Q-from-step-3>` with the **Q-…** code from step 3
5. `bulk_import_sample_bl.xlsx` — replace `<INV-from-step-4>` with the **INV-…** code from step 4

After each import, open **Import jobs** or the entity list to copy the generated business refs for the next file.

## Reference columns

| Entity | How to link |
|--------|-------------|
| Enquiry | `clientId` = client email or id |
| Quotation | `enquiryRef` = ENQ-… or enquiry record id |
| Invoice | `quoteRef` = Q-… or quote record id; `clientId` = email or id |
| BL | `invoiceRef` = INV-… or invoice record id (tracking id auto-generated on shipment) |

## Regenerate

```bash
python backend/scripts/generate_bulk_import_samples.py
```
