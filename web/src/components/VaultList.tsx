import NumberFlow from '@number-flow/react'
import { CaretRight } from '@phosphor-icons/react'
import type { Vault } from '../lib/api'
import type { Session } from '../lib/session'
import { holdings, pairOf, pct, shareToken, vaultName, rangeWidth, units } from '../lib/tokens'
import { statusOf } from './VaultPage'
import { Amt, Pair } from './ui'

function MiniRange({ v }: { v: Vault }) {
  const pad = Math.max((v.upper - v.lower) * 0.6, 60)
  const start = Math.min(v.lower, v.spot) - pad, end = Math.max(v.upper, v.spot) + pad
  const x = (t: number) => ((t - start) / (end - start)) * 120
  return <svg className="mini-range" width="120" height="18" viewBox="0 0 120 18" aria-hidden="true">
    <line x1="0" x2="120" y1="9" y2="9" />
    {v.posId > 0 && <rect x={x(v.lower)} width={x(v.upper) - x(v.lower)} y="4" height="10" rx="1" />}
    <line className="now" x1={x(v.spot)} x2={x(v.spot)} y1="1" y2="17" />
  </svg>
}

export function VaultList({ session }: { session: Session }) {
  const { snap, balances, signer } = session
  const total = snap.vaults.reduce((sum, v) => sum + holdings(v).value, 0)
  const open = (id: number) => { window.location.hash = `#/vault/${id}` }
  const vaults = [...snap.vaults].sort((a, b) => rangeWidth(a) - rangeWidth(b))
  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Vaults</h1>
        <p>Same GNOT/GNS pool, different range widths. A tighter range earns more while the price stays inside it, and moves more often.</p>
      </div>
      <div className="head-side">
        <p className="total">Total value <strong><NumberFlow value={total} format={{ maximumSignificantDigits: 5 }} /> GNS</strong></p>
        <a className="button secondary sm" href="#/create">Create a vault</a>
      </div>
    </header>
    <div className="table-wrap card flush wide-only">
      <table className="vaults">
        <thead><tr>
          <th>Vault</th><th className="num">Range width</th><th>Position</th><th className="num">Value</th><th className="num">Fees earned</th>
          {signer && <th className="num">{signer.kind === 'test' ? 'Test account' : 'Yours'}</th>}
          <th><span className="sr-only">Action</span></th>
        </tr></thead>
        <tbody>
          {vaults.map(v => {
            const { t0, t1 } = pairOf(v)
            const h = holdings(v)
            const s = statusOf(v)
            const mine = balances?.shares[v.id] ?? 0
            return <tr key={v.id} onClick={() => open(v.id)}>
              <td><a className="vault-cell" href={`#/vault/${v.id}`} onClick={e => e.stopPropagation()}>
                <Pair t0={t0} t1={t1} size={28} />
                <span><strong>{vaultName(v)}</strong><small>{v.symbol}</small></span>
              </a></td>
              <td className="num">±{pct(rangeWidth(v))}</td>
              <td><span className="range-cell"><MiniRange v={v} /><span className={`state ${s.tone}`}>{s.word}</span></span></td>
              <td className="num"><Amt n={h.value} token={t1} /></td>
              <td className="num"><Amt n={units(v.totalFees0) * h.price + units(v.totalFees1)} token={t1} /></td>
              {signer && <td className="num">{mine ? <><Amt n={units(mine)} token={shareToken(v)} /> <small>{v.totalSupply ? pct(mine / v.totalSupply) : ''}</small></> : '–'}</td>}
              <td className="num"><a className="button secondary sm" href={`#/vault/${v.id}`} onClick={e => e.stopPropagation()}>Deposit</a></td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
    <ul className="vault-rows phone-only">
      {vaults.map(v => {
        const { t0, t1 } = pairOf(v)
        const s = statusOf(v)
        return <li key={v.id}><a href={`#/vault/${v.id}`}>
          <Pair t0={t0} t1={t1} size={26} />
          <span><strong>{vaultName(v)}</strong><small>±{pct(rangeWidth(v))}<span className={`state ${s.tone}`}>{s.word}</span></small></span>
          <Amt n={holdings(v).value} token={t1} />
          <CaretRight size={14} />
        </a></li>
      })}
    </ul>
  </div>
}
