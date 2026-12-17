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
import { Amt, Explain, Notice, Pair, Segmented, Spinner, Term, Tip, Usd } from './ui'

const NOTES: Record<string, string> = {
  '5-min average within trigger': 'The 5-minute average is between the trigger lines, so the range stays where it is.',
  'spot within hysteresis band': 'The price is between the trigger lines, so the range stays where it is.',
  'new range would exclude the 5-min average': 'The price has run ahead of its 5-minute average. The range moves once the average catches up.',
  'new range too far from the 5-min average': 'The price has run ahead of its 5-minute average. The range moves once the average catches up.',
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
  const spotIn = Math.abs(vault.spot - center) < reach, avgIn = Math.abs(vault.twap - center) < reach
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
    { ok: !avgIn, hold: avgIn, text: avgIn ? '5-min average is between the trigger lines' : '5-min average crossed a trigger line', tip: `The range moves only after both the 5-minute average and the price pass a trigger line. The lines sit ${trigger}% of the way from the middle to each edge, dotted on the chart.` },
    { ok: !spotIn, hold: spotIn, text: spotIn ? 'Price is between the trigger lines' : 'Price crossed a trigger line', tip: 'The price must be past the same trigger line as its 5-minute average.' },
    vault.oracleReady === false
      ? { ok: false, text: "The pool's 5-min average isn't ready yet", tip: 'The pool needs a few minutes of price history before any move.' }
      : { ok: dev <= vault.maxDeviation, text: `Price is ${tickPct(dev)} off its 5-min average (limit ${tickPct(vault.maxDeviation)})`, tip: 'Guards against a one-block price spike: no move while the price is far from its 5-minute average.' },
    { ok: vault.rebalanceNote !== 'rebalance cooldown', text: vault.rebalanceNote === 'rebalance cooldown' ? `Waiting out the ${vault.cooldown}s cooldown` : `${vault.cooldown}s cooldown has passed`, tip: 'The shortest time allowed between two moves.' },
  ]

  const triggers = useMemo(() => vault.posId ? [center - reach, center + reach] as [number, number] : undefined, [vault.posId, center, reach])
  const hoverOut = hover?.lower != null && hover.upper != null && (hover.price < hover.lower || hover.price >= hover.upper)

  return <div className="vault-page">
    <nav className="crumbs" aria-label="Breadcrumb"><a href="#/vaults">Vaults</a><CaretRight size={12} /><span>{name}</span></nav>

    <div className="vault-main">
    <section className="chart-card" aria-label="Price and range">
      <header className="chart-top">
        <Pair t0={t0} t1={t1} size={40} />
        <div>
          <h1>{name}</h1>
          <p className="facts">
            <span>GnoSwap {t0.symbol}/{t1.symbol}</span>
            <Term tip="Traders pay this on every swap in the pool. Liquidity in range, like this vault's, earns it.">{feeLabel(fee)} fee tier</Term>
            <Term tip="How far the range reaches either side of the price. Ticks come in steps of 60, so it can be a little wider than the strategy's target.">±{pct(rangeWidth(vault))} range</Term>
            <Explain className={`state ${status.tone}`} tip={status.tone === 'good' ? 'The price is inside the range, so the position is earning swap fees.' : status.tone === 'warn' ? 'The price is outside the range. The position earns nothing until the range moves.' : 'Nobody has deposited yet, so the vault has no position.'}>{status.word}</Explain>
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
      {vault.posId > 0 && <p className="chart-status" aria-live="polite">
        <strong className={vault.canRebalance ? 'ready' : ''}>{vault.canRebalance ? 'Ready to move' : 'Holding'}</strong>
        <span><Term tip="The pool's average price over the last 5 minutes. A move needs it past a trigger line too, so a brief spike can't force one.">5-min average</Term> {fmt(p(vault.twap), 5)}</span>
        <span><Term tip="The dotted lines on the chart. The range moves once both the price and its 5-minute average are past one.">Trigger lines</Term> {fmt(p(trigLo), 5)} and {fmt(p(trigHi), 5)}</span>
      </p>}
      <div className="chart-foot">
        {series.spans.length > 1 && <Segmented size="sm" label="Time span" value={series.spans.includes(span) ? span : 'all'} onChange={setSpan}
          options={([['day', '1D'], ['week', '1W'], ['all', 'All']] as const).filter(([k]) => series.spans.includes(k))} />}
        <Segmented size="sm" label="Price unit" value={dir} onChange={setDir}
          options={[['fwd', `${t1.symbol} per ${t0.symbol}`], ['inv', `${t0.symbol} per ${t1.symbol}`]]} />
        <small>{series.source === 'gnoswap' ? 'Prices from GnoSwap' : series.since ? `Pool price read from the chain since ${when(series.since)}` : 'Pool price read from the chain'}</small>
      </div>
    </section>

    {vault.pendingPolicy && <Notice tone="warn" title={`The manager can switch the strategy from ${when(vault.pendingAt ?? 0)}`}>
      The manager is switching this vault to {vault.pendingPolicy}. You can withdraw before then.
    </Notice>}

    <section className="card position">
      <div className="card-head">
        <h2>Position</h2>
        {vault.posId > 0 && <Tip text="GnoSwap records each liquidity position as an NFT. The vault owns this one, and moving the range keeps the same NFT."><a className="link" href={`${snap.gnowebUrl}:vault/${vault.id}`} target="_blank" rel="noreferrer">LP position NFT #{vault.posId} <ArrowSquareOut size={14} /></a></Tip>}
      </div>
      <div className="pos-head">
        <div>
          <Term tip="Everything the vault holds, its GnoSwap position plus tokens waiting to go in, counted in GNS at the pool price.">Vault value</Term>
          <strong><NumberFlow value={h.value} format={{ maximumSignificantDigits: 5 }} /> <small>{t1.symbol}</small></strong>
          <Usd parts={[[h.a0, t0], [h.a1, t1]]} />
        </div>
        <div className="mine">
          <Term tip="Your vault shares as a part of all shares issued. Withdraw any time to get that part of everything the vault holds.">{test ? 'Test account owns' : 'You own'}</Term>
          <strong>{share > 0 ? pct(share) : '–'}</strong>
          {share > 0 && <Usd parts={[[share * h.a0, t0], [share * h.a1, t1]]} />}
        </div>
      </div>
      {vault.posId
        ? <>
          <div className="composition">
            <div className="split" style={{ '--share': h.share0 } as React.CSSProperties}>
              <Tip text={`${fmt(h.a0)} ${t0.symbol} · ${pct(h.share0)} of the position's value`}><span /></Tip>
              <Tip text={`${fmt(h.a1)} ${t1.symbol} · ${pct(1 - h.share0)} of the position's value`}><span /></Tip>
            </div>
            <div className="legs">
              <span><Amt n={h.a0} token={t0} size={18} /><small>{pct(h.share0)}</small><Usd n={h.a0} token={t0} /></span>
              <span><Amt n={h.a1} token={t1} size={18} /><small>{pct(1 - h.share0)}</small><Usd n={h.a1} token={t1} /></span>
            </div>
          </div>
          <dl className="rows">
            <div><dt><Term tip="Swap fees the position has collected, counted in GNS. The vault keeps 90%; 7% goes to the Gimbal treasury and 3% to whoever sends the transaction that collects them.">Fees earned</Term></dt>
              <dd>{fees > 0 && fees < 0.0001 ? '<0.0001' : <NumberFlow value={fees} format={{ maximumFractionDigits: 4 }} />} {t1.symbol} <Usd parts={[[units(vault.totalFees0), t0], [units(vault.totalFees1), t1]]} /></dd></div>
            <div><dt><Term tip="The range the position holds now. Below its lower edge or above its upper edge it stops earning fees until the range moves. The percentages are how far each edge is from the price.">Active range</Term></dt>
              <dd>{fmt(p(lo), 5)} – {fmt(p(hi), 5)} <small>{pct(p(lo) / current - 1, true)} / {pct(p(hi) / current - 1, true)}</small></dd></div>
          </dl>
        </>
        : <Notice title="No position yet">The first deposit opens a ±{pct(rangeWidth(vault))} range around the current price.</Notice>}
    </section>

    <section className="card moves">
      <div className="card-head"><h2>Range moves <span className="count">{vault.rebalances}</span></h2></div>
      <div className="checks">
        <h3>{vault.canRebalance ? 'Ready to move' : 'Holding'}</h3>
        <p>{vault.posId
          ? <>Gimbal keeps this range while the price stays between <strong>{fmt(p(trigLo), 5)}</strong> and <strong>{fmt(p(trigHi), 5)}</strong>. {vault.canRebalance ? 'The 5-minute average has crossed a trigger line, so anyone can call Rebalance now.' : NOTES[vault.rebalanceNote] ?? vault.rebalanceNote}</>
          : NOTES[vault.rebalanceNote] ?? vault.rebalanceNote}</p>
        <ul>
          {checks.map((c, i) => <li key={i} className={c.hold ? 'hold' : c.ok ? 'pass' : 'fail'}>
            {c.hold ? <Minus size={14} weight="bold" /> : c.ok ? <Check size={14} weight="bold" /> : <Prohibit size={14} weight="bold" />}<Term tip={c.tip}>{c.text}</Term>
          </li>)}
        </ul>
        <div className="actions">
          <Tip text="Moves the range around the current price in one transaction, on the same NFT. Anyone can send it once every check passes."><span className="tip-wrap"><button className="button secondary" disabled={!vault.canRebalance || !!acting || session.busy} onClick={() => act('rebalance')}>
            {acting === 'rebalance' ? <Spinner /> : null}Rebalance</button></span></Tip>
          <Tip text="Collects the position's swap fees and puts them back into it, so they earn too."><span className="tip-wrap"><button className="button secondary" disabled={!vault.posId || vault.oracleReady === false || !!acting || session.busy} onClick={() => act('compound')}>
            {acting === 'compound' ? <Spinner /> : null}Compound fees</button></span></Tip>
          <small>Anyone can call these and earn 3% of the fees harvested.</small>
        </div>
      </div>
      {vault.history?.length
        ? <ul className="history">{vault.history.map((r, i) => {
          const receipt = vault.receipts?.find(x => x.time != null && Math.abs(x.time - r.time) <= 2)
          return <li key={i}>
            <span>{new Date(r.time * 1000).toLocaleString()}</span>
            <span>Moved to {fmt(p(r.lower), 5)} – {fmt(p(r.upper), 5)} {unit}</span>
            <span>NFT #{r.posId}</span>
            {receipt ? <a className="link" href={receipt.explorerUrl} target="_blank" rel="noreferrer">Block {receipt.height.toLocaleString('en-US')} <ArrowSquareOut size={13} /></a> : <span />}
          </li>
        })}</ul>
        : <p className="empty">{vault.posId ? `None yet. NFT #${vault.posId} has kept the same range since it was minted.` : 'No position yet.'}</p>}
    </section>

    <section className="card">
      <div className="card-head">
        <h2>Strategy</h2>
        <a className="link" href={`#/strategies/${vault.policy}`}>Read the code</a>
      </div>
      <dl className="rows">
        <div><dt><Term tip="How far the range reaches either side of the price each time the strategy sets it. Ticks come in steps of 60, so the active range can come out a little wider.">Target width</Term></dt><dd>±{tickPct(halfWidth)} each time it is set</dd></div>
        <div><dt><Term tip="The trigger: how far the price must travel from the middle of the range toward an edge before the range moves. The dotted lines on the chart.">Moves when</Term></dt><dd>The price is {trigger}% of the way from the middle to an edge</dd></div>
        <div><dt><Term tip="No move while the price is far from its 5-minute average, so a one-block spike can't force one.">Price guard</Term></dt><dd>Waits while the price is over {tickPct(vault.maxDeviation)} off its 5-min average</dd></div>
        <div><dt><Term tip="The shortest time allowed between two moves.">Cooldown</Term></dt><dd>{vault.cooldown}s between moves</dd></div>
      </dl>
    </section>
    </div>

    <aside className="vault-side">
      <DepositCard session={session} vault={vault} />
      <p className="links">
        <a href={snap.gnowebUrl} target="_blank" rel="noreferrer">Vault realm on gnoweb <ArrowSquareOut size={14} /></a>
        <span className="share-token"><Amt n={units(vault.totalSupply)} token={shareToken(vault)} /> shares issued</span>
      </p>
    </aside>
  </div>
}
