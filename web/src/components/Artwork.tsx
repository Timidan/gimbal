const paths = {
  external: 'M5 15 15 5M6 5h9v9',
  refresh: 'M17 9a7 7 0 1 0-1 5M17 3v6h-6',
  caret: 'm4 7 6 6 6-6',
  close: 'M4 4 16 16M16 4 4 16',
  pending: 'M17 10a7 7 0 1 1-7-7',
}

export function Icon({ name, size = '1em' }: { name: keyof typeof paths; size?: string | number }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}
