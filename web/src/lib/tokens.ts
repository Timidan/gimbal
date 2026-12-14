import type { Vault } from './api'
import { price } from './clmm'

export type TokenMeta = { symbol: string; logo?: string; name?: string }

let usdTable: Record<string, number> = {}
let usdMainnet = false
/** Called with each snapshot: dollar prices come from GnoSwap's mainnet API. */
export function setUsd(table: Record<string, number> | undefined, chainId: string) { usdTable = table ?? {}; usdMainnet = chainId === 'gnoland-1' }
export const usdPrice = (t: TokenMeta) => usdTable[t.symbol]
export const usdIsMainnet = () => usdMainnet
export function fmtUsd(n: number) {
  if (n === 0) return '$0'
  if (n < 0.01) return '<$0.01'
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1000 ? 2 : 0 })
}

export const GNOT: TokenMeta = { symbol: 'GNOT', logo: '/tokens/gnot.svg', name: "Gno.land's coin" }
export const WUGNOT: TokenMeta = { symbol: 'WUGNOT', logo: '/tokens/wugnot.svg', name: 'GNOT wrapped for GnoSwap' }
export const GNS: TokenMeta = { symbol: 'GNS', logo: '/tokens/gns.svg', name: "GnoSwap's token" }
const KNOWN: Record<string, TokenMeta> = {
  'gno.land/r/gnoland/wugnot.wugnot': GNOT,
  'gno.land/r/gnoswap/gns.GNS': GNS,
}

/** Plain names for the on-chain strategy ids. */
const STRATEGIES: Record<string, string> = {
  'tight-fee': 'Tight range',
  'wide-passive': 'Wide range',
  'narrow-band': 'Narrow range',
  'demo-band': 'Narrow range', // the same strategy's name on onyx-1
  'asymmetric-trend': 'Trend range',
}
export const strategyName = (policy: string) => STRATEGIES[policy] ?? policy
/** The realm's own vaults are named after their strategy; a created vault keeps the name its manager gave it. */
export const vaultName = (v: Pick<Vault, 'name' | 'policy'>) => v.name.startsWith('WUGNOT/GNS ') ? `${strategyName(v.policy)} vault` : v.name
/** Half-width of a vault's range as a price move, e.g. 0.0305 for ±3.05%. Read from its ticks so any strategy works. */
export const rangeWidth = (v: { lower: number; upper: number }) => Math.pow(1.0001, (v.upper - v.lower) / 2) - 1

export const shareToken = (v: { symbol: string; name: string; policy: string }): TokenMeta =>
  ({ symbol: v.symbol, logo: '/gimbal.svg', name: `shares of ${vaultName(v)}` })

export const tokenMeta = (key: string): TokenMeta =>
  KNOWN[key] ?? { symbol: key.split('.').at(-1)!.replace(/^w?ugnot$/i, 'WUGNOT').slice(0, 8) }

export function pairOf(v: { poolKey: string; token0?: string; token1?: string; fee?: number }) {
  const [k0, k1, fee] = v.poolKey.split(':')
  const key0 = v.token0 || k0
  const key1 = v.token1 || k1
  // t0/t1 are what a depositor puts in (GNOT for wrapped GNOT); out0/out1 are the tokens the vault actually pays out.
  const out = (k: string) => k === 'gno.land/r/gnoland/wugnot.wugnot' ? WUGNOT : tokenMeta(k)
  return { key0, key1, t0: tokenMeta(key0), t1: tokenMeta(key1), out0: out(key0), out1: out(key1), fee: v.fee ?? Number(fee) }
}

export const feeLabel = (fee: number) => `${(fee / 10000).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`

/** Six-decimal on-chain integer to a number. */
export const units = (raw: number | string) => Number(raw) / 1e6

export function fmt(n: number, digits = 4) {
  if (!Number.isFinite(n)) return '–'
  if (n === 0) return '0'
  const abs = Math.abs(n)
  if (abs < 10 ** -digits) return '<' + (10 ** -digits).toFixed(digits)
  if (abs < 1) return n.toLocaleString('en-US', { maximumSignificantDigits: digits })
  if (abs < 1e4) return n.toLocaleString('en-US', { maximumFractionDigits: digits })
  return n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })
}

export const pct = (n: number, signed = false) =>
  n.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto' })

/** Holdings, valued in token1 at the spot price. The realm's amount0/1 already include idle balances. */
export function holdings(v: Vault) {
  const p = price(v.spot)
  const a0 = units(v.amount0)
  const a1 = units(v.amount1)
  const value = a0 * p + a1
  return { a0, a1, value, share0: value ? (a0 * p) / value : 0, price: p }
}

export const short = (s: string, a = 6, b = 4) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s)
