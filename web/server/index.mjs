import express from 'express'
import cors from 'cors'
import { spawn } from 'node:child_process'
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(here, '..', 'dist')
const ENV_FILE = path.join(here, '..', '..', '.env.local')
const KEEPER_SCRIPT = path.join(here, '..', '..', 'scripts', 'gimbal-keeper.mjs')

// Chain settings come from the environment so the same build can point at gnoland-1.
const RPCS = process.env.GIMBAL_RPC ? process.env.GIMBAL_RPC.split(',') : ['https://gno.rpc.testnet.cumulo.me', 'https://rpc.onyx.testnets.gno.land']
const CHAIN_ID = process.env.GIMBAL_CHAIN_ID || 'onyx-1'
const GNOWEB = process.env.GIMBAL_GNOWEB || 'https://onyx.testnets.gno.land'
const OWNER = process.env.GIMBAL_OWNER || 'g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct'
const REALM = process.env.GIMBAL_REALM_PATH || `gno.land/r/${OWNER}/gimbal`
// onyx-1 runs the strategy realm under its earlier name.
const STRATEGY_SRC = process.env.GIMBAL_STRATEGY_SRC || (CHAIN_ID === 'onyx-1' ? 'gimbal_demo/demo.gno' : 'gimbal_momentum/momentum.gno')
const KEEPER = process.env.GIMBAL_KEEPER || 'g1zvuy4ncsvt4tvvw3d8z2639mac7l2mt025syqf'
const WUGNOT = 'gno.land/r/gnoland/wugnot'
const WUGNOT_KEY = 'gno.land/r/gnoland/wugnot.wugnot'
const GNS_REALM = 'gno.land/r/gnoswap/gns'
const GNS_KEY = 'gno.land/r/gnoswap/gns.GNS'
const POOL_REALM = 'gno.land/r/gnoswap/pool'
const POOL_KEY = `${WUGNOT_KEY}:${GNS_KEY}:3000`
const TWAP_WINDOW = 300
const DEFAULT_ZAP = 100000

const SOURCES = [
  { label: 'p/gimbal/policy.gno', path: `gno.land/p/${OWNER}/gimbal/policy.gno` },
  { label: `r/${STRATEGY_SRC}`, path: `gno.land/r/${OWNER}/${STRATEGY_SRC}` },
  { label: 'p/gimbal/engine.gno', path: `gno.land/p/${OWNER}/gimbal/engine.gno` },
]

const POLICIES = [
  { name: 'tight-fee', description: 'Concentrate liquidity near spot.' },
  { name: 'wide-passive', description: 'Use a wide range with infrequent recentering.' },
  { name: 'asymmetric-trend', description: 'Extend the band in the direction of spot versus TWAP.' },
  { name: 'narrow-band', description: 'Keep a narrow band around the price: it earns the most while in range and moves most often.' },
]

const explorerUrl = (hash) =>
  `https://gnoscan.io/transactions/details?txhash=${encodeURIComponent(hash)}&chainId=${CHAIN_ID}`
const gnowebUrl = (pkg) => `${GNOWEB}${pkg.replace(/^gno\.land/, '')}`

// Secrets stay server-side: read once, never serialized into a response.
function readEnv() {
  const out = {}
  if (!existsSync(ENV_FILE)) return out
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
  return out
}
const KEEPER_PASS = process.env.GIMBAL_KEEPER_PASS || readEnv().GIMBAL_KEEPER_PASS || ''

// ---------- JSON-RPC with failover ----------
let goodRpc = 0
async function rpc(method, params = {}) {
  let lastErr
  for (let i = 0; i < RPCS.length; i++) {
    const idx = (goodRpc + i) % RPCS.length
    try {
      const res = await fetch(RPCS[idx], {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10000),
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error))
      goodRpc = idx
      return body.result
    } catch (e) {
      lastErr = e
    }
  }
  throw new Error(`all RPCs failed: ${lastErr?.message}`)
}

async function abci(qpath, data) {
  const r = await rpc('abci_query', { path: qpath, data: Buffer.from(data).toString('base64') })
  const rb = r.response.ResponseBase
  if (rb.Error) throw new Error(Buffer.from(rb.Log || '', 'utf8').toString() || 'query error')
  return Buffer.from(rb.Data || '', 'base64').toString('utf8')
}
const qeval = (pkg, expr) => abci('vm/qeval', `${pkg}.${expr}`)
const qfile = (file) => abci('vm/qfile', file)

// Registered strategies, read from the realm's own page ("## Strategies" lists `name`: description). Cached a minute.
let policyCache = { at: 0, realm: '', list: null }
async function registeredPolicies(realm) {
  if (policyCache.list && policyCache.realm === realm && Date.now() - policyCache.at < 60000) return policyCache.list
  const md = await abci('vm/qrender', `${realm}:`)
  const section = md.split('## Strategies')[1]?.split('\n## ')[0] ?? ''
  const list = [...section.matchAll(/^- \*\*`([^`]+)`\*\*: (.*)$/gm)]
    .map(([, name, d]) => ({ name, description: d.replace(/\\(.)/g, '$1') }))
  if (list.length) policyCache = { at: Date.now(), realm, list }
  return list.length ? list : POLICIES
}

// Gno qeval prints one `(value type)` tuple per line.
function gnoString(out) {
  const m = out.match(/^\("((?:[^"\\]|\\.)*)" string\)/)
  if (!m) throw new Error(`not a string result: ${out.slice(0, 120)}`)
  return JSON.parse(`"${m[1]}"`)
}
const gnoInts = (line) => [...line.matchAll(/\((-?\d+) u?int\d*\)/g)].map((m) => BigInt(m[1]))
const gnoInt = (out, lineIdx = 0) => {
  const v = gnoInts(out.split('\n')[lineIdx] || '')[0]
  if (v === undefined) throw new Error(`not an int result: ${out.slice(0, 120)}`)
  return v
}
const gnoBool = (out, lineIdx = 0) => {
  const m = (out.split('\n')[lineIdx] || '').match(/^\((true|false) bool\)/)
  if (!m) throw new Error(`not a bool result: ${out.slice(0, 120)}`)
  return m[1] === 'true'
}

// Same rounding as p/gimbal/twap.gno ComputeTwapTick.
function twapTick(c0, c1, w) {
  const W = BigInt(w)
  if (c1 >= c0) return Number((c1 - c0) / W)
  const d = c0 - c1
  return -Number(d / W + (d % W ? 1n : 0n))
}

// ---------- reads ----------
// One read per vault: a vault whose strategy panics or runs out of gas is skipped, not the whole list.
async function loadVaults(realm) {
  const n = Math.min(Number(gnoInt(await qeval(realm, 'VaultCount()'))), 100) // ponytail: first 100 vaults; page it if more ever matter
  const all = await Promise.allSettled(
    Array.from({ length: n }, (_, i) => qeval(realm, `GetVaultJSON(${i})`).then((out) => JSON.parse(gnoString(out)))),
  )
  return all.filter((r) => r.status === 'fulfilled').map((r) => r.value)
}


async function loadPoolMetrics(poolKey) {
  const key = JSON.stringify(poolKey)
  const [tickOut, sqrtOut, obsOut, balOut, spacingOut, liqOut] = await Promise.all([
    qeval(POOL_REALM, `GetSlot0Tick(${key})`),
    qeval(POOL_REALM, `GetSlot0SqrtPriceX96(${key})`),
    qeval(POOL_REALM, `Observe(${key}, []uint32{${TWAP_WINDOW}, 0})`).catch(() => ''),
    qeval(POOL_REALM, `GetBalances(${key})`),
    qeval(POOL_REALM, `GetTickSpacing(${key})`).catch(() => '(60 int32)'),
    qeval(POOL_REALM, `GetLiquidity(${key})`).catch(() => '("0" string)'),
  ])
  const spot = Number(gnoInt(tickOut))
  sample(poolKey, spot)
  const cums = obsOut ? gnoInts(obsOut.split('\n')[0]) : []
  const twap = cums.length === 2 ? twapTick(cums[0], cums[1], TWAP_WINDOW) : spot
  const bal = balOut.split('\n').filter((l) => l.startsWith('(') && !l.includes('undefined'))
  const [token0, token1, feeStr] = poolKey.split(':')
  return {
    poolKey,
    token0,
    token1,
    fee: Number(feeStr),
    tickSpacing: Number(gnoInt(spacingOut)),
    spot,
    twap,
    sqrtPriceX96: gnoString(sqrtOut),
    reserve0: bal[0] ? gnoInt(bal[0]).toString() : '0',
    reserve1: bal[1] ? gnoInt(bal[1]).toString() : '0',
    liquidity: liqOut ? gnoString(liqOut) : '0',
  }
}

// ---------- price history ----------
// Off mainnet there is no candle feed for the pool, so the server keeps its own samples of the pool tick,
// and the time it first saw each vault's current range. Kept in .data/ so a restart doesn't wipe them.
// ponytail: whole JSON files rewritten on change; fine at <=5000 points a pool.
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.data')
const dataFile = (name) => path.join(DATA_DIR, `${name}-${CHAIN_ID}.json`)
const load = (name) => existsSync(dataFile(name)) ? JSON.parse(readFileSync(dataFile(name), 'utf8')) : {}
function save(name, obj) {
  try {
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(dataFile(name), JSON.stringify(obj))
  } catch (e) { console.warn(`could not save ${name}:`, e.message) }
}

const samples = new Map(Object.entries(load('prices')))
function sample(poolKey, tick) {
  const now = Math.floor(Date.now() / 1000)
  const list = samples.get(poolKey) ?? []
  const last = list.at(-1)
  if (last && last.tick === tick && now - last.time < 300) return
  if (last && last.time === now) last.tick = tick
  else list.push({ time: now, tick })
  if (list.length > 5000) list.splice(0, list.length - 5000)
  samples.set(poolKey, list)
  save('prices', Object.fromEntries(samples))
}

// Receipts of the range moves this server sent, by vault id, so a move in the history links to its transaction.
// ponytail: only moves sent through this server (the test account) get a receipt; a wallet or keeper-bot move shows without one.
const receipts = load('receipts')
async function noteReceipt(vaultId, r) {
  if (!r?.ok || !r.height) return
  const b = await rpc('block', { height: String(r.height) }).catch(() => null)
  const time = b ? Math.floor(Date.parse(b.block.header.time) / 1000) : null
  ;(receipts[vaultId] ??= []).push({ time, height: r.height, txHash: r.txHash, explorerUrl: r.explorerUrl })
  save('receipts', receipts)
}

/** Earliest time this server saw the vault hold its current range; the chart draws the range from here, not before. */
const rangesSeen = load('ranges')
function rangeSince(realm, v) {
  const key = `${realm}:${v.id}`, seen = rangesSeen[key]
  if (seen && seen.lower === v.lower && seen.upper === v.upper) return seen.since
  rangesSeen[key] = { lower: v.lower, upper: v.upper, since: Math.floor(Date.now() / 1000) }
  save('ranges', rangesSeen)
  return rangesSeen[key].since
}

const GNOSWAP_API = 'https://gnoswap.io/api/v1'
// GnoSwap's daily GNOT/GNS closes saved 13 Dec 2026, served if gnoswap.io is down so the landing chart still draws.
const DAILY_FALLBACK = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'gnoswap-daily.json'), 'utf8'))
const gnoswapCache = new Map()
async function gnoswap(pathname, ttl = 10 * 60000) {
  const hit = gnoswapCache.get(pathname)
  if (hit && Date.now() - hit.at < ttl) return hit.data
  try {
    const r = await fetch(GNOSWAP_API + pathname, { signal: AbortSignal.timeout(10000) })
    if (!r.ok) throw new Error(`GnoSwap API ${r.status}`)
    const { data } = await r.json()
    gnoswapCache.set(pathname, { at: Date.now(), data })
    return data
  } catch (e) {
    if (hit) return hit.data // stale beats nothing
    throw e
  }
}
// USD per token from GnoSwap's price API (mainnet prices; testnet tokens have none of their own).
const USD_PATHS = { ugnot: 'GNOT', 'gno.land/r/gnoland/wugnot.wugnot': 'WUGNOT', 'gno.land/r/gnoswap/gns.GNS': 'GNS' }
async function usdPrices() {
  const rows = await gnoswap('/tokens/prices', 5 * 60000)
  const out = {}
  for (const r of rows) if (USD_PATHS[r.path] && Number(r.usd) > 0) out[USD_PATHS[r.path]] = Number(r.usd)
  return out
}
const candlePoints = (rows) => rows.map((r) => ({ time: Math.floor(Date.parse(r.start) / 1000), price: Number(r.close) }))

/** Active liquidity from each initialized tick up to the next, from GnoSwap's liquidityNet list. */
function depthSteps(ticks) {
  let L = 0
  return [...ticks].sort((a, b) => a.tick - b.tick).map((t) => ({ tick: t.tick, liquidity: Number(L += Number(t.liquidityNet)) }))
}

let poolsCache = { at: 0, data: null }
async function loadAvailablePools(force = false) {
  if (!force && poolsCache.data && Date.now() - poolsCache.at < 20000) return poolsCache.data
  const size = Number(gnoInt(await qeval(POOL_REALM, 'GetPools().Size()')))
  const keys = await Promise.all(
    Array.from({ length: size }, (_, i) => qeval(POOL_REALM, `GetPools().GetByIndex(${i})`).then(gnoString)),
  )
  const data = await Promise.all(keys.map(loadPoolMetrics))
  poolsCache = { at: Date.now(), data }
  return data
}

async function loadPrimaryPool() {
  const m = await loadPoolMetrics(POOL_KEY)
  return {
    key: POOL_KEY,
    spot: m.spot,
    twap: m.twap,
    twapWindow: TWAP_WINDOW,
    sqrtPriceX96: m.sqrtPriceX96,
    reserve0: m.reserve0,
    reserve1: m.reserve1,
  }
}

let vaultCache = { at: 0, data: null }
let lastUsd = {}
async function snapshot(force = false) {
  if (!force && vaultCache.data && Date.now() - vaultCache.at < 4000) return vaultCache.data
  const realm = REALM
  const [vaults, pool, status] = await Promise.all([
    loadVaults(realm),
    loadPrimaryPool(),
    rpc('status'),
  ])

  const [pools, policies, usd] = await Promise.all([
    loadAvailablePools(force).catch(() => []),
    registeredPolicies(realm).catch(() => POLICIES),
    // Dollar prices are optional: a slow price API never holds up the page.
    Promise.race([usdPrices(), new Promise((r) => setTimeout(r, 1500, null))]).then((u) => u ?? lastUsd, () => lastUsd),
  ])
  if (usd && Object.keys(usd).length) lastUsd = usd

  const data = {
    activeRealmPath: realm,
    realmAddr: vaults[0]?.realmAddr ?? null,
    gnowebUrl: gnowebUrl(realm),
    chainId: CHAIN_ID,
    rpc: RPCS[RPCS.length - 1],
    blockHeight: Number(status.sync_info.latest_block_height),
    keeper: KEEPER,
    pool,
    vaults: vaults.map((v) => ({ ...v, rangeSince: v.posId ? rangeSince(realm, v) : null, receipts: receipts[v.id] ?? [] })),
    pools,
    policies,
    usd,
  }
  vaultCache = { at: Date.now(), data }
  return data
}

// ---------- writes (gnokey, keeper-signed) ----------
function gnokeyCall({ pkgpath, func, args = [], send, gasWanted, gasFee }) {
  return new Promise((resolve) => {
    if (!KEEPER_PASS) return resolve({ ok: false, error: 'keeper not configured', reason: 'GIMBAL_KEEPER_PASS missing on server' })
    const rpc = RPCS[goodRpc]
    const remote = /:\d+$/.test(rpc) ? rpc : `${rpc}:443`
    const argv = ['maketx', 'call', '-pkgpath', pkgpath, '-func', func, ...args.flatMap((a) => ['-args', String(a)])]
    if (send) argv.push('-send', send)
    argv.push('-gas-fee', gasFee, '-gas-wanted', String(gasWanted), '-chainid', CHAIN_ID, '-remote', remote,
      '-broadcast', '-insecure-password-stdin', process.env.GIMBAL_KEY_NAME || 'keel-keeper')
    const child = spawn('gnokey', argv, {
      env: { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` },
    })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    const timer = setTimeout(() => child.kill('SIGKILL'), 120000)
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve({ ok: false, error: 'gnokey failed to start', reason: e.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const hash = out.match(/TX HASH:\s+(\S+)/)?.[1]
      if (code === 0 && /\bOK!/.test(out) && hash) {
        return resolve({
          ok: true,
          func,
          txHash: hash,
          height: Number(out.match(/HEIGHT:\s+(\d+)/)?.[1] ?? 0),
          gasUsed: Number(out.match(/GAS USED:\s+(\d+)/)?.[1] ?? 0),
          explorerUrl: explorerUrl(hash),
        })
      }
      const reason =
        out.match(/panic: ([^\n]+)/)?.[1] ??
        out.match(/format:"([^"]+)"/)?.[1] ??
        out.match(/^Data: ([^\n]+)/m)?.[1] ??
        out.match(/(insufficient[^\n,]*)/i)?.[1] ??
        (code === null ? 'gnokey timed out' : out.split('\n').find((l) => /error/i.test(l))?.trim() ?? `gnokey exit ${code}`)
      resolve({ ok: false, func, error: `${func} reverted in simulation or broadcast`, reason: reason.slice(0, 300) })
    })
    child.stdin.end(`${KEEPER_PASS}\n`)
  })
}

// Serialize keeper writes; the demo keeper shares one account sequence.
let lock = Promise.resolve()
const serialize = (fn) => {
  const p = lock.then(fn, fn)
  lock = p.catch(() => {})
  return p
}

async function vaultFromReq(req) {
  const id = Number(req.body?.vaultId)
  const snap = await snapshot()
  const vault = snap.vaults.find((v) => v.id === id)
  if (!Number.isInteger(id) || !vault) {
    return { error: { ok: false, error: 'invalid vaultId', reason: `vaultId must be one of ${snap.vaults.map((v) => v.id).join(', ')}` } }
  }
  return { id, vault, snap }
}

async function ensureKeeperToken(tokenRealm, tokenName, needed, realmAddr, prep) {
  if (needed <= 0) return null
  let bal = gnoInt(await qeval(tokenRealm, `BalanceOf("${KEEPER}")`))
  if (bal < BigInt(needed)) {
    if (tokenRealm === WUGNOT) {
      const topUp = Math.max(needed * 5, 500000)
      const r = await gnokeyCall({ pkgpath: WUGNOT, func: 'Deposit', send: `${topUp}ugnot`, gasWanted: 30000000, gasFee: '30000ugnot' })
      if (!r.ok) return r
      prep.push({ ...r, func: 'Wrap GNOT' }) // wugnot's function is also called Deposit: two "Deposit" receipts read as a double charge
    } else {
      return { ok: false, error: `insufficient keeper ${tokenName}`, reason: `Demo keeper holds ${bal} ${tokenName} (needed ${needed}). Use Adena Wallet or WUGNOT zap.` }
    }
  }
  const allowance = gnoInt(await qeval(tokenRealm, `Allowance("${KEEPER}", "${realmAddr}")`))
  if (allowance < BigInt(needed)) {
    const r = await gnokeyCall({
      pkgpath: tokenRealm,
      func: 'Approve',
      args: [realmAddr, Math.max(needed * 10, 1000000)],
      gasWanted: 30000000,
      gasFee: '30000ugnot',
    })
    if (!r.ok) return r
    prep.push(r)
  }
  return null
}

async function demoDeposit(vaultId, req) {
  const snap = await snapshot(true)
  const realm = snap.activeRealmPath
  const realmAddr = snap.realmAddr
  const v = snap.vaults.find((x) => x.id === vaultId)
  if (!realmAddr || !v) return { ok: false, error: 'vault unknown', reason: 'Vault snapshot unavailable' }
  if (v.token0 !== WUGNOT_KEY || v.token1 !== GNS_KEY) {
    return { ok: false, error: 'unsupported demo token pair', reason: 'Demo keeper only funds WUGNOT/GNS vaults; use Adena Wallet for other pairs.' }
  }

  const amt0 = req.body?.amt0 === undefined ? DEFAULT_ZAP : Number(req.body.amt0)
  const amt1 = req.body?.amt1 === undefined ? 0 : Number(req.body.amt1)
  if (!Number.isInteger(amt0) || !Number.isInteger(amt1) || amt0 < 0 || amt1 < 0 || (amt0 === 0 && amt1 === 0)) {
    return { ok: false, error: 'invalid amount', reason: 'Provide non-negative integer micro-amounts with at least one positive input' }
  }
  if (amt0 > 100000 || amt1 > 400000) {
    return { ok: false, error: 'demo cap exceeded', reason: 'Judge Demo deposits cap at 0.1 WUGNOT and 0.4 GNS; use Adena Wallet for larger deposits' }
  }

  const prep = []
  const err0 = await ensureKeeperToken(WUGNOT, 'WUGNOT', amt0, realmAddr, prep)
  if (err0) return { ...err0, prep }
  const err1 = await ensureKeeperToken(GNS_REALM, 'GNS', amt1, realmAddr, prep)
  if (err1) return { ...err1, prep }

  const r = await gnokeyCall({ pkgpath: realm, func: 'Deposit', args: [vaultId, amt0, amt1, 0, 0], gasWanted: 500000000, gasFee: '500000ugnot' })
  return { ...r, prep }
}

// ---------- http ----------
const app = express()
app.use(cors())
app.use(express.json({ limit: '16kb' }))

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req))
  } catch (e) {
    res.status(502).json({ ok: false, error: 'upstream failure', reason: String(e?.message ?? e).slice(0, 300) })
  }
}

app.get('/api/health', handle(async () => {
  const s = await snapshot()
  return {
    ok: true,
    chainId: CHAIN_ID,
    activeRealmPath: s.activeRealmPath,
    blockHeight: s.blockHeight,
    rpc: RPCS[goodRpc],
  }
}))

app.get('/api/balance', async (req, res) => {
  const address = String(req.query.address ?? '').trim()
  if (!/^g1[0-9a-z]{38}$/.test(address)) {
    return res.status(400).json({ ok: false, error: 'invalid address', reason: 'Expected a valid g1... Gno address' })
  }
  try {
    const { activeRealmPath, vaults } = await snapshot()
    const [bankOut, wugnotOut, gnsOut, ...shareOuts] = await Promise.all([
      abci(`bank/balances/${address}`, '').catch(() => ''),
      qeval(WUGNOT, `BalanceOf("${address}")`),
      qeval(GNS_REALM, `BalanceOf("${address}")`).catch(() => '(0 int64)'),
      ...vaults.map((v) => qeval(activeRealmPath, `BalanceOfVault(${v.id}, "${address}")`)),
    ])
    const shares = {}
    vaults.forEach((v, i) => {
      shares[v.id] = Number(gnoInt(shareOuts[i]))
    })
    const gnot = Number(bankOut.match(/(\d+)ugnot/)?.[1] ?? 0)
    res.json({ ok: true, address, gnot, wugnot: Number(gnoInt(wugnotOut)), gns: Number(gnoInt(gnsOut)), shares })
  } catch (e) {
    res.status(502).json({ ok: false, error: 'upstream failure', reason: String(e?.message ?? e).slice(0, 300) })
  }
})

app.get('/api/preview', async (req, res) => {
  const vaultId = Number(req.query.vaultId)
  const amt0 = Number(req.query.amt0 ?? 0)
  const amt1 = Number(req.query.amt1 ?? 0)
  if (!Number.isInteger(vaultId) || vaultId < 0 || !Number.isInteger(amt0) || !Number.isInteger(amt1) || amt0 < 0 || amt1 < 0) {
    return res.status(400).json({ ok: false, error: 'invalid preview params', reason: 'Expected non-negative integer vaultId, amt0, amt1' })
  }
  try {
    const snap = await snapshot()
    const v = snap.vaults.find((x) => x.id === vaultId)
    if (!v) return res.status(400).json({ ok: false, error: 'invalid vaultId', reason: `Unknown vault ${vaultId}` })
    if (amt0 === 0 && amt1 === 0) {
      return res.json({ ok: true, vaultId, zeroForOne: true, swapIn: 0, estOut: 0, estShares: null, spot: v.spot, twap: v.twap, lower: v.lower, upper: v.upper })
    }
    const raw = await qeval(snap.activeRealmPath, `PreviewDeposit(${vaultId}, ${amt0}, ${amt1})`)
    return res.json({
      ok: true,
      vaultId,
      zeroForOne: gnoBool(raw, 0),
      swapIn: Number(gnoInt(raw, 1)),
      estOut: Number(gnoInt(raw, 2)),
      estShares: null,
      spot: v.spot,
      twap: v.twap,
      lower: v.lower,
      upper: v.upper,
    })
  } catch (e) {
    res.status(502).json({ ok: false, error: 'upstream failure', reason: String(e?.message ?? e).slice(0, 300) })
  }
})

app.get('/api/keeper-script', handle(async () => {
  const source = existsSync(KEEPER_SCRIPT) ? readFileSync(KEEPER_SCRIPT, 'utf8') : ''
  return { ok: true, filename: 'scripts/gimbal-keeper.mjs', source }
}))

app.get('/api/vaults', handle(() => snapshot()))

app.get('/api/prices', handle(async (req) => {
  const pool = String(req.query.pool || POOL_KEY)
  if (!/^[\w./:-]{1,200}$/.test(pool)) throw new Error('bad pool key')
  const enc = encodeURIComponent(pool)
  if (req.query.span === 'daily') {
    // GnoSwap mainnet daily closes on any network: the landing page replays a strategy over them.
    const rows = await gnoswap(`/pools/${enc}/ohlcv?interval=86400&range=all`)
      .catch(() => pool === POOL_KEY ? DAILY_FALLBACK : Promise.reject(new Error('GnoSwap API unreachable')))
    return { ok: true, source: 'gnoswap', points: candlePoints(rows) }
  }
  if (CHAIN_ID === 'gnoland-1') {
    const end = Math.floor(Date.now() / 3600000) * 3600
    const [rows, ticks] = await Promise.all([
      // GnoSwap serves at most 120 candles a request: five days of hourly closes.
      gnoswap(`/pools/${enc}/ohlcv?interval=3600&start=${end - 5 * 86400}&end=${end}`, 5 * 60000),
      gnoswap(`/pools/${enc}/ticks`, 5 * 60000).catch(() => null),
    ])
    return { ok: true, source: 'gnoswap', points: candlePoints(rows), depth: ticks && depthSteps(ticks) }
  }
  return { ok: true, source: 'chain', points: (samples.get(pool) ?? []).map((x) => ({ time: x.time, price: 1.0001 ** x.tick })) }
}))

let sourceCache = { at: 0, realm: '', data: null }
app.get('/api/source', handle(async () => {
  const snap = await snapshot()
  if (sourceCache.data && sourceCache.realm === snap.activeRealmPath && Date.now() - sourceCache.at < 600000) {
    return sourceCache.data
  }
  const files = await Promise.all(SOURCES.map(async (s) => {
    try {
      return { ...s, source: await qfile(s.path) }
    } catch (e) {
      return { ...s, source: null, error: String(e.message) }
    }
  }))
  const data = { chainId: CHAIN_ID, files }
  if (files.every((f) => f.source)) sourceCache = { at: Date.now(), realm: snap.activeRealmPath, data }
  return data
}))

const vaultTxRoute = (run) => handle((req) => serialize(async () => {
  const v = await vaultFromReq(req)
  if (v.error) return v.error
  const out = await run(v.id, req, v.snap)
  vaultCache.at = 0
  return out
}))

// The funded test account is a free tap; never run it on mainnet.
app.use('/api/demo', (_req, res, next) => CHAIN_ID === 'gnoland-1'
  ? res.status(403).json({ ok: false, error: 'test account off', reason: 'The test account only runs on testnets' }) : next())
app.post('/api/demo/deposit', vaultTxRoute((id, req) => demoDeposit(id, req)))
app.post('/api/demo/rebalance', vaultTxRoute(async (id, _req, snap) => {
  const r = await gnokeyCall({ pkgpath: snap.activeRealmPath, func: 'Rebalance', args: [id, 0], gasWanted: 700000000, gasFee: '700000ugnot' })
  await noteReceipt(id, r).catch((e) => console.error("receipt not saved", e.message)) // the tx already landed: never report it as failed
  return r
}))
app.post('/api/demo/compound', vaultTxRoute((id, _req, snap) =>
  gnokeyCall({ pkgpath: snap.activeRealmPath, func: 'Compound', args: [id, 0], gasWanted: 600000000, gasFee: '600000ugnot' })))

app.post('/api/demo/create-vault', handle((req) => serialize(async () => {
  const { name, symbol, token0, token1, fee, policyName, maxTwapDev, cooldownSec, maxSlippageBps } = req.body ?? {}
  if (!name || !symbol || !token0 || !token1 || !Number.isInteger(Number(fee)) || !policyName) {
    return { ok: false, error: 'invalid parameters', reason: 'Missing vault name, symbol, pool tokens, fee, or policyName' }
  }
  const snap = await snapshot(true)
  const out = await gnokeyCall({
    pkgpath: snap.activeRealmPath,
    func: 'CreateVault',
    args: [
      String(name).trim().slice(0, 48),
      String(symbol).trim().slice(0, 16),
      String(token0),
      String(token1),
      Number(fee),
      String(policyName).trim(),
      Number(maxTwapDev || 120),
      Number(cooldownSec ?? 60),
      Number(maxSlippageBps ?? 150),
    ],
    gasWanted: 450000000,
    gasFee: '450000ugnot',
  })
  vaultCache.at = 0
  return out
})))

if (existsSync(DIST)) {
  app.use(express.static(DIST))
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')))
}

// Keep sampling prices while nobody has the page open.
setInterval(() => snapshot().catch(() => {}), 60000)

const port = Number(process.env.PORT || 3001)
app.listen(port, () => console.log(`gimbal api on :${port}`))
