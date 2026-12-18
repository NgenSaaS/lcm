#!/usr/bin/env node
/**
 * Post-process Playwright captures → WebP/PNG product assets + OG share.
 * Input:  artifacts/marketing-capture/{enquiries,quotations,invoices,clients}.png
 * Output: public/images/marketing/product/* + og-share.png
 * (Hero backdrop + services cards use atmospheric JPEGs — not generated here.)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const IN_DIR = path.resolve(process.env.CAPTURE_RAW_DIR || path.join(ROOT, 'artifacts/marketing-capture'))
const OUT_ROOT = path.join(ROOT, 'public/images/marketing')
const PRODUCT_OUT = path.join(OUT_ROOT, 'product')

const REQUIRED_IDS = ['enquiries', 'quotations', 'invoices', 'clients']
const OPTIONAL_IDS = ['portal']

const WIDTH_1X = 1440
const HEIGHT_1X = 900

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

async function resizeShot(inputPath, width, height) {
  return sharp(inputPath)
    .resize(width, height, { fit: 'cover', position: 'north' })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

async function writeWebpPair(baseName, pngBuffer, outDir) {
  const webp1x = await sharp(pngBuffer).webp({ quality: 82 }).toBuffer()
  const webp2x = await sharp(pngBuffer)
    .resize(WIDTH_1X * 2, HEIGHT_1X * 2, { fit: 'cover', position: 'north' })
    .webp({ quality: 78 })
    .toBuffer()
  fs.writeFileSync(path.join(outDir, `${baseName}.webp`), webp1x)
  fs.writeFileSync(path.join(outDir, `${baseName}@2x.webp`), webp2x)
  fs.writeFileSync(path.join(outDir, `${baseName}.png`), pngBuffer)
}

async function composeOgShare(enquiriesBuffer) {
  const W = 1200
  const H = 630
  const leftPanel = await sharp(enquiriesBuffer)
    .resize(Math.round(W * 0.58), H, { fit: 'cover', position: 'northwest' })
    .toBuffer()

  const logoPath = path.join(ROOT, 'public/images/brand/logo-horizontal.png')
  const logo = fs.existsSync(logoPath)
    ? await sharp(logoPath).resize(280).png().toBuffer()
    : null

  const bg = sharp({
    create: {
      width: W,
      height: H,
      channels: 4,
      background: { r: 15, g: 23, b: 42, alpha: 1 },
    },
  })

  const composites = [{ input: leftPanel, left: 0, top: 0 }]
  if (logo) {
    composites.push({ input: logo, left: Math.round(W * 0.62), top: 80 })
  }

  const titleSvg = Buffer.from(`
    <svg width="420" height="200" xmlns="http://www.w3.org/2000/svg">
      <text x="0" y="36" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#ffffff">NgenSaaS</text>
      <text x="0" y="72" font-family="Arial, sans-serif" font-size="16" fill="#93c5fd">Logistics CRM for freight forwarders</text>
      <text x="0" y="108" font-family="Arial, sans-serif" font-size="14" fill="#cbd5e1">Enquiry → quote → invoice → client portal</text>
    </svg>
  `)
  composites.push({ input: titleSvg, left: Math.round(W * 0.62), top: logo ? 180 : 100 })

  await bg.composite(composites).png().toFile(path.join(OUT_ROOT, 'og-share.png'))
}

async function main() {
  ensureDir(PRODUCT_OUT)

  const missing = REQUIRED_IDS.filter((id) => !fs.existsSync(path.join(IN_DIR, `${id}.png`)))
  if (missing.length) {
    console.error(`Missing raw captures: ${missing.join(', ')}`)
    console.error(`Run npm run marketing:capture first (input dir: ${IN_DIR})`)
    process.exit(1)
  }

  for (const id of [...REQUIRED_IDS, ...OPTIONAL_IDS]) {
    const raw = path.join(IN_DIR, `${id}.png`)
    if (!fs.existsSync(raw)) {
      console.log(`skip optional ${id}`)
      continue
    }
    const pngBuffer = await resizeShot(raw, WIDTH_1X, HEIGHT_1X)
    await writeWebpPair(id, pngBuffer, PRODUCT_OUT)
    console.log(`product/${id}.webp`)
  }

  const enquiriesRaw = path.join(IN_DIR, 'enquiries.png')
  if (fs.existsSync(enquiriesRaw)) {
    const buf = await resizeShot(enquiriesRaw, WIDTH_1X, HEIGHT_1X)
    await composeOgShare(buf)
    console.log('og-share.png')
  }

  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
