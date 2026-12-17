# Gimbal

GnoSwap liquidity that stays on the price: deposit GNOT into a vault that keeps it in a range around the GNOT/GNS price, moves the range when the price drifts away, and puts the fees back in.

![Gimbal's home page: a range chart beside the deposit panel](docs/screenshot.png)

*The home page on mainnet `gnoland-1` (mainnet.gimbal.timidan.xyz).*

Gimbal is live on Gno.land mainnet (`gnoland-1`), with its own copy of the app at **[mainnet.gimbal.timidan.xyz](https://mainnet.gimbal.timidan.xyz)**, where you deposit GNOT from the Adena wallet: [vault realm `r/gimbal`](https://gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal), [library `p/gimbal`](https://gno.land/p/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal), [strategy realm `r/gimbal_momentum`](https://gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal_momentum). Its three vaults are open, and each holds a deposit made from Adena through this site. Tight has paid out a withdrawal the same way, and a keeper checks every vault each 30 seconds; receipts below.

To try it without a wallet, open **[gimbal.timidan.xyz](https://gimbal.timidan.xyz)**. It runs on testnet `onyx-1`, where the Test account deposits for you and Gimbal is also live: [vault realm `r/gimbal`](https://onyx.testnets.gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal), [library `p/gimbal`](https://onyx.testnets.gno.land/p/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal), [strategy realm `r/gimbal_demo`](https://onyx.testnets.gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/gimbal_demo). The Testnet / Mainnet switch at the top of each site opens the other. It was called Keel until 13 Dec 2026; that build's receipts are kept below. Video: [youtu.be/GEoZaIDvmKs](https://youtu.be/GEoZaIDvmKs).

## How it works

1. **Deposit.** The vault wraps your GNOT, swaps the right part into GNS so the pair fits its range, adds both to its one GnoSwap position (a single LP NFT) and mints you shares. Shares are GRC20 tokens (`GIMBAL-T`, `GIMBAL-W`, `GIMBAL-N`; the narrow vault's shares are `GIMBAL-D` on `onyx-1`) registered in `grc20reg`, so they move like any other token. The wallet pays in native GNOT; a withdrawal returns wrapped GNOT (`wugnot`) and GNS.
2. **Rebalance.** Once the pool's 5-minute average price has moved a set share of the way from the middle of the range to an edge (the strategy's trigger, in the table below), any wallet can call `Rebalance`. A brief push of the price alone can't trigger it, and the new range must contain that average. It pulls the liquidity, swaps inside the vault to fit the new range with a minimum output set from the pool's 5-minute average, and calls GnoSwap's `Reposition` on the same NFT. It refuses while the price is more than 120 ticks (1.21%) off that average, and inside the vault's cooldown.
3. **Compound.** Collects the position's swap fees and adds them back to it.
4. **Withdraw.** Burns shares for both tokens, at any time. No admin function can move deposits.

**Fees.** No deposit or withdrawal fee. 10% of the swap fees a vault harvests: 7% to the treasury and 3% to whoever made the call that harvested them (`Deposit`, `Withdraw`, `Compound` or `Rebalance`). On a deposit or withdrawal that is the depositor.

**Strategies.** A strategy is a Go type that implements `gimbal.RangePolicy` (three methods). Anyone can register one from their own realm with `RegisterPolicy` (its name and description are stored then and escaped on the realm page), and a vault's manager can switch to it with `SetVaultPolicy`: the first call announces the switch, the same call 24 hours later applies it. `r/gimbal_momentum` registers `dao-momentum-240` from a separate realm; on `onyx-1` it runs under its earlier name, `r/gimbal_demo`.

| Strategy | Vault | Half width, before snapping to 60-tick spacing | Moves when the average is this far to an edge |
|---|---|---:|---:|
| `narrow-band` | Narrow, `GIMBAL-N` | ±120 ticks | 50% |
| `tight-fee` | Tight, `GIMBAL-T` | ±300 ticks | 60% |
| `wide-passive` | Wide, `GIMBAL-W` | ±1,800 ticks | 85% |
| `asymmetric-trend` | none by default | ±600 ticks, 70% on the trend side | 65% |
| `dao-momentum-240` (`r/gimbal_momentum`) | none by default | ±240 ticks, 65% on the trend side | 55% |

`narrow-band` was registered as `demo-band` on `onyx-1`; the app shows both as Narrow.

## Repository

- `p/gimbal/`: 256-bit integer math and exact Q64.96 tick math (Gno has no `math/big`), the 5-minute-average guard, strategies, share accounting, the rebalance engine, the gnoweb range card, and tests.
- `r/gimbal/`: the vault realm. GnoSwap adapter, `CreateVault`, JSON getters for the app, and its own gnoweb page.
- `r/gimbal_momentum/`: a separate realm that registers a strategy.
- `scripts/gimbal-keeper.mjs`: a keeper bot with no dependencies. It reads every vault and calls `Rebalance` where allowed.
- `scripts/fork-mainnet.sh`, `scripts/fork-seed.sh`: the local mainnet fork described below.
- `deploy/`: the Dockerfile and compose file both hosted copies run from (`onyx-1` and `gnoland-1`, same image).
- `probe/`: the first GnoSwap probe (wrap, swap, mint, reposition), run under the name Keel; results in `docs/probe-results.md`.
- `web/`: the app (Vite, React, an Express API). Vaults, a vault page, Portfolio, Strategies, Keeper and Create a vault. On testnets a server-held test account can sign small deposits; on `gnoland-1` every write goes through Adena and the test account is off.

## Evidence

### Mainnet fork tests

`scripts/fork-mainnet.sh` runs gnoland-1's GnoSwap code byte for byte under `gnodev`, with four admin and pre-mint addresses patched. `scripts/fork-seed.sh` rebuilds the GNOT/GNS 0.3% pool from mainnet's price and 144 initialized ticks (active liquidity within 0.001% of mainnet), then deploys Gimbal with `addpkg`, as on mainnet. This is mainnet code with a rebuilt pool, not a copy of mainnet state.

- **Oracle.** Mainnet's pool keeps one price observation, so its 5-minute average can't be read for 5 minutes after any write. On the fork, a second deposit 38 s after the first reverted with `GNOSWAP-POOL-025`. Gimbal's `init` now grows the pool's observation buffer to 16 slots (anyone may), after which back-to-back deposits pass. The 17th pool write inside 5 minutes still reverts; at 3.5 s blocks, about 86 slots would remove that case. The app disables deposits while the average is unavailable. Withdraw never needs it.
- **Cost.** Storage: `p/gimbal` 80,119 bytes, `r/gimbal` 102,807 bytes, the strategy realm 4,849 bytes (measured as `r/gimbal_demo`), 18.8 GNOT at 100 ugnot per byte. On mainnet the three packages locked 17.47 GNOT (receipts below). Gas: Deposit 266–290M (363–374M for a vault's first deposit on mainnet, which also opens the position), Rebalance 309M, Withdraw 132–136M (194M for the first withdrawal on mainnet), CreateVault 34M. Mainnet's block gas limit is 3B.
- **Staking.** GnoSwap's staker holds a staked position's NFT and refuses `IncreaseLiquidity`, `DecreaseLiquidity` and `Reposition` on it, and each restake restarts the warm-up at 30%. Gimbal's vaults are not staked, so they earn swap fees but not the GNS emissions staked positions receive.

### Replay on mainnet prices

The home page replays GnoSwap mainnet's daily GNOT/GNS closes from 16 Sep to the latest close through the selected vault's settings (`web/src/components/Explainer.tsx`, a TypeScript copy of `p/gimbal`'s band rule), so its counts grow by one close a day. On the closes to 13 Dec 2026, a Narrow range set once around the first close holds 1 of 89 closes in range, and the same range moved by Gimbal holds 84 of 89, with 7 moves. Tight gives 1 and 85 of 89, with 6 moves. On the closes to 16 Dec the page shows 87 of 92 for Narrow and 88 of 92 for Tight.

Most of that gap is one price move in late September. Started on 27 Sep, a fixed Tight range holds all 78 closes, the same as Gimbal; a fixed Narrow range holds 18 of 78 against Gimbal's 77. It is a simulation on daily closes, not a record of trading or of fees earned.

### Mainnet receipts (`gnoland-1`)

Deployed from the same key as on testnet. On mainnet a new package goes live by itself about an hour after it passes GPAS, Gno.land's automatic package check; the storage deposit is charged to the deployer then.

| Action | Block | Gas used | Transaction | Result |
|---|---:|---:|---|---|
| Submit `p/gimbal` | 2326851 | 63,261,507 | [`rvrrX/DT...`](https://gnoscan.io/transactions/details?txhash=rvrrX%2FDTLpY8wdKeDDhjp7LDO%2BaEAPMAyQz45dhbxI4%3D&chainId=gnoland-1) | Passed GPAS 13:41 UTC on 16 Dec, live 14:42 UTC; storage 8.01 GNOT |
| Submit `r/gimbal` | 2326854 | 45,977,321 | [`Tyh6dVJr...`](https://gnoscan.io/transactions/details?txhash=Tyh6dVJr76rQd8nJgjWbQ%2BmaFbnp2xI7oC59e0zGErs%3D&chainId=gnoland-1) | Passed 14:41 UTC, live 15:42 UTC; `init` opened vaults GIMBAL-T, GIMBAL-W, GIMBAL-N and grew the GNOT/GNS pool's price buffer to 16 slots; 8.97 GNOT |
| Submit `r/gimbal_momentum` | 2326856 | 4,826,271 | [`rkiMWw+F...`](https://gnoscan.io/transactions/details?txhash=rkiMWw%2BFNsnaPsgdI75ARhwVjehozo6TaKZSKnbiOMk%3D&chainId=gnoland-1) | Passed 15:41 UTC, live 16:42 UTC; storage 0.49 GNOT |
| `gimbal_momentum.RegisterDaoPolicy` | 2329615 | 10,076,794 | [`tWsJYKZz...`](https://gnoscan.io/transactions/details?txhash=tWsJYKZzPBPzlmQotudwVhCWrLdNqTzsYep%2BEDN3AOE%3D&chainId=gnoland-1) | Strategy `dao-momentum-240` registered on `r/gimbal` from another realm; the realm page now lists 5 strategies |
| `gimbal.Deposit` (vault 0, from Adena) | 2341704 | 368,908,330 | [`cR69mhRL...`](https://gnoscan.io/transactions/details?txhash=cR69mhRLHy05ESek%2FEr1OBy%2FT0iXP4qZTIxo0Dm4KNA%3D&chainId=gnoland-1) | First mainnet deposit: 1 GNOT wrapped, approved and deposited in one transaction; opened position NFT #1609 over ticks 13740 to 14340 and minted 996,471 GIMBAL-T, above the 986,561 minimum the call carried; storage 2.01 GNOT |
| `gimbal.Withdraw` (vault 0, from Adena) | 2342866 | 193,508,462 | [`EI/4DV6r...`](https://gnoscan.io/transactions/details?txhash=EI%2F4DV6rQ%2B8VZ7JSXtpdq99doVm5f7gz3toVTQ1QHBg%3D&chainId=gnoland-1) | First mainnet withdrawal: burned 100,000 GIMBAL-T for 43,884 `wugnot` and 229,300 GNS, the amounts the site quoted, taken from NFT #1609; storage 0.43 GNOT |
| `gimbal.Deposit` (vault 2, from Adena) | 2346124 | 362,520,279 | [`s3NUpq5I...`](https://gnoscan.io/transactions/details?txhash=s3NUpq5II2BD%2F9Q9cewBlJJrg7KFYpsBdvO1060pP4s%3D&chainId=gnoland-1) | First Narrow deposit: 1 GNOT opened position NFT #1610 over ticks 13920 to 14160 and minted 996,055 GIMBAL-N, above the 986,158 minimum the call carried; storage 2.65 GNOT, 1.45 GNOT of it charged by GnoSwap's `protocol_fee` realm |
| `gimbal.Deposit` (vault 1, from Adena) | 2346556 | 373,628,027 | [`gv/go2iC...`](https://gnoscan.io/transactions/details?txhash=gv%2Fgo2iCGwDrdqR37ZLloTQLrelS03eI99Jq%2FJ3gnzQ%3D&chainId=gnoland-1) | First Wide deposit: 1 GNOT opened position NFT #1611 over ticks 12240 to 15840 and minted 996,701 GIMBAL-W, above the 986,784 minimum the call carried; storage 1.43 GNOT |

### Testnet receipts (`onyx-1`)

| Action | Block | Gas used | Transaction | Result |
|---|---:|---:|---|---|
| Submit `p/gimbal` | 1842207 | 63,185,807 | [`yNVHE6Pt...`](https://gnoscan.io/transactions/details?txhash=yNVHE6PtQ%2FJ5YXDCmL2ahCOngGT7iaUaPwL%2Fw5%2FLXL8%3D&chainId=onyx-1) | Parked until an approver enables it, as `onyx-1` does for every new package |
| Enable `p/gimbal` | 1842214 | 19,083,376 | [`cmh8BYlL...`](https://gnoscan.io/transactions/details?txhash=cmh8BYlL1%2B4JWw3AuVwbm7v8zWx%2FptnUgt4aJFVzXek%3D&chainId=onyx-1) | Live; the storage deposit is charged to the deployer here |
| Submit `r/gimbal` | 1842242 | 45,973,387 | [`m9ikgaYy...`](https://gnoscan.io/transactions/details?txhash=m9ikgaYyET8UL2bjnXm3NekL3bW7aYbW4clUrDsQF0w%3D&chainId=onyx-1) | Parked |
| Enable `r/gimbal` | 1842249 | 78,983,639 | [`Cs8hBj7I...`](https://gnoscan.io/transactions/details?txhash=Cs8hBj7I1%2BwCjNKuijr8higjxapPsBmHwI6tr6PVygQ%3D&chainId=onyx-1) | Live; `init` opened vaults GIMBAL-T, GIMBAL-W, GIMBAL-D |
| Submit `r/gimbal_demo` | 1842243 | 4,768,332 | [`vh8ZC11+...`](https://gnoscan.io/transactions/details?txhash=vh8ZC11%2B7HfbNa2SKSzRxUT0N3Fpj76n3uDsnw1hiMI%3D&chainId=onyx-1) | Parked |
| Enable `r/gimbal_demo` | 1842255 | 28,427,485 | [`VoB8LmgW...`](https://gnoscan.io/transactions/details?txhash=VoB8LmgWho2Fq8Imd3m237%2FCDkpFBYGCWwwXX%2BA4xZE%3D&chainId=onyx-1) | Live; strategy `dao-momentum-240` (registered in the next row) |
| `gimbal.Deposit` (vault 0) | 1842282 | 305,935,019 | [`OEEJEUcI...`](https://gnoscan.io/transactions/details?txhash=OEEJEUcIPgD7YfKYVryYtJjbRh3yMwhzQCCFR4GBwtw%3D&chainId=onyx-1) | 0.05 `wugnot` in, 48,879 GIMBAL-T out, LP NFT #35 at [13440, 14040); 30,065 bytes of storage |
| `gimbal_demo.RegisterDaoPolicy` | 1847924 | 10,070,398 | [`yEKIkxn/...`](https://gnoscan.io/transactions/details?txhash=yEKIkxn%2FCJEv9T5Jdzx1A0tY7cBUwJCfnjYEfl5DgWI%3D&chainId=onyx-1) | Strategy `dao-momentum-240` registered on `r/gimbal` from another realm |
| `gimbal.Deposit` (vault 2) | 1847936 | 308,605,533 | [`MzutvJhD...`](https://gnoscan.io/transactions/details?txhash=MzutvJhD0ZYWi%2Fo5tD49ZQIpKUIY%2BRpDPceB5RAqgjI%3D&chainId=onyx-1) | 5 `wugnot` in from the deployer, LP NFT #37 minted at [13620, 13860) |
| `gimbal.Rebalance` (vault 2) | 1849270 | 340,354,526 | [`a555nmen...`](https://gnoscan.io/transactions/details?txhash=a555nmenUmXj8fdzL654V8NaXm9cwpWXheGzdBGhuCQ%3D&chainId=onyx-1) | The testnet pool is thin, so we moved its price ourselves with a swap at block 1849194. Once the 5-minute average crossed the trigger, the range moved from ticks [13620, 13860) to [13500, 13800) on the same LP NFT #37; collected 5,423 ugnot of swap fees, kept 90% in the position |
| `gimbal.Deposit` (vault 2, hosted app) | 1856513 | 301,421,526 | [`pAXL1NJ4...`](https://gnoscan.io/transactions/details?txhash=pAXL1NJ4x%2FnqgPVYeIFoCq%2BDnt50%2FG0H1CSaut0hzkc%3D&chainId=onyx-1) | 0.1 GNOT from the gimbal.timidan.xyz test account, added to NFT #37 (the deposit in the video) |
| `gimbal.Withdraw` (vault 0) | 1858042 | 149,816,297 | [`28R0gOE+...`](https://gnoscan.io/transactions/details?txhash=28R0gOE%2B%2BGRyi18dSdOclpEBJVyAih4edRVI1tj4JMg%3D&chainId=onyx-1) | Sent with `gnokey` from our keeper key, which made the vault 0 deposit above: burned 20,000 GIMBAL-T for 12,677 `wugnot` and 29,066 GNS, taken from NFT #35 |
| `gimbal.Compound` (vault 2) | 1858045 | 293,355,614 | [`9hds9m+B...`](https://gnoscan.io/transactions/details?txhash=9hds9m%2BBxH8DJUw%2FGa6RkOaTZWVUmVenNUw5JuDMT2E%3D&chainId=onyx-1) | No new fees to collect this time; swapped 244,353 GNS of the vault's idle balance for 62,058 `wugnot`, then added 61,990 `wugnot` and 281,368 GNS to NFT #37 (liquidity +17,723,892) |

### Testnet receipts (`onyx-1`, under the name Keel)

| Action | Block | Gas used | Transaction | Result |
|---|---:|---:|---|---|
| Deploy `p/keel` | 1764748 | 61,835,856 | [`j+h2N0jZ...`](https://gnoscan.io/transactions/details?txhash=j%2Bh2N0jZ33y0cppb%2BEQyRCQg%2B%2FBaeRIXaXcxdjrIVI0%3D&chainId=onyx-1) | Live on `onyx-1` from block 1764759 |
| Deploy `r/keel` v1 | 1764787 | 40,828,161 | [`vLdZxBbf...`](https://gnoscan.io/transactions/details?txhash=vLdZxBbfwlSvU%2Fe0UXI2heJu%2BH513HT0rf7AhgO95pk%3D&chainId=onyx-1) | Realm `g1tkdauv...yxx4s`, 3 vaults registered in `grc20reg` |
| `keel.Deposit` (NFT #27) | 1764827 | 312,716,564 | [`0ugSyDYT...`](https://gnoscan.io/transactions/details?txhash=0ugSyDYTzCetIrPuf2LFYLrIEuBYmybFqsy99c4IIxI%3D&chainId=onyx-1) | 1 `wugnot` in, NFT #27 minted, `996,602 KEEL-T` |
| `keel_demo.RegisterDaoPolicy` | 1764831 | 9,468,956 | [`qFpD8aoB...`](https://gnoscan.io/transactions/details?txhash=qFpD8aoBEMouvw7zABLoO8yamI2VwwvtsAV6rJqA5kE%3D&chainId=onyx-1) | `dao-momentum-240` registered from another realm |
| `keel.Deposit` (NFT #28) | 1764837 | 310,796,480 | [`bbOFSy4F...`](https://gnoscan.io/transactions/details?txhash=bbOFSy4F7w0gH%2FxxRa7d3Dy24TcPrBEbWjgfzEX2IB0%3D&chainId=onyx-1) | Demo Band deposit, NFT #28 minted, `497,675 KEEL-D` |
| `keel.CreateVault` (`KEEL-DAO`) | 1764946 | 32,966,704 | [`Xmr7B4a3...`](https://gnoscan.io/transactions/details?txhash=Xmr7B4a3EnRLO0B7iXIZ%2BACUmIxffI62nfFGVI%2BuAdM%3D&chainId=onyx-1) | Vault #3 on `dao-momentum-240` |
| `keel.Withdraw` | 1764947 | 150,414,577 | [`07pfR/SU...`](https://gnoscan.io/transactions/details?txhash=07pfR%2FSUmd22CFMAdm3iTj0wW09iSVCv8UZEYp5hxUQ%3D&chainId=onyx-1) | Burned `50,000 KEEL-T` for `23,144 wugnot + 106,973 GNS` |
| Deploy `r/keel/v2` | 1764868 | 40,944,418 | [`R0GIfGe5...`](https://gnoscan.io/transactions/details?txhash=R0GIfGe5FpZ0T1F58jyRuDxd8pj6o2cJJIS0kT3y17M%3D&chainId=onyx-1) | Realm `g1x54jl0...spu9h`, swap direction fix for `router/v2` |
| `keel/v2.Deposit` (NFT #29) | 1765059 | 295,237,850 | [`0qdLoMkl...`](https://gnoscan.io/transactions/details?txhash=0qdLoMklJaQwVNqRXC5vMJS51oDocY%2BhNFCiX5U4OsI%3D&chainId=onyx-1) | 0.1 `wugnot` in, NFT #29, `98,757 KEEL-T` to the depositor and 1,000 locked as dead shares |
| `keel/v2.Compound` | 1765311 | 240,375,418 | [`YKlj/2/A...`](https://gnoscan.io/transactions/details?txhash=YKlj%2F2%2FATKJwErMBQ4LPl1gIMZUna2ed%2FhTCNHfuXAY%3D&chainId=onyx-1) | Swapped `69 GNS` for `17 wugnot`, added to NFT #29 |
| `position.Mint`, `Decrease`, `Reposition` | 1764166 | 117,056,278 | [`aimSZ4xT...`](https://gnoscan.io/transactions/details?txhash=aimSZ4xTLR8bQWU7NJXUL9hWZNp4YKcf3tQP0%2BunnGw%3D&chainId=onyx-1) | GnoSwap keeps the same NFT #26 across a reposition |
| Deploy `p/keel/v2` | 1813239 | 69,786,239 | [`+1u9xSXG...`](https://gnoscan.io/transactions/details?txhash=%2B1u9xSXGNDg8Ara%2BIrkfwfvktIOMVKYEmCtj%2BNb8qR0%3D&chainId=onyx-1) | Deployed, not used by anything live |

The Keel-era deployment notes are in `docs/live-proofs.md` and the first GnoSwap probe is in `docs/probe-results.md`.

## Run it

On the local mainnet fork (needs `gnodev` and `gnokey`; `fork-seed.sh` signs with the gnokey keys `keel-deployer` and `keel-keeper`, whose passwords it reads from `.env.local` as `GIMBAL_DEPLOYER_PASS` and `GIMBAL_KEEPER_PASS`):

```bash
scripts/fork-mainnet.sh
```

```bash
scripts/fork-seed.sh
```

```bash
cd web && npm install && npm run build && GIMBAL_RPC=http://127.0.0.1:26657 GIMBAL_CHAIN_ID=dev GIMBAL_GNOWEB=http://127.0.0.1:8888 PORT=3002 npm start
```

Without those variables the server points at `onyx-1`, where Gimbal is live.

Library tests:

```bash
cd p/gimbal && gno test .
```

Keeper, reading only:

```bash
GIMBAL_RPC=http://127.0.0.1:26657 GIMBAL_CHAIN_ID=dev node scripts/gimbal-keeper.mjs --once --dry-run
```

`--execute --interval 30` sends the allowed `Rebalance` calls every 30 seconds.

## Credits

- [GnoSwap](https://gnoswap.io): the pool, position and router realms Gimbal calls. `scripts/fork-mainnet.sh` downloads their gnoland-1 source to run a local fork; none of it is copied into this repository.
- `p/gimbal/math.gno` uses the Q128 constants of Uniswap v3's `TickMath` (GPL-2.0-or-later).
- The app uses React, Vite, Express, Tailwind CSS, Base UI, Motion, Number Flow, Sonner, Phosphor Icons, [TradingView Lightweight Charts™](https://www.tradingview.com/) (Apache-2.0, also credited in the app's footer), and the Instrument Sans and Geist Mono fonts (SIL Open Font License, through Fontsource).
- The GNOT, GNS and Adena marks in `web/public` belong to Gno.land, GnoSwap and Adena. Gimbal is an independent project, not run or endorsed by any of them.

## Licence

MIT; see [LICENSE](LICENSE). One file differs: `p/gimbal/math.gno` uses the Q128 constants of Uniswap v3's `TickMath` and is under GPL-2.0-or-later; see [LICENSES/GPL-2.0-or-later.txt](LICENSES/GPL-2.0-or-later.txt).

## Limits

- The contracts are unaudited.
- The vaults are not staked, so they earn swap fees but no GNS emissions.
- Anyone can create a vault with `CreateVault` (price guard at most 200 ticks, cooldown at least 60 seconds, swap slippage at most 3%) and any registered strategy. Its manager can switch strategy after a 24-hour notice shown on the vault page, so a created vault is only as safe as its manager and strategy.
- With 16 observation slots, a 17th pool write inside 5 minutes makes deposits revert until the window passes.
- At current vault sizes the 3% caller reward does not cover a keeper's gas: the range move above paid its caller 0.000162 `wugnot`, while the keeper script offers a 0.7 GNOT transaction fee. On mainnet we run the keeper ourselves and pay that fee: since 17 Dec 2026 it checks the three vaults every 30 seconds, signing as `g19g9y3amkltmrcfmd0sgknusuhv2knm4sns5rag`. `Rebalance` is open to any wallet, and `scripts/gimbal-keeper.mjs` (also on the Keeper page) calls it with any funded key.
- The test account works only on testnets. It can deposit up to 0.1 GNOT, rebalance, compound and create a vault; withdrawing needs Adena.
