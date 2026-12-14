# GnoSwap probe on `onyx-1`: wrap, swap, mint and reposition

Run on 10 Dec 2026 under Gimbal's earlier name, Keel (`probe/keelprobe`). It checked what the GnoSwap calls accept before the vault was written.

**Date:** 2026-12-10
**Chain:** `onyx-1`
**RPC:** `https://gno.rpc.testnet.cumulo.me:443`
**Deployer:** `g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct`
**Keeper:** `g1zvuy4ncsvt4tvvw3d8z2639mac7l2mt025syqf`

## Verified Live Transactions (`onyx-1`)

| Step | Action | Height | Gas Used | Storage Delta | Tx Hash | Notes |
|---|---|---|---|---|---|---|
| 0 | `keelprobe` `addpkg` | 1763989 | 7,273,964 | — | `FREJtft6ETTaeH4EVK9K5fBtJXovFp9oIDvUfybBq1M=` | Parked in `vm/qinertpaths` while Onyx auto-approver `g1yaee4f2...` is paused since block 1763406 |
| 1 | `wugnot.Deposit` (2 GNOT) | 1764116 | 10,056,533 | +2,079 B (207,900 ugnot) | `bz+uqIeHs3Pm/DdAWAQ62Q8ePubzWAG426tMDQEz7aM=` | Minted 2,000,000 wugnot |
| 2a | `wugnot.Approve(router)` | 1764148 | 8,671,703 | +2,157 B (215,700 ugnot) | `hrIe1eHluRyiUjXBUBw6SRibcpQpvCirfA44Sqe1yeE=` | Spender `g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp` |
| 2b | `wugnot.Approve(pool)` | 1764149 | 8,666,775 | +2,163 B (216,300 ugnot) | `QCQ7/7YnebzyOfbssiCJ4mYQkPpt/LGw5PIuePVy2fU=` | Spender `g1dexaf6aqkkyr9yfy9d5up69lsn7ra80af34g5v` |
| 3 | `router.ExactInSingleSwapRoute` | 1764158 | 137,688,869 | +2,493 B (249,300 ugnot) | `d1lHu0EJ18ayJWnlhzFTXjvtDjjRKmUBl/BtRPrJXUM=` | Swapped `1,000,000 wugnot` -> `3,966,269 GNS` (after `5,958 GNS` 15 bps router fee); tick moved `13825 -> 13823`, `sqrtPriceX96 = 158134806568264225473093173789` |
| 4 | `gns.Approve(pool)` | 1764159 | 8,596,849 | +2,151 B (215,100 ugnot) | `4iX33dQckD6Z5vJ0/xDIxHoTFW+GNWlJn6lat9lDORM=` | Approved `g1dexaf6aqkkyr9yfy9d5up69lsn7ra80af34g5v` |
| 5 | `position.Mint` `[13560, 14100]` | 1764161 | 140,001,074 | +8,780 B (878,000 ugnot) | `/XHnK3m/VW3QnETcju3Jc8iwx4TwvERdjOyPHGpImD0=` | Minted **LP NFT #26** (`liquidity = 145125129`, `amount0 = 1000000`, `amount1 = 3784098`) |
| 6 | `position.DecreaseLiquidity` | 1764165 | 122,807,245 | -255 B (-25,500 ugnot) | `EOHgHGQUgXlqEBNxPeqG8NWSxX1foFmUdaCh7HJPjEU=` | Returned `999,999 wugnot` + `3,784,097 GNS` and cleared position for `Reposition` without needing a separate `CollectFee` |
| 7 | `position.Reposition` `[13620, 14160]` | 1764166 | 117,056,278 | +1,311 B (131,100 ugnot) | `aimSZ4xTLR8bQWU7NJXUL9hWZNp4YKcf3tQP0+unnGw=` | Reused **same NFT #26** in-place (`liquidity = 119464372`, `amount0 = 999999`, `amount1 = 2407989`, leaving ~1.376M GNS idle because no swap occurred) |

## Key Engineering Takeaways
1. `router` and `position` both reject native `ugnot` via `ValidateNotHandleNativeCoin()` — `r/keel` must use GRC20 (`wugnot` + `GNS`) with multi-message `wugnot.Deposit` -> `Approve` -> `Deposit` in UX.
2. `router` takes a `15 bps` (`0.15%`) output fee (`5958` on `3972227`) on top of the pool's `30 bps` (`0.30%`) LP fee. `p/keel`'s `OptimalRebalanceSwap` and `MinSwapOutFromTwap` must account for both.
3. `DecreaseLiquidity` for full liquidity automatically collects fees and clears `tokensOwed` so `Reposition` succeeds immediately in-place on the same NFT ID (`#26`).
4. Without an optimal swap when shifting range `[13560,14100] -> [13620,14160]`, `1,376,108` GNS (36% of GNS!) sat idle — validating `OptimalRebalanceSwap` empirically.
5. `position.Mint` / `DecreaseLiquidity` / `Reposition` / `ExactInSingleSwapRoute` consume ~117M–140M gas each, so multi-step realm calls must budget ~300M–400M gas-wanted.
