// Uniswap-v3 / GnoSwap tick math in floating point, for display only.
// On-chain truth is p/gimbal/math.gno (Q64.96 integer math).

export const price = (tick: number) => Math.pow(1.0001, tick)
export const priceRange = (lower: number, upper: number, digits = 3) =>
  `${price(lower).toFixed(digits)} – ${price(upper).toFixed(digits)} GNS`

// Ticks are logarithmic. The symmetric ± label is a log half-width, rounded to 0.1%.
export const bandPercent = (lower: number, upper: number) =>
  (50 * Math.log(price(upper) / price(lower))).toFixed(1)

const sqrtP = (tick: number) => Math.pow(1.0001, tick / 2)

/** Share of position value held as token0 (wugnot), valued in token1 at spot. */
export function wugnotShare(spot: number, lower: number, upper: number) {
  if (spot < lower) return 1
  if (spot >= upper) return 0
  const s = sqrtP(spot), a = sqrtP(lower), b = sqrtP(upper)
  const v0 = (s * (b - s)) / b // amount0 * P per unit liquidity
  const v1 = s - a
  return v0 / (v0 + v1)
}

/** Liquidity multiplier of a [lower, upper) band versus full-range, same capital. */
export const capitalEfficiency = (lower: number, upper: number) =>
  1 / (1 - Math.pow(1.0001, -(upper - lower) / 4))

export const alignTickFloor = (v: number, s: number) => Math.floor(v / s) * s

/** Mirror of band() in p/gimbal/policy.gno. Returns [lower, upper, shouldMove]. */
export function band(
  spot: number, twap: number, spacing: number, lo: number, hi: number,
  width: number, trigger: number, skew: number,
): [number, number, boolean] {
  if (lo < hi) {
    const d = Math.abs(2 * spot - lo - hi)
    if (100 * d < trigger * (hi - lo)) return [lo, hi, false]
  }
  const size = 2 * width
  let above = size / 2
  if (spot - twap >= spacing) above = Math.trunc((size * skew) / 10000)
  if (twap - spot >= spacing) above = size - Math.trunc((size * skew) / 10000)
  const l = alignTickFloor(spot - (size - above), spacing)
  const h = -alignTickFloor(-(spot + above), spacing)
  return [l, h, l !== lo || h !== hi]
}

/** Strategy Studio template: a volatility-adaptive range. Not in the deployed package; a realm can register it as its own policy. */
export function computeAdaptiveRange(
  spot: number, twap: number, spacing: number, lo: number, hi: number,
  minWidth = 300, maxWidth = 1200, volMultiplier = 6, trigger = 60,
): [number, number, boolean] {
  const dev = Math.abs(spot - twap)
  const width = Math.min(Math.max(minWidth + dev * volMultiplier, minWidth), Math.max(maxWidth, minWidth))
  return band(spot, twap, spacing, lo, hi, width, trigger, 5000)
}

// Defaults from p/gimbal/policy.gno and r/gimbal_momentum/momentum.gno: [halfWidth, triggerPct, skewBps].
const POLICIES: Record<string, [number, number, number]> = {
  'tight-fee': [300, 60, 5000],
  'wide-passive': [1800, 85, 5000],
  'narrow-band': [120, 50, 5000],
  'demo-band': [120, 50, 5000], // narrow-band's name on onyx-1
  'asymmetric-trend': [600, 65, 7000],
  'dao-momentum-240': [240, 55, 6500],
}
export const policyParams = (name: string) => POLICIES[name] ?? POLICIES['tight-fee']

export function computeRange(policy: string, spot: number, twap: number, lo: number, hi: number, spacing = 60) {
  if (policy === 'volatility-adaptive') return computeAdaptiveRange(spot, twap, spacing, lo, hi)
  const [w, t, s] = policyParams(policy)
  return band(spot, twap, spacing, lo, hi, w, t, s)
}
