import { useEffect, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Menu } from '@base-ui/react/menu'
import NumberFlow from '@number-flow/react'
import { ArrowSquareOut, CaretDown, Check, Warning, X } from '@phosphor-icons/react'
import { getPreview, postDemo, type DepositPreview, type TxResult, type Vault } from '../lib/api'
import * as wallet from '../lib/adena'
import type { Session } from '../lib/session'
import { fmt, GNOT, holdings, pairOf, shareToken, short, units, WUGNOT, type TokenMeta } from '../lib/tokens'
import { Amt, Notice, Segmented, Spinner, Term, TokenIcon, Usd } from './ui'

const TEST_CAP = 100000
type Pick = 'GNOT' | 'WUGNOT' | 'GNS' | 'BOTH'

// Six decimals, no rounding of over-precise input.
export function micro(value: string) {
  if (!/^\d*\.?\d{0,6}$/.test(value)) return 0
  const [whole, fraction = ''] = value.split('.')
  const raw = Number((whole || '0') + fraction.padEnd(6, '0'))
  return Number.isSafeInteger(raw) ? raw : 0
}

function useQuote(id: number, raw0: number, raw1: number) {
  const [res, setRes] = useState<{ key: string; data?: DepositPreview; error?: string }>()
  const key = `${id}/${raw0}/${raw1}`
  useEffect(() => {
    if (!raw0 && !raw1) return
    let live = true
    const t = window.setTimeout(() => {
      getPreview(id, raw0, raw1)
        .then(data => live && setRes({ key, data }))
        .catch(e => live && setRes({ key, error: e.message || 'Quote unavailable' }))
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [key, id, raw0, raw1])
  return res?.key === key ? res : undefined
}

function AmountInput({ token, value, onChange, balance, max, menu, readOnly }: {
  token: TokenMeta; value: string; onChange: (v: string) => void; balance?: number; max?: number
  menu?: React.ReactNode; readOnly?: boolean
}) {
  const cap = max ?? balance
  return <div className="amount-input">
    <div className="row">
      <input inputMode="decimal" autoComplete="off" placeholder="0" value={value} readOnly={readOnly}
        aria-label={`${token.symbol} amount`}
        onChange={e => /^\d*\.?\d{0,6}$/.test(e.target.value) && onChange(e.target.value)} />
      {menu ?? <span className="token-chip"><TokenIcon token={token} size={22} />{token.symbol}</span>}
    </div>
    <div className="row meta">
      <span className="worth">{Number(value) > 0 && <Usd n={Number(value)} token={token} />}{balance == null ? '' : `Balance ${fmt(units(balance), 6)}`}</span>
      {cap ? <span className="quick">
        <button type="button" onClick={() => onChange(String(units(Math.floor(cap / 2))))}>Half</button>
        <button type="button" onClick={() => onChange(String(units(cap)))}>Max</button>
      </span> : null}
    </div>
  </div>
}

type Step = { label: string; detail: string }
type Phase = { at: 'review' } | { at: 'pending' } | { at: 'done'; result: TxResult } | { at: 'failed'; reason: string }

function Review({ open, close, title, lines, steps, payer, confirm, run }: {
  open: boolean; close: () => void; title: string; lines: React.ReactNode; steps: Step[]; payer: string; confirm: string
  run: () => Promise<TxResult | null>
}) {
  const [phase, setPhase] = useState<Phase>({ at: 'review' })
  // The form clears on success, so the receipt shows the lines as they were when confirmed.
  const [confirmed, setConfirmed] = useState<React.ReactNode>(null)
  useEffect(() => { if (open) setPhase({ at: 'review' }) }, [open])
  async function go() {
    setConfirmed(lines)
    setPhase({ at: 'pending' })
    const result = await run()
    if (!result) return setPhase({ at: 'review' })
    setPhase(result.ok ? { at: 'done', result } : { at: 'failed', reason: result.reason || result.error })
  }
  const txs = phase.at === 'done' ? [...(phase.result.prep ?? []), ...(phase.result.ok ? [phase.result] : [])] : []
  return <Dialog.Root open={open} onOpenChange={o => { if (!o && phase.at !== 'pending') close() }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="backdrop" />
      <Dialog.Popup className="modal review">
        <div className="modal-head">
          <Dialog.Title>{phase.at === 'done' ? 'Transaction confirmed' : phase.at === 'failed' ? 'Transaction failed' : title}</Dialog.Title>
          <Dialog.Close className="icon-button" aria-label="Close" disabled={phase.at === 'pending'}><X size={18} /></Dialog.Close>
        </div>
        {phase.at === 'done' ? confirmed : lines}
        {phase.at !== 'done' && <ol className={`steps ${phase.at}`}>
          {steps.map((s, i) => <li key={i}>
            {steps.length > 1 && <span className="index">{i + 1}</span>}
            <span><strong>{s.label}</strong><small>{s.detail}</small></span>
          </li>)}
        </ol>}
        {phase.at === 'done' && <ul className="receipts">
          {txs.map(tx => <li key={tx.txHash}>
            <Check size={16} weight="bold" className="good" />
            <span>{tx.func}<small>{tx.height ? `Block ${tx.height.toLocaleString('en-US')}` : 'Submitted'}</small></span>
            <a href={tx.explorerUrl} target="_blank" rel="noreferrer">Gnoscan <ArrowSquareOut size={14} /></a>
          </li>)}
        </ul>}
        {phase.at === 'failed' && <p className="error" role="alert"><Warning size={16} /> {phase.reason}</p>}
        {phase.at !== 'done' && <p className="payer">{payer}</p>}
        {phase.at === 'done'
          ? <Dialog.Close className="button secondary block">Done</Dialog.Close>
          : <button className="button primary block" disabled={phase.at === 'pending'} onClick={go}>
            {phase.at === 'pending' ? <><Spinner /> Waiting for confirmation</> : phase.at === 'failed' ? 'Try again' : confirm}
          </button>}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}

function Deposit({ session, vault }: { session: Session; vault: Vault }) {
  const { snap, signer, balances } = session
  const { key0, key1, t1, t0: pairT0 } = pairOf(vault)
  const native = key0 === 'gno.land/r/gnoland/wugnot.wugnot'
  const t0 = native ? WUGNOT : pairT0
  const test = signer?.kind === 'test'
  const [pick, setPick] = useState<Pick>(native ? 'GNOT' : 'WUGNOT')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [open, setOpen] = useState(false)
  const choice = test ? 'GNOT' : pick
  const raw0 = choice === 'GNS' ? 0 : micro(a)
  const raw1 = choice === 'GNS' ? micro(a) : choice === 'BOTH' ? micro(b) : 0
  const wrap = native && (choice === 'GNOT' || choice === 'BOTH')
  const in0: TokenMeta = wrap ? GNOT : t0
  const bal = (key: 'gnot' | 'wugnot' | 'gns') => balances?.[key]
  const bal0 = test ? undefined : wrap ? bal('gnot') : native ? bal('wugnot') : undefined
  const bal1 = test ? undefined : t1.symbol === 'GNS' ? bal('gns') : undefined
  const quote = useQuote(vault.id, raw0, raw1)
  const h = holdings(vault)
  const value = units(raw0) * h.price + units(raw1)
  const over0 = bal0 != null && raw0 > bal0, over1 = bal1 != null && raw1 > bal1
  const overCap = test && raw0 > TEST_CAP
  const amountsOk = choice === 'BOTH' ? raw0 > 0 && raw1 > 0 : raw0 + raw1 > 0
  const label = !signer ? 'Connect wallet'
    : !amountsOk ? 'Enter an amount'
    : vault.oracleReady === false ? 'Pool price updating, retry in 5 min'
    : overCap ? 'Test account limit is 0.1 GNOT'
    : over0 ? `Not enough ${in0.symbol}` : over1 ? `Not enough ${t1.symbol}`
    : quote?.error ? 'Quote unavailable' : !quote ? 'Fetching quote…' : 'Review deposit'
  const ready = label === 'Review deposit'
  const q = quote?.data
  // Value after the fitting swap the vault makes first, at the pool price; shares are that part of the vault.
  const fitted = q ? (q.zeroForOne ? units(raw0 - q.swapIn) * h.price + units(raw1 + q.estOut) : units(raw0 + q.estOut) * h.price + units(raw1 - q.swapIn)) : value
  // An empty vault mints the deposit's value in raw token0, less 1,000 locked shares (p/gimbal CalcMintShares).
  const rawShares = vault.totalSupply ? (h.value ? (fitted / h.value) * vault.totalSupply : null)
    : q ? (fitted / h.price) * 1e6 - 1000 : null
  const estShares = rawShares != null && rawShares > 0 ? units(rawShares) : null
  // Deposit reverts below 99% of the quote: room for fees the vault collects first and a slightly stale price.
  const minShares = !test && estShares != null ? Math.floor(rawShares! * 0.99) : 0

  const menu = !test && <Menu.Root>
    <Menu.Trigger className="token-chip select"><TokenIcon token={choice === 'GNS' ? t1 : in0} size={22} />{choice === 'BOTH' ? in0.symbol : choice === 'GNS' ? t1.symbol : in0.symbol}<CaretDown size={14} /></Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="layer" align="end" sideOffset={8}>
        <Menu.Popup className="menu">
          {native && <Menu.Item onClick={() => setPick('GNOT')}><TokenIcon token={GNOT} />GNOT<small>Wrapped for you</small></Menu.Item>}
          <Menu.Item onClick={() => setPick('WUGNOT')}><TokenIcon token={t0} />{t0.symbol}</Menu.Item>
          <Menu.Item onClick={() => setPick('GNS')}><TokenIcon token={t1} />{t1.symbol}</Menu.Item>
          <Menu.Item onClick={() => setPick('BOTH')}><span className="pair-icons"><TokenIcon token={in0} /><TokenIcon token={t1} /></span>Both tokens</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>

  const steps: Step[] = []
  if (raw0) {
    if (wrap && !test) steps.push({ label: `Wrap ${fmt(units(raw0), 6)} GNOT`, detail: 'r/gnoland/wugnot · Deposit' })
    if (!test) steps.push({ label: `Approve ${fmt(units(raw0), 6)} ${t0.symbol}`, detail: `Lets Gimbal pull it once` })
  }
  if (raw1 && !test) steps.push({ label: `Approve ${fmt(units(raw1), 6)} ${t1.symbol}`, detail: 'Lets Gimbal pull it once' })
  steps.push({ label: `Deposit into ${vault.symbol}`, detail: q ? `Swaps ${fmt(units(q.swapIn))} ${q.zeroForOne ? t0.symbol : t1.symbol} to fit the range, then adds liquidity to NFT #${vault.posId || 'new'}` : 'Adds liquidity to the vault position' })

  return <>
    {test && <Notice title={`Shared test account on ${snap.chainId}`}>Gimbal signs and pays the fee. Deposits (up to 0.1 GNOT each) and their shares stay in this account{balances?.gnot != null && <>, which holds <Amt n={units(balances.gnot)} token={GNOT} /> <Usd n={units(balances.gnot)} token={GNOT} /></>}. <button type="button" className="text-button" onClick={session.openConnect}>Use Adena</button> to deposit as yourself.</Notice>}
    <AmountInput token={choice === 'GNS' ? t1 : in0} value={a} onChange={setA} balance={choice === 'GNS' ? bal1 : bal0}
      max={test ? TEST_CAP : undefined} menu={menu || undefined} />
    {choice === 'BOTH' && <AmountInput token={t1} value={b} onChange={setB} balance={bal1} />}
    <dl className="quote" aria-live="polite">
      <div className="receive"><dt><Term tip={test ? `Vault shares (${vault.symbol}) go to the shared test account, not to you. Connect Adena to hold your own.` : `Vault shares (${vault.symbol}), a GRC20 token. Withdraw them any time for your part of everything the vault holds.`}>You receive</Term></dt><dd>{estShares != null && amountsOk
        ? <span className="amt">≈ <NumberFlow value={estShares} format={{ maximumSignificantDigits: 4 }} /><TokenIcon token={shareToken(vault)} size={18} /><small>{vault.symbol}</small></span>
        : <span className="amt">{vault.symbol}<TokenIcon token={shareToken(vault)} size={14} /></span>}</dd></div>
      {amountsOk && <div><dt><Term tip="The range needs both tokens in a set mix, so the vault swaps part of your deposit on GnoSwap first.">Fitting swap</Term></dt><dd>{q
        ? <><Amt n={units(q.swapIn)} token={q.zeroForOne ? t0 : t1} /> → <Amt n={units(q.estOut)} token={q.zeroForOne ? t1 : t0} /></>
        : quote?.error ? <span className="muted">Quote unavailable</span> : <span className="placeholder" aria-label="Getting a quote" />}</dd></div>}
      <div><dt><Term tip="Gimbal charges nothing to deposit or withdraw. The swap above pays GnoSwap's usual swap fees.">Gimbal deposit fee</Term></dt><dd>0%</dd></div>
      <div><dt><Term tip="Taken only from the swap fees the position earns: 7% to the Gimbal treasury, 3% to whoever sends the transaction that collects them. Your deposit itself is never charged.">Performance fee</Term></dt><dd>10% of swap fees earned</dd></div>
    </dl>
    <button className="button primary block" disabled={!!signer && !ready}
      onClick={() => signer ? setOpen(true) : session.openConnect()}>{label}</button>
    {!test && <p className="fine">The vault code is unaudited. A deposit can come back worth less than you put in: the pool price moves, and each range move pays swap fees.</p>}
    <Review open={open} close={() => setOpen(false)} title="Review deposit"
      confirm={test ? 'Deposit with test account' : 'Confirm in Adena'}
      payer={test ? `Signed and paid by Gimbal's test account ${short(signer!.address)} on ${snap.chainId}.` : `Signed in Adena as one transaction. Network fee paid by ${short(signer?.address ?? '')}.`}
      steps={steps}
      lines={<div className="review-lines">
        <div><small>You deposit</small><strong>{raw0 > 0 && <><TokenIcon token={in0} size={22} />{fmt(units(raw0), 6)} {in0.symbol}</>}{raw0 > 0 && raw1 > 0 && ' + '}{raw1 > 0 && <><TokenIcon token={t1} size={22} />{fmt(units(raw1), 6)} {t1.symbol}</>}</strong><Usd parts={[[units(raw0), in0], [units(raw1), t1]]} /></div>
        {estShares != null && <div><small>You receive</small><strong><TokenIcon token={shareToken(vault)} size={22} />≈ {fmt(estShares)} {vault.symbol}</strong></div>}
        {minShares > 0 && <div><small><Term tip="If the pool moves and the vault would mint fewer shares, the whole transaction reverts. Only the network fee is spent.">At least</Term></small><strong>{fmt(units(minShares))} {vault.symbol}</strong></div>}
      </div>}
      run={() => session.send(() => test
        ? postDemo('deposit', { vaultId: vault.id, amt0: raw0, amt1: raw1 })
        : wallet.deposit(signer!.address, snap.activeRealmPath, snap.realmAddr!, vault.id, raw0, raw1, key0, key1, wrap, minShares), { quiet: true })
        .then(r => { if (r?.ok) { setA(''); setB('') } return r })} />
  </>
}

function Withdraw({ session, vault }: { session: Session; vault: Vault }) {
  const { snap, signer, balances } = session
  // Withdraw pays out the pool's tokens: wrapped GNOT (WUGNOT), not native GNOT.
  const { out0: t0, out1: t1 } = pairOf(vault)
  const [a, setA] = useState('')
  const [open, setOpen] = useState(false)
  const shares = balances?.shares[vault.id]
  const raw = micro(a)
  const h = holdings(vault)
  const part = vault.totalSupply ? raw / vault.totalSupply : 0
  const wallets = signer?.kind === 'wallet'
  const label = !signer ? 'Connect wallet' : !wallets ? 'Connect Adena to withdraw'
    : !raw ? 'Enter an amount' : shares != null && raw > shares ? `Not enough ${vault.symbol}` : 'Review withdrawal'
  // The shared test account can't sign a withdrawal for you: say so before showing an amount to fill in.
  if (signer?.kind === 'test') return <>
    <Notice title="The test account's shares stay with it">Withdrawals return tokens to the wallet that owns the shares. Connect Adena, deposit, and you can withdraw your own any time.</Notice>
    <button className="button primary block" onClick={session.openConnect}>Connect Adena</button>
  </>
  return <>
    <AmountInput token={shareToken(vault)} value={a} onChange={setA} balance={shares} />
    <dl className="quote">
      <div><dt><Term tip="WUGNOT is GNOT wrapped for GnoSwap, one for one. The wugnot realm’s Withdraw turns it back into GNOT.">You receive</Term></dt><dd>{raw ? <><Amt n={h.a0 * part} token={t0} /> + <Amt n={h.a1 * part} token={t1} /> <Usd parts={[[h.a0 * part, t0], [h.a1 * part, t1]]} /></> : `${t0.symbol} + ${t1.symbol}`}</dd></div>
      <div><dt><Term tip="Gimbal charges nothing to withdraw. You get your part of the position and of its uncollected fees.">Withdrawal fee</Term></dt><dd>0%</dd></div>
    </dl>
    <button className="button primary block" disabled={wallets && label !== 'Review withdrawal'}
      onClick={() => wallets ? setOpen(true) : session.openConnect()}>{label}</button>
    <Review open={open} close={() => setOpen(false)} title="Review withdrawal" confirm="Confirm in Adena"
      payer={`Signed in Adena. Network fee paid by ${short(signer?.address ?? '')}.`}
      steps={[{ label: `Redeem ${fmt(units(raw), 6)} ${vault.symbol}`, detail: `Removes your share of NFT #${vault.posId} and collects its fees` }]}
      lines={<div className="review-lines"><div><small>You receive</small><strong>
        <TokenIcon token={t0} size={22} />{fmt(h.a0 * part)} {t0.symbol} + <TokenIcon token={t1} size={22} />{fmt(h.a1 * part)} {t1.symbol}</strong></div></div>}
      run={() => session.send(() => wallet.withdraw(signer!.address, snap.activeRealmPath, vault.id, raw), { quiet: true })
        .then(r => { if (r?.ok) setA(''); return r })} />
  </>
}

export function DepositCard({ session, vault }: { session: Session; vault: Vault }) {
  const [tab, setTab] = useState<'deposit' | 'withdraw'>('deposit')
  return <section className="card deposit-card" aria-label="Deposit or withdraw">
    <Segmented label="Action" value={tab} onChange={setTab} options={[['deposit', 'Deposit'], ['withdraw', 'Withdraw']]} />
    {tab === 'deposit' ? <Deposit key={vault.id} session={session} vault={vault} /> : <Withdraw key={vault.id} session={session} vault={vault} />}
  </section>
}
