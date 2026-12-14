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
  /** Sends a transaction. Failures raise a toast with the reason unless `quiet` (the caller shows them itself). */
  send: (tx: () => Promise<TxResult>, opts?: { quiet?: boolean }) => Promise<TxResult | null>
}

export const testAccountAllowed = (chainId: string) => chainId !== 'gnoland-1'
