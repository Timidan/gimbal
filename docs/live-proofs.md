# Keel on `onyx-1`: deployments and receipts

Keel was Gimbal's name until 13 Dec 2026. These packages and realms are the earlier build and are not used by the app. Gimbal's own receipts are in the README.

**Chain:** `onyx-1`  
**RPC (Primary / Failover):** `https://gno.rpc.testnet.cumulo.me:443` / `https://rpc.onyx.testnets.gno.land`  
**Indexer:** `https://indexer.onyx.testnets.gno.land/graphql/query`

## Live Deployed Packages & Realms
- **Library (`p/keel`):** `gno.land/p/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel` (Enabled at height `1764759`)
- **Primary Vault Realm (`r/keel/v2`, Active in UI):** `gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel/v2` (Enabled live)  
  - **Realm Address:** `g1x54jl0vzwe6xq4w3gext4dt0z6y4sz6efspu9h`  
  - **GnoWeb URL:** https://onyx.testnets.gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel/v2
- **Initial Vault Realm (`r/keel` v1):** `gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel` (Enabled at height `1764795`)  
  - **Realm Address:** `g1tkdauvm4pwaez6tzht57l9m5s0zzr5vt0yxx4s`  
  - **GnoWeb URL:** https://onyx.testnets.gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel
- **Third-Party Policy Importer Realm (`r/keel_demo` & `r/keel_demo/v2`):**  
  - `gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel_demo` (Enabled at height `1764821`)  
  - `gno.land/r/g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct/keel_demo/v2` (`addpkg` at height `1765313`)
- **Accounts:**
  - Deployer & Protocol Treasury: `g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct`
  - Permissionless Keeper / Demo Signer: `g1zvuy4ncsvt4tvvw3d8z2639mac7l2mt025syqf`

## Verified `onyx-1` Transactions (`gnoscan.io`)

### A. Active `r/keel/v2` & `p/keel` Deployments and Execution
| Action | Block | Gas Used | Tx Hash (`chainId=onyx-1`) | Result |
|---|---:|---:|---|---|
| Deploy `p/keel` (`addpkg`) | 1764748 | 61,835,856 | `j+h2N0jZ33y0cppb+EQyRCQg+/BaeRIXaXcxdjrIVI0=` | Enabled on `onyx-1` at block 1764759 |
| Deploy `r/keel/v2` (`addpkg`) | 1764868 | 40,944,418 | `R0GIfGe5FpZ0T1F58jyRuDxd8pj6o2cJJIS0kT3y17M=` | Enabled live; adds directional `tokenIn:tokenOut:fee` `router/v2` routing |
| `wugnot.Approve(keel/v2)` | 1765058 | 8,664,020 | `OtTJEAv77lmmwpyXi4vi0z3MkjBg/td6nMQLp/lFyC8=` | Approved `g1x54jl0vzwe6xq4w3gext4dt0z6y4sz6efspu9h` |
| `keel/v2.Deposit(0, 100000, ...)` | 1765059 | 295,237,850 | `0qdLoMklJaQwVNqRXC5vMJS51oDocY+hNFCiX5U4OsI=` | Single-sided 0.1 `wugnot` zap, minted **LP NFT #29** (`liq=6,684,510`), minted `99,757 KEEL-T` |
| `keel/v2.Compound(0, 0)` | 1765311 | 240,375,418 | `YKlj/2/ATKJwErMBQ4LPl1gIMZUna2ed/hTCNHfuXAY=` | Verified `!zeroForOne` (`GNS -> wugnot`) directional swap + `IncreaseLiquidity` (`+2,451`, **NFT #29** `liq=6,686,961`) |
| Deploy `r/keel_demo/v2` (`addpkg`) | 1765313 | 4,708,275 | `dr5Zp3HIwx7FIAMTifcZsUWVRGAKhVi8fZ1NGt/GdlU=` | `keel_demo` bound to `keel/v2` |

### B. `r/keel` (v1) & `r/keel_demo` Receipts
| Action | Block | Gas Used | Tx Hash (`chainId=onyx-1`) | Result |
|---|---:|---:|---|---|
| Deploy `r/keel` (`addpkg`) | 1764787 | 40,828,161 | `vLdZxBbfwlSvU/e0UXI2heJu+H513HT0rf7AhgO95pk=` | Enabled at block 1764795 (`g1tkdauvm4pwaez6tzht57l9m5s0zzr5vt0yxx4s`) |
| Deploy `r/keel_demo` (`addpkg`) | 1764812 | 4,700,559 | `UvxGewdenoSmP4Ct815XQ3rmxoR00nlp1a6S58LyPo4=` | Enabled at block 1764821 |
| `keel.Deposit(0, 1000000, ...)` | 1764827 | 312,716,564 | `0ugSyDYTzCetIrPuf2LFYLrIEuBYmybFqsy99c4IIxI=` | Single-sided 1 `wugnot` zap, minted **LP NFT #27** (`liq=66,617,384`, 99.3% efficiency), minted `996,602 KEEL-T` |
| `keel_demo.RegisterDaoPolicy()` | 1764831 | 9,468,956 | `qFpD8aoBEMouvw7zABLoO8yamI2VwwvtsAV6rJqA5kE=` | Cross-realm registration of custom `dao-momentum-240` Go `RangePolicy` |
| `keel.Deposit(2, 500000, ...)` | 1764837 | 310,796,480 | `bbOFSy4F7w0gH/xxRa7d3Dy24TcPrBEbWjgfzEX2IB0=` | Keeper deposit into Vault 2 (`Demo Band`), minted **LP NFT #28** (`liq=82,706,908`), `497,675 KEEL-D` |
| `keel.CreateVault("DAO Momentum", ...)` | 1764946 | 32,966,704 | `Xmr7B4a3EnRLO0B7iXIZ+ACUmIxffI62nfFGVI+uAdM=` | Created **Vault #3 (`KEEL-DAO`)** using `dao-momentum-240` |
| `keel.Withdraw(0, 50000, ...)` | 1764947 | 150,414,577 | `07pfR/SUmd22CFMAdm3iTj0wW09iSVCv8UZEYp5hxUQ=` | Burned `50,000 KEEL-T`, collected fees, returned `23,144 wugnot` + `106,973 GNS` |

### C. Direct GnoSwap In-Place `Reposition` Verification (`NFT #26`)
| Step | Block | Gas Used | Tx Hash (`chainId=onyx-1`) | Result |
|---|---:|---:|---|---|
| `position.Mint` `[13560, 14100]` | 1764161 | 140,001,074 | `/XHnK3m/VW3QnETcju3Jc8iwx4TwvERdjOyPHGpImD0=` | Minted **LP NFT #26** (`liq=145,125,129`) |
| `position.DecreaseLiquidity` | 1764165 | 122,807,245 | `EOHgHGQUgXlqEBNxPeqG8NWSxX1foFmUdaCh7HJPjEU=` | Auto-collected fees & cleared `tokensOwed` (`-255 B` storage refund) |
| `position.Reposition` `[13620, 14160]` | 1764166 | 117,056,278 | `aimSZ4xTLR8bQWU7NJXUL9hWZNp4YKcf3tQP0+unnGw=` | Reused **same NFT #26** in-place (`liq=119,464,372`) without burning/reminting |

### D. `p/keel/v2` Upgrade
| Action | Block | Gas Used | Tx Hash (`chainId=onyx-1`) | Result |
|---|---:|---:|---|---|
| Deploy `p/keel/v2` (`addpkg`) | 1813239 | 69,786,239 | `+1u9xSXGNDg8Ara+IrkfwfvktIOMVKYEmCtj+Nb8qR0=` | Landed on-chain with `VolatilityAdaptivePolicy` + `RangeOrder` (`11` passing test suites); enabled by the `onyx-1` approver at block 1840064. Not used by anything live: the build was renamed Gimbal and redeployed as `p/gimbal` |
