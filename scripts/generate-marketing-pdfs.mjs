/**
 * Generate themed marketing PDFs into public/resources/.
 * Run: node scripts/generate-marketing-pdfs.mjs
 *
 * Uses a minimal PDF writer (Helvetica) so we do not add a PDF dependency.
 * Colors match theme tokens: primary #2563eb, danger #dc2626, slate text.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'public', 'resources')

const PRIMARY = [0.145, 0.388, 0.922] // #2563eb
const DANGER = [0.863, 0.149, 0.149] // #dc2626
const SLATE = [0.059, 0.09, 0.165] // #0f172a
const MUTED = [0.28, 0.33, 0.41] // slate-600
const WHITE = [1, 1, 1]

function pdfEscape(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/)
  const lines = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length > maxChars && cur) {
      lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

function buildPdf(doc) {
  const pageWidth = 612
  const pageHeight = 792
  const margin = 54
  const contentWidth = pageWidth - margin * 2
  const maxChars = 86
  const accent = doc.accent === 'danger' ? DANGER : PRIMARY

  /** @type {string[]} */
  const pagesContent = []
  let ops = []
  let y = pageHeight - margin

  const flushPage = () => {
    pagesContent.push(ops.join('\n'))
    ops = []
    y = pageHeight - margin
  }

  const ensureSpace = (need) => {
    if (y - need < margin + 36) flushPage()
  }

  const fillRect = (x, yy, w, h, rgb) => {
    ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`)
    ops.push(`${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)
  }

  const textAt = (x, yy, size, rgb, str, font = 'F1') => {
    ops.push('BT')
    ops.push(`/${font} ${size} Tf`)
    ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`)
    ops.push(`${x.toFixed(2)} ${yy.toFixed(2)} Td`)
    ops.push(`(${pdfEscape(str)}) Tj`)
    ops.push('ET')
  }

  // Header stripe (half red / half blue)
  fillRect(0, pageHeight - 10, pageWidth / 2, 10, DANGER)
  fillRect(pageWidth / 2, pageHeight - 10, pageWidth / 2, 10, PRIMARY)
  y = pageHeight - 36

  fillRect(margin, y - 28, 28, 28, accent)
  textAt(margin + 8, y - 20, 14, WHITE, '■', 'F2')
  textAt(margin + 40, y - 8, 9, accent, 'LOGISTICS CRM  ·  RESOURCE', 'F2')
  textAt(margin + 40, y - 26, 20, SLATE, doc.title, 'F2')
  y -= 52
  textAt(margin, y, 11, MUTED, doc.subtitle)
  y -= 18
  fillRect(margin, y, 48, 3, accent)
  y -= 22

  for (const line of wrapText(doc.abstract, maxChars)) {
    ensureSpace(14)
    textAt(margin, y, 10, MUTED, line)
    y -= 13
  }
  y -= 10

  for (const section of doc.sections) {
    ensureSpace(40)
    textAt(margin, y, 13, SLATE, section.heading, 'F2')
    y -= 8
    fillRect(margin, y, 36, 2, accent)
    y -= 16

    for (const p of section.body || []) {
      for (const line of wrapText(p, maxChars)) {
        ensureSpace(14)
        textAt(margin, y, 10, MUTED, line)
        y -= 13
      }
      y -= 6
    }

    for (const b of section.bullets || []) {
      const lines = wrapText(b, maxChars - 4)
      ensureSpace(14 * lines.length + 4)
      lines.forEach((line, i) => {
        textAt(margin, y, 10, accent, i === 0 ? '—' : ' ')
        textAt(margin + 14, y, 10, MUTED, line)
        y -= 13
      })
      y -= 2
    }
    y -= 10
  }

  ensureSpace(40)
  fillRect(margin, y - 50, contentWidth, 56, [0.059, 0.09, 0.165])
  textAt(margin + 14, y - 18, 9, PRIMARY, 'NEXT STEP', 'F2')
  textAt(margin + 14, y - 34, 10, WHITE, 'Request a guided demo at saas.tsvhrms.online — trials after review.')
  y -= 70

  textAt(margin, margin - 8, 8, MUTED, `${doc.title}  ·  Logistics CRM  ·  Confidential for prospects`)

  flushPage()

  // Build PDF objects
  const objects = []
  const addObj = (body) => {
    objects.push(body)
    return objects.length
  }

  const fontRegular = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  const contentIds = pagesContent.map((content) => {
    const stream = content
    return addObj(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
    )
  })

  const pageIds = contentIds.map((contentId) =>
    addObj(
      `<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> >>`,
    ),
  )

  // Patch parent kids — we'll set pages object id after we know it
  const kids = pageIds.map((id) => `${id} 0 R`).join(' ')
  const pagesId = addObj(`<< /Type /Pages /Kids [ ${kids} ] /Count ${pageIds.length} >>`)

  // Fix Parent references in page objects
  for (let i = 0; i < pageIds.length; i += 1) {
    const idx = pageIds[i] - 1
    objects[idx] = objects[idx].replace('/Parent 0 0 R', `/Parent ${pagesId} 0 R`)
  }

  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'))
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8')
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n`
  pdf += `startxref\n${xrefPos}\n%%EOF\n`
  return Buffer.from(pdf, 'utf8')
}

async function main() {
  const resourcesUrl = pathToFileURL(path.join(root, 'src/config/marketingResources.js')).href
  const { MARKETING_RESOURCES } = await import(resourcesUrl)

  fs.mkdirSync(outDir, { recursive: true })

  for (const doc of MARKETING_RESOURCES) {
    const fileName = path.basename(doc.pdfHref)
    const outPath = path.join(outDir, fileName)
    const buf = buildPdf(doc)
    fs.writeFileSync(outPath, buf)
    console.log(`Wrote ${outPath} (${buf.length} bytes)`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
