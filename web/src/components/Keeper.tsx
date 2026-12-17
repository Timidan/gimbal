import { useEffect, useState } from 'react'
import { getKeeperScript, postTx, type Vault } from '../lib/api'
import * as wallet from '../lib/adena'
import type { Session } from '../lib/session'
import { pairOf, rangeWidth, vaultName } from '../lib/tokens'
import { Code } from './Code'
import { statusOf } from './VaultPage'
import { Notice, Pair, Spinner, Term } from './ui'

const REASONS: Record<string, string> = {
  '5-min average within trigger': '5-min average is inside the trigger lines',
  'spot within hysteresis band': 'Price is inside the trigger lines',
  'new range would exclude the 5-min average': 'Waiting for the 5-min average',
  'new range too far from the 5-min average': 'Waiting for the 5-min average',
  'no active position yet': 'No position yet',
  'rebalance cooldown': 'Cooling down',
  'spot exceeds TWAP deviation': 'Waiting for the 5-min average',
  'pool oracle unavailable': 'Pool price updating',
}

function Row({ session, vault }: { session: Session; vault: Vault }) {
  const { snap, signer } = session
  const [acting, setActing] = useState('')
  const { t0, t1 } = pairOf(vault)
  const s = statusOf(vault)
  const dev = Math.abs(vault.spot - vault.twap)
  async function act(kind: 'rebalance' | 'compound') {
    if (!signer) return session.openConnect()
    setActing(kind)
    await session.send(() => signer.kind === 'test' ? postTx(kind, vault.id)
      : kind === 'rebalance' ? wallet.rebalance(signer.address, snap.activeRealmPath, vault.id)
      : wallet.compound(signer.address, snap.activeRealmPath, vault.id))
    setActing('')
  }
  return <tr>
    <td><a className="vault-cell" href={`#/vault/${vault.id}`}><Pair t0={t0} t1={t1} size={22} /><strong>{vaultName(vault)}</strong></a></td>
    <td><span className={`state ${s.tone}`}>{s.word}</span></td>
    <td className="num hide-phone">{dev} / {vault.maxDeviation} ticks</td>
    <td className="num hide-phone">{vault.rebalanceNote === 'rebalance cooldown' ? 'Cooling down' : `${vault.cooldown}s`}</td>
    <td className="note"><span className={vault.canRebalance ? 'state good' : 'state muted'}>{vault.canRebalance ? 'Ready' : REASONS[vault.rebalanceNote] ?? vault.rebalanceNote}</span></td>
    <td className="num actions">
      <button className="button secondary sm" disabled={!vault.canRebalance || !!acting || session.busy} onClick={() => act('rebalance')}>{acting === 'rebalance' && <Spinner />}Rebalance</button>
      <button className="button secondary sm" disabled={!vault.posId || vault.oracleReady === false || !!acting || session.busy} onClick={() => act('compound')}>{acting === 'compound' && <Spinner />}Compound fees</button>
    </td>
  </tr>
}

export function Keeper({ session }: { session: Session }) {
  const [script, setScript] = useState<{ filename: string; source: string }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    getKeeperScript().then(d => live && setScript(d)).catch(e => live && setError(e.message))
    return () => { live = false }
  }, [])
  // The script defaults to onyx-1; on any other chain the commands must name it.
  const { chainId, rpc } = session.snap
  const env = chainId === 'onyx-1' || !rpc ? '' : `GIMBAL_RPC=${rpc} GIMBAL_CHAIN_ID=${chainId} `
  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Keeper</h1>
        <p>Anyone can call Rebalance and Compound. The caller earns 3% of the fees harvested.</p>
      </div>
    </header>
    <div className="table-wrap card flush">
      <table className="vaults keeper stack">
        <thead><tr>
          <th>Vault</th><th>Range</th><th className="num"><Term tip="How far the price is from its 5-minute average. Above the vault's limit, no move is allowed, so a one-block spike can't force one.">Price vs 5-min average</Term></th><th className="num"><Term tip="The shortest time allowed between two moves of the same vault.">Cooldown</Term></th><th>Rebalance</th>
          <th><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>{[...session.snap.vaults].sort((a, b) => rangeWidth(a) - rangeWidth(b)).map(v => <Row key={v.id} session={session} vault={v} />)}</tbody>
      </table>
    </div>
    <section className="card bot">
      <div className="card-head"><h2>Run a keeper bot</h2></div>
      <Notice title="The bot signs with your own key">It checks every vault every 30 seconds and calls Rebalance when one is ready. Run it from a clone of <a className="link" href="https://github.com/Timidan/gimbal#run-it" target="_blank" rel="noreferrer">the repository</a> with a funded gnokey key, and start with a dry run.</Notice>
      <Code command label="Dry run" source={`${env}node scripts/gimbal-keeper.mjs --once --dry-run`} />
      <Code command label="Run" source={`${env}node scripts/gimbal-keeper.mjs --execute`} />
      {script?.source ? <details className="source"><summary>Read the full script</summary><Code label={script.filename} source={script.source} /></details>
        : error ? <p role="alert" className="error">{error}</p> : <p className="muted"><Spinner /> Loading the script</p>}
    </section>
  </div>
}
