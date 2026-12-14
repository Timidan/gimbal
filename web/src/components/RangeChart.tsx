import { useEffect, useRef } from 'react'
import {
  AreaSeries, createChart, LineStyle, TickMarkType,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesPrimitive, type SeriesAttachedParameter, type Time, type UTCTimestamp,
  type BarPrice, type Coordinate,
} from 'lightweight-charts'
import { price } from '../lib/clmm'
import type { PricePoint } from '../lib/api'

/** A range the vault held from `time` until the next step. Ticks. */
export type RangeStep = { time: number; lower: number; upper: number }
export type Hover = { time: number; price: number; lower?: number; upper?: number }

type Props = {
  points: PricePoint[]
  steps: RangeStep[]
  /** Two dashed reference lines, in ticks: trigger lines, or a range left in place. */
  dashed?: [number, number]
  /** Active liquidity from each initialized tick up to the next. */
  depth?: { tick: number; liquidity: number }[] | null
  invert?: boolean
  /** Seconds of history to show; 0 shows all. */
  span?: number
  height?: number
  onHover?: (h: Hover) => void
}

const C = {
  text: '#9a9aa1', grid: 'rgba(51, 51, 54, .45)', cross: '#66666d', label: '#2c2c2f', ink: '#f4f4f5',
  band: 'rgba(255, 222, 170, .05)', edge: 'rgba(255, 181, 71, .85)', dashed: '#808087',
  depthIn: 'rgba(255, 181, 71, .55)', depthOut: 'rgba(154, 154, 161, .2)',
}
const DEPTH_W = 110, BUCKET = 60, REACH = 1500
// the library labels in UTC; the rest of the page uses local time
const local = (t: Time) => new Date((t as number) * 1000)
const tickLabel = (t: Time, type: TickMarkType) => type === TickMarkType.Year ? String(local(t).getFullYear())
  : type === TickMarkType.Month ? local(t).toLocaleDateString('en-US', { month: 'short' })
  : type === TickMarkType.DayOfMonth ? String(local(t).getDate())
  : local(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
type Range = { time: number; lo: number; hi: number }
type Bar = { lo: number; hi: number; l: number }

/** Draws the stepped range band behind the price, and the pool's liquidity down the right edge. */
class Band implements ISeriesPrimitive<Time> {
  ranges: Range[] = []
  bars: Bar[] = []
  private p?: SeriesAttachedParameter<Time>
  get now() { return this.ranges.at(-1) }
  attached(p: SeriesAttachedParameter<Time>) { this.p = p }
  detached() { this.p = undefined }
  set(ranges: Range[], bars: Bar[]) { this.ranges = ranges; this.bars = bars; this.p?.requestUpdate() }
  paneViews() { return [{ zOrder: () => 'bottom' as const, renderer: () => ({ draw: (t: any) => this.draw(t) }) }] }
  draw(target: any) {
    if (!this.p) return
    const { chart, series } = this.p
    const { ranges, bars, now } = this
    target.useBitmapCoordinateSpace(({ context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }: any) => {
      const y = (p: number) => series.priceToCoordinate(p)
      const paneW = bitmapSize.width / hr
      const end = bars.length ? paneW - DEPTH_W - 8 : paneW
      const xs = ranges.map(s => chart.timeScale().timeToCoordinate(s.time as UTCTimestamp))
      c.strokeStyle = C.edge
      c.lineWidth = 1.5 * hr
      ranges.forEach((s, i) => {
        const x0 = xs[i] ?? 0, x1 = i === ranges.length - 1 ? end : xs[i + 1]
        const top = y(s.hi), bottom = y(s.lo)
        if (x1 == null || top == null || bottom == null || x1 <= x0) return
        c.fillStyle = C.band
        c.fillRect(x0 * hr, top * vr, (x1 - x0) * hr, (bottom - top) * vr)
        c.beginPath()
        for (const yy of [top, bottom]) { c.moveTo(x0 * hr, Math.round(yy * vr)); c.lineTo(x1 * hr, Math.round(yy * vr)) }
        const prev = ranges[i - 1]
        const pt = prev && y(prev.hi), pb = prev && y(prev.lo)
        if (pt != null && pb != null) { c.moveTo(x0 * hr, pt * vr); c.lineTo(x0 * hr, top * vr); c.moveTo(x0 * hr, pb * vr); c.lineTo(x0 * hr, bottom * vr) }
        c.stroke()
      })
      if (!bars.length) return
      const max = Math.max(...bars.map(d => d.l)) || 1
      const x0 = (paneW - DEPTH_W) * hr, w = (DEPTH_W - 4) * hr
      for (const d of bars) {
        const top = y(d.hi), bottom = y(d.lo)
        if (top == null || bottom == null || d.l <= 0) continue
        const mid = (d.lo + d.hi) / 2
        c.fillStyle = now && mid >= now.lo && mid < now.hi ? C.depthIn : C.depthOut
        const bw = w * d.l / max
        c.fillRect(x0 + w - bw, top * vr, bw, Math.max(vr, (bottom - top - 1) * vr))
      }
    })
  }
}

/** Active liquidity in 60-tick buckets around `center`, so one wide full-range step can't flatten the rest. */
function buckets(depth: { tick: number; liquidity: number }[], center: number) {
  const out: { tick: number; l: number }[] = []
  let j = -1
  for (let t = Math.floor((center - REACH) / BUCKET) * BUCKET; t < center + REACH; t += BUCKET) {
    while (j + 1 < depth.length && depth[j + 1].tick <= t) j++
    out.push({ tick: t, l: j >= 0 ? depth[j].liquidity : 0 })
  }
  return out
}

function fit(chart: IChartApi, data: { time: UTCTimestamp }[], span: number) {
  const first = data[0].time, last = data.at(-1)!.time
  if (span && last - first > span) chart.timeScale().setVisibleRange({ from: (last - span) as UTCTimestamp, to: last })
  else chart.timeScale().fitContent()
}

type Live = { chart: IChartApi; series: ISeriesApi<'Area'>; band: Band; lines: IPriceLine[]; data: { time: UTCTimestamp; value: number }[]; digits: number; hovering: boolean; fitted: boolean }

export function RangeChart({ points, steps, dashed, depth, invert = false, span = 0, height = 360, onHover }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const live = useRef<Live | null>(null)
  const hover = useRef(onHover)
  hover.current = onHover
  const hasDepth = !!depth?.length

  const report = (s: Live, t?: number) => {
    const d = (t != null && s.data.find(x => x.time === t)) || s.data.at(-1)
    if (!d) return
    const r = [...s.band.ranges].reverse().find(b => b.time <= d.time)
    hover.current?.({ time: d.time, price: d.value, lower: r?.lo, upper: r?.hi })
  }

  // One chart per unit and layout. Data refreshes go through the effect below, so zoom and hover survive them.
  useEffect(() => {
    const chart = createChart(el.current!, {
      autoSize: true,
      // attribution is the footer link (the Apache-2.0 notice allows a link on the page instead of the logo)
      layout: { attributionLogo: false, background: { color: 'transparent' }, textColor: C.text, fontFamily: getComputedStyle(el.current!).fontFamily, fontSize: 12 },
      localization: {
        timeFormatter: (t: Time) => local(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        // leave a tick blank where the Max, Min or price tag covers it
        tickmarksPriceFormatter: (prices: BarPrice[]) => {
          const s = live.current
          const y = (p?: number) => p == null || !s ? null : s.series.priceToCoordinate(p)
          const tags = [y(s?.band.now?.hi), y(s?.band.now?.lo), y(s?.data.at(-1)?.value)].filter((t): t is Coordinate => t != null)
          return prices.map(p => { const at = y(p); return at != null && tags.some(t => Math.abs(t - at) < 16) ? '' : p.toFixed(s?.digits ?? 4) })
        },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: C.grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: true, tickMarkFormatter: tickLabel, rightOffsetPixels: hasDepth ? DEPTH_W + 12 : 8, fixLeftEdge: true, fixRightEdge: !hasDepth, tickMarkMaxCharacterLength: 5 },
      crosshair: { mode: 0, vertLine: { color: C.cross, labelBackgroundColor: C.label }, horzLine: { color: C.cross, labelBackgroundColor: C.label } },
    })
    const band = new Band()
    const series = chart.addSeries(AreaSeries, {
      lineColor: C.ink, lineWidth: 2, topColor: 'rgba(244, 244, 245, .07)', bottomColor: 'rgba(244, 244, 245, 0)', priceLineVisible: false,
      // keep the whole current range on screen, not just the price
      autoscaleInfoProvider: (orig: () => any) => {
        const r = orig(), now = band.now
        if (r && now) { r.priceRange.minValue = Math.min(r.priceRange.minValue, now.lo); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, now.hi) }
        return r
      },
    })
    series.attachPrimitive(band)
    const s: Live = { chart, series, band, lines: [], data: [], digits: 4, hovering: false, fitted: false }
    live.current = s
    chart.subscribeCrosshairMove(p => {
      s.hovering = typeof p.time === 'number'
      report(s, s.hovering ? p.time as number : undefined)
    })
    return () => { chart.remove(); live.current = null }
  }, [invert, hasDepth])

  useEffect(() => {
    const s = live.current
    if (!s || !points.length) return
    const px = (tick: number) => invert ? 1 / price(tick) : price(tick)
    const data = points.map(p => ({ time: p.time as UTCTimestamp, value: invert ? 1 / p.price : p.price }))
    // the chart only places times that are bars, so a range starts at the first bar at or after its time
    const snap = (t: number) => (data.find(d => d.time >= t) ?? data.at(-1)!).time
    const ranges = steps.map(r => {
      const a = px(r.lower), b = px(r.upper)
      return { time: snap(r.time), lo: Math.min(a, b), hi: Math.max(a, b) }
    })
    const center = Math.log(points.at(-1)!.price) / Math.log(1.0001)
    const bars = depth?.length ? buckets(depth, center).map(d => {
      const a = px(d.tick), b = px(d.tick + BUCKET)
      return { lo: Math.min(a, b), hi: Math.max(a, b), l: d.l }
    }) : []

    const digits = data.at(-1)!.value < 10 ? 4 : 2
    s.series.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits } })
    s.data = data
    s.digits = digits
    s.series.setData(data)
    s.band.set(ranges, bars)
    for (const l of s.lines) s.series.removePriceLine(l)
    const now = s.band.now
    s.lines = [
      ...(now ? ([[now.hi, 'Max'], [now.lo, 'Min']] as const).map(([p, title]) => s.series.createPriceLine({
        price: p, title, color: C.edge, lineVisible: false, axisLabelVisible: true, axisLabelColor: C.label, axisLabelTextColor: C.ink, lineWidth: 1, lineStyle: LineStyle.Solid,
      })) : []),
      ...(dashed ?? []).map(t => s.series.createPriceLine({ price: px(t), color: C.dashed, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' })),
    ]
    if (!s.fitted) { fit(s.chart, data, span); s.fitted = true }
    if (!s.hovering) report(s)
  }, [points, steps, dashed, depth, invert, hasDepth])

  useEffect(() => { const s = live.current; if (s?.data.length) fit(s.chart, s.data, span) }, [span])

  return <div className="range-chart" ref={el} style={{ height }} />
}
