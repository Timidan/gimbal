package main

import (
	"chain"
	"strconv"
	"time"

	"gno.land/r/gnoland/wugnot"
	"gno.land/r/gnoswap/gns"
	pl "gno.land/r/gnoswap/pool"
	pos "gno.land/r/gnoswap/position"
	rt "gno.land/r/gnoswap/router"
)

const (
	wugnotKey = "gno.land/r/gnoland/wugnot.wugnot"
	gnsKey    = "gno.land/r/gnoswap/gns.GNS"
	poolKey   = "gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS:3000"
)

func main(cur realm) {
	me := cur.Address()
	poolAddr := chain.PackageAddress("gno.land/r/gnoswap/pool")
	routerAddr := chain.PackageAddress("gno.land/r/gnoswap/router")
	deadline := time.Now().Unix() + 600

	spotTick, err := pl.GetSlot0Tick(poolKey)
	if err != nil {
		panic(err)
	}
	cums, _, err := pl.Observe(poolKey, []uint32{300, 0})
	if err != nil {
		panic(err)
	}
	delta := cums[1] - cums[0]
	twap := delta / 300
	if delta < 0 && (delta%300) != 0 {
		twap--
	}

	// Align to tickSpacing 60 around spotTick
	baseTick := (spotTick / 60) * 60
	tickLower := baseTick - 300
	tickUpper := baseTick + 300

	// 1. Approve router & pool for wugnot and GNS
	wugnot.Approve(cross, routerAddr, 100000000)
	wugnot.Approve(cross, poolAddr, 100000000)
	gns.Approve(cross, routerAddr, 100000000)
	gns.Approve(cross, poolAddr, 100000000)

	// 2. Swap half of 2,000,000 wugnot -> GNS via router
	_, swapOut := rt.ExactInSingleSwapRoute(
		cross,
		wugnotKey,
		gnsKey,
		"1000000",
		poolKey,
		"1",
		"0",
		deadline,
		"",
	)

	bal0 := wugnot.BalanceOf(me)
	bal1 := gns.BalanceOf(me)

	// 3. Mint concentrated LP NFT owned by `me`
	posID, liq, used0, used1 := pos.Mint(
		cross,
		wugnotKey,
		gnsKey,
		3000,
		tickLower,
		tickUpper,
		strconv.FormatInt(bal0, 10),
		strconv.FormatInt(bal1, 10),
		"0",
		"0",
		deadline,
		me,
		"",
	)

	// 4. Decrease 100% liquidity (collects fees + clears position)
	_, _, fee0, fee1, dec0, dec1, _ := pos.DecreaseLiquidity(
		cross,
		posID,
		liq,
		"0",
		"0",
		deadline,
	)

	bal0After := wugnot.BalanceOf(me)
	bal1After := gns.BalanceOf(me)

	// 5. Reposition SAME NFT in-place to shifted range [+60, +60]
	_, newLiq, repLower, repUpper, repUsed0, repUsed1 := pos.Reposition(
		cross,
		posID,
		tickLower+60,
		tickUpper+60,
		strconv.FormatInt(bal0After, 10),
		strconv.FormatInt(bal1After, 10),
		"0",
		"0",
		deadline,
	)

	println("PROBE_OK posID=" + strconv.FormatUint(posID, 10) +
		" spotTick=" + strconv.Itoa(int(spotTick)) +
		" twapTick=" + strconv.FormatInt(twap, 10) +
		" swapOut=" + swapOut +
		" mintLiq=" + liq + " mintUsed0=" + used0 + " mintUsed1=" + used1 +
		" dec0=" + dec0 + " dec1=" + dec1 + " fee0=" + fee0 + " fee1=" + fee1 +
		" newLiq=" + newLiq + " repRange=[" + strconv.Itoa(int(repLower)) + "," + strconv.Itoa(int(repUpper)) + "]" +
		" repUsed0=" + repUsed0 + " repUsed1=" + repUsed1)
}
