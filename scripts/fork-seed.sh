#!/usr/bin/env bash
# Rebuild mainnet's GNOT/GNS 0.3% GnoSwap pool on the local fork, then deploy Gimbal.
#
# Price: mainnet slot0 sqrtPriceX96. Depth: one position per segment of
# mainnet's tick map (.fork/mainnet-ticks.txt, "tick liquidityNet" per line),
# so active liquidity matches mainnet at every price. Oracle cardinality is
# left at mainnet's value (1). Gimbal is deployed with addpkg, as on mainnet.
#
# usage: scripts/fork-seed.sh            (fork must be running: scripts/fork-mainnet.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
# A fresh fork starts a new chain: drop the price samples and range times the app server kept for the old one.
rm -f web/.data/prices-dev.json web/.data/ranges-dev.json
R=tcp://127.0.0.1:26657
SQRTP=160145697475368323177690070718   # mainnet slot0, block 2,255,667
W=gno.land/r/gnoland/wugnot.wugnot G=gno.land/r/gnoswap/gns.GNS
POOL_ADDR=g1dexaf6aqkkyr9yfy9d5up69lsn7ra80af34g5v   # chain.PackageAddress("gno.land/r/gnoswap/pool")
MAX=9223372036854775807

tx() {  # KEY=... [SEND=..] [GAS=..] tx PKG FUNC ARGS...
  local var pass pkg=$1 fn=$2; shift 2
  var=$([ "$KEY" = keel-deployer ] && echo GIMBAL_DEPLOYER_PASS || echo GIMBAL_KEEPER_PASS)
  pass=$(grep "^$var=" .env.local | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')
  local argv=(maketx call -pkgpath "$pkg" -func "$fn")
  for a in "$@"; do argv+=(-args "$a"); done
  [ -n "${SEND:-}" ] && argv+=(-send "$SEND")
  argv+=(-gas-fee 1000000ugnot -gas-wanted "${GAS:-200000000}" -chainid dev -remote $R -broadcast -insecure-password-stdin "$KEY")
  printf '%s\n' "$pass" | gnokey "${argv[@]}" 2>&1 | grep -E "^OK|GAS USED|ERROR|panic|Error" | head -3 | cut -c1-300
}

# Segments with their token amounts (raw units, +0.001% so GnoSwap's floor lands on the target L).
segments=$(python3 - "$SQRTP" <<'EOF'
import sys; from decimal import Decimal as D, getcontext, ROUND_CEILING; getcontext().prec = 80
sp = D(int(sys.argv[1])) / D(2**96)
rows = sorted(tuple(map(int, l.split())) for l in open('.fork/mainnet-ticks.txt'))
s = lambda t: D('1.0001') ** (D(t) / 2)
L = 0
for (a, n), (b, _) in zip(rows, rows[1:]):
    L += n
    if L <= 0: continue
    sa, sb = s(a), s(b)
    p = min(max(sp, sa), sb)
    a0 = D(L) * (sb - p) / (p * sb); a1 = D(L) * (p - sa)
    f = lambda x: int((x * D('1.00001')).to_integral_value(ROUND_CEILING)) + 2 if x > 0 else 0
    print(a, b, f(a0), f(a1))
EOF
)
need0=$(awk '{s+=$3} END {printf "%d", s}' <<<"$segments")
echo "segments: $(wc -l <<<"$segments"); wugnot needed: $need0"

echo "-- wrap GNOT, approve the pool, create the pool at mainnet's price"
KEY=keel-keeper SEND="$((need0 + 1000000))ugnot" tx gno.land/r/gnoland/wugnot Deposit
KEY=keel-keeper tx gno.land/r/gnoland/wugnot Approve $POOL_ADDR $MAX
KEY=keel-keeper tx gno.land/r/gnoswap/gns Approve $POOL_ADDR $MAX
KEY=keel-keeper tx gno.land/r/gnoswap/pool CreatePool $W $G 3000 $SQRTP

echo "-- mint mainnet's tick map"
while read -r a b x y; do
  printf '%s..%s ' "$a" "$b"; KEY=keel-keeper tx gno.land/r/gnoswap/position Mint $W $G 3000 "$a" "$b" "$x" "$y" 0 0 9999999999 g1zvuy4ncsvt4tvvw3d8z2639mac7l2mt025syqf "" | tr '\n' ' '; echo
done <<<"$segments"

echo "-- staker tier 1, as on mainnet"
# gnodev loads packages in random order; staker/v1 loaded before pool/v1 never initializes, and every fee collection then panics.
gnokey query vm/qeval -data 'gno.land/r/gnoswap/staker.GetImplementationPackagePath()' -remote 127.0.0.1:26657 2>&1 | grep -q 'staker/v1' \
  || { echo "staker did not initialize (gnodev load order): restart scripts/fork-mainnet.sh"; exit 1; }
KEY=keel-deployer tx gno.land/r/gnoswap/staker SetPoolTier "$W:$G:3000" 1 || true

echo "-- deploy Gimbal with addpkg, as on mainnet"
D=g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct
pass=$(grep "^GIMBAL_DEPLOYER_PASS=" .env.local | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')
for pk in "p/gimbal gno.land/p/$D/gimbal" "r/gimbal gno.land/r/$D/gimbal" "r/gimbal_momentum gno.land/r/$D/gimbal_momentum"; do
  set -- $pk; echo "$2"
  printf '%s\n' "$pass" | gnokey maketx addpkg -pkgdir "$1" -pkgpath "$2" -gas-fee 1000000ugnot -gas-wanted 400000000 \
    -max-deposit 100000000000ugnot -chainid dev -remote $R -broadcast -insecure-password-stdin keel-deployer 2>&1 |
    grep -E "^OK|GAS USED|STORAGE|ERROR|Data:" | head -4 | cut -c1-300
done
