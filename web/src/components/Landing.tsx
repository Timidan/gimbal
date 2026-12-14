import { useEffect, useState } from 'react'
import NumberFlow from '@number-flow/react'
import { ArrowRight, ArrowSquareOut, CaretDown, Check, CheckCircle, Circle, CircleDashed, Prohibit } from '@phosphor-icons/react'
import type { Vault } from '../lib/api'
import { policyParams, price } from '../lib/clmm'
import type { Session } from '../lib/session'
import { fmt, GNOT, GNS, holdings, pairOf, pct, strategyName, rangeWidth } from '../lib/tokens'
import { DepositCard } from './DepositCard'
import { Explainer } from './Explainer'
import { statusOf } from './VaultPage'
import { Amt, Pair, Segmented, Term, TokenIcon, Usd } from './ui'

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return now
}

function useAge(stamp: unknown, now: number) {
  const [since, setSince] = useState(() => Date.now())
  useEffect(() => { setSince(Date.now()) }, [stamp])
  return Math.max(0, Math.round((now - since) / 1000))
}

const STEPS = [
  ['Deposit GNOT', 'Gimbal swaps part of it into GNS so it fits the range.', 'deposit'],
  ['Earn fees near the price', 'Your liquidity sits where GNOT/GNS trades happen.', 'earn'],
  ['Move when the price drifts', 'Past the trigger line, anyone can call Rebalance to recentre the range.', 'move'],
  ['Fees go back in', 'Compound adds the fees earned to the position. Withdraw any time.', 'compound'],
] as const

function StepArt({ kind }: { kind: string }) {
  if (kind === 'deposit') return <div className="art art-deposit" aria-hidden="true">
    <TokenIcon token={GNOT} size={34} /><ArrowRight size={16} />
    <span className="split-pair"><TokenIcon token={GNOT} size={26} /><TokenIcon token={GNS} size={26} /></span>
  </div>
  return <svg className={`art art-${kind}`} viewBox="0 0 220 96" aria-hidden="true">
    <line className="axis" x1="8" x2="212" y1="86" y2="86" />
    <g className="band">
      <rect x="70" y="18" width="80" height="68" />
      <line x1="70" x2="70" y1="18" y2="86" /><line x1="150" x2="150" y1="18" y2="86" />
      {kind === 'move' && <><line className="trigger" x1="86" x2="86" y1="18" y2="86" /><line className="trigger" x1="134" x2="134" y1="18" y2="86" /></>}
    </g>
    <line className="price" x1="110" x2="110" y1="6" y2="92" />
  </svg>
}

/** Where a tick sits between a range's middle (0%) and either edge (100%). */
const way = (tick: number, lo: number, hi: number) => Math.abs(2 * tick - lo - hi) / (hi - lo) * 100

/** The vault's range; before the first deposit, the range that deposit opens. */
const rangeOf = (v: Vault) => ({ lo: v.lower, hi: v.upper, live: v.posId > 0 })

function RangeBar({ v }: { v: Vault }) {
  const { lo, hi } = rangeOf(v)
  const mid = (lo + hi) / 2, half = (hi - lo) / 2
  const span = Math.max(half * 1.8, Math.abs(v.spot - mid) * 1.3)
  const at = (t: number) => ((t - mid + span) / (2 * span)) * 100
  const trigger = policyParams(v.policy)[1] / 100
  return <div className="scale-plot" aria-hidden="true">
    <div className="band" style={{ left: at(lo) + '%', right: 100 - at(hi) + '%' }} />
    <div className="trigger" style={{ left: at(mid - half * trigger) + '%' }} />
    <div className="trigger" style={{ left: at(mid + half * trigger) + '%' }} />
    <div className="needle" style={{ left: at(v.spot) + '%' }} />
  </div>
}

function VaultNow({ v }: { v: Vault }) {
  const { lo, hi, live } = rangeOf(v)
  const status = statusOf(v)
  const h = holdings(v)
  return <>
    <div className="vault-now-head">
      <strong>±{pct(rangeWidth({ lower: lo, upper: hi }))}</strong>
      <span>{live ? 'range' : 'once the first deposit lands'}</span>
      <span className={`state ${status.tone}`}>{status.word}</span>
    </div>
    <RangeBar v={v} />
    <dl className="rows">
      <div><dt>Price range</dt><dd>{fmt(price(lo), 4)} – {fmt(price(hi), 4)} <TokenIcon token={GNS} size={14} /></dd></div>
      <div><dt><Term tip="The trigger: how far the price must travel from the middle of the range toward an edge before the range moves.">Moves at</Term></dt><dd>{policyParams(v.policy)[1]}% of the way to an edge</dd></div>
      <div><dt>Holds</dt><dd>{h.value ? <><Amt n={h.value} token={GNS} /> <Usd parts={[[h.a0, GNOT], [h.a1, GNS]]} /></> : 'Nothing yet'}</dd></div>
      <div><dt>Moves so far</dt><dd>{v.rebalances}</dd></div>
    </dl>
    <a className="link" href={`#/vault/${v.id}`}>Open the {strategyName(v.policy).toLowerCase()} vault <ArrowRight size={13} /></a>
  </>
}

type Step = { title: string; detail: string; state: 'met' | 'wait' | 'rule' }

/** What has to hold before Rebalance goes through, read live from the vault and the pool. */
function checks(v: Vault, now: number): Step[] {
  const { lo, hi } = rangeOf(v)
  const trigger = policyParams(v.policy)[1]
  const avgWay = way(v.twap, lo, hi)
  const dev = Math.abs(v.spot - v.twap)
  const last = v.history?.at(-1)?.time
  const left = last ? last + v.cooldown - Math.floor(now / 1000) : 0
  const average = 'The price agrees with its 5-minute average'
  return [
    v.posId > 0
      ? { title: 'The 5-minute average reaches the trigger', detail: `${Math.floor(avgWay)}% of the way from the middle to an edge; moves at ${trigger}%`, state: avgWay >= trigger ? 'met' : 'wait' }
      : { title: 'A first deposit opens the range', detail: 'No position yet. The first deposit sets the range around the price.', state: 'wait' },
    v.oracleReady === false
      ? { title: average, detail: "The pool's 5-minute average isn't ready yet.", state: 'wait' }
      : { title: average, detail: `${dev} ticks apart; the limit is ${v.maxDeviation}`, state: dev <= v.maxDeviation ? 'met' : 'wait' },
    { title: 'The cooldown has passed', detail: left > 0 ? `${left}s left of ${v.cooldown}s` : `${v.cooldown}s between moves`, state: left > 0 ? 'wait' : 'met' },
    { title: 'Any wallet can send Rebalance', detail: v.canRebalance ? 'Ready now. The sender gets 3% of the fees it collects.' : 'Once the checks above pass. The sender gets 3% of the fees it collects.', state: 'rule' },
    { title: 'The swap is checked against the average', detail: 'Its minimum output comes from the 5-minute average, so a pushed price fails the swap.', state: 'rule' },
  ]
}

const MARK = { met: CheckCircle, wait: Circle, rule: CircleDashed }
const WORD = { met: 'Met', wait: 'Not yet', rule: '' }

function Checks({ v, now }: { v: Vault; now: number }) {
  return <ol className="rebalance-steps">
    {checks(v, now).map(s => {
      const Mark = MARK[s.state]
      return <li key={s.title} className={s.state}>
        <Mark size={20} weight={s.state === 'met' ? 'fill' : 'regular'} aria-hidden="true" />
        <strong>{s.title}</strong>
        {WORD[s.state] && <span className="word">{WORD[s.state]}</span>}
        <small>{s.detail}</small>
      </li>
    })}
  </ol>
}

// ponytail: the realm's own vaults are 0–2; created vaults stay on the Vaults page until the realm marks official ones.
const OFFICIAL = 3

export function Landing({ session }: { session: Session }) {
  const { snap } = session
  // Narrowest first: it moves most often, so it opens the page.
  const official = snap.vaults.filter(v => v.id < OFFICIAL).sort((a, b) => rangeWidth(a) - rangeWidth(b))
  const first = official.find(v => v.posId > 0) ?? official[0] ?? snap.vaults[0]
  const [pick, setPick] = useState(String(first?.id ?? 0))
  if (!first) return <p className="empty">No vaults on this realm yet.</p>
  // One selection drives the deposit, the chart, the checks and every link below.
  const vault = official.find(v => String(v.id) === pick) ?? first
  const { t0, t1 } = pairOf(vault)
  const status = statusOf(vault)
  const now = useNow()
  const age = useAge(snap.blockHeight, now)
  // The latest range move this server sent, with its receipt: the live proof that a vault moves.
  const lastMove = official.flatMap(v => (v.receipts ?? []).map(r => ({ v, r }))).sort((a, b) => b.r.height - a.r.height)[0]
  const trigger = policyParams(vault.policy)[1]
  const guard = Math.pow(1.0001, vault.maxDeviation) - 1

  return <div className="landing">
    <section className="hero">
      <div className="hero-copy">
        <h1>GnoSwap liquidity that stays on the price.</h1>
        <p>Deposit GNOT. Gimbal adds it to the GNOT/GNS pool in a range around the current price, moves that range when the price drifts away, and puts the fees back in.</p>
        <div className="hero-links">
          {/* A button, not href="#how": the app routes on the hash. */}
          <button type="button" className="text-button" onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>How it works <CaretDown size={13} /></button>
          <a className="link" href={`${snap.gnowebUrl}$source`} target="_blank" rel="noreferrer">Read the contract <ArrowSquareOut size={13} /></a>
          <a className="link" href="#/vaults">Compare vaults</a>
        </div>
        <div className="hero-live">
          <span>1 GNOT = <Amt n={price(snap.pool.spot)} token={GNS} digits={5} /> <Usd n={1} token={GNOT} /></span>
          <span>Block <NumberFlow value={snap.blockHeight} format={{ useGrouping: true }} /></span>
          <span>{age < 2 ? 'Updated just now' : `Updated ${age}s ago`}</span>
        </div>
        {lastMove && <a className="link last-move" href={lastMove.r.explorerUrl} target="_blank" rel="noreferrer"
          aria-label={`Last range move: ${strategyName(lastMove.v.policy)} vault, LP NFT #${lastMove.v.posId}, block ${lastMove.r.height}, on Gnoscan`}>
          {strategyName(lastMove.v.policy).replace(/ range$/, '')} vault moved · Block {lastMove.r.height.toLocaleString('en-US')} <ArrowSquareOut size={13} />
        </a>}
        <Explainer pool={vault.poolKey} policy={vault.policy} />
      </div>
      <div className="hero-deposit">
        {official.length > 1 && <Segmented label="Vault" value={pick} onChange={setPick}
          options={official.map(v => [String(v.id), `${strategyName(v.policy).replace(/ range$/, '')} ±${pct(rangeWidth(v))}`] as const)} />}
        <a className="deposit-vault" href={`#/vault/${vault.id}`}>
          <Pair t0={t0} t1={t1} size={28} />
          <span><strong>{strategyName(vault.policy)} vault</strong><small>±{pct(rangeWidth(vault))} range</small></span>
          <span className={`state ${status.tone}`}>{status.word}</span>
        </a>
        <DepositCard key={vault.id} session={session} vault={vault} />
      </div>
    </section>

    <section id="how" className="how" aria-labelledby="how-title">
      <h2 id="how-title">How it works</h2>
      <ol>
        {STEPS.map(([title, line, kind], i) => <li key={kind}>
          <div className="art-box"><StepArt kind={kind} /></div>
          <h3><span>{i + 1}</span>{title}</h3>
          <p>{line}</p>
        </li>)}
      </ol>
      <p className="facts-line">
        <span>Deposit fee 0%</span>
        <span>10% of fees earned: 7% to the treasury, 3% to whoever sends the call that collects them</span>
        <span>Withdraw any time</span>
      </p>
    </section>

    {official.length > 0 && <section className="panels" aria-label="Live from the chain">
      <div className="card vault-now">
        <div className="card-head">
          <h2>{strategyName(vault.policy)} vault now</h2>
        </div>
        <VaultNow v={vault} />
      </div>
      <div className="card">
        <h2>Before the {strategyName(vault.policy).toLowerCase()} vault moves</h2>
        <Checks v={vault} now={now} />
      </div>
    </section>}

    <section className="rules">
      <div>
        <h2>What the vault contract does</h2>
        <ul>
          <li><Check size={16} weight="bold" />Moves the range once the 5-minute average is {trigger}% of the way from the middle to an edge.</li>
          <li><Check size={16} weight="bold" />Swaps inside the vault to fit the new range, with a minimum output set from the 5-minute average, so a pushed price fails the swap.</li>
          <li><Check size={16} weight="bold" />Lets any wallet call Rebalance or Compound, and pays the caller 3% of the fees collected.</li>
          <li><Check size={16} weight="bold" />Lets the vault's manager switch its strategy, announced 24 hours ahead. Anyone can register a new strategy.</li>
        </ul>
      </div>
      <div>
        <h2>What it can't do</h2>
        <ul>
          <li><Prohibit size={16} weight="bold" />Send your deposit to anyone but you. The contract has no admin withdrawal.</li>
          <li><Prohibit size={16} weight="bold" />Lock you in. Withdraw redeems your shares for both tokens at any time, unless GnoSwap itself pauses withdrawals.</li>
          <li><Prohibit size={16} weight="bold" />Move on a brief spike. The price can't be more than {pct(guard)} off its 5-minute average.</li>
          <li><Prohibit size={16} weight="bold" />Move twice inside its cooldown ({vault.cooldown}s on this vault).</li>
        </ul>
      </div>
    </section>

  </div>
}
