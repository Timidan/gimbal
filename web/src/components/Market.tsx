import { useState } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { num, type PoolInfo, type Vault } from '../lib/api'
import { price } from '../lib/clmm'

export const tickLimit = 887272
export const quantity = (raw: number | string) =>
  (Number(raw) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 })
export const feeTier = (fee: number) => (fee / 10000).toFixed(2) + '%'
export const quote = (value: number, digits = 5) =>
  value < 0.001 || value >= 1e6 ? value.toExponential(digits - 1) : value.toPrecision(digits)
export const change = (tick: number, reference: number) =>
  (price(tick) / reference - 1).toLocaleString('en-US', { style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 3 })
export const spotPrice = (pool: PoolInfo) => (Number(pool.sqrtPriceX96) / 2 ** 96) ** 2

type Pair = Pick<Vault, 'poolKey' | 'token0' | 'token1'>
export function tokens(pair: Pair) {
  const [key0, key1] = pair.poolKey.split(':')
  const token0 = pair.token0 || key0
  const token1 = pair.token1 || key1
  const ticker = (key: string) => key.split('.').at(-1)!.replace(/^wugnot$/, 'WUGNOT')
  const supported = token0 === 'gno.land/r/gnoland/wugnot.wugnot' && token1 === 'gno.land/r/gnoswap/gns.GNS'
  return { token0, token1, a: ticker(token0), b: ticker(token1), supported }
}

export const primaryPool = (pools: PoolInfo[]) => pools.find(p => tokens(p).supported && p.fee === 3000)

export function PoolPicker({ pools, pool, select, test = false }: { pools: PoolInfo[]; pool: PoolInfo; select: (key: string) => void; test?: boolean }) {
  return <label className="field">GnoSwap pool
    <select value={pool.poolKey} onChange={e => select(e.target.value)}>
      {pools.map(p => {
        const { a, b, supported } = tokens(p)
        return <option key={p.poolKey} value={p.poolKey}>{a} / {b} · {feeTier(p.fee)}{test && !supported ? ' · deposits need Adena' : ''}</option>
      })}
    </select>
    {test && !tokens(pool).supported && <small className="muted">The test account only funds WUGNOT/GNS. A vault on this pool takes deposits from Adena.</small>}
  </label>
}

export function Switch<T extends string | boolean>({ label, value, options, onChange, compact = false, disabled = false }: {
  label: string; value: T; options: [T, string][]; onChange: (value: T) => void; compact?: boolean; disabled?: boolean
}) {
  return <RadioGroup aria-label={label} className={compact ? 'switch scale' : 'switch'} value={value}
    disabled={disabled} onValueChange={onChange}>
    {options.map(([key, name]) => <Radio.Root key={String(key)} value={key}>{name}</Radio.Root>)}
  </RadioGroup>
}

export function PriceRange({ lower, upper, spot, a, b, current = price(spot), padding, title }: {
  lower: number; upper: number; spot: number; a: string; b: string; current?: number; padding?: number; title?: string
}) {
  const [ticks, setTicks] = useState(false)
  const pad = padding || Math.max(1, (upper - lower) / 5)
  const start = Math.min(lower, spot) - pad
  const end = Math.max(upper, spot) + pad
  const at = (tick: number) => (tick - start) / (end - start) * 100
  return (
    <section className="price-range" aria-label={title || 'Vault price range'}>
      <div className="line">
        <h3>{title || (ticks ? 'Tick range' : 'Price range')} {(!ticks || title) && <small>{ticks ? 'Ticks' : b + ' per ' + a}</small>}</h3>
        <Switch compact label="Display range in" value={ticks} onChange={setTicks} options={[[false, 'Price'], [true, 'Ticks']]} />
      </div>
      <div className="scale-plot" aria-hidden="true">
        <div className="band" style={{ left: at(lower) + '%', right: 100 - at(upper) + '%' }} />
        <div className="needle" style={{ left: at(spot) + '%' }} />
      </div>
      <dl className="columns markers">
        <div><dt>Lower</dt><dd>{ticks ? num(lower) : quote(price(lower))} <small>{change(lower, current)}</small></dd></div>
        <div><dt>Current</dt><dd>{ticks ? num(spot) : quote(current)}</dd></div>
        <div><dt>Upper</dt><dd>{ticks ? num(upper) : quote(price(upper))} <small>{change(upper, current)}</small></dd></div>
      </dl>
    </section>
  )
}
export const templates = ['tight-fee', 'wide-passive', 'volatility-adaptive', 'asymmetric-trend', 'dao-momentum-240', 'narrow-band']
/** onyx-1 registered narrow-band under its earlier name. */
export const templateName = (policy: string) => policy === 'demo-band' ? 'narrow-band' : policy
