import NumberFlow from '@number-flow/react'
import { ArrowSquareOut, Check } from '@phosphor-icons/react'
import type { TxOk } from '../lib/api'
import type { Session } from '../lib/session'
import { GNOT, GNS, holdings, pairOf, pct, shareToken, short, vaultName, units, WUGNOT } from '../lib/tokens'
import { SITES } from './Shell'
import { statusOf } from './VaultPage'
import { Amt, Notice, Pair, Usd } from './ui'

export function Portfolio({ session, recent }: { session: Session; recent: TxOk[] }) {
  const { snap, signer, balances } = session
  if (!signer) return <div className="page">
    <header className="page-head"><div><h1>Portfolio</h1></div></header>
    <Notice title="Connect to see your vault shares" action={<button className="button primary sm" onClick={session.openConnect}>Connect wallet</button>}>
      {snap.chainId === 'gnoland-1' && <>No wallet? <a className="link" href={`${SITES[0][2]}/#/portfolio`}>The testnet app</a> shows a test account's shares.</>}
    </Notice>
  </div>

  const rows = snap.vaults.map(v => {
    const mine = balances?.shares[v.id] ?? 0
    const share = v.totalSupply ? mine / v.totalSupply : 0
    const h = holdings(v)
    return { v, mine, share, value: share * h.value, a0: share * h.a0, a1: share * h.a1 }
  }).filter(r => r.mine > 0)
  const total = rows.reduce((s, r) => s + r.value, 0)

  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Portfolio</h1>
        <p>{signer.kind === 'test' ? 'Gimbal test account' : 'Adena wallet'} <code>{short(signer.address, 10, 6)}</code></p>
      </div>
    </header>

    <dl className="summary card">
      <div><dt>In vaults</dt><dd>{balances ? <><NumberFlow value={total} format={{ maximumSignificantDigits: 5 }} /> <small>GNS</small></> : '–'}</dd>{balances && <Usd parts={rows.flatMap(r => { const { t0, t1 } = pairOf(r.v); return [[r.a0, t0], [r.a1, t1]] as [number, typeof t0][] })} />}</div>
      {balances?.gnot != null && <div><dt>Wallet GNOT</dt><dd><Amt n={units(balances.gnot)} token={GNOT} size={18} /></dd><Usd n={units(balances.gnot)} token={GNOT} /></div>}
      <div><dt>Wallet WUGNOT</dt><dd>{balances ? <Amt n={units(balances.wugnot)} token={WUGNOT} size={18} /> : '–'}</dd>{balances && <Usd n={units(balances.wugnot)} token={WUGNOT} />}</div>
      <div><dt>Wallet GNS</dt><dd>{balances ? <Amt n={units(balances.gns)} token={GNS} size={18} /> : '–'}</dd>{balances && <Usd n={units(balances.gns)} token={GNS} />}</div>
    </dl>

    <section className="card flush">
      <div className="card-head padded"><h2>Vault positions</h2></div>
      {!balances ? <p className="empty padded">{session.balanceError ? 'Balances are unavailable right now. They retry on their own.' : 'Loading your vault shares…'}</p>
        : rows.length ? <div className="table-wrap"><table className="vaults stack">
        <thead><tr><th>Vault</th><th>Range</th><th className="num">Shares</th><th className="num">Share of vault</th><th className="num">Holds</th><th className="num">Value</th></tr></thead>
        <tbody>{rows.map(({ v, mine, share, value, a0, a1 }) => {
          const { t0, t1 } = pairOf(v)
          const s = statusOf(v)
          return <tr key={v.id} onClick={() => { window.location.hash = `#/vault/${v.id}` }}>
            <td><a className="vault-cell" href={`#/vault/${v.id}`} onClick={e => e.stopPropagation()}><Pair t0={t0} t1={t1} size={24} /><strong>{vaultName(v)}</strong></a></td>
            <td className="status"><span className={`state ${s.tone}`}>{s.word}</span></td>
            <td className="num hide-phone"><Amt n={units(mine)} token={shareToken(v)} /></td>
            <td className="num hide-phone">{pct(share)}</td>
            <td className="num hide-phone"><span className="holds"><Amt n={a0} token={t0} /><Amt n={a1} token={t1} /></span><Usd parts={[[a0, t0], [a1, t1]]} /></td>
            <td className="num"><Amt n={value} token={t1} /><Usd parts={[[a0, t0], [a1, t1]]} /></td>
          </tr>
        })}</tbody>
      </table></div>
        : <p className="empty padded">No vault shares yet. <a className="link" href="#/vaults">Pick a vault</a></p>}
    </section>

    <section className="card">
      <div className="card-head"><h2>This session</h2></div>
      {recent.length ? <ul className="receipts">{recent.map(tx => <li key={tx.txHash}>
        <Check size={16} weight="bold" className="good" />
        <span>{tx.func}<small>{tx.height ? `Block ${tx.height.toLocaleString('en-US')}` : 'Submitted'}</small></span>
        <a href={tx.explorerUrl} target="_blank" rel="noreferrer">Gnoscan <ArrowSquareOut size={14} /></a>
      </li>)}</ul> : <p className="empty">None yet.</p>}
    </section>
  </div>
}
