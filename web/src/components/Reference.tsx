/// <reference types="vite/client" />
import { Dialog } from '@base-ui/react/dialog'
import { ArrowSquareOut, X } from '@phosphor-icons/react'
import { explorerUrl, num, short, type TxOk } from '../lib/api'
import readme from '../../../README.md?raw'
import proofs from '../../../docs/live-proofs.md?raw'

export type Page = 'Transactions' | 'How it works'

type Receipt = { func: string; height: number; gasUsed: number; txHash: string; explorerUrl: string }

/** Gimbal's receipts on one chain: the README table under the given heading. */
const table = (heading: string, chainId: string): Receipt[] => (readme.split(`### ${heading}\n`)[1]?.split('\n### ')[0] ?? '').split('\n')
  .map(row => row.split('|').map(cell => cell.trim()))
  .filter(([, , block, , link]) => /^\d+$/.test(block ?? '') && /txhash=/.test(link ?? ''))
  .map(([, action, block, gas, link]) => {
    const txHash = decodeURIComponent(link.match(/txhash=([^&)]+)/)![1])
    return { func: action.replaceAll('`', ''), height: Number(block), gasUsed: Number(gas.replaceAll(',', '')), txHash, explorerUrl: explorerUrl(txHash, chainId) }
  })
  .sort((a, b) => b.height - a.height)

const RECORDED: Record<string, Receipt[]> = {
  'onyx-1': table('Testnet receipts (`onyx-1`)', 'onyx-1'),
  'gnoland-1': table('Mainnet receipts (`gnoland-1`)', 'gnoland-1'),
}

/** Earlier receipts, from before the rename, kept as an archive. */
const archive: Receipt[] = proofs.split('\n')
  .map(row => row.split('|').map(cell => cell.replaceAll('`', '').trim()))
  .filter(([, , block, , hash]) => /^\d+$/.test(block) && hash)
  .map(([, func, block, gas, txHash]) => ({ func, height: Number(block), gasUsed: Number(gas.replaceAll(',', '')), txHash, explorerUrl: explorerUrl(txHash, 'onyx-1') }))
  .sort((a, b) => b.height - a.height)

function Rows({ list }: { list: Receipt[] }) {
  return <ul className="receipts">
    {list.map(({ func, height, gasUsed, txHash, explorerUrl: href }) => (
      <li key={txHash}>
        <a href={href} target="_blank" rel="noreferrer">
          <span>{func}<small>{height ? 'Block ' + num(height) : 'Submitted'}{gasUsed ? ' · ' + num(gasUsed) + ' gas' : ''}</small></span>
          <span>{short(txHash, 6, 4)} <ArrowSquareOut size={14} /></span>
        </a>
      </li>
    ))}
  </ul>
}

function Receipts({ recent, chainId }: { recent: TxOk[]; chainId: string }) {
  const recorded = RECORDED[chainId] ?? []
  return <>
    <p>Transactions from this session{recorded.length > 0 && <>, then Gimbal's recorded {chainId === 'gnoland-1' ? 'mainnet' : chainId} receipts</>}. Each link opens Gnoscan.</p>
    <Rows list={[...recent, ...recorded]} />
    {chainId === 'onyx-1' && <details className="source">
      <summary>Earlier receipts, under the name Keel</summary>
      <Rows list={archive} />
    </details>}
  </>
}

function Guide() {
  return <div className="guide">
    <h3>Pick a vault</h3>
    <p>Every vault holds GNOT and GNS in one GnoSwap position. They differ in how wide the range is. Only a range that contains the price earns trading fees.</p>
    <h3>Deposit or withdraw</h3>
    <p>Gimbal swaps part of your deposit so it fits the range and gives you vault shares. Withdraw redeems shares for both tokens at any time. On testnet, the test account deposits up to 0.1 GNOT for you.</p>
    <h3>Rebalance and compound</h3>
    <p>When the price crosses a trigger line, anyone can call Rebalance to move the range back onto the price. Compound puts earned fees back in. The caller earns 3% of the fees harvested.</p>
  </div>
}

export function Reference({ page, recent, chainId, close }: { page: Page | null; recent: TxOk[]; chainId: string; close: () => void }) {
  return <Dialog.Root open={!!page} onOpenChange={open => { if (!open) close() }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="backdrop" />
      <Dialog.Popup className="reference">
        <div className="line">
          <Dialog.Title>{page}</Dialog.Title>
          <Dialog.Close aria-label="Close"><X size={20} /></Dialog.Close>
        </div>
        {page === 'Transactions' ? <Receipts recent={recent} chainId={chainId} /> : <Guide />}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>
}
