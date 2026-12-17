# Hardware Verification Log (`faust2zd2`)

Hardware test results for all **60** `faust2zd2` effects on a physical **Zoom MS-70CDR+** (firmware `1.20`), following the safety rules in [`vendor/stomphacks/SAFETY.md`](../vendor/stomphacks/SAFETY.md) and [`vendor/stomphacks/tools-pedal/README.md`](../vendor/stomphacks/tools-pedal/README.md).

## Latest Full Verification (`2026-12-16`)
- **Hardware & Firmware:** Zoom MS-70CDR+, firmware `1.20`
- **Repo Commit:** `6b07530`
- **Result:** `60/60 PASS` (offline safety checks, byte-verified `.ZD2` + `.ZIC` upload, full parameter sweeps, and stereo audio loopback QA)
- **Flash Footprint:** All 60 effects (`.ZD2` + `.ZIC`) allocate `~1.42 MB` (`1,451,950 B`) of the MS-70CDR+'s `~6.2 MB` internal storage.
- **Checksum Columns:**
  - **`Source SHA`** — First 12 hex characters of `source_sha256` in `effects/<slug>/gen/manifest.json` (hashes `<slug>.dsp` + `pedal.lib`). Compare this against your local `gen/manifest.json` to confirm an effect's DSP source has not changed since this hardware run.
  - **`ZD2 SHA`** — First 12 hex characters of the SHA-256 of the exact `.ZD2` binary uploaded, read back byte-for-byte, and audio-tested. *(Note: TI C6000 `.ZD2` builds are not byte-reproducible across rebuilds due to a randomized toolchain symbol name, so fresh local builds of the same `Source SHA` will have a different `ZD2 SHA`.)*

## Verification Protocol
Every effect listed below passed all three gates:

1. **Offline Safety & Container Checks:** `tools/check_gen_fresh.py` (fresh `gen/` kernel), C674x build + `safety.check_zd2` (CRC32, round-trip, `REPORT.md`), `pedal_diy.classify` (no stock ID/filename collisions), container envelope invariants, MS-70CDR+ target/group fit, `.ZIC` icon structure, and the per-effect ELF load limit.
2. **Readback-Verified Install:** Uploaded with Autosave **OFF** (confirmed by pedal ACK), read back byte-for-byte for both `.ZIC` and `.ZD2`, and validated with `flst_check` before committing `FLST_SEQ.ZT2`.
3. **Volatile Scratch-Patch SysEx + Stereo Audio Loopback QA (Never Saved):**
   - Loaded into an unsaved scratch slot (`EMPTY` patch) via SysEx (`64 20 00 64 07 00` / `64 20 00 00 01 <id>`) and confirmed present via `64 13`.
   - Swept every discrete mode selector (`0..N-1`) and every continuous knob (`min`, `max`, `default`) while verifying continuous pedal responsiveness (`64 13`).
   - Ran full-duplex stereo audio loopback (Zoom LiveTrak L6) with both a multi-harmonic chord stimulus and a transient drum burst pattern, followed by a bypass check (`param 00 = 0`) to confirm active, finite, low-DC stereo output with zero `NaN`/`Inf` bus latching. (`stutrtch` was additionally verified in both `LATCH` auto-transient and `UNLATCH` retro-grab modes.)
   - Removed from the scratch slot (`64 20 00 64 08 00`) and verified the patch returned to `EMPTY`.

---

## Verified Effects (`60/60 PASS`)

| # | Slug | Name | ZD2 File | ID | Display | Source SHA | ZD2 SHA | Hardware QA |
|---|---|---|---|---|---|---|---|---|
| 1 | `90ssamp` | Samp 950 | `HV90SSMP` | `0700a0c0` | `90S SAMP` | `ddf0cdda5586` | `ea9830f8c444` | PASS |
| 2 | `amnesiadly` | AmnesiaDly | `HVAMNDLY` | `0800a0c0` | `AMNESIA DL` | `c796992d8dcd` | `91f27231bba7` | PASS |
| 3 | `avalonflg` | Avalon Flg | `HVAVLFLG` | `0600a0c0` | `AVALON FLG` | `c059f9d0ba8e` | `749a94df9754` | PASS |
| 4 | `badbus` | Bad Bus | `HVBADBUS` | `0700a0c1` | `BAD BUS` | `e0b29054621a` | `940b9f00fe2d` | PASS |
| 5 | `badchip` | Bad Chip | `HVBADCHP` | `0700a0c2` | `BAD CHIP` | `2df27cca28e5` | `a1336e36e5f8` | PASS |
| 6 | `badcodec` | Bad Codec | `HVBDCDEC` | `0700a0c3` | `BAD CDEC` | `4f86910a655f` | `0083869e0f9d` | PASS |
| 7 | `baddesk` | Bad Desk | `HVBADDSK` | `0700a0c4` | `BAD DESK` | `5b15c94603f8` | `3758ae1cd837` | PASS |
| 8 | `badsamp` | Bad Samp | `HVBADSMP` | `0700a0c5` | `BAD SAMP` | `8fd3e293bd17` | `d0b2a9a91082` | PASS |
| 9 | `burrowdly` | BurrowDly | `HVBRWDLY` | `0800a0c1` | `BURROW DL` | `e0818db4a454` | `d389f95b4b01` | PASS |
| 10 | `busglue` | Bus Glue | `HVBUSGLU` | `0100a0c0` | `BUS GLUE` | `e4e832a20424` | `197579d932c7` | PASS |
| 11 | `bussat` | Bus Sat | `HVBUSSAT` | `0100a0c1` | `BUS SAT` | `3672b8cf99d1` | `0195e9377bf1` | PASS |
| 12 | `cdskip` | CD Skip | `HVCDSKIP` | `0700a0c6` | `CD SKIP` | `fa9fb0f74225` | `0caa198665ef` | PASS |
| 13 | `chimepre` | Chime Pre | `HVCHMPRE` | `0700a0c7` | `CHIME PR` | `b24b44f06023` | `0f08e8b4ac0d` | PASS |
| 14 | `datdesk` | DAT Desk | `HVDATDSK` | `0700a0c8` | `DAT DESK` | `bc9e08efa627` | `42e3809a945f` | PASS |
| 15 | `deadram` | Dead RAM | `HVDEDRAM` | `0700a0c9` | `DEAD RAM` | `99b60a1778ea` | `c29911a4b0a4` | PASS |
| 16 | `deskdrv` | Desk Drive | `HVDESKDR` | `0700a0ca` | `DESK DRV` | `e7042ce9aef5` | `1c3ecc4ad005` | PASS |
| 17 | `disruptor` | Disruptor | `HVDISRPT` | `0700a0cb` | `DISRUPTOR` | `42d0e029430f` | `6028b20c8e1a` | PASS |
| 18 | `dreamvb` | DreamVerb | `HVDRMVRB` | `0900a0c0` | `DREAM VERB` | `102ecc3054c5` | `ff09202a5caf` | PASS |
| 19 | `etherrvb` | Ether Rvb | `HVETHRVB` | `0900a0c1` | `ETHER RVB` | `2bf83cef89c0` | `7d4e76dcee92` | PASS |
| 20 | `firecho` | FIR Echo | `HVFIRECH` | `0800a0c2` | `FIR ECHO` | `40caebd20c73` | `9f8f64f4c019` | PASS |
| 21 | `glidvib` | Glid Vib | `HVGLDVIB` | `0600a0c1` | `GLID VIB` | `e4af9c03d9e4` | `4b74a3e5e5a2` | PASS |
| 22 | `gnaw` | Gnaw | `HVGNAW` | `0700a0cc` | `GNAW` | `bcb4b0a137b6` | `5def2395839e` | PASS |
| 23 | `graindly` | GrainDelay | `HVGRNDLY` | `0800a0c3` | `GRAINDLY` | `670155686f47` | `81930c73be52` | PASS |
| 24 | `harmtrm` | Harmonic T | `HVHRMTRM` | `0600a0c2` | `HARM TRM` | `ef0a7d626312` | `e81539a1a3af` | PASS |
| 25 | `jnglcmp` | Jangle Com | `HVJNGLCP` | `0100a0c2` | `JNGL CMP` | `a2c3eae58627` | `64813aae6d61` | PASS |
| 26 | `lushphs` | Lush Phs | `HVLSHPHS` | `0600a0c3` | `LUSH PHS` | `7df85803e0d8` | `c02109e2d778` | PASS |
| 27 | `playgold` | Play Gold | `HVPLYGLD` | `0800a0c4` | `PLAY GOLD` | `871a503b90da` | `9c2d64e11a87` | PASS |
| 28 | `luxhall` | Lux Hall | `HVLUXRVB` | `0900a0c2` | `LUX HALL` | `940cd201db1f` | `4e78b94b0465` | PASS |
| 29 | `luxtape` | Lux Tape | `HVLUXTAP` | `0700a0cd` | `LUX TAPE` | `490ae534b407` | `09e36e2d359e` | PASS |
| 30 | `luxtdly` | Lux TDly | `HVLUXTDL` | `0800a0c5` | `LUX TDLY` | `3079e83f2e46` | `c0ae94c1fd4c` | PASS |
| 31 | `majormoot` | Major Moot | `HVMJRMOT` | `0700a0ce` | `MAJOR MOOT` | `7046c2add83a` | `db78c50723df` | PASS |
| 32 | `megachp` | Mega Chip | `HVMGACHP` | `0700a0cf` | `MEGA CHIP` | `f3a8c906abbe` | `3d0e4b4cf7c2` | PASS |
| 33 | `octring` | Oct Ring | `HVOCTRG` | `0700a0d0` | `OCT RING` | `d9c7194913c7` | `884a773c389e` | PASS |
| 34 | `orchchr` | Orch Chr | `HVORCCHR` | `0600a0c4` | `ORCH CHR` | `7315f94648b3` | `006dbcb2c642` | PASS |
| 35 | `outoffocus` | OutOfFocus | `HVOTOFCS` | `0900a0c3` | `OUTOFFOCUS` | `142b91939aa8` | `77c0668dcc89` | PASS |
| 36 | `pcm8chp` | PCM8 Chip | `HVP8CHIP` | `0700a0d1` | `PCM8 CHIP` | `1f5646284a29` | `3fffc8c1da93` | PASS |
| 37 | `pcm8csh` | PCM8 Crush | `HVP8CRSH` | `0700a0d2` | `PCM8 CRUSH` | `5d17f2172c3a` | `3c2a7586ccea` | PASS |
| 38 | `pcm8dly` | PCM8 Delay | `HVP8DLY` | `0800a0c6` | `PCM8 DELAY` | `531771ef9c59` | `55cec54bbb89` | PASS |
| 39 | `peaklim` | Peak Lim | `HVPEAKLM` | `0100a0c3` | `PEAK LIM` | `02237b31c6e4` | `c3505c107513` | PASS |
| 40 | `playchp` | Play Chip | `HVPLYCHP` | `0700a0d3` | `PLAY CHIP` | `aecfd4ccf7b0` | `ba19f0182928` | PASS |
| 41 | `playchr` | Play Chr | `HVPLYCHR` | `0600a0c5` | `PLAY CHR` | `7286b96ba655` | `9c3c9e884ae0` | PASS |
| 42 | `playdly` | Play Delay | `HVPLYDLY` | `0800a0c7` | `PLAY DELAY` | `159766e929f9` | `da42dba7a0f0` | PASS |
| 43 | `playvrb` | Play Verb | `HVPLYVRB` | `0900a0c4` | `PLAY VERB` | `a8f1714320e3` | `8434589b8a75` | PASS |
| 44 | `popwg` | Pop WG | `HVPOPWG` | `0700a0d4` | `POP WG` | `ab5b82326e4a` | `c59d9d12b6fb` | PASS |
| 45 | `rackptch` | Rack Pitch | `HVRCKPTC` | `0600a0c6` | `RACK PTC` | `8bf933544140` | `7a5e0370418b` | PASS |
| 46 | `revgaze` | Rev Gaze | `HVRVGAZE` | `0900a0c5` | `REV GAZE` | `8508bffc636f` | `2da084b72b06` | PASS |
| 47 | `ringvrb` | Ring Verb | `HVRNGVRB` | `0900a0c6` | `RING VERB` | `464b614ec11a` | `8fd00ab6272a` | PASS |
| 48 | `rotgnaw` | Rot Gnaw | `HVRTGNAW` | `0700a0d5` | `ROT GNAW` | `041b30eae226` | `46b3a811dc1a` | PASS |
| 49 | `rotsaw` | Rot Saw | `HVROTSAW` | `0700a0d6` | `ROT SAW` | `6f5680c3224c` | `3157e8e9ec60` | PASS |
| 50 | `stutrtch` | Stut Rtch | `HVSTUTRT` | `0700a0d7` | `STUT RTCH` | `41bab23d9f56` | `6db6fe9891e8` | PASS (LATCH + UNLATCH) |
| 51 | `sunnyens` | Sunny Ens | `HVSNYENS` | `0600a0c7` | `SUNNY ENS` | `089d9e0be4ca` | `e4f17b82a981` | PASS |
| 52 | `superchp` | Super Chip | `HVSPRCHP` | `0700a0d8` | `SUPER CHIP` | `b2046e7822f6` | `fab4e09aafa1` | PASS |
| 53 | `svfflt` | SVF Filter | `HVSVFFLT` | `0200a0c0` | `SVF FLT` | `323e8da11c5f` | `e8781add3c8c` | PASS |
| 54 | `swedsaw` | Swed Saw | `HVSWDSAW` | `0700a0d9` | `SWED SAW` | `ef40be155458` | `b651b9f22fa2` | PASS |
| 55 | `taxidrv` | TaxiDriver | `HVTXIDRV` | `0700a0da` | `TAXIDRIVER` | `b3a40a67a66a` | `f5e22bc04f5e` | PASS |
| 56 | `tzflng` | TZ Flanger | `HVTZFLNG` | `0600a0c8` | `TZ FLNG` | `91930eb91e7b` | `36770dbe6f83` | PASS |
| 57 | `uknow` | U Know | `HVUKNCHR` | `0600a0c9` | `U KNOW CHR` | `3f3391287a01` | `3a3c4729004c` | PASS |
| 58 | `vocalfe` | Vocal FE | `HVVOCLFE` | `0100a0c4` | `VOCAL FE` | `f9eca85a5616` | `0260634232c8` | PASS |
| 59 | `wavefold` | Wave Folde | `HVWVFLD` | `0700a0db` | `WAVEFLD` | `3fbf7d3bc9a9` | `005d497a85e2` | PASS |
| 60 | `wtdelay` | WT Delay | `HVWTDLY` | `0800a0c8` | `WT DELAY` | `a9d1ba78c971` | `7ae89236ecc9` | PASS |
