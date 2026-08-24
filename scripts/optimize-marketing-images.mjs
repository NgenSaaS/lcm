#!/usr/bin/env node
/**
 * Post-process Playwright captures → WebP/PNG marketing assets.
 * Input:  artifacts/marketing-capture/*.png
 * Output: public/images/marketing/{product,features,hero-app.*,og-share.png}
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
const FEATURES_OUT = path.join(OUT_ROOT, 'features')

const PRODUCT_IDS = ['enquiries', 'quotations', 'invoices', 'clients', 'portal']
const FEATURE_MAP = [
  { id: 'capture-rfq', source: 'enquiries' },
  { id: 'price-quote', source: 'quotations' },
  { id: 'invoice-collect', source: 'invoices' },
  { id: 'shipper-portal', source: 'portal' },
]

const WIDTH_1X = 1440
const HEIGHT_1X = 900

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

async function resizeShot(inputPath, width, height) {
  return sharp(inputPath)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

async function writeWebpPair(baseName, pngBuffer, outDir) {
  const webp1x = await sharp(pngBuffer).webp({ quality: 82 }).toBuffer()
  const webp2x = await sharp(pngBuffer).resize(WIDTH_1X * 2, HEIGHT_1X * 2, { fit: 'cover' }).webp({ quality: 78 }).toBuffer()
  fs.writeFileSync(path.join(outDir, `${baseName}.webp`), webp1x)
  fs.writeFileSync(path.join(outDir, `${baseName}@2x.webp`), webp2x)
  fs.writeFileSync(path.join(outDir, `${baseName}.png`), pngBuffer)
}

async function writeFeatureCrop(sourceBuffer, outName) {
  const meta = await sharp(sourceBuffer).metadata()
  const w = meta.width || WIDTH_1X
  const h = meta.height || HEIGHT_1X
  const cropW = Math.min(w, Math.round(h * (4 / 3)))
  const cropH = Math.min(h, Math.round(cropW * (3 / 4)))
  const left = Math.max(0, Math.round((w - cropW) / 2))
  const top = Math.max(0, Math.round((h - cropH) / 3))
  const cropped = await sharp(sourceBuffer)
    .extract({ left, top, width: cropW, height: cropH })
    .webp({ quality: 80 })
    .toBuffer()
  fs.writeFileSync(path.join(FEATURES_OUT, `${outName}.webp`), cropped)
}

async function composeOgShare(enquiriesBuffer) {
  const W = 1200
  const H = 630
  const leftPanel = await sharp(enquiriesBuffer)
    .resize(Math.round(W * 0.58), H, { fit: 'cover', position: 'left' })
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
  ensureDir(FEATURES_OUT)

  const missing = PRODUCT_IDS.filter((id) => !fs.existsSync(path.join(IN_DIR, `${id}.png`)))
  if (missing.length) {
    console.error(`Missing raw captures: ${missing.join(', ')}`)
    console.error(`Run npm run marketing:capture first (input dir: ${IN_DIR})`)
    if (missing.includes('portal') && missing.length === 1) {
      console.warn('Portal-only missing — copying quotations as fallback (re-capture with portal creds).')
      fs.copyFileSync(
        path.join(IN_DIR, 'quotations.png'),
        path.join(IN_DIR, 'portal.png'),
      )
    } else if (missing.length) {
      process.exit(1)
    }
  }

  for (const id of PRODUCT_IDS) {
    const raw = path.join(IN_DIR, `${id}.png`)
    if (!fs.existsSync(raw)) continue
    const pngBuffer = await resizeShot(raw, WIDTH_1X, HEIGHT_1X)
    await writeWebpPair(id, pngBuffer, PRODUCT_OUT)
    console.log(`product/${id}.webp`)
  }

  for (const feat of FEATURE_MAP) {
    const src = path.join(IN_DIR, `${feat.source}.png`)
    if (!fs.existsSync(src)) continue
    const buf = await resizeShot(src, WIDTH_1X, HEIGHT_1X)
    await writeFeatureCrop(buf, feat.id)
    console.log(`features/${feat.id}.webp`)
  }

  const heroRaw = path.join(IN_DIR, 'hero-app.png')
  if (fs.existsSync(heroRaw)) {
    const heroBuf = await resizeShot(heroRaw, WIDTH_1X, HEIGHT_1X)
    fs.writeFileSync(path.join(OUT_ROOT, 'hero-app.webp'), await sharp(heroBuf).webp({ quality: 80 }).toBuffer())
    fs.writeFileSync(
      path.join(OUT_ROOT, 'hero-app@2x.webp'),
      await sharp(heroBuf).resize(WIDTH_1X * 2, HEIGHT_1X * 2, { fit: 'cover' }).webp({ quality: 76 }).toBuffer(),
    )
    fs.writeFileSync(path.join(OUT_ROOT, 'hero-app.png'), heroBuf)
    console.log('hero-app.webp')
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
