import { toast } from 'sonner'

export function Code({ source, label, download, command = false }: { source: string; label: string; download?: string; command?: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(source)
      toast.success('Copied ' + label)
    } catch {
      toast.error('Clipboard unavailable. Select the text to copy it.')
    }
  }
  return <div className={command ? 'code command' : 'code'}>
    <div className="line">
      <span className="mono">{label}</span>
      <div className="tools">
        {download && <a className="text-button" href={'data:text/plain;charset=utf-8,' + encodeURIComponent(source)} download={download}>Download .gno</a>}
        <button className="text-button" onClick={copy} aria-label={'Copy ' + label}>Copy</button>
      </div>
    </div>
    <pre key={label} tabIndex={0} aria-label={label}><code>{source}</code></pre>
  </div>
}
