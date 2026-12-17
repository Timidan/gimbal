// Adena wallet bridge (docs.adena.app: AddEstablish, GetAccount, SwitchNetwork, AddNetwork, DoContract).
import type { TxResult } from './api'
import { explorerUrl } from './api'

type AdenaRes = { code: number; status: string; type: string; message?: string; data?: any }
type Adena = {
  AddEstablish(name: string): Promise<AdenaRes>
  GetAccount(): Promise<AdenaRes>
  SwitchNetwork(chainId: string): Promise<AdenaRes>
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<AdenaRes>
  DoContract(req: unknown): Promise<AdenaRes>
}

let CHAIN = { chainId: 'onyx-1', chainName: 'Gno.land Onyx testnet', rpcUrl: 'https://rpc.onyx.testnets.gno.land' }
/** Point the wallet at the chain the server reads from. */
export function setChain(chainId: string, rpcUrl?: string) {
  if (chainId === CHAIN.chainId && (!rpcUrl || rpcUrl === CHAIN.rpcUrl)) return
  CHAIN = { chainId, chainName: chainId === 'gnoland-1' ? 'Gno.land' : `Gno.land ${chainId}`, rpcUrl: rpcUrl || CHAIN.rpcUrl }
}
const WUGNOT = 'gno.land/r/gnoland/wugnot'
const tokenRealm = (tokenKey: string) => tokenKey.replace(/\.[^.]+$/, '')

const adena = () => (window as unknown as { adena?: Adena }).adena

export async function connect(): Promise<string> {
  const a = adena()
  if (!a) throw new Error('Adena is not installed in this browser')
  const est = await a.AddEstablish('Gimbal')
  if (est.status !== 'success' && est.type !== 'ALREADY_CONNECTED') throw new Error(est.message || est.type)
  let sw = await a.SwitchNetwork(CHAIN.chainId)
  if (sw.type === 'UNADDED_NETWORK') {
    await a.AddNetwork(CHAIN)
    sw = await a.SwitchNetwork(CHAIN.chainId)
  }
  if (sw.status !== 'success' && sw.type !== 'REDUNDANT_CHANGE_REQUEST') throw new Error(sw.message || sw.type)
  const acct = await a.GetAccount()
  if (acct.status !== 'success') throw new Error(acct.message || acct.type)
  return acct.data.address as string
}

const call = (caller: string, pkg_path: string, func: string, args: (string | number | boolean)[], send = '') => ({
  type: '/vm.m_call',
  value: { caller, send, pkg_path, func, args: args.map(String) },
})

async function run(label: string, messages: unknown[]): Promise<TxResult> {
  const a = adena()
  if (!a) return { ok: false, error: 'Adena missing', reason: 'Install Adena to sign from your own wallet' }
  try {
    const res = await a.DoContract({
      messages,
      gasFee: 1000000,
      gasWanted: 800000000,
      memo: 'gimbal',
      networkInfo: { chainId: CHAIN.chainId, rpcUrl: CHAIN.rpcUrl },
    })
    if (res.status === 'success' && res.data?.hash) {
      const hash = res.data.hash as string
      const gas = Number(res.data.deliverTx?.gas_used ?? res.data.deliverTx?.GasUsed ?? 0)
      return { ok: true, func: label, txHash: hash, height: Number(res.data.height ?? 0), gasUsed: gas, explorerUrl: explorerUrl(hash, CHAIN.chainId) }
    }
    return { ok: false, func: label, error: res.type, reason: res.data?.log || res.message || res.type }
  } catch (e) {
    return { ok: false, func: label, error: 'wallet error', reason: String(e) }
  }
}

/** Supports single-sided (WUGNOT or token1) and dual-asset deposits in one transaction. */
export function deposit(
  caller: string,
  realm: string,
  realmAddr: string,
  vaultId: number,
  amt0: number,
  amt1 = 0,
  token0Key = 'gno.land/r/gnoland/wugnot.wugnot',
  token1Key = 'gno.land/r/gnoswap/gns.GNS',
  wrapGnot = true,
  minShares = 0,
) {
  const msgs: unknown[] = []
  const r0 = tokenRealm(token0Key)
  const r1 = tokenRealm(token1Key)
  if (amt0 > 0) {
    if (wrapGnot && r0 === WUGNOT) msgs.push(call(caller, WUGNOT, 'Deposit', [], `${amt0}ugnot`))
    msgs.push(call(caller, r0, 'Approve', [realmAddr, amt0]))
  }
  if (amt1 > 0) {
    if (wrapGnot && r1 === WUGNOT) msgs.push(call(caller, WUGNOT, 'Deposit', [], `${amt1}ugnot`))
    msgs.push(call(caller, r1, 'Approve', [realmAddr, amt1]))
  }
  msgs.push(call(caller, realm, 'Deposit', [vaultId, amt0, amt1, minShares, 0]))
  return run('Deposit', msgs)
}

export const withdraw = (caller: string, realm: string, vaultId: number, shares: number) =>
  run('Withdraw', [call(caller, realm, 'Withdraw', [vaultId, shares, 0, 0, 0])])

export const rebalance = (caller: string, realm: string, vaultId: number) =>
  run('Rebalance', [call(caller, realm, 'Rebalance', [vaultId, 0])])

export const compound = (caller: string, realm: string, vaultId: number) =>
  run('Compound', [call(caller, realm, 'Compound', [vaultId, 0])])

export const transferShares = (caller: string, realm: string, vaultId: number, to: string, amount: number) =>
  run('TransferVaultShares', [call(caller, realm, 'TransferVaultShares', [vaultId, to, amount])])

export const createVault = (
  caller: string,
  realm: string,
  p: {
    name: string
    symbol: string
    token0: string
    token1: string
    fee: number
    policyName: string
    maxTwapDev: number
    cooldownSec: number
    maxSlippageBps: number
  },
) =>
  run('CreateVault', [
    call(caller, realm, 'CreateVault', [
      p.name, p.symbol, p.token0, p.token1, p.fee, p.policyName, p.maxTwapDev, p.cooldownSec, p.maxSlippageBps,
    ]),
  ])

