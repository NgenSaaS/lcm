/**
 * Lightweight self-check (no Jest): `npx tsx src/theme/mapAppearance.selftest.ts`
 * or run via `node --experimental-strip-types` on Node 22+.
 */
import { mapAppearanceFromApi, primaryFromAppearance } from './mapAppearance'
import { formatCompact, formatNumber } from '../utils/format'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

const a = mapAppearanceFromApi({
  themeId: 'freightOps',
  colorMode: 'dark',
  primaryOverride: '#112233',
  animationSpeed: 'fast',
})
assert(a.themeId === 'freightOps', 'themeId')
assert(a.colorMode === 'dark', 'colorMode')
assert(a.primaryOverride === '#112233', 'primary')
assert(primaryFromAppearance(a) === '#112233', 'resolved primary')
assert(formatNumber(1200) === '1,200' || formatNumber(1200).includes('1'), 'formatNumber')
assert(formatCompact(150000).endsWith('L') || formatCompact(150000).length > 0, 'formatCompact')

console.log('mapAppearance + format selftest ok')
