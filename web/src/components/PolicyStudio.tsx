import { useEffect, useState } from 'react'
import { getJSON, num, type Snapshot } from '../lib/api'
import { band, capitalEfficiency, computeAdaptiveRange, policyParams, priceRange, wugnotShare } from '../lib/clmm'
import { PriceRange, primaryPool, Switch, templates } from './Market'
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
    && trigger <= 100 && skew >= 5000 && skew < 10000 && (!adaptive || max >= width)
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
    const [lower, upper, move] = compute(spot, twap, lo, hi)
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
        <div><dt>Result</dt><dd className={dev > deviation ? 'outside' : move ? 'status' : ''}>
          {dev > deviation ? 'Waits: price too far from its 5-min average' : move ? 'Moves the range' : 'Holds: inside the trigger lines'}
        </dd></div>
      </dl>
      <small>Starts from the range the strategy would pick now and assumes the cooldown has passed. A lasting move also moves the 5-min average.</small>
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
          {templates.map(t => <option key={t} value={t}>{t}{snap.policies.some(policy => policy.name === t) ? '' : ' · template only'}</option>)}
          <option value="custom">Custom</option>
        </select>
      </label>
      <div className="fields">
        {field('width', adaptive ? 'MinWidth' : 'HalfWidth')}
        {adaptive && field('max', 'MaxWidth', width)}
        {adaptive && field('mult', 'VolMultiplier')}
        {field('trigger', 'TriggerPct', 1, 100)}
        {field('skew', 'SkewBps', 5000, 9999)}
        {field('deviation', 'MaxDeviation')}
      </div>
      {!valid && <p className="error">Use positive integers up to 100,000. TriggerPct is 1–100, SkewBps is 5,000–9,999 and MaxWidth must cover MinWidth.</p>}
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
