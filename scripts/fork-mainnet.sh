#!/usr/bin/env bash
# Local fork of GnoSwap's gnoland-1 code, for testing Gimbal against mainnet.
#
# Code: every gno.land/{r,p}/gnoswap package and everything it imports is
# copied byte for byte from mainnet, except four hardcoded addresses (rbac
# ADMIN/DEV_OPS, GNS pre-mint) that point at the local Gimbal keys so the fork
# can be administered.
# State: mainnet state is not copied. scripts/fork-seed.sh rebuilds the
# GNOT/GNS 0.3% pool from mainnet's price and tick map, then deploys Gimbal
# with addpkg, the same way it goes to mainnet.
#
# usage: scripts/fork-mainnet.sh [--refetch]
set -euo pipefail
cd "$(dirname "$0")/.."
M=https://rpc.gno.land:443
DEPLOYER=g10u9tx2dlqmyct604nej6t36z6ncuwhp4hhe3ct
KEEPER=g1zvuy4ncsvt4tvvw3d8z2639mac7l2mt025syqf

fetch() {
  local d=.fork/src/${1#gno.land/}; mkdir -p "$d"
  for f in $(gnokey query vm/qfile -data "$1" -remote $M 2>&1 | sed '1d;2s/^data: //'); do
    case $f in */) continue ;; esac
    gnokey query vm/qfile -data "$1/$f" -remote $M 2>&1 | sed '1d;2s/^data: //' > "$d/$f"
  done
}
missing() {  # gno.land imports of the fork, GnoSwap and Gimbal that are not copied yet
  find .fork/src p/gimbal r/gimbal -name '*.gno' ! -name '*_test.gno' ! -name '*_filetest.gno' -print0 |
    xargs -0 grep -hoE '^\s*(import\s+)?("|[a-z_]+ ")gno\.land/[^"]+"' | grep -oE 'gno\.land/[^"]+' | sort -u |
    grep -v $DEPLOYER | while read -r p; do ls .fork/src/${p#gno.land/}/*.gno >/dev/null 2>&1 || echo "$p"; done
}
if [ "${1:-}" = --refetch ] || [ ! -d .fork/src/r/gnoswap ]; then
  rm -rf .fork/src && mkdir -p .fork/src
  for p in $( (gnokey query vm/qpaths -data gno.land/r/gnoswap -remote $M; gnokey query vm/qpaths -data gno.land/p/gnoswap -remote $M) 2>&1 | sed 's/^data: //' | grep '^gno.land/'); do fetch "$p"; done
  for _ in 1 2 3 4 5 6; do need=$(missing); [ -z "$need" ] && break; for p in $need; do fetch "$p"; done; done
fi

rm -rf .fork/patched && cp -r .fork/src .fork/patched
sed -i -e "s/g1qvtuwyxcwezfqu3fp56pr5krgfjjyumeeecmzg/$DEPLOYER/" -e "s/g1kg87wr06tmw7uvlyk4yrj3r2pzmt2j83d47nu7/$DEPLOYER/" .fork/patched/r/gnoswap/rbac/v1/consts.gno
sed -i -e "s/g1y7h659patawdy99mlufj9lp3t9cwpt8fq852zq/$KEEPER/" -e "s/g1plxd74hnxyjvh309nfcndp53ypvv93yp5rd7dk/$KEEPER/" .fork/patched/r/gnoswap/gns/setup.gno
# Remaining differences from mainnet must be exactly these four lines.
test "$(diff -r .fork/src .fork/patched | grep -c '^>')" = 4

printf '%s=100000000000000ugnot\n' $DEPLOYER $KEEPER g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 > .fork/balances.txt

exec gnodev local -v \
  -remote gno.land=$M \
  -deploy-key $DEPLOYER \
  -balance-file .fork/balances.txt \
  -empty-blocks \
  -node-rpc-listener 127.0.0.1:26657 -web-listener 127.0.0.1:8888 \
  -extra-root .fork/patched
