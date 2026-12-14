import { useEffect, useMemo, useState } from 'react'
import NumberFlow from '@number-flow/react'
import { ArrowSquareOut, CaretRight, Check, Minus, Prohibit } from '@phosphor-icons/react'
import { getPrices, postTx, type Prices, type Vault } from '../lib/api'
import * as wallet from '../lib/adena'
import { policyParams, price } from '../lib/clmm'
import type { Session } from '../lib/session'
import { feeLabel, fmt, holdings, pairOf, pct, shareToken, vaultName, rangeWidth, units } from '../lib/tokens'
import { DepositCard } from './DepositCard'
import { RangeChart, type Hover, type RangeStep } from './RangeChart'
import { Amt, Notice, Pair, Segmented, Spinner } from './ui'

const NOTES: Record<string, string> = {
  'spot within hysteresis band': 'The price is between the trigger lines, so the range stays where it is.',
  'no active position yet': 'No position yet. The first deposit opens one.',
  'rebalance cooldown': 'The range moved a moment ago. It waits out the cooldown before moving again.',
  'spot exceeds TWAP deviation': 'The price jumped away from its 5-minute average. The range moves once the average catches up, so a short spike can’t force a move.',
  'pool oracle unavailable': 'GnoSwap’s 5-minute average price is updating after recent pool activity. Moves and deposits resume within 5 minutes; withdrawals work now.',
}

export function statusOf(v: Vault) {
  return !v.posId ? { word: 'No position', tone: 'muted' } : v.inRange ? { word: 'In range', tone: 'good' } : { word: 'Out of range', tone: 'warn' }
}

const tickPct = (ticks: number) => pct(Math.pow(1.0001, ticks) - 1)
const SPANS = { day: 86400, week: 7 * 86400, all: 0 }
const when = (t: number) => new Date(t * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Pool prices plus the vault's own move records and the live spot, one point per second. */
function usePriceSeries(vault: Vault) {
  // undefined until the first answer, null if it failed
  const [prices, setPrices] = useState<Prices | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = () => getPrices(vault.poolKey).then(p => live && setPrices(p)).catch(() => live && setPrices(p => p ?? null))
    load()
    const id = setInterval(load, 60000)
    return () => { live = false; clearInterval(id) }
  }, [vault.poolKey])

  return useMemo(() => {
    const byTime = new Map<number, number>()
    for (const p of prices?.points ?? []) byTime.set(p.time, p.price)
    for (const r of vault.history ?? []) byTime.set(r.time, price(r.spot))
    const last = Math.max(0, ...byTime.keys())
    byTime.set(Math.max(last + 1, Math.floor(Date.now() / 1000)), price(vault.spot))
    const points = [...byTime].sort((a, b) => a[0] - b[0]).map(([time, p]) => ({ time, price: p }))
    let steps: RangeStep[] = (vault.history ?? []).map(r => ({ time: r.time, lower: r.lower, upper: r.upper }))
    // Without a recorded move, draw the range only from when the server first saw it held, never before.
    if (vault.posId && !steps.length) steps = [{ time: Math.max(points[0].time, vault.rangeSince ?? Infinity), lower: vault.lower, upper: vault.upper }]
    if (steps[0]?.time === Infinity) steps = []
    const spans = (Object.keys(SPANS) as (keyof typeof SPANS)[]).filter(k => !SPANS[k] || points.at(-1)!.time - points[0].time > SPANS[k])
    return { ready: prices !== undefined, points, steps, spans, source: prices?.source, depth: prices?.depth, since: prices?.points[0]?.time }
  }, [prices, vault.history, vault.spot, vault.posId, vault.lower, vault.upper, vault.rangeSince])
}

export function VaultPage({ session, vault }: { session: Session; vault: Vault }) {
  const { snap, signer } = session
  const { t0, t1, fee } = pairOf(vault)
  const h = holdings(vault)
  const [dir, setDir] = useState<'fwd' | 'inv'>('fwd')
  const [acting, setActing] = useState('')
  const [span, setSpan] = useState<keyof typeof SPANS>('all')
  const [hover, setHover] = useState<Hover | null>(null)
  const series = usePriceSeries(vault)
  const invert = dir === 'inv'
  const p = (t: number) => (invert ? 1 / price(t) : price(t))
  const unit = invert ? `${t0.symbol} per ${t1.symbol}` : `${t1.symbol} per ${t0.symbol}`
  const [lo, hi] = invert ? [vault.upper, vault.lower] : [vault.lower, vault.upper]
  const current = p(vault.spot)
  const status = statusOf(vault)
  const [halfWidth, trigger] = policyParams(vault.policy)
  const dev = Math.abs(vault.spot - vault.twap)
  const center = (vault.lower + vault.upper) / 2
  const reach = (trigger / 100) * ((vault.upper - vault.lower) / 2)
  const [trigLo, trigHi] = invert ? [center + reach, center - reach] : [center - reach, center + reach]
  const inZone = Math.abs(vault.spot - center) < reach
  const fees = units(vault.totalFees0) * h.price + units(vault.totalFees1)
  const share = signer && session.balances && vault.totalSupply ? session.balances.shares[vault.id] / vault.totalSupply : 0
  const test = signer?.kind === 'test'
  const name = vaultName(vault)

  async function act(kind: 'rebalance' | 'compound') {
    if (!signer) return session.openConnect()
    setActing(kind)
    await session.send(() => test ? postTx(kind, vault.id)
      : kind === 'rebalance' ? wallet.rebalance(signer.address, snap.activeRealmPath, vault.id)
      : wallet.compound(signer.address, snap.activeRealmPath, vault.id))
    setActing('')
  }

  const checks = [
    { ok: !inZone, hold: inZone, text: inZone ? 'Price is between the trigger lines' : 'Price crossed a trigger line' },
    { ok: dev <= vault.maxDeviation, text: `Price is ${tickPct(dev)} off its 5-min average (limit ${tickPct(vault.maxDeviation)})` },
    { ok: vault.rebalanceNote !== 'rebalance cooldown', text: vault.rebalanceNote === 'rebalance cooldown' ? `Waiting out the ${vault.cooldown}s cooldown` : `${vault.cooldown}s cooldown has passed` },
  ]

  const triggers = useMemo(() => vault.posId ? [center - reach, center + reach] as [number, number] : undefined, [vault.posId, center, reach])
  const hoverOut = hover?.lower != null && hover.upper != null && (hover.price < hover.lower || hover.price >= hover.upper)

  return <div className="vault-page">
    <nav className="crumbs" aria-label="Breadcrumb"><a href="#/vaults">Vaults</a><CaretRight size={12} /><span>{name}</span></nav>

    <section className="chart-card" aria-label="Price and range">
      <header className="chart-top">
        <Pair t0={t0} t1={t1} size={40} />
        <div>
          <h1>{name}</h1>
          <p className="facts">
            <span>GnoSwap {t0.symbol}/{t1.symbol}</span><span>{feeLabel(fee)} fee tier</span><span>±{pct(rangeWidth(vault))} range</span>
            <span className={`state ${status.tone}`}>{status.word}</span>
          </p>
        </div>
        <div className="readout" aria-live="polite">
          <small>{hover && hover.time < series.points.at(-1)!.time ? when(hover.time) : 'Now'}</small>
          <strong>{fmt(hover?.price ?? current, 5)}</strong>
          {hover?.lower != null && hover.upper != null
            ? <span className={hoverOut ? 'at out' : 'at'}>{hoverOut ? 'Out of range' : 'Range'} {fmt(hover.lower, 5)} – {fmt(hover.upper, 5)}</span>
            : <span className="at">{unit}</span>}
        </div>
      </header>
      {!series.ready ? <div className="loading-chart" aria-busy="true" /> : <RangeChart points={series.points} steps={series.steps} dashed={triggers} depth={series.depth} invert={invert} span={series.spans.includes(span) ? SPANS[span] : 0} onHover={setHover} />}
      <div className="chart-foot">
        {series.spans.length > 1 && <Segmented size="sm" label="Time span" value={series.spans.includes(span) ? span : 'all'} onChange={setSpan}
          options={([['day', '1D'], ['week', '1W'], ['all', 'All']] as const).filter(([k]) => series.spans.includes(k))} />}
        <Segmented size="sm" label="Price unit" value={dir} onChange={setDir}
          options={[['fwd', `${t1.symbol} per ${t0.symbol}`], ['inv', `${t0.symbol} per ${t1.symbol}`]]} />
        <small>{series.source === 'gnoswap' ? 'Prices from GnoSwap' : series.since ? `Pool price read from the chain since ${when(series.since)}` : 'Pool price read from the chain'}</small>
      </div>
    </section>

    {vault.pendingPolicy && <Notice tone="warn" title={`Strategy changes on ${when(vault.pendingAt ?? 0)}`}>
      The manager is switching this vault to {vault.pendingPolicy}. You can withdraw before then.
    </Notice>}

    <div className="vault-cols">
      <section className="card">
        <h2>Range</h2>
        {vault.posId
          ? <p className="next">Gimbal keeps this range while the price stays between <strong>{fmt(p(trigLo), 5)}</strong> and <strong>{fmt(p(trigHi), 5)}</strong>.</p>
          : <Notice title="No position yet">The first deposit opens a ±{pct(rangeWidth(vault))} range around the current price.</Notice>}
        <dl className="prices">
          <div><dt>Min price</dt><dd>{fmt(p(lo), 5)}</dd><small>{pct(p(lo) / current - 1, true)}</small></div>
          <div><dt>Current price</dt><dd>{fmt(current, 5)}</dd><small>{unit}</small></div>
          <div><dt>Max price</dt><dd>{fmt(p(hi), 5)}</dd><small>{pct(p(hi) / current - 1, true)}</small></div>
        </dl>
        {vault.posId > 0 && <div className="composition">
          <div className="split" style={{ '--share': h.share0 } as React.CSSProperties} aria-hidden="true"><span /><span /></div>
          <div className="legs">
            <span><Amt n={h.a0} token={t0} size={18} /><small>{pct(h.share0)}</small></span>
            <span><Amt n={h.a1} token={t1} size={18} /><small>{pct(1 - h.share0)}</small></span>
          </div>
        </div>}
      </section>

      <section className="card">
        <h2>Vault</h2>
        <dl className="stats">
          <div><dt>Vault value</dt><dd><NumberFlow value={h.value} format={{ maximumSignificantDigits: 5 }} /> <small>{t1.symbol}</small></dd></div>
          <div><dt>Fees earned</dt><dd><NumberFlow value={fees} format={{ maximumSignificantDigits: 5 }} /> <small>{t1.symbol}</small></dd></div>
          <div><dt>Range moves</dt><dd><NumberFlow value={vault.rebalances} /></dd></div>
          <div><dt>{test ? 'Test account owns' : 'You own'}</dt><dd>{share > 0 ? pct(share) : '–'}</dd></div>
        </dl>
      </section>

      <aside className="vault-deposit"><DepositCard session={session} vault={vault} /></aside>
    </div>

    <div className="vault-more">
      <section className="card">
        <div className="card-head">
          <h2>Strategy</h2>
          <a className="link" href="#/strategies">Read the code</a>
        </div>
        <dl className="rows">
          <div><dt>Range width</dt><dd>±{tickPct(halfWidth)} around the price</dd></div>
          <div><dt>Moves when</dt><dd>The price is {trigger}% of the way from the middle to an edge</dd></div>
          <div><dt>Price guard</dt><dd>Waits while the price is over {tickPct(vault.maxDeviation)} off its 5-min average</dd></div>
          <div><dt>Cooldown</dt><dd>{vault.cooldown}s between moves</dd></div>
        </dl>
        <div className="checks">
          <h3>{vault.canRebalance ? 'Ready to move' : 'Holding'}</h3>
          <p>{NOTES[vault.rebalanceNote] ?? vault.rebalanceNote}</p>
          <ul>
            {checks.map((c, i) => <li key={i} className={c.hold ? 'hold' : c.ok ? 'pass' : 'fail'}>
              {c.hold ? <Minus size={14} weight="bold" /> : c.ok ? <Check size={14} weight="bold" /> : <Prohibit size={14} weight="bold" />}{c.text}
            </li>)}
          </ul>
          <div className="actions">
            <button className="button secondary" disabled={!vault.canRebalance || !!acting || session.busy} onClick={() => act('rebalance')}>
              {acting === 'rebalance' ? <Spinner /> : null}Rebalance</button>
            <button className="button secondary" disabled={!vault.posId || !!acting || session.busy} onClick={() => act('compound')}>
              {acting === 'compound' ? <Spinner /> : null}Compound fees</button>
            <small>Anyone can call these and earn 3% of the fees harvested.</small>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Range moves</h2></div>
        {vault.history?.length
          ? <ul className="history">{vault.history.map((r, i) => <li key={i}>
            <span>{new Date(r.time * 1000).toLocaleString()}</span>
            <span>{fmt(p(r.lower), 5)} – {fmt(p(r.upper), 5)} {unit}</span>
            <span>NFT #{r.posId}</span>
          </li>)}</ul>
          : <p className="empty">{vault.posId ? `None yet. NFT #${vault.posId} has kept the same range since it was minted.` : 'No position yet.'}</p>}
        <p className="links">
          {vault.posId > 0 && <a href={snap.gnowebUrl} target="_blank" rel="noreferrer">LP position NFT #{vault.posId} <ArrowSquareOut size={14} /></a>}
          <a href={snap.gnowebUrl} target="_blank" rel="noreferrer">Vault realm on gnoweb <ArrowSquareOut size={14} /></a>
          <span className="share-token"><Amt n={units(vault.totalSupply)} token={shareToken(vault)} /> shares issued</span>
        </p>
      </section>
    </div>
  </div>
}
