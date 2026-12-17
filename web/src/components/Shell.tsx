import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { toast } from 'sonner'
import { ArrowSquareOut, Copy, Flask, House, Robot, SignOut, SquaresFour, TreeStructure, Wallet, X } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Snapshot } from '../lib/api'
import type { Session, Signer } from '../lib/session'
import { testAccountAllowed } from '../lib/session'
import { fmt, GNOT, GNS, shareToken, short, units, WUGNOT } from '../lib/tokens'
import { Spinner, TokenIcon, Usd } from './ui'

/** Crossbar lockup: the price (orange) is the G's crossbar; the open G is the range that moves to meet it. */
export function Logo() {
  return <svg className="lockup" height="26" viewBox="0 0 628 160" role="img" aria-label="Gimbal">
    <defs><linearGradient id="gimbal-price" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffcf6b" /><stop offset="1" stopColor="#ff8a3d" /></linearGradient></defs>
    <path fill="currentColor" d="M150 10V22L130 42H76C51 42 38 57 38 80S51 118 76 118H117V92H150V150H76C31 150 4 122 4 80S31 10 76 10Z" />
    <path fill="url(#gimbal-price)" d="M84 64H150V96H64V84Z" />
    <g fill="currentColor" fillRule="evenodd" transform="translate(192 28)">
      <path d="M50 0C74 0 91 13 94 33H75C72 22 63 16 50 16C31 16 20 30 20 52S31 88 50 88C66 88 77 79 78 63H47V56L55 48H96V58C96 86 79 104 50 104C20 104 1 83 1 52S20 0 50 0Z" />
      <path d="M106 2H123V19H106ZM106 28H123V102H106Z" />
      <path d="M264 28H281V39C285 31 293 26 303 26C314 26 321 31 325 40C330 31 338 26 350 26C366 26 375 36 375 54V102H357V57C357 46 353 41 344 41C334 41 329 48 329 59V102H311V57C311 46 307 41 298 41C288 41 282 48 282 59V102H264Z" transform="translate(-131 0)" />
      <path d="M254 0H271V102H254Z" />
      <path d="M37 0C60 0 74 15 74 39S60 78 37 78S0 63 0 39S14 0 37 0ZM37 15C24 15 18 24 18 39S24 63 37 63S56 54 56 39S50 15 37 15Z" transform="translate(254 26)" />
      <path d="M37 0C60 0 74 15 74 39S60 78 37 78S0 63 0 39S14 0 37 0ZM37 15C24 15 18 24 18 39S24 63 37 63S56 54 56 39S50 15 37 15Z" transform="translate(336 26)" />
      <path d="M393 28H410V102H393Z" />
      <path d="M419 0H436V102H419Z" />
    </g>
  </svg>
}

const NAV = [
  ['#/vaults', 'Vaults', SquaresFour],
  ['#/portfolio', 'Portfolio', Wallet],
  ['#/strategies', 'Strategies', TreeStructure],
  ['#/keeper', 'Keeper', Robot],
] as const

const isAt = (route: string, href: string) => {
  const key = href.slice(2)
  return key === 'vaults' ? route === 'vaults' || route === 'create' || route.startsWith('vault/') : route.startsWith(key)
}

export function Header({ route, session, chainId, onSignOut }: { route: string; session: Session | null; chainId?: string; onSignOut: () => void }) {
  return <header className="topbar">
    <div className="bar">
      <a className="brand" href="#/" aria-label="Gimbal home"><Logo /></a>
      <nav aria-label="Main">
        {NAV.map(([href, label]) => <a key={href} href={href} aria-current={isAt(route, href) ? 'page' : undefined}>{label}</a>)}
      </nav>
      <div className="account">
        {chainId && <NetworkSwitch chainId={chainId} route={route} />}
        {session && <AccountButton session={session} onSignOut={onSignOut} />}
      </div>
    </div>
  </header>
}

/** Testnet and mainnet run as two copies of the app; the other one opens on the same page. */
export const SITES = [['onyx-1', 'Testnet', 'https://gimbal.timidan.xyz'], ['gnoland-1', 'Mainnet', 'https://mainnet.gimbal.timidan.xyz']] as const

function NetworkSwitch({ chainId, route }: { chainId: string; route: string }) {
  return <nav className="segmented net-switch" aria-label="Network">
    {SITES.map(([id, label, url]) => id === chainId
      ? <span key={id} className="on" aria-current="page">{label}</span>
      : <a key={id} href={`${url}/#/${route}`}>{label}</a>)}
  </nav>
}

/** Phones get a bottom tab bar instead of the top nav. */
export function TabBar({ route }: { route: string }) {
  return <nav className="tabbar" aria-label="Main">
    <a href="#/" aria-current={route === '' ? 'page' : undefined}><House size={22} />Home</a>
    {NAV.map(([href, label, Icon]) =>
      <a key={href} href={href} aria-current={isAt(route, href) ? 'page' : undefined}><Icon size={22} />{label}</a>)}
  </nav>
}

function AccountButton({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const { signer, balances, balanceError, snap } = session
  const [menu, setMenu] = useState(false)
  if (!signer) return <button className="button primary sm" aria-label="Connect wallet" onClick={session.openConnect}><span>Connect<span className="connect-word"> wallet</span></span></button>
  const held = snap.vaults.filter(v => (balances?.shares[v.id] ?? 0) > 0)
  return <Popover.Root open={menu} onOpenChange={setMenu}>
    <Popover.Trigger className={`account-button ${signer.kind}`}>
      {signer.kind === 'test' ? <Flask size={16} /> : <Wallet size={16} />}
      <span>{short(signer.address)}</span>
      {signer.kind === 'test' && <small>Test account</small>}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="layer" align="end" sideOffset={10}>
        <Popover.Popup className="menu account-menu">
          <div className="who">
            <strong>{signer.kind === 'test' ? 'Gimbal test account' : 'Adena wallet'}</strong>
            <button className="icon-button" aria-label="Copy address" onClick={() => navigator.clipboard.writeText(signer.address).then(() => toast.success('Address copied'))}>
              <code>{short(signer.address, 10, 6)}</code><Copy size={16} />
            </button>
          </div>
          {balances ? <ul className="balances">
            {balances.gnot != null && <li><TokenIcon token={GNOT} />GNOT<span>{fmt(units(balances.gnot))} <Usd n={units(balances.gnot)} token={GNOT} /></span></li>}
            <li><TokenIcon token={WUGNOT} />WUGNOT<span>{fmt(units(balances.wugnot))} <Usd n={units(balances.wugnot)} token={WUGNOT} /></span></li>
            <li><TokenIcon token={GNS} />GNS<span>{fmt(units(balances.gns))} <Usd n={units(balances.gns)} token={GNS} /></span></li>
            {held.map(v => <li key={v.id}><TokenIcon token={shareToken(v)} />{v.symbol}<span>{fmt(units(balances.shares[v.id]))}</span></li>)}
          </ul> : <p className="muted">{balanceError ? 'Balances unavailable' : <><Spinner size={14} /> Loading balances</>}</p>}
          <div className="menu-actions">
            <a href={`https://gnoscan.io/account/${signer.address}?chainId=${snap.chainId}`} target="_blank" rel="noreferrer">Gnoscan <ArrowSquareOut size={14} /></a>
            <button onClick={() => { setMenu(false); session.openConnect() }}>Switch</button>
            <button onClick={onSignOut}><SignOut size={14} /> Disconnect</button>
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}

export function ConnectDialog({ open, close, snap, connecting, onAdena, onTest, keeper }: {
  open: boolean; close: () => void; snap?: Snapshot; connecting: boolean
  onAdena: () => void; onTest: (s: Signer) => void; keeper?: string
}) {
  const testOk = !!snap && !!keeper && testAccountAllowed(snap.chainId)
  return <Dialog.Root open={open} onOpenChange={o => { if (!o) close() }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="backdrop" />
      <Dialog.Popup className="modal connect">
        <div className="modal-head">
          <Dialog.Title>Connect</Dialog.Title>
          <Dialog.Close className="icon-button" aria-label="Close"><X size={18} /></Dialog.Close>
        </div>
        <button className="wallet-option" disabled={connecting} onClick={onAdena}>
          <img src="/adena.png" width="32" height="32" alt="" />
          <span><strong>Adena</strong><small>Gno.land browser wallet</small></span>
          {connecting && <Spinner />}
        </button>
        {testOk && <button className="wallet-option" onClick={() => onTest({ kind: 'test', address: keeper! })}>
          <span className="option-icon"><Flask size={18} /></span>
          <span><strong>Test account</strong><small>Funded by Gimbal on {snap!.chainId}. Deposits up to 0.1 GNOT.</small></span>
        </button>}
        <p className="fine">No Adena yet? <a href="https://adena.app" target="_blank" rel="noreferrer">Get the extension</a>{snap?.chainId === 'gnoland-1' && <>, or <a href={SITES[0][2]}>try the testnet app</a>, where a test account signs for you</>}</p>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}
