export type Vault = {
  id: number
  name: string
  symbol: string
  realmAddr: string
  poolKey: string
  token0?: string
  token1?: string
  policy: string
  policyDesc: string
  /** A strategy switch the manager announced, and when it can apply (unix seconds). */
  pendingPolicy?: string
  pendingAt?: number
  posId: number
  lower: number
  upper: number
  spot: number
  twap: number
  inRange: boolean
  liquidity: string
  totalSupply: number
  amount0: number
  amount1: number
  idle0?: number
  idle1?: number
  totalFees0: number
  totalFees1: number
  rebalances: number
  /** When the server first saw this vault hold its current range (unix seconds); null without a position. */
  rangeSince?: number | null
  canRebalance: boolean
  rebalanceNote: string
  maxDeviation: number
  cooldown: number
  /** False while GnoSwap cannot serve the 5-minute TWAP; deposit, compound and rebalance would revert. */
  oracleReady?: boolean
  history?: { time: number; posId: number; spot: number; twap: number; lower: number; upper: number }[]
  /** Receipts of range moves sent through the server, matched to history by block time. */
  receipts?: { time: number | null; height: number; txHash: string; explorerUrl: string }[]
}

export type PoolInfo = {
  poolKey: string
  token0: string
  token1: string
  fee: number
  tickSpacing: number
  spot: number
  twap: number
  sqrtPriceX96: string
  reserve0: string
  reserve1: string
  liquidity: string
}

export type PolicyInfo = {
  name: string
  description: string
}

export type Snapshot = {
  activeRealmPath: string
  realmAddr: string | null
  gnowebUrl: string
  chainId: string
  rpc?: string
  blockHeight: number
  keeper: string
  pool: { spot: number; twap: number; twapWindow: number; sqrtPriceX96: string; reserve0: string | null; reserve1: string | null }
  vaults: Vault[]
  pools: PoolInfo[]
  policies: PolicyInfo[]
  /** USD per token symbol, from GnoSwap's mainnet prices. */
  usd?: Record<string, number>
}

export type TxOk = { ok: true; func: string; txHash: string; height: number; gasUsed: number; explorerUrl: string }
export type TxFail = { ok: false; func?: string; error: string; reason: string }
export type TxResult = (TxOk | TxFail) & { prep?: TxOk[] }

export type AccountBalances = {
  ok: true
  address: string
  wugnot: number
  gns: number
  shares: Record<number, number>
}

export type DepositPreview = {
  ok: true
  vaultId: number
  zeroForOne: boolean
  swapIn: number
  estOut: number
  estShares: number | null
  spot: number
  twap: number
  lower: number
  upper: number
}

export type HealthResponse = {
  ok: true
  chainId: string
  activeRealmPath: string
  blockHeight: number
  rpc: string
}

export const explorerUrl = (hash: string, chainId: string) =>
  `https://gnoscan.io/transactions/details?txhash=${encodeURIComponent(hash)}&chainId=${chainId}`

export async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url)
  const body = await r.json()
  if (!r.ok) throw new Error(body.reason || body.error || r.statusText)
  return body
}

export const getBalances = (address: string) =>
  getJSON<AccountBalances>(`/api/balance?address=${encodeURIComponent(address)}`)

export const getPreview = (vaultId: number, amt0: number, amt1 = 0) =>
  getJSON<DepositPreview>(`/api/preview?vaultId=${vaultId}&amt0=${amt0}&amt1=${amt1}`)

export type PricePoint = { time: number; price: number }
export type Prices = { ok: true; source: 'gnoswap' | 'chain'; points: PricePoint[]; depth?: { tick: number; liquidity: number }[] | null }
export const getPrices = (pool: string, span?: 'daily') =>
  getJSON<Prices>(`/api/prices?pool=${encodeURIComponent(pool)}${span ? `&span=${span}` : ''}`)

export const getKeeperScript = () =>
  getJSON<{ ok: true; filename: string; source: string }>('/api/keeper-script')

export async function postDemo(endpoint: string, payload: Record<string, unknown>): Promise<TxResult> {
  try {
    const r = await fetch(`/api/demo/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    return await r.json()
  } catch (e) {
    return { ok: false, error: 'network error', reason: String(e) }
  }
}

export const postTx = (kind: 'deposit' | 'rebalance' | 'compound', vaultId: number): Promise<TxResult> =>
  postDemo(kind, { vaultId })

export const units = (raw: number | string) => {
  const n = Number(raw) / 1e6
  return n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 3 })
}
export const short = (s: string, a = 8, b = 6) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s)
export const num = (n: number | string) => Number(n).toLocaleString('en-US')
