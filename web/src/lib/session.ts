import type { AccountBalances, Snapshot, TxResult } from './api'

export type Signer = { kind: 'wallet' | 'test'; address: string }

export type Session = {
  snap: Snapshot
  signer: Signer | null
  balances?: AccountBalances & { gnot?: number }
  balanceError: boolean
  busy: boolean
  stale: boolean
  openConnect: () => void
  /** Runs a transaction, records it and refreshes. Returns null when nothing was sent. */
  send: (tx: () => Promise<TxResult>) => Promise<TxResult | null>
}

export const testAccountAllowed = (chainId: string) => chainId !== 'gnoland-1'
