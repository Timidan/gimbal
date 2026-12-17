#!/usr/bin/env node
/**
 * Gimbal permissionless keeper bot.
 *
 * Reads every vault (`GetVaultJSON` for each), checks the realm's own TWAP and cooldown
 * verdict (`canRebalance`), and optionally calls `Rebalance` via `gnokey`.
 * GIMBAL_RPC, GIMBAL_CHAIN_ID and GIMBAL_REALM_PATH point it at another network.
 *
 * Usage:
 *   node scripts/gimbal-keeper.mjs --once --dry-run
 *   GIMBAL_KEEPER_PASS=... node scripts/gimbal-keeper.mjs --execute --interval 30
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ENV_FILE = path.join(here, '..', '.env.local')
const RPCS = process.env.GIMBAL_RPC ? process.env.GIMBAL_RPC.split(',') : ['https://gno.rpc.testnet.cumulo.me', 'https://rpc.onyx.testnets.gno.land']
const CHAIN_ID = process.env.GIMBAL_CHAIN_ID || 'onyx-1'
const OWNER = 'g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct'
const REALM = process.env.GIMBAL_REALM_PATH || `gno.land/r/${OWNER}/gimbal`
const KEY_NAME = process.env.GIMBAL_KEY_NAME || 'keel-keeper'

const args = new Set(process.argv.slice(2))
const execute = args.has('--execute') && !args.has('--dry-run')
const once = args.has('--once')
const intervalIdx = process.argv.indexOf('--interval')
const intervalSec = intervalIdx > -1 ? Math.max(5, Number(process.argv[intervalIdx + 1]) || 30) : 30

function readEnvPass() {
  if (process.env.GIMBAL_KEEPER_PASS) return process.env.GIMBAL_KEEPER_PASS
  if (!existsSync(ENV_FILE)) return ''
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*GIMBAL_KEEPER_PASS\s*=\s*(.*)\s*$/)
    if (m) return m[1].replace(/^['"]|['"]$/g, '')
  }
  return ''
}

let activeRpc = 0
async function rpc(method, params = {}) {
  let err
  for (let i = 0; i < RPCS.length; i++) {
    const idx = (activeRpc + i) % RPCS.length
    try {
      const res = await fetch(RPCS[idx], {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10000),
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error))
      activeRpc = idx
      return body.result
    } catch (e) {
      err = e
    }
  }
  throw err
}

async function qevalRaw(pkg, expr) {
  const r = await rpc('abci_query', {
    path: 'vm/qeval',
    data: Buffer.from(`${pkg}.${expr}`).toString('base64'),
  })
  const rb = r.response.ResponseBase
  if (rb.Error) throw new Error(Buffer.from(rb.Log || '', 'utf8').toString() || 'qeval failed')
  return Buffer.from(rb.Data || '', 'base64').toString('utf8')
}

async function qeval(pkg, expr) {
  const out = await qevalRaw(pkg, expr)
  const m = out.match(/^\("((?:[^"\\]|\\.)*)" string\)/)
  if (!m) throw new Error(`unexpected response: ${out.slice(0, 120)}`)
  return JSON.parse(`"${m[1]}"`)
}

function broadcast(realm, func, fnArgs, gasWanted, gasFee, pass) {
  return new Promise((resolve) => {
    const argv = [
      'maketx', 'call',
      '-pkgpath', realm,
      '-func', func,
      ...fnArgs.flatMap((a) => ['-args', String(a)]),
      '-gas-fee', gasFee,
      '-gas-wanted', String(gasWanted),
      '-chainid', CHAIN_ID,
      '-remote', /:\d+$/.test(RPCS[activeRpc]) ? RPCS[activeRpc] : `${RPCS[activeRpc]}:443`,
      '-broadcast', '-insecure-password-stdin', KEY_NAME,
    ]
    const child = spawn('gnokey', argv, {
      env: { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` },
    })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('close', (code) => {
      const hash = out.match(/TX HASH:\s+(\S+)/)?.[1]
      resolve({ ok: code === 0 && /\bOK!/.test(out) && !!hash, hash, raw: out.trim() })
    })
    child.stdin.end(`${pass}\n`)
  })
}

// A vault whose Rebalance just failed waits 10 minutes, so a repeat failure can't keep spending the fee.
const failedAt = new Map()

async function tick(pass) {
  const realm = REALM
  // One read per vault, so a vault whose strategy fails doesn't stop the others.
  const n = Number((await qevalRaw(realm, 'VaultCount()')).match(/^\((\d+) int\)/)?.[1] ?? 0)
  const vaults = []
  for (let i = 0; i < n; i++) {
    try { vaults.push(JSON.parse(await qeval(realm, `GetVaultJSON(${i})`))) } catch (e) { console.log(`  vault #${i} skipped: ${e.message.slice(0, 120)}`) }
  }

  console.log(`[${new Date().toISOString()}] realm=${realm} vaults=${vaults.length} mode=${execute ? 'EXECUTE' : 'DRY-RUN'}`)
  for (const v of vaults) {
    console.log(`  vault #${v.id} ${v.symbol.padEnd(8)} spot=${v.spot} twap=${v.twap} range=[${v.lower},${v.upper}) ready=${v.canRebalance} (${v.rebalanceNote})`)
    if (execute && v.canRebalance) {
      if (Date.now() - (failedAt.get(v.id) ?? 0) < 600000) {
        console.log(`    -> Rebalance(#${v.id}) skipped: it failed less than 10 minutes ago`)
        continue
      }
      const res = await broadcast(realm, 'Rebalance', [v.id, 0], 700000000, '700000ugnot', pass)
      if (!res.ok) failedAt.set(v.id, Date.now())
      console.log(`    -> Rebalance(#${v.id}): ok=${res.ok} tx=${res.hash || res.raw.slice(0, 140)}`)
    }
  }

}

async function main() {
  const pass = execute ? readEnvPass() : ''
  if (execute && !pass) {
    console.error('Missing GIMBAL_KEEPER_PASS for --execute mode.')
    process.exit(1)
  }
  do {
    try {
      await tick(pass)
    } catch (e) {
      console.error(`[keeper error] ${e instanceof Error ? e.message : String(e)}`)
    }
    if (!once) await new Promise((r) => setTimeout(r, intervalSec * 1000))
  } while (!once)
}

main()
