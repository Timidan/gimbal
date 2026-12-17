import { CaretRight } from '@phosphor-icons/react'
import { useState } from 'react'
import { postDemo } from '../lib/api'
import * as wallet from '../lib/adena'
import { alignTickFloor, computeRange } from '../lib/clmm'
import type { Session } from '../lib/session'
import { strategyName } from '../lib/tokens'
import { PoolPicker, PriceRange, primaryPool, templateName, templates, tickLimit, tokens } from './Market'
import { Notice, Spinner } from './ui'

export function CreateVault({ session }: { session: Session }) {
  const { snap, signer } = session
  const { pools, policies } = snap
  const [key, setKey] = useState<string>()
  const [policyName, setPolicy] = useState(policies[0]?.name ?? '')
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [deviation, setDeviation] = useState('120')
  const [cooldown, setCooldown] = useState('60')
  const [slippage, setSlippage] = useState('150')
  const [sending, setSending] = useState(false)
  const pool = (key && pools.find(p => p.poolKey === key)) || primaryPool(pools) || pools[0]
  const policy = policies.find(p => p.name === policyName)
  if (!pool || !policy) return <p role="status">No pool or strategy is available. Refresh to retry.</p>
  const { a, b } = tokens(pool)
  const [lo, hi] = computeRange(policyName, pool.spot, pool.spot, 0, 0, pool.tickSpacing)
  const limit = alignTickFloor(tickLimit, pool.tickSpacing)
  const lower = Math.max(lo, -limit), upper = Math.min(hi, limit)
  const params = {
    name: name.trim(), symbol, token0: pool.token0, token1: pool.token1, fee: pool.fee, policyName,
    maxTwapDev: Number(deviation), cooldownSec: Number(cooldown), maxSlippageBps: Number(slippage),
  }
  const invalid = new TextEncoder().encode(params.name).length > 48 ? 'Keep the name within 48 bytes.'
    : symbol && !/^[A-Z0-9_-]{1,16}$/.test(symbol) ? 'The symbol takes A–Z, 0–9, - and _.'
    : snap.vaults.some(v => v.symbol === symbol) ? `${symbol} is taken by another vault. Pick another symbol.`
    : !(params.maxTwapDev > 0 && params.maxTwapDev <= 200 && Number.isInteger(params.maxTwapDev)) ? 'The price guard is 1 to 200 ticks.'
    : !(params.cooldownSec >= 60 && Number.isInteger(params.cooldownSec)) ? 'The cooldown is at least 60 seconds.'
    : !(params.maxSlippageBps >= 0 && params.maxSlippageBps <= 300 && Number.isInteger(params.maxSlippageBps)) ? 'Slippage is 0 to 300 basis points.' : ''

  async function create() {
    if (!signer) return session.openConnect()
    setSending(true)
    const r = await session.send(() => signer.kind === 'test' ? postDemo('create-vault', params)
      : wallet.createVault(signer.address, snap.activeRealmPath, params))
    setSending(false)
    // Vault ids are sequential, so the new one is the current count; its page hosts the first deposit.
    if (r?.ok) window.location.hash = `#/vault/${snap.vaults.length}`
  }

  return <div className="page">
    <nav className="crumbs" aria-label="Breadcrumb"><a href="#/vaults">Vaults</a><CaretRight size={12} /><span>Create</span></nav>
    <header className="page-head"><div>
      <h1>Create a vault</h1>
      <p>A new vault on a GnoSwap pool, run by one of the registered strategies. It starts empty; the first deposit opens its position.</p>
    </div></header>
    <div className="workspace">
      <section className="panel sheet">
        <h2>Pool and strategy</h2>
        <PoolPicker pools={pools} pool={pool} select={setKey} test={signer?.kind === 'test'} />
        <label className="field">Strategy
          <select value={policyName} onChange={e => setPolicy(e.target.value)}>
            {policies.map(p => <option key={p.name} value={p.name}>{strategyName(p.name)}</option>)}
          </select>
        </label>
        <p>{policy.description}</p>
        {templates.includes(templateName(policyName))
          ? <PriceRange title="First range" {...{ lower, upper, a, b, spot: pool.spot }} />
          : <p>The contract works out this strategy's first range when the vault is created.</p>}
      </section>
      <section className="panel sheet">
        <h2>Settings</h2>
        <div className="fields">
          <label className="field">Name<input maxLength={48} value={name} onChange={e => setName(e.target.value)} /></label>
          <label className="field">Symbol<input maxLength={16} value={symbol} placeholder="GIMBAL-X" onChange={e => setSymbol(e.target.value.toUpperCase())} /></label>
        </div>
        <label className="field">Price guard, ticks off the 5-min average<input type="number" min="1" max="200" value={deviation} onChange={e => setDeviation(e.target.value)} /></label>
        <div className="fields">
          <label className="field">Cooldown, seconds<input type="number" min="60" value={cooldown} onChange={e => setCooldown(e.target.value)} /></label>
          <label className="field">Max slippage, bps<input type="number" min="0" max="300" value={slippage} onChange={e => setSlippage(e.target.value)} /></label>
        </div>
        {invalid && <Notice tone="warn" title={invalid} />}
        <p>{signer?.kind === 'test' ? 'The test account' : 'Your wallet'} becomes the vault's manager. Creating it deposits nothing.</p>
        <button className="button primary block" disabled={(!!signer && (!params.name || !symbol || !!invalid)) || sending || session.busy} onClick={create}>
          {sending && <Spinner />}{!signer ? 'Connect to create' : !params.name ? 'Enter a name' : !symbol ? 'Enter a symbol' : 'Create vault'}
        </button>
      </section>
    </div>
  </div>
}
