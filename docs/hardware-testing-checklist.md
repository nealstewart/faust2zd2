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
| 1 | `90ssamp` | Samp 950 | `XX90SSMP` | `070013f5` | `90S SAMP` | `3bdc3e849b1e` | `9de7e712bfc1` | PASS |
| 2 | `amnesiadly` | AmnesiaDly | `XXAMNDLY` | `080013fc` | `AMNESIA DL` | `8f6c12190d79` | `7e179e3ba383` | PASS |
| 3 | `avalonflg` | Avalon Flg | `XXAVLFLG` | `060013fe` | `AVALON FLG` | `c0aa2c09941b` | `0f29541e291f` | PASS |
| 4 | `badbus` | Bad Bus | `XXBADBUS` | `070013f1` | `BAD BUS` | `360ec47095d7` | `b81a0a2c326c` | PASS |
| 5 | `badchip` | Bad Chip | `XXBADCHP` | `070013f7` | `BAD CHIP` | `03edeafddd1f` | `68cbd3df2a1a` | PASS |
| 6 | `badcodec` | Bad Codec | `XXBDCDEC` | `070013f4` | `BAD CDEC` | `180da84983c8` | `057e11686502` | PASS |
| 7 | `baddesk` | Bad Desk | `XXBADDSK` | `07001390` | `BAD DESK` | `4406d9f54ba9` | `adb5404eb82a` | PASS |
| 8 | `badsamp` | Bad Samp | `XXBADSMP` | `070013f6` | `BAD SAMP` | `6756efd66abd` | `d8716ee4d6e8` | PASS |
| 9 | `burrowdly` | BurrowDly | `XXBRWDLY` | `080012f0` | `BURROW DL` | `d345e3382cf8` | `e0dbbd0c7a0b` | PASS |
| 10 | `busglue` | Bus Glue | `XXBUSGLU` | `01001350` | `BUS GLUE` | `51535cd3c9b2` | `dba01bfba7f6` | PASS |
| 11 | `bussat` | Bus Sat | `XXBUSSAT` | `01001360` | `BUS SAT` | `0b60a1b8f339` | `be848fb402b8` | PASS |
| 12 | `cdskip` | CD Skip | `XXCDSKIP` | `070011e0` | `CD SKIP` | `550fe3460df9` | `f3089578c0cf` | PASS |
| 13 | `chimepre` | Chime Pre | `XXCHMPRE` | `070013ff` | `CHIME PR` | `355586f74dcc` | `f9ff03864bab` | PASS |
| 14 | `datdesk` | DAT Desk | `XXDATDSK` | `070012c0` | `DAT DESK` | `9af6f1e4e268` | `de5a5bcc263a` | PASS |
| 15 | `deadram` | Dead RAM | `XXDEDRAM` | `070013f3` | `DEAD RAM` | `5de734de931d` | `2c32bb90b180` | PASS |
| 16 | `deskdrv` | Desk Drive | `XXDESKDR` | `07001130` | `DESK DRV` | `a086dc205afd` | `3f5280447767` | PASS |
| 17 | `disruptor` | Disruptor | `XXDISRPT` | `07001370` | `DISRUPTOR` | `c30611ee4a9b` | `66d02948ec94` | PASS |
| 18 | `dreamvb` | DreamVerb | `XXDRMVRB` | `09001330` | `DREAM VERB` | `3bd870c270d1` | `1b2f62a74f27` | PASS |
| 19 | `etherrvb` | Ether Rvb | `XXETHRVB` | `090013fb` | `ETHER RVB` | `a199e7de6fc4` | `64f96babc92e` | PASS |
| 20 | `firecho` | FIR Echo | `XXFIRECH` | `08001250` | `FIR ECHO` | `8b83153be680` | `e09e18af876c` | PASS |
| 21 | `glidvib` | Glid Vib | `XXGLDVIB` | `060013fa` | `GLID VIB` | `d1732265124c` | `0b2185154cdb` | PASS |
| 22 | `gnaw` | Gnaw | `XXGNAW` | `07001120` | `GNAW` | `a87b505d31be` | `c43cdc1a5793` | PASS |
| 23 | `graindly` | GrainDelay | `XXGRNDLY` | `080012b0` | `GRAINDLY` | `67a690438b6d` | `337811aa37b2` | PASS |
| 24 | `harmtrm` | Harmonic T | `XXHRMTRM` | `060013f2` | `HARM TRM` | `516f50e08186` | `c2d382042248` | PASS |
| 25 | `jnglcmp` | Jangle Com | `XXJNGLCP` | `010013f0` | `JNGL CMP` | `e45825940a8d` | `a226530720a8` | PASS |
| 26 | `lushphs` | Lush Phs | `XXLSHPHS` | `060013fd` | `LUSH PHS` | `408fd7620d9d` | `c2efd21c0924` | PASS |
| 27 | `luxadly` | LUXADLY | `XXLUXADL` | `08001300` | `LUPLAY DEL` | `e939daf3ea17` | `243754e70c31` | PASS |
| 28 | `luxhall` | Lux Hall | `XXLUXRVB` | `090012a0` | `LUX HALL` | `29eaf9695b03` | `83f961f7636d` | PASS |
| 29 | `luxtape` | Lux Tape | `XXLUXTAP` | `070012d0` | `LUX TAPE` | `a8cbdf270947` | `733f500fe63a` | PASS |
| 30 | `luxtdly` | Lux TDly | `XXLUXTDL` | `080013c0` | `LUX TDLY` | `8a669543887d` | `e4028ccd3a61` | PASS |
| 31 | `majormoot` | Major Moot | `XXMJRMOT` | `070013d0` | `MAJOR MOOT` | `e82983a55d7d` | `d9d6e4a07535` | PASS |
| 32 | `megachp` | Mega Chip | `XXMGACHP` | `07001210` | `MEGA CHIP` | `ecdaee67f955` | `a7e0d1add7dd` | PASS |
| 33 | `octring` | Oct Ring | `XXOCTRG` | `07001150` | `OCT RING` | `20a8d985d9ae` | `770b0fedb942` | PASS |
| 34 | `orchchr` | Orch Chr | `XXORCCHR` | `06001320` | `ORCH CHR` | `600648d1ddee` | `417301bc9b75` | PASS |
| 35 | `outoffocus` | OutOfFocus | `XXOTOFCS` | `090013f8` | `OUTOFFOCUS` | `ccf783edda81` | `1fbbe55cfde9` | PASS |
| 36 | `pcm8chp` | PCM8 Chip | `XXP8CHIP` | `07001240` | `PCM8 CHIP` | `ff3d9ee113b6` | `351a72bac79c` | PASS |
| 37 | `pcm8csh` | PCM8 Crush | `XXP8CRSH` | `07001290` | `PCM8 CRUSH` | `1c77aec1dd37` | `cb3711f70865` | PASS |
| 38 | `pcm8dly` | PCM8 Delay | `XXP8DLY` | `08001230` | `PCM8 DELAY` | `93b1058d5637` | `6d59069a8f0d` | PASS |
| 39 | `peaklim` | Peak Lim | `XXPEAKLM` | `01001380` | `PEAK LIM` | `9dc9a2b810e8` | `1116f9e5d7d3` | PASS |
| 40 | `playchp` | Play Chip | `XXPLYCHP` | `070011a0` | `PLAY CHIP` | `b3c5671d3439` | `725b2520a676` | PASS |
| 41 | `playchr` | Play Chr | `XXPLYCHR` | `06001200` | `PLAY CHR` | `c687911bf6a8` | `c383c7f643e0` | PASS |
| 42 | `playdly` | Play Delay | `XXPLYDLY` | `080011f0` | `PLAY DELAY` | `f6bd4f8190e3` | `ab732d3e6900` | PASS |
| 43 | `playvrb` | Play Verb | `XXPLYVRB` | `090011b0` | `PLAY VERB` | `187e52f7faff` | `85368af03f8a` | PASS |
| 44 | `popwg` | Pop WG | `XXPOPWG` | `070011c0` | `POP WG` | `e593ee69330e` | `b0415ad7991d` | PASS |
| 45 | `rackptch` | Rack Pitch | `XXRCKPTC` | `06001110` | `RACK PTC` | `af6be4e092a5` | `3c0c48ac9a15` | PASS |
| 46 | `revgaze` | Rev Gaze | `XXRVGAZE` | `090013f9` | `REV GAZE` | `e9bc5b6850b9` | `85ed4890d4e9` | PASS |
| 47 | `ringvrb` | Ring Verb | `XXRNGVRB` | `09001220` | `RING VERB` | `25fb41e3c109` | `81e2575b4185` | PASS |
| 48 | `rotgnaw` | Rot Gnaw | `XXRTGNAW` | `070013b0` | `ROT GNAW` | `add20a4afaba` | `a34dbbb66647` | PASS |
| 49 | `rotsaw` | Rot Saw | `XXROTSAW` | `070013a0` | `ROT SAW` | `19aa6bb30edf` | `75cab9acd1c7` | PASS |
| 50 | `stutrtch` | Stut Rtch | `XXSTUTRT` | `070011d0` | `STUT RTCH` | `7aa4075308b7` | `2078abb2942e` | PASS (LATCH + UNLATCH) |
| 51 | `sunnyens` | Sunny Ens | `XXSNYENS` | `06001340` | `SUNNY ENS` | `652f19ce9b57` | `dc931a92bdca` | PASS |
| 52 | `superchp` | Super Chip | `XXSPRCHP` | `07001260` | `SUPER CHIP` | `826acb979fd1` | `9fe179018af1` | PASS |
| 53 | `svfflt` | SVF Filter | `XXSVFFLT` | `02001160` | `SVF FLT` | `0563aca4d99f` | `770a15bc7c0f` | PASS |
| 54 | `swedsaw` | Swed Saw | `XXSWDSAW` | `07001140` | `SWED SAW` | `649056057eab` | `b3beed16ae85` | PASS |
| 55 | `taxidrv` | TaxiDriver | `XXTXIDRV` | `070013e0` | `TAXIDRIVER` | `629cfcdfc0b9` | `147641a1af42` | PASS |
| 56 | `tzflng` | TZ Flanger | `XXTZFLNG` | `06001190` | `TZ FLNG` | `451c6855d5ae` | `47b2f4b6321a` | PASS |
| 57 | `uknow` | U Know | `XXUKNCHR` | `06001310` | `U KNOW CHR` | `83a3c6fde818` | `65bd1d766b70` | PASS |
| 58 | `vocalfe` | Vocal FE | `XXVOCLFE` | `01001180` | `VOCAL FE` | `3b8c5373fa3b` | `dfaf8e5b5c0e` | PASS |
| 59 | `wavefold` | Wave Folde | `XXWVFLD` | `070012e0` | `WAVEFLD` | `1fb755409e2d` | `3007c33cf8dc` | PASS |
| 60 | `wtdelay` | WT Delay | `XXWTDLY` | `08001270` | `WT DELAY` | `b447c09e390f` | `d815a4a5f3ab` | PASS |
