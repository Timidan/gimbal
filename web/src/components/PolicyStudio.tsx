import { useEffect, useState } from 'react'
import { getJSON, num, type Snapshot } from '../lib/api'
import { band, capitalEfficiency, computeAdaptiveRange, policyParams, priceRange, wugnotShare } from '../lib/clmm'
import { PriceRange, primaryPool, Switch, templateName, templates } from './Market'
import { Code } from './Code'

type Source = { chainId: string; files: { label: string; source: string | null; error?: string }[] }

function DeployedSource() {
  const [data, setData] = useState<Source>()
  const [error, setError] = useState('')
  const [file, setFile] = useState(0)
  useEffect(() => {
    let active = true
    getJSON<Source>('/api/source').then(response => {
      if (active) setData(response)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [])
  if (error) return <p role="alert" className="error">{error}</p>
  if (!data) return <p role="status">Loading the deployed source…</p>
  const current = data.files[file]
  return <>
    <label className="field">Deployed on-chain Go source · {data.chainId}
      <select value={file} onChange={e => setFile(Number(e.target.value))}>
        {data.files.map((item, i) => <option key={item.label} value={i}>{item.label}</option>)}
      </select>
    </label>
    {current?.source
      ? <Code label={current.label} source={current.source} />
      : <p role="alert" className="error">{current?.error || 'Source unavailable'}</p>}
  </>
}

const commands = (chainId: string, rpc: string) => `# Set KEY and ADDRESS to your gnokey name and g1 address.
# Use a new package path. Save policy.gno in ./strategy.
PKG="gno.land/r/$ADDRESS/strategy"
RPC="${rpc}"
printf 'module = "%s"\\ngno = "0.9"\\n' "$PKG" > strategy/gnomod.toml
gnokey maketx addpkg -pkgpath "$PKG" -pkgdir ./strategy \\
  -gas-fee 100000ugnot -gas-wanted 100000000 \\
  -chainid ${chainId} -remote "$RPC" -broadcast "$KEY"

# Once the package is active, register the policy.
gnokey maketx call -pkgpath "$PKG" -func RegisterPolicy \\
  -gas-fee 100000ugnot -gas-wanted 100000000 \\
  -chainid ${chainId} -remote "$RPC" -broadcast "$KEY"`

function defaults(name: string) {
  const [width, trigger, skew] = policyParams(name)
  return { width, max: 1200, mult: 6, trigger, skew, deviation: 120 }
}

function generate(snap: Snapshot, name: string, adaptive: boolean, p: ReturnType<typeof defaults>) {
  const lib = snap.activeRealmPath.replace('/r/', '/p/')
  const width = adaptive ? `dev := int64(spot) - int64(twap)
    if dev < 0 { dev = -dev }
    width := int64(${p.width}) + dev*${p.mult}
    if width > ${p.max} { width = ${p.max} }` : `width := ${p.width}`
  return `package strategy

import (
    gimbal "${lib}"
    vaults "${snap.activeRealmPath}"
)

// Set MaxDeviation to ${p.deviation} ticks in the vault config.
type Strategy struct{}

func (Strategy) Name() string { return "${name}" }
func (Strategy) Description() string {
    return "Recenter at ${p.trigger}% of the half-width."
}

func (Strategy) ComputeRange(spot, twap, spacing, lo, hi int32) (int32, int32, bool) {
    ${width}
    policy := gimbal.AsymmetricTrendPolicy{
        HalfWidthTicks: int32(width),
        TriggerPct: ${p.trigger},
        SkewBps: ${p.skew},
    }
    return policy.ComputeRange(spot, twap, spacing, lo, hi)
}

func RegisterPolicy(cur realm) {
    var policy gimbal.RangePolicy = Strategy{}
    vaults.RegisterPolicy(cross(cur), policy)
}
`
}

export function PolicyStudio({ snap, initialPolicy }: { snap: Snapshot; initialPolicy?: string }) {
  const initial = initialPolicy && templates.includes(initialPolicy) ? initialPolicy : 'tight-fee'
  const [template, setTemplate] = useState(initial)
  const [p, setParams] = useState(() => defaults(initial))
  const [offset, setOffset] = useState(0)
  const [sustained, setSustained] = useState(false)
  const [deployed, setDeployed] = useState(false)
  const [name, setName] = useState('my-' + initial)
  const adaptive = template === 'volatility-adaptive'
  const pool = primaryPool(snap.pools)
  const spacing = pool?.tickSpacing
  const spot = snap.pool.spot + offset
  const twap = sustained ? spot : snap.pool.twap
  const dev = Math.abs(spot - twap)
  const { width, max, mult, trigger, skew, deviation } = p
  const valid = Object.values(p).every(n => Number.isInteger(n) && n > 0 && n <= 100000)
    && trigger <= 100 && skew >= 5000 && skew < 10000 && deviation <= 200 && (!adaptive || max >= width)
  const validName = /^[a-zA-Z0-9_-]{1,48}$/.test(name) && !snap.policies.some(policy => policy.name === name)

  function field(key: keyof typeof p, label: string, min = 1, limit = 100000) {
    return <label className="field">{label}
      <input type="number" min={min} max={limit} value={Number.isNaN(p[key]) ? '' : p[key]}
        onChange={e => setParams({ ...p, [key]: e.target.valueAsNumber })} />
    </label>
  }

  function simulation(step: number) {
    const widthAt = (d: number) => adaptive ? Math.min(max, width + d * mult) : width
    function compute(s: number, t: number, lo: number, hi: number) {
      return adaptive && skew === 5000 ? computeAdaptiveRange(s, t, step, lo, hi, width, max, mult, trigger)
        : band(s, t, step, lo, hi, widthAt(Math.abs(s - t)), trigger, skew)
    }
    const [lo, hi] = compute(snap.pool.spot, snap.pool.twap, 0, 0)
    // The same checks, in the same order, as Rebalance in p/gimbal/engine.gno. A refused move keeps the current range.
    const decide = (): [number, number, string, 'move' | 'hold' | 'wait'] => {
      if (dev > deviation) return [lo, hi, 'Waits: price too far from its 5-min average', 'wait']
      if (!compute(twap, twap, lo, hi)[2]) return [lo, hi, 'Holds: the 5-min average is inside the trigger lines', 'hold']
      const [l, h, change] = compute(spot, twap, lo, hi)
      if (!change) return [lo, hi, 'Holds: the price is inside the trigger lines', 'hold']
      if (twap < l || twap >= h) return [lo, hi, 'Refused: the new range would leave out the 5-min average', 'wait']
      if (compute(twap, twap, l, h)[2]) return [lo, hi, 'Refused: the new range would trigger again at once', 'wait']
      return [l, h, 'Moves the range', 'move']
    }
    const [lower, upper, verdict, kind] = decide()
    const split = wugnotShare(spot, lower, upper) * 100
    return <>
      <PriceRange title="Simulated range" a="WUGNOT" b="GNS" {...{ lower, upper, spot }} />
      <dl className="rows" aria-live="polite">
        <div><dt>Ticks</dt><dd className="mono">[{lower}, {upper})</dd></div>
        <div><dt>Price range</dt><dd>{priceRange(lower, upper, 5)}</dd></div>
        {adaptive && <div><dt>Adaptive half-width</dt><dd>{width} → {widthAt(dev)} ticks</dd></div>}
        <div><dt>Concentration</dt><dd>{capitalEfficiency(lower, upper).toFixed(1)}× full range</dd></div>
        <div><dt>Value split</dt><dd>{split.toFixed(1)}% WUGNOT · {(100 - split).toFixed(1)}% GNS</dd></div>
        <div><dt>TWAP · {num(twap)}</dt><dd>{num(dev)} / {num(deviation)} ticks</dd></div>
        <div><dt>Result</dt><dd className={kind === 'wait' ? 'outside' : kind === 'move' ? 'status' : ''}>{verdict}</dd></div>
      </dl>
      <small>Starts from the range the strategy would pick now and assumes the cooldown has passed. A sudden spike leaves the 5-min average where it is; a lasting move takes it along. The range only moves when both cross the trigger.</small>
    </>
  }

  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Strategies</h1>
        <p>A strategy is a small Gno program that picks each vault's range. Try one against the live price, then publish your own.</p>
      </div>
    </header>
    <div className="workspace studio">
    <section className="panel sheet">
      <h2>Try a strategy</h2>
      <label className="field">Strategy
        <select value={template} onChange={e => {
          setTemplate(e.target.value)
          setParams(defaults(e.target.value))
          setName('my-' + e.target.value)
        }}>
          {templates.map(t => <option key={t} value={t}>{t}{snap.policies.some(policy => templateName(policy.name) === t) ? '' : ' · template only'}</option>)}
          <option value="custom">Custom</option>
        </select>
      </label>
      <div className="fields">
        {field('width', adaptive ? 'Smallest half-width, ticks' : 'Half-width, ticks')}
        {adaptive && field('max', 'Largest half-width, ticks', width)}
        {adaptive && field('mult', 'Volatility multiplier')}
        {field('trigger', 'Moves at, % of the way to an edge', 1, 100)}
        {field('skew', 'Share on the moving side, basis points', 5000, 9999)}
        {field('deviation', 'Price guard, ticks from the 5-min average', 1, 200)}
      </div>
      {!valid && <p className="error">Use whole numbers up to 100,000. Moves at is 1–100%, the moving-side share is 5,000–9,999 basis points, the price guard is at most 200 ticks (the vault contract's cap), and the largest half-width must cover the smallest.</p>}
      <label className="field">
        <span className="line">Simulated spot <strong className="mono">{num(spot)} ticks</strong></span>
        <input aria-label="Simulated spot" type="range" min="-3600" max="3600" step="1" value={offset}
          aria-valuetext={spot + ' ticks'} onChange={e => setOffset(Number(e.target.value))} />
      </label>
      <div className="line"><small>Live spot {num(snap.pool.spot)}</small><button className="text-button" onClick={() => setOffset(0)}>Reset spot</button></div>
      <Switch label="Price move" value={sustained} onChange={setSustained} options={[[false, 'Sudden spike'], [true, 'Lasting move']]} />
      {!spacing ? <p>Waiting for WUGNOT / GNS pool spacing.</p> : valid && simulation(spacing)}
    </section>
    <section className="panel sheet">
      <h2>Strategy code</h2>
      <Switch label="Source" value={deployed} onChange={setDeployed} options={[[false, 'Your strategy'], [true, 'Deployed code']]} />
      {deployed ? <DeployedSource /> : <>
        <label className="field">Registration name<input maxLength={48} value={name} onChange={e => setName(e.target.value)} /></label>
        {!validName && <p className="error">Choose a new name using letters, numbers, hyphens or underscores.</p>}
        {valid && validName && <>
          <Code label="policy.gno" download="policy.gno" source={generate(snap, name, adaptive, p)} />
          <p>These commands publish a new package and register its policy on {snap.chainId}. Each call spends gas.</p>
          <Code label="gnokey" source={commands(snap.chainId, (snap.rpc ?? 'https://rpc.onyx.testnets.gno.land').replace(/^(https:\/\/[^/:]+)\/?$/, '$1:443'))} />
        </>}
      </>}
    </section>
    </div>
  </div>
}
