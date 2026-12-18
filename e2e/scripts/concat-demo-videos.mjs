/**
 * Concatenate stakeholder demo chapter videos (Playwright .webm) into one file via ffmpeg.
 *
 * Usage (after npm run test:e2e:demo):
 *   npm run test:e2e:demo:concat
 *   node e2e/scripts/concat-demo-videos.mjs [output.mp4]
 *
 * Requires ffmpeg on PATH. Searches test-results/ for chapter webms in narrative order.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '../..')
const resultsDir = path.join(root, 'test-results')
const outFile = path.resolve(process.argv[2] || path.join(root, 'demo-stakeholder-tour.mp4'))

/** Match Playwright output folder names containing these substrings (chapter order). */
const CHAPTER_ORDER = [
  '01-opening',
  '02-admin',
  '03-sales',
  '04-pricing',
  '05-boss',
  '06-client',
  '07-platform',
]

function findVideos() {
  if (!fs.existsSync(resultsDir)) return []
  /** @type {{ chapter: string, file: string }[]} */
  const found = []
  for (const chapter of CHAPTER_ORDER) {
    const dirs = fs.readdirSync(resultsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    const match = dirs.find((d) => d.name.toLowerCase().includes(chapter))
    if (!match) continue
    const dirPath = path.join(resultsDir, match.name)
    const video = fs
      .readdirSync(dirPath)
      .find((f) => f.endsWith('.webm') || f.endsWith('.mp4'))
    if (video) found.push({ chapter, file: path.join(dirPath, video) })
  }
  return found
}

function requireFfmpeg() {
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', shell: true })
  if (probe.status !== 0) {
    console.error('ffmpeg not found on PATH. Install ffmpeg, then re-run.')
    process.exit(1)
  }
}

const videos = findVideos()
if (!videos.length) {
  console.error(
    `No chapter videos found under ${resultsDir}.\n` +
      'Run: npm run test:e2e:demo\n' +
      'Expected folder names containing: ' +
      CHAPTER_ORDER.join(', '),
  )
  process.exit(1)
}

requireFfmpeg()

const listPath = path.join(resultsDir, 'demo-concat-list.txt')
const listBody = videos.map((v) => `file '${v.file.replace(/\\/g, '/')}'`).join('\n')
fs.writeFileSync(listPath, listBody, 'utf8')

console.log('Concatenating chapters:')
for (const v of videos) console.log(`  ${v.chapter} → ${v.file}`)

const result = spawnSync(
  'ffmpeg',
  ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outFile],
  { stdio: 'inherit', shell: true },
)

if (result.status !== 0) {
  // Re-encode fallback (webm mix / codec mismatch)
  console.warn('Stream copy failed; retrying with re-encode…')
  const retry = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      outFile,
    ],
    { stdio: 'inherit', shell: true },
  )
  if (retry.status !== 0) process.exit(retry.status ?? 1)
}

console.log(`Wrote ${outFile}`)
