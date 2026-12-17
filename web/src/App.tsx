import { useEffect, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { ArrowsClockwise, ArrowSquareOut } from '@phosphor-icons/react'
import { getBalances, getJSON, type AccountBalances, type Snapshot, type TxOk, type TxResult } from './lib/api'
import * as wallet from './lib/adena'
import { testAccountAllowed, type Session, type Signer } from './lib/session'
import { setUsd } from './lib/tokens'
import { Tooltip } from '@base-ui/react/tooltip'
import { MotionConfig } from 'motion/react'
import { ConnectDialog, Header, TabBar } from './components/Shell'
import { Landing } from './components/Landing'
import { VaultList } from './components/VaultList'
import { VaultPage } from './components/VaultPage'
import { Portfolio } from './components/Portfolio'
import { Spinner } from './components/ui'
import { Reference, type Page } from './components/Reference'
import { PolicyStudio } from './components/PolicyStudio'
import { templateName } from './components/Market'
import { Keeper } from './components/Keeper'
import { CreateVault } from './components/CreateVault'

const route = () => window.location.hash.replace(/^#\/?/, '')
const HOME_TITLE = document.title
const TITLES: Record<string, string> = { vaults: 'Vaults', create: 'Create a vault', portfolio: 'Portfolio', strategies: 'Strategies', keeper: 'Keeper' }

export default function App() {
  const [path, setPath] = useState(route)
  const [snap, setSnap] = useState<Snapshot>()
  const [fault, setFault] = useState('')
  const [refreshing, setRefreshing] = useState(true)
  const [revision, setRevision] = useState(0)
  const [signer, setSigner] = useState<Signer | null>(null)
  const [signerSet, setSignerSet] = useState(false)
  const [balances, setBalances] = useState<AccountBalances & { gnot?: number }>()
  const [balanceError, setBalanceError] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [sending, setSending] = useState(false)
  const [recent, setRecent] = useState<TxOk[]>([])
  const [page, setPage] = useState<Page | null>(null)
  const refresh = () => setRevision(n => n + 1)

  useEffect(() => {
    const onHash = () => { setPath(route()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let live = true
    let timer: number
    async function read() {
      setRefreshing(true)
      try {
        const next = await getJSON<Snapshot>('/api/vaults')
        if (![next.vaults, next.pools, next.policies].every(Array.isArray)) throw new Error('Incomplete vault data.')
        if (live) { wallet.setChain(next.chainId, next.rpc); setUsd(next.usd, next.chainId); setSnap(next); setFault('') }
      } catch (e) {
        if (live) setFault(e instanceof Error ? e.message || e.name : String(e))
      } finally {
        if (live) { setRefreshing(false); timer = window.setTimeout(read, 20000) }
      }
    }
    read()
    return () => { live = false; clearTimeout(timer) }
  }, [revision])

  // Judges land on a working account: on testnets the funded test account is preselected.
  useEffect(() => {
    if (!snap || signerSet) return
    setSignerSet(true)
    if (testAccountAllowed(snap.chainId) && localStorage.getItem('gimbal-signer') !== 'none') setSigner({ kind: 'test', address: snap.keeper })
  }, [snap, signerSet])

  useEffect(() => {
    if (!signer || !snap) { setBalances(undefined); return }
    let live = true
    getBalances(signer.address)
      .then(d => { if (live) { setBalances(d); setBalanceError(false) } })
      .catch(() => { if (live) { setBalances(undefined); setBalanceError(true) } })
    return () => { live = false }
  }, [signer, snap])

  async function connectAdena() {
    setConnecting(true)
    try {
      const address = await wallet.connect()
      setSigner({ kind: 'wallet', address })
      localStorage.setItem('gimbal-signer', 'wallet')
      setConnectOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not connect to Adena')
    } finally {
      setConnecting(false)
    }
  }

  async function send(tx: () => Promise<TxResult>, opts: { quiet?: boolean } = {}): Promise<TxResult | null> {
    if (sending) return null
    if (fault) {
      toast.error('Not sent', { description: 'The app lost touch with the chain. It retries on its own; try again in a moment.' })
      return null
    }
    setSending(true)
    const failed = (r: TxResult) => !r.ok && !opts.quiet
      && toast.error(`${r.func ?? 'Transaction'} didn't go through`, { description: r.reason || r.error })
    try {
      const result = await tx()
      const done = [...(result.prep || []), ...(result.ok ? [result] : [])]
      if (done.length) setRecent(list => [...done.reverse(), ...list])
      if (result.ok) toast.success(`${result.func} confirmed`, { action: { label: 'Activity', onClick: () => setPage('Transactions') } })
      else failed(result)
      return result
    } catch (e) {
      const result: TxResult = { ok: false, error: 'error', reason: e instanceof Error ? e.message : String(e) }
      failed(result)
      return result
    } finally {
      setSending(false)
      refresh()
    }
  }

  const session: Session | null = snap ? {
    snap, signer, balances, balanceError, busy: sending || connecting, stale: !!fault,
    openConnect: () => setConnectOpen(true), send,
  } : null
  const vaultMatch = path.match(/^vault\/(\d+)/)
  const vault = vaultMatch && snap?.vaults.find(v => v.id === Number(vaultMatch[1]))
  const pageName = vault ? vault.name : TITLES[path.split("/")[0]]
  useEffect(() => { document.title = pageName ? `${pageName} · Gimbal` : HOME_TITLE }, [pageName])

  return <MotionConfig reducedMotion="user"><Tooltip.Provider delay={150}>
    <button className="skip" onClick={() => document.getElementById('main')?.focus()}>Skip to content</button>
    <Header route={path} session={session} chainId={snap?.chainId}
      onSignOut={() => { setSigner(null); localStorage.setItem('gimbal-signer', 'none') }} />
    <main id="main" tabIndex={-1} className={path === '' ? 'shell wide' : 'shell'}>
      {fault && <div className="notice" role="alert">
        <span>{snap ? `Showing data from block ${snap.blockHeight.toLocaleString('en-US')}. Transactions are paused until the network answers.` : 'Could not reach the network.'}</span>
        <button className="button secondary sm" disabled={refreshing} onClick={refresh}>Retry</button>
      </div>}
      {!session
        ? !fault && <div className="loading" role="status"><Spinner /> Loading vaults</div>
        : vaultMatch
          ? vault ? <VaultPage key={vault.id} session={session} vault={vault} /> : refreshing ? <p className="empty" role="status">Loading vault</p> : <p className="empty">This vault does not exist. <a href="#/vaults">See all vaults</a></p>
          : path === 'vaults' ? <VaultList session={session} />
          : path === 'create' ? <CreateVault session={session} />
          : path === 'portfolio' ? <Portfolio session={session} recent={recent} />
          : path.startsWith('strategies') ? <PolicyStudio key={path} snap={session.snap} initialPolicy={templateName(path.split('/')[1] ?? '')} />
          : path === 'keeper' ? <Keeper session={session} />
          : <Landing session={session} />}
    </main>
    {snap && <footer className="footer">
      <span className="block">Block {snap.blockHeight.toLocaleString('en-US')}
        <button className="icon-button" aria-label="Refresh" disabled={refreshing} onClick={refresh}><ArrowsClockwise size={14} className={refreshing ? 'spin' : ''} /></button>
      </span>
      <button onClick={() => setPage('Transactions')}>Activity</button>
      <button onClick={() => setPage('How it works')}>How it works</button>
      <a href={snap.gnowebUrl} target="_blank" rel="noreferrer">Realm on gnoweb <ArrowSquareOut size={12} /></a>
      <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ © TradingView, Inc.</a>
    </footer>}
    <TabBar route={path} />
    <ConnectDialog open={connectOpen} close={() => setConnectOpen(false)} snap={snap} connecting={connecting}
      keeper={snap?.keeper} onAdena={connectAdena}
      onTest={s => { setSigner(s); localStorage.setItem('gimbal-signer', 'test'); setConnectOpen(false) }} />
    <Reference recent={recent} page={page} chainId={snap?.chainId ?? ''} close={() => setPage(null)} />
    <Toaster position="bottom-right" theme="dark" mobileOffset={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }} />
  </Tooltip.Provider></MotionConfig>
}
