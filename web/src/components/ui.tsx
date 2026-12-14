import { useId } from 'react'
import { motion } from 'motion/react'
import { Tooltip } from '@base-ui/react/tooltip'
import { CircleNotch, Info, Warning } from '@phosphor-icons/react'
import { fmt, type TokenMeta } from '../lib/tokens'

/** Hover or focus hint. Used for token names, so logos can stand in for tickers. */
export function Tip({ text, children }: { text: string; children: React.ReactElement }) {
  return <Tooltip.Root>
    <Tooltip.Trigger render={children} />
    <Tooltip.Portal>
      <Tooltip.Positioner className="layer" sideOffset={8}>
        <Tooltip.Popup className="tip">{text}</Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>
}

export function TokenIcon({ token, size = 20 }: { token: TokenMeta; size?: number }) {
  const icon = token.logo
    ? <img className="token-icon" src={token.logo} width={size} height={size} alt={token.symbol} />
    : <span className="token-icon fallback" style={{ width: size, height: size, fontSize: size * 0.42 }} role="img" aria-label={token.symbol}>{token.symbol.slice(0, 2)}</span>
  return <Tip text={token.name ? `${token.symbol} · ${token.name}` : token.symbol}>{icon}</Tip>
}

export function Pair({ t0, t1, size = 24 }: { t0: TokenMeta; t1: TokenMeta; size?: number }) {
  return <span className="pair-icons" style={{ height: size, '--s': `${size}px` } as React.CSSProperties}>
    <TokenIcon token={t0} size={size} />
    <TokenIcon token={t1} size={size} />
  </span>
}

/** An amount followed by its token's logo instead of its ticker. */
export function Amt({ n, token, digits = 4, size = 14 }: { n: number; token: TokenMeta; digits?: number; size?: number }) {
  return <span className="amt">{fmt(n, digits)}<TokenIcon token={token} size={size} /></span>
}

export function Notice({ tone = 'info', title, children, action }: {
  tone?: 'info' | 'warn'; title: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode
}) {
  return <div className={`notice ${tone}`} role={tone === 'warn' ? 'alert' : 'note'}>
    {tone === 'warn' ? <Warning size={18} weight="bold" /> : <Info size={18} weight="bold" />}
    <div><strong>{title}</strong>{children && <p>{children}</p>}</div>
    {action}
  </div>
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <CircleNotch className="spin" size={size} weight="bold" aria-hidden="true" />
}

/** Grey track with the chosen option as a lighter block. Never shaped like a button. */
export function Segmented<T extends string>({ label, value, options, onChange, size = 'md', disabled }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; size?: 'sm' | 'md'; disabled?: boolean
}) {
  const id = useId()
  return <div className={`segmented ${size}`} role="group" aria-label={label}>
    {options.map(([key, text]) => {
      const on = key === value
      return <button key={key} type="button" aria-pressed={on} disabled={disabled}
        className={on ? 'on' : ''} onClick={() => onChange(key)}>
        {on && <motion.span className="thumb" layoutId={id} transition={{ type: 'spring', bounce: 0.15, duration: 0.35 }} />}
        <span className="label">{text}</span>
      </button>
    })}
  </div>
}
