# Custom `zoom-faust-fx` Hardware Testing Checklist

Hardware verification log on a Zoom MS-70CDR+ (firmware `1.20`), following the safety rules in [`vendor/stomphacks/SAFETY.md`](../vendor/stomphacks/SAFETY.md) and [`vendor/stomphacks/tools-pedal/README.md`](../vendor/stomphacks/tools-pedal/README.md).

## Session Log (2026-12-10 — Full 52-Effect Refresh + LiveTrak L6 QA)
- [x] **MIDI Port Check:** `ZOOM MS Plus Series` ports free (no WebMIDI or competing app).
- [x] **Session Opener (`safe_connect.py`):** Firmware `1.20`, Autosave **OFF** confirmed by pedal ACK (`64 20 01 64 0F 00`), current patch (`EMPTY`) verified stock-only.
- [x] **Clean Replace of 37 Updated Effects:** All 37 previously installed custom `XX*` effects uninstalled first via `file_session.uninstall_effect()` (`81 -> 44` entries, `0` retries, `~4.52 MB` free) before uploading fresh builds.
- [x] **Batch Install & Byte-Verified Readback (52/52):** All 52 custom effects (37 updated + 15 new) built from fresh `gen/` kernels, offline-verified (`safety.check_zd2`, `pedal_diy.classify`, container envelope, ZIC structure), uploaded in 5 batches with byte-for-byte readback (`0` `replace_flst()` retries across all batches).
- [x] **Ending Flash State:** `FLST_SEQ.ZT2` valid (`flst_check`) with `96` entries (`44` stock + `52` custom) and `~3.28 MB` free flash (`3,280,180 / 6,204,530 B`); current scratch patch verified `EMPTY` with Autosave **OFF**.

## Automated Per-Effect Testing Protocol
1. **Build & Offline Safety Check:** `tools/check_gen_fresh.py` (52/52 fresh), C674x build + `safety.check_zd2` (52/52 PASS), `pedal_diy.classify` + `check_envelope` + `check_zic` (52/52 PASS).
2. **Batch Install & Byte-Verified Readback:** `file_session.install_effect()` uploads each `.ZIC` + `.ZD2`, reads back byte-for-byte, and commits one `flst_check`-validated `replace_flst()` per batch.
3. **Volatile Scratch-Patch SysEx + LiveTrak L6 Audio QA (Never Saved):**
   - Insert slot `0` (`64 20 00 64 07 00`), load effect ID (`64 20 00 00 01 <5×7-bit id>`), confirm present via `64 13`.
   - Sweep every discrete mode selector (`0..N-1`) and every continuous knob (`min`, `max`, `default`) over `64 20 00 00 <02..N>`, verifying pedal responsiveness (`64 13`).
   - Run full-duplex stereo audio loopback through Zoom LiveTrak L6 with both a multi-harmonic chord stimulus and a transient drum burst pattern, plus bypass (`param 00 = 0`) to verify active, finite, non-latched stereo output (zero `NaN`/`Inf` silence latch, low DC offset).
   - Delete slot `0` (`64 20 00 64 08 00`) and verify `64 13` returns to `EMPTY`.

---

## Effects Status (52 Total — 52/52 PASS)

| # | Slug | Name | ZD2 File | ID | Display | Batch | Built? | Checked? | Installed & Readback? | Automated QA (Chord + Drums + Knobs + Bypass)? | On Pedal? |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `badbus` | Bad Bus | `XXBADBUS` | `07001400` | `BAD BUS` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 2 | `badcodec` | Bad Codec | `XXBDCDEC` | `07001420` | `BAD CDEC` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 3 | `baddesk` | Bad Desk | `XXBADDSK` | `07001390` | `BAD DESK` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 4 | `badsamp` | Bad Samp | `XXBADSMP` | `07001440` | `BAD SAMP` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 5 | `badchip` | Bad Chip | `XXBADCHP` | `07001450` | `BAD CHIP` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 6 | `majormoot` | Major Moot | `XXMJRMOT` | `070013d0` | `MAJOR MOOT` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 7 | `taxidrv` | TaxiDriver | `XXTXIDRV` | `070013e0` | `TAXIDRIVER` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 8 | `superchp` | SUPER CHIP | `XXSPRCHP` | `07001260` | `SUPER CHIP` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 9 | `burrowdly` | BurrowDly | `XXBRWDLY` | `080012f0` | `BURROW DL` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 10 | `busglue` | Bus Glue | `XXBUSGLU` | `01001350` | `BUS GLUE` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 11 | `bussat` | Bus Sat | `XXBUSSAT` | `01001360` | `BUS SAT` | Batch 1 | Yes | [x] | [x] | [x] PASS | Kept |
| 12 | `cdskip` | CD Skip | `XXCDSKIP` | `070011e0` | `CD SKIP` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 13 | `datdesk` | DAT Desk | `XXDATDSK` | `070012c0` | `DAT DESK` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 14 | `deadram` | Dead RAM | `XXDEDRAM` | `07001410` | `DEAD RAM` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 15 | `deskdrv` | Desk Drive | `XXDESKDR` | `07001130` | `DESK DRV` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 16 | `disruptor` | Disruptor | `XXDISRPT` | `07001370` | `DISRUPTOR` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 17 | `firecho` | FIR Echo | `XXFIRECH` | `08001250` | `FIR ECHO` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 18 | `gnaw` | Gnaw | `XXGNAW` | `07001120` | `GNAW` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 19 | `graindly` | GrainDelay | `XXGRNDLY` | `080012b0` | `GRAINDLY` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 20 | `harmtrm` | Harmonic T | `XXHRMTRM` | `06001400` | `HARM TRM` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 21 | `jnglcmp` | Jangle Com | `XXJNGLCP` | `010013f0` | `JNGL CMP` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 22 | `uknow` | U Know | `XXUKNCHR` | `06001310` | `U KNOW CHR` | Batch 2 | Yes | [x] | [x] | [x] PASS | Kept |
| 23 | `luxadly` | LUXADLY | `XXLUXADL` | `08001300` | `LUPLAY DELAY` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 24 | `luxhall` | Lux Hall | `XXLUXRVB` | `090012a0` | `LUX HALL` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 25 | `luxtape` | Lux Tape | `XXLUXTAP` | `070012d0` | `LUX TAPE` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 26 | `luxtdly` | Lux TDly | `XXLUXTDL` | `080013c0` | `LUX TDLY` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 27 | `dreamvb` | DreamVerb | `XXDRMVRB` | `09001330` | `DREAM VERB` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 28 | `octring` | Oct Ring | `XXOCTRG` | `07001150` | `OCT RING` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 29 | `peaklim` | Peak Lim | `XXPEAKLM` | `01001380` | `PEAK LIM` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 30 | `rackptch` | Rack Pitch | `XXRCKPTC` | `06001110` | `RACK PTC` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 31 | `pcm8csh` | PCM8 Crush | `XXP8CRSH` | `07001290` | `PCM8 CRUSH` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 32 | `pcm8dly` | PCM8 Delay | `XXP8DLY` | `08001230` | `PCM8 DELAY` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 33 | `pcm8chp` | PCM8 CHIP | `XXP8CHIP` | `07001240` | `PCM8 CHIP` | Batch 3 | Yes | [x] | [x] | [x] PASS | Kept |
| 34 | `rotsaw` | Rot Saw | `XXROTSAW` | `070013a0` | `ROT SAW` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 35 | `90ssamp` | 90s Samp | `XX90SSMP` | `07001430` | `90S SAMP` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 36 | `ringvrb` | Ring Verb | `XXRNGVRB` | `09001220` | `RING VERB` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 37 | `rotgnaw` | Rot Gnaw | `XXRTGNAW` | `070013b0` | `ROT GNAW` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 38 | `sunnyens` | Sunny Ens | `XXSNYENS` | `06001340` | `SOLINA` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 39 | `popwg` | Pop WG | `XXPOPWG` | `070011c0` | `POP WG` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 40 | `stutrtch` | Stut Rtch | `XXSTUTRT` | `070011d0` | `STUT RTCH` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 41 | `svfflt` | SVF Filter | `XXSVFFLT` | `02001160` | `SVF FLT` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 42 | `swedsaw` | Swed Saw | `XXSWDSAW` | `07001140` | `SWED SAW` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 43 | `orchchr` | Orch Chr | `XXORCCHR` | `06001320` | `ORCH CHR` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 44 | `tzflng` | TZ Flanger | `XXTZFLNG` | `06001190` | `TZ FLNG` | Batch 4 | Yes | [x] | [x] | [x] PASS | Kept |
| 45 | `vocalfe` | Vocal FE | `XXVOCLFE` | `01001180` | `VOCAL FE` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 46 | `wavefold` | Wave Folde | `XXWVFLD` | `070012e0` | `WAVEFLD` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 47 | `wtdelay` | WT Delay | `XXWTDLY` | `08001270` | `WT DELAY` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 48 | `playchr` | Play Chr | `XXPLYCHR` | `06001200` | `PLAY CHR` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 49 | `playdly` | Play Delay | `XXPLYDLY` | `080011f0` | `PLAY DELAY` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 50 | `playvrb` | Play Verb | `XXPLYVRB` | `090011b0` | `PLAY VERB` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 51 | `playchp` | PLAY CHIP | `XXPLYCHP` | `070011a0` | `PLAY CHIP` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
| 52 | `megachp` | MEGA CHIP | `XXMGACHP` | `07001210` | `MEGA CHIP` | Batch 5 | Yes | [x] | [x] | [x] PASS | Kept |
