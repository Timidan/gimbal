import { useEffect, useMemo, useState } from 'react'
import { getPrices, type PricePoint } from '../lib/api'
import { band, policyParams } from '../lib/clmm'
import { strategyName, usdIsMainnet } from '../lib/tokens'
import { RangeChart, type RangeStep } from './RangeChart'

const toTick = (p: number) => Math.log(p) / Math.log(1.0001)
const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** Replays a strategy over GnoSwap's daily closes: Gimbal's moving range against the first range left in place. */
function replay(points: PricePoint[], policy: string) {
  const [width, trigger, skew] = policyParams(policy)
  const ticks = points.map(p => toTick(p.price))
  let [lo, hi] = band(ticks[0], ticks[0], 60, 0, 0, width, trigger, skew)
  const fixed: [number, number] = [lo, hi]
  const steps: RangeStep[] = [{ time: points[0].time, lower: lo, upper: hi }]
  let gimbalIn = 0, fixedIn = 0
  ticks.forEach((t, i) => {
    if (t >= lo && t < hi) gimbalIn++
    if (t >= fixed[0] && t < fixed[1]) fixedIn++
    const [l, h, move] = band(t, t, 60, lo, hi, width, trigger, skew)
    if (move && i > 0) { [lo, hi] = [l, h]; steps.push({ time: points[i + 1]?.time ?? points[i].time + 86400, lower: lo, upper: hi }) }
  })
  return { steps, fixed, moves: steps.length - 1, gimbalIn, fixedIn, days: ticks.length }
}

export function Explainer({ pool, policy }: { pool: string; policy: string }) {
  const [points, setPoints] = useState<PricePoint[] | null>(null)
  useEffect(() => { getPrices(pool, 'daily').then(r => setPoints(r.points.filter(p => p.time + 86400 <= Date.now() / 1000))).catch(() => setPoints([])) }, [pool])
  const sim = useMemo(() => points && points.length > 1 ? replay(points, policy) : null, [points, policy])

  if (!points) return <figure className="explainer loading-chart" aria-busy="true" />
  if (!sim) return null
  return <figure className="explainer">
    <p className="sim-head"><strong>Historical simulation</strong> on GnoSwap mainnet’s daily GNOT/GNS closes, {day(points[0].time)} to {day(points.at(-1)!.time)}.{!usdIsMainnet() && ' Not the live testnet price.'} <span className="key price-key">Daily close</span></p>
    <figcaption>
      <div className="lane">
        <span className="key gimbal-key">{strategyName(policy)} with Gimbal</span>
        <strong>{sim.gimbalIn} of {sim.days} closes in range</strong>
        <small>{sim.moves} simulated moves</small>
      </div>
      <div className="lane">
        <span className="key fixed-key">Same range, set once</span>
        <strong>{sim.fixedIn} of {sim.days} closes in range</strong>
      </div>
    </figcaption>
    <RangeChart points={points} steps={sim.steps} dashed={sim.fixed} height={300} />
  </figure>
}
