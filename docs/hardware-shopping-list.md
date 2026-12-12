# Hardware shopping list — Isomac Brio retrofit

A buyable bill of materials for turning an **Isomac Brio** into a Raspberry Pi controlled
espresso machine that runs this repository (`espresso_mod`), with a touchscreen mounted on
the machine.

- **Currency / tax:** SEK, including 25 % Swedish VAT.
- **Prices:** **indicative, checked 2026-12-12** at Electrokit (Sweden). Shipping excluded.
  Stock changes daily — re-check before ordering.
- **Scope:** one hardware list, two buy tiers. The software, wiring *conventions* and pin
  defaults come from this repo; nothing here changes the code.
- **Not verified** means exactly that: a part exists, but no Swedish/EU price was found.
  Those lines are marked `price not verified` and are budgeted with a range instead.

---

## 1. Machine baseline (what is actually documented)

| Property | Value | Source |
| --- | --- | --- |
| Mains | 230 V, 50 Hz, Schuko | Bella Italia distributor spec sheet |
| Element | 1000 W → **≈ 4.35 A** at 230 V (≈ 53 Ω) | same |
| Boiler | 0.2 L | same |
| Water tank | 3.5 L | same |
| Pump | 12–14 bar vibration pump | same |
| Size / mass | 360 × 300 × 270 mm, 11 kg | same |
| Grinder | built in (Brio is the Giada platform with a grinder) | spec sheet + model family |

Everything below is **not** in the spec sheet and must be measured on *your* machine before
you buy fittings: manometer port thread and depth, whether a 3-way solenoid is fitted, pump
and valve coil voltage, brew-lever switching, grinder motor switching, tank geometry,
internal free volume, existing fuse rating. See §10.

---

## 2. Signal map (repo defaults → hardware)

Defaults from `.env.example`; GPIO numbers are BCM.

| Function | GPIO | Default | Hardware in this list |
| --- | --- | --- | --- |
| Heater | 17 | active high, 1.0 s window | zero-cross SSR + heatsink |
| Brew valve | 27 | active high | 5 V relay module |
| Pump | 22 | active high | 5 V relay module |
| Grinder | 23 | active high | 5 V relay module (Tier 2) |
| Hopper sensor | 24 | pull-up, inactive | optional switch |
| Tank sensor | 25 | pull-up, `has_water` high | float switch to GND |
| Boiler RTD | SPI0 CE0 (GPIO 8) | PT100, RREF 430 Ω | MAX31865 + PT100 |
| Brew pressure | I²C 0x48 | 0.5–4.5 V, ÷2, 16 bar | ADS1115 + sender (Tier 2) |
| Display | DSI + 5 V/GND pins | — | Touch Display 2 |

Two `.env` values to change on a European machine: `RTD_FILTER_HZ=50` (the example ships
with `60`) and `RTD_WIRES=3` once the 3-wire probe is fitted.

---

## 3. Tier 1 — Minimum viable (BOM)

Runs the app fully: PID heat control, brew valve, pump, tank cut-off, touch UI, kiosk.
No pressure feedback, no grinder control.

| Item | Exact spec / model | Qty | Example product + link | ≈ SEK | Why needed |
| --- | --- | --- | --- | ---: | --- |
| SBC | Raspberry Pi 4 Model B **4 GB** (SC0194) | 1 | [Electrokit 4101 7110](https://www.electrokit.com/raspberry-pi-4-model-b/4gb) | 1 249 | Runs the FastAPI backend + kiosk Chromium; 4 GB is ample |
| PSU (Pi) | Official 15 W USB-C 5 V/3 A, SC1412 | 1 | [Electrokit 4101 7115](https://www.electrokit.com/raspberry-pi-4-stromforsorjning-5v-3a-usb-c-svart) | 129 | Correct USB-C PD-less 5 V supply; avoids undervoltage |
| Storage | microSD 32 GB, A2/U3 class (Verbatim 44083, or Pi SC1628) | 1 | [Electrokit 4103 8500](https://www.electrokit.com/minneskort-microsdhc-32gb-verbatim) | 129 | OS + SQLite history; A2 strongly preferred |
| Display | **Raspberry Pi Touch Display 2, 7″**, 720×1280, DSI, capacitive, SC1635 | 1 | [Electrokit 4102 2957](https://www.electrokit.com/raspberry-pi-touch-display-2) | 929 | The kiosk UI; single DSI cable, no HDMI/USB pair |
| RTD front-end | Adafruit MAX31865 RTD amplifier, **430 Ω** RREF (3328) | 1 | [Electrokit 4101 5597](https://www.electrokit.com/pt100-rtd-temperature-sensor-amplifier-max31865) | 229 | Matches `RTD_R0_OHMS=100`, `RTD_RREF_OHMS=430` |
| RTD probe | Option A: PT100 **3-wire**, 1 m, 4 × 30 mm capsule, −200…+550 °C. Option B: threaded PT100 **G1/4, 4-wire**, 50 mm, −50…180 °C | 1 | A: [Electrokit 4101 5598](https://www.electrokit.com/platinum-rtd-sensor-pt100-3-wire-1m) · B: [autosen AT114, €24.31](https://autosen.com/sv/Processgivare/Temperaturgivare/Temperaturgivare/Gaengade-temperaturgivare/Gaengad-temperaturgivare-PT100-G1-4A-50-180-degC-AT114) + [M12 4-pin cable AA066, €4.98](https://autosen.com/en/Sensor-cable-M12-4P-PVC-2m-IP67-AA066) | A: 185; B: ≈330 | Boiler temperature. A needs a thermowell; B removes that fit risk — set `RTD_WIRES=4` |
| Heater switch | QLT **SSR-2548ZD3**, zero-cross, 25 A, 44–440 VAC, 3–32 VDC control | 1 | [Electrokit 4103 5414](https://www.electrokit.com/halvledarrela-ssr-3-32vdc-/-44-440vac-25a) | 149 | 1 Hz time-proportioning; zero-cross = low EMI |
| SSR heatsink | Aluminium, 46 mm hole spacing, fits 10–80 A SSR | 1 | [Electrokit 4103 2091](https://www.electrokit.com/kylflans-for-halvledarrela-ssr-40-qlt-mfl) | 54 | ≈6 W dissipation → ~13 K rise; mandatory |
| Relay module | 5 V, SPDT 250 VAC/10 A, transistor-driven, **3.3 V logic OK** | 2 | [Electrokit 4101 5704](https://www.electrokit.com/relamodul-5v) | 84 | Pump + brew valve; flyback diode included |
| 5 V rail | Mean Well **HDR-15-5**, 5 V 2.4 A, DIN, Class II | 1 | [Electrokit 4102 1466](https://www.electrokit.com/switchat-nataggregat-5v-2.4a-din-skena-hdr-15-5) | 165 | Powers relays + sensors from mains, isolated |
| DIN rail | TS35/7.5, 150 mm | 1 | [Electrokit 4103 8332](https://www.electrokit.com/din-skena-150x35x7.5mm) | 29 | Mounts the PSU and fuse terminals |
| Enclosure | ABS IP65, 200 × 150 × 75 mm (Gainta G3127) | 1 | [Electrokit 4102 1753](https://www.electrokit.com/apparatlada-morkgra-abs-ip65-200x150x75mm) | 169 | Holds 230 V + 5 V; room for SSR + heatsink |
| Thermal fuse | **144 °C**, 250 VAC, 10 A, non-resettable | 2 | [Electrokit 4101 7606](https://www.electrokit.com/temperatursakring-144c-250vac-10a) | 38 | Last-resort cut-out if the SSR fails short |
| Fuse terminals | 2.5 mm² 1-way terminal with 5×20 mm fuse holder | 3 | [Electrokit 4103 2282](https://www.electrokit.com/kopplingsplint-2.5mm1-vags-med-5x20mm-sakring) | 21 | Mains fuse + 5 V branch fusing, DIN-mountable |
| Cable glands | M16 × 1.5, ø6 mm, IP68 | 5 | [Electrokit 4101 0952](https://www.electrokit.com/kabelforskruvning-m16-x-1.5-6mm) | 28 | Strain relief for mains in and load out |
| Ferrules | 0.75 mm² insulated, white (100-pack) | 1 | [Electrokit 4101 1402](https://www.electrokit.com/andhylsa-0.75mmvit) | 40 | Proper stranded-wire terminations; no tinning |
| Flat pins | 6.3 × 0.8 mm insulated receptacle, blue (25-pack) | 1 | [Electrokit 4101 4935](https://www.electrokit.com/flatstifthylsa-6.3x0.8mm-bla-isolerad) | 28 | Mate with the machine's original 6.3 mm tabs |
| Wire / sleeving | 1.5 mm² H07V-K/H05V-K for panel wiring (70 °C) **plus** silicone SIHF 180 °C for any run near the boiler; heat-shrink; ring terminals | 1 set | [Electrokit H07V-K 1.5 mm², 7.90 SEK/m](https://www.electrokit.com/kopplingskabel-rk1.5-h07v-k-vit-450/750v) · [el-materiel.se SIHF silicone 180 °C per metre](https://el-materiel.se/products/kablar/installationskabel/sihf-varmetalig-silikonkabel-pa-lopmeter) | ≈120 | Mains runs inside a hot machine |
| Pi cooling | Raspberry Pi heatsink set | 1 | [Electrokit 4103 2761](https://www.electrokit.com/kylflansset-for-raspberry-pi) | 25 | Passive is enough at this load |
| **Tier 1 total** | | | | **≈ 3 800** | ≈ €335 |

**Stock at time of check:** Pi 4 4 GB 186 pcs, display 92 pcs, MAX31865 15 pcs, PT100 39 pcs,
SSR 12 pcs, heatsink 24 pcs, relay modules 167 pcs, HDR-15-5 14 pcs.

---

## 4. Tier 2 — Balanced / recommended (add-ons)

Adds brew-pressure feedback, grinder control and inductive-load snubbing.

| Item | Exact spec / model | Qty | Example product + link | ≈ SEK | Why needed |
| --- | --- | --- | --- | ---: | --- |
| ADC | ADS1115, 16-bit, I²C, 0x48, bare module | 1 | [Electrokit 4101 7430](https://www.electrokit.com/ads1115-16-bit-adc-4ch-med-16x-pga) | 149 | Reads the ratiometric sender; power at **3.3 V** |
| Pressure sender | Sensata **PTE7100-12AC-1B016BN**: 0–16 bar, 0.5–4.5 V ratiometric, G1/4 DIN 3852-E, media −40…+125 °C | 1 | [Mouser EU — buy](https://eu.mouser.com/en/ProductDetail/Sensata-Technologies/PTE7100-12AC-1B016BN?qs=HFfMDpzxxd3WW7WQQBMZ9A%3D%3D) · [Sensata product page](https://www.sensata.com/products/pressure-sensors/pte7100-series-hermetic-analog-pressure-sensor-pte7100-12ac-1b016bn) · [datasheet](https://www.sensata.com/sites/default/files/a/sensata-pte7100-series-hermetic-analog-pressure-sensor-datasheet.pdf) | **≈€45–60 each** (budget 900) | Shot pressure + `PREINFUSION_TARGET_BAR` |
| Relay module | Same 5 V module as Tier 1 | 1 | [Electrokit 4101 5704](https://www.electrokit.com/relamodul-5v) | 42 | Grinder motor (GPIO 23) |
| RC snubber | 100 nF X2 275 VAC + 100 Ω 1 W, across relay contacts | 2 | [Electrokit 4101 0742](https://www.electrokit.com/x2-kondensator-100nf-275vac) | 48 | Stops contact arcing on pump/grinder motors |
| Heat-sink paste | Silicone thermal compound, 7 g tube, 2.8 W/mK | 1 | [Electrokit 41024118](https://www.electrokit.com/varmeledande-pasta-hpx-7g-2.8w/mk) | 72 | SSR-to-heatsink interface |
| **Tier 2 total** | Tier 1 + above | | | **≈ 4 990** | ≈ €440 |

**Budget reality check.** The brief's €250–400 (≈ 2 800–4 500 SEK) band is met by Tier 1
(≈ 3 800) and by *Tier 2 without the pressure chain* (≈ 3 940). The ~€40 overshoot comes
almost entirely from the sender, and it is deliberate: a 0–16 bar, 0.5–4.5 V, ≥120 °C sender
is a niche industrial part. Two ways to stay inside €400:

1. Defer pressure. Set `PRESSURE_ENABLED=false`; the UI shows a dash and preinfusion stays
   time-based. Buy the ADC later — it is the only other part you need.
2. Buy the cheap sender and accept the risk. DFRobot Gravity SEN0257 (0–16 bar, G1/4,
   0.5–4.5 V, IP68) is ~€25–35 but rated **−20…+85 °C media** — below brew temperature at
   the group. Not recommended on the brew path; findable via [DFRobot](https://www.dfrobot.com/product-2029.html) or Botland EU, Swedish listing not found, price not verified.

---

## 5. Raspberry Pi 4 4 GB vs Pi 5 4 GB

| | Pi 4 4 GB | Pi 5 4 GB |
| --- | --- | --- |
| Electrokit price | 1 249 SEK | 1 409 SEK |
| Stock (2026-12-12) | 186 pcs | out of stock |
| PSU | 15 W USB-C (129) | 27 W USB-C (179) |
| Cooling | passive heatsink fine at ~4 W | needs active cooling under load |
| GPIO backend | `lgpio`/`RPi.GPIO`, mature | `lgpio` only, via RP1 |
| DSI panel | Touch Display 2, 15-pin cable included | same, 22→15-pin cable also included |
| Analog in | none — needs ADS1115 | none — needs ADS1115 |

**Decision: Pi 4 4 GB.** Reasons, in order:

1. **gpiozero on Pi 5 has a packaging trap.** The repo declares `gpiozero>=2.0` and installs
   into a venv (`deploy/README.md`). A venv install of gpiozero on Pi 5 builds `lgpio` from
   source (needs `swig` and `liblgpio-dev`) and, before gpiozero **2.0.1.post1** (July 2026),
   mis-detected the RP1 GPIO chip and failed at import. Pi 4 avoids that class of bug
   entirely. If you do choose Pi 5, pin `gpiozero>=2.0.1.post1` and set
   `GPIOZERO_PIN_FACTORY=lgpio`.
2. **No performance benefit here.** Workload is a 10 Hz control loop, an SQLite write per
   shot, and a 720×1280 browser. Pi 4 is idle most of the time.
3. **Cheaper and in stock**, with a 15 W PSU instead of 27 W — a 50 SEK saving that pays for
   a relay module.
4. **Thermals.** The enclosure is small and next to a boiler. Pi 5 throttles without a fan.

Pi 5 is a clean later upgrade: same DSI panel, same HATs, same pin numbers. Move when
gpiozero-in-venv is boring and you want the fan.

### Pin conflicts to respect

| Pins | Owner | Note |
| --- | --- | --- |
| GPIO 2, 3 | I²C1 (ADS1115) | Do not reuse for switches |
| GPIO 7–11 | SPI0 (MAX31865 on CE0 = GPIO 8) | CE1 = GPIO 7 free |
| GPIO 17, 22, 23, 27 | heater, pump, grinder, valve | Repo defaults |
| GPIO 24, 25 | hopper, tank | Pull-ups enabled in code |
| GPIO 4, 14, 15 | UART / 1-Wire | Leave free |
| GPIO 18, 12, 13 | PWM / audio | Unused by this app |
| Header 5 V + GND | Touch Display 2 power tap | No signal pins used by the display |

The display's power lead lands on the 40-pin header, so **do not stack a HAT** under it.
Use the bare ADS1115 board on Dupont leads, not the Joy-It ADC HAT (199 SEK) — mechanically
tidier, and 50 SEK cheaper.

---

## 6. Interface & wiring compatibility notes

**Display.** Touch Display 2 needs exactly two connections: DSI ribbon and 5 V/GND from the
GPIO header. The 7″ box ships **both** a 15→15 FFC and a 22-way→15-way "Standard–Mini
Display" FFC for Pi 5, plus the GPIO power cable and 8 × M2.5 screws — no extra cable to buy.
Native orientation is portrait 720×1280; rotate to 1280×720 in the kiosk if you mount it
landscape. 189 × 120 mm footprint, no VESA holes.

**Current budget.** The display draws from the Pi's 5 V rail, so the Pi PSU feeds both.

| Load | Typical | Notes |
| --- | --- | --- |
| Pi 4 4 GB | 3–6.5 W | idle → CPU burst |
| Touch Display 2 | ≈2.5–4 W | *estimate*, not published by Raspberry Pi |
| **Total on 15 W PSU** | **≈6–11 W** | ≈1.2–2.2 A at 5 V, OK with 3 A |
| 2–3 relay coils @ 71 mA | 0.36 W each | on the HDR-15-5, not the Pi |
| MAX31865 + ADS1115 + divider | <0.1 W | negligible |

Keep the two supplies separate: Pi on its USB-C brick, relays/sensors on the DIN 5 V rail.
Do not back-feed the Pi through the GPIO 5 V pins.

**SSR control.** The QLT input is 3–32 VDC with "must turn on" at 3 V, so 3.3 V works but has
only 0.3 V margin and low LED current. If the SSR does not latch reliably with a long control
lead, buffer GPIO 17 with a small NPN/MOSFET or drive it from the 5 V rail through a
transistor — then set `HEATER_ACTIVE_HIGH` accordingly. Measure the control current during
commissioning.

**Relay modules.** The verified module is transistor-driven with a flyback diode and is
specified for 3.3 V *and* 5 V control, active high (High = ON) — matching
`PUMP_ACTIVE_HIGH=true`. Generic 5 V opto boards without a driver stage are *not* a safe
substitute (see §8). Alternative: Soldered 2-channel opto-isolated board, 250 VAC/10 A,
3.3–5 V logic, 129 SEK ([4103 7042](https://www.electrokit.com/relakort-x2-5v-opto-isolerat-250vac/10a)) —
one board covers pump + grinder; add one single module for the valve and the total is
about the same (129 + 42 vs 3 × 42 SEK), but opto-isolated.

**ADS1115 must be powered from 3.3 V.** Its I²C lines are not level-shifted; 5 V power puts
5 V on SDA/SCL into the Pi. With PGA 4.096 V and a 10 k/10 k divider, the sender's
0.5–4.5 V becomes 0.25–2.25 V — comfortably inside range.

**RTD.** 430 Ω board + PT100 only. Three-wire mode is enabled by `RTD_WIRES=3` and cancels
lead resistance. Keep the probe leads away from the SSR and mains runs; the MAX31865's
50 Hz filter (`RTD_FILTER_HZ=50`) rejects mains hum.

**Tank sensor.** Float switch between GPIO 25 and GND, internal pull-up on: closed = water
present = `has_water` high. A failed/open sensor reads "dry" and cuts the heater — fail-safe,
which is what you want.

---

## 7. Enclosure and layout

```
 230 V in ── gland ── fuse ──┬── SSR ──┬── element (via thermal fuse + safety stat)
                             │         └── heatsink
                             ├── relay 1 ── pump
                             ├── relay 2 ── brew valve
                             └── relay 3 ── grinder (+ RC snubber)
                             └── HDR-15-5 ── 5 V bus ── sensors

 low-voltage compartment: Pi 4 + display ribbon + MAX31865 + ADS1115 + dividers
```

- Two physical zones inside the box: **230 V on the left, 5 V/3.3 V on the right**, with a
  ≥6 mm air gap or a slot in the lid. Never route logic wires through the mains zone.
- Heatsink screws pass through the SSR; torque evenly, paste thin. 25 A SSR at 4.35 A
  dissipates roughly 5–7 W → ~13 K rise on the 2.1 K/W sink.
- The display ribbon and the GPIO power lead leave through a separate gland from mains.
- Keep the Pi away from the boiler; ambient inside a Brio's case rises noticeably.

---

## 8. Do not buy

| Tempting item | Why not |
| --- | --- |
| "5 V 4-channel relay board, Arduino compatible" with no transistor stage | 3.3 V cannot reliably drive the opto LED; contacts chatter. The verified 42 SEK module is specified for 3.3 V. |
| Random-fire (`R`) SSR, e.g. `SSR-2528RD3` | Wrong for 1 Hz time-proportioning; generates mains hash. You need **zero-cross (`Z`)**. |
| 4–20 mA or 0–10 V sender (ifm PT5314/PT5414, Tameson 0–16 bar) | Repo expects 0.5–4.5 V ratiometric through a ÷2 divider. These need a shunt/op-amp and a different calibration. |
| PT1000 probe with the 430 Ω board (or PT100 with 4300 Ω) | Wrong RREF → readings off by ~10×. Match probe to board. |
| Unbranded 0.5–4.5 V "oil pressure sensor" from Amazon/eBay | No datasheet, unknown wetted materials, often 85 °C media limit, unknown thread. |
| Any SSR used **without** a heatsink | 5–7 W in a 100 g block; it will fail short. |
| HDMI 1024×600 panel + USB touch | Two cables, more depth, more money than the DSI panel. |
| Phone charger / 5 V 2 A wall wart for the Pi | Undervoltage with the display attached; corrupts the SD card. |
| USB-A→USB-C cable from a random supply | Pi 4 needs a real 5 V/3 A USB-C supply. |
| Solder-tinned stranded wire in screw terminals | Cold flow → loose connection → heat. Use ferrules. |
| ADS1115 powered at 5 V "because the sender is 5 V" | Pulls SDA/SCL to 5 V into 3.3 V GPIO. Power it at 3.3 V. |
| A second 5 V supply back-feeding the Pi's GPIO header | Two sources fighting; bypasses the Pi's input protection. |
| 8 GB Pi 5 / NVMe | No benefit; the app is I/O-bound, not memory- or disk-bound. |

---

## 9. Budget summary

| Line | Tier 1 | Tier 2 |
| --- | ---: | ---: |
| Compute + display + storage (Pi, PSU, card, 7″ panel) | 2 436 | 2 436 |
| Sensing (RTD, ADC, sender) | 414 | 1 463 |
| Switching (SSR, heatsink, relays, snubbers) | 287 | 377 |
| Power + enclosure + DIN + glands | 391 | 391 |
| Safety (thermal fuse, fuse terminals) | 59 | 59 |
| Consumables (wire, ferrules, pins, paste) | 213 | 263 |
| **Subtotal** | **≈ 3 800** | **≈ 4 990** |
| Contingency 10 % | 380 | 499 |
| **With contingency** | **≈ 4 180** | **≈ 5 490** |
| In euro (≈11.3 SEK/EUR, indicative) | ≈ €370 | ≈ €485 |

*Subtotals are rounded; the per-line prices above are the authoritative numbers.*

---

## 10. Measure before you order

Do these on the machine, de-energised and unplugged, before buying fittings. Anything you
skip becomes a return shipment.

| # | Measurement | How | Expect / why |
| --- | --- | --- | --- |
| 1 | Element resistance | Multimeter across element tabs | ≈53 Ω (230²/1000). Confirms 1000 W and that the element is healthy |
| 2 | Element current | Clamp meter, full heat | ≈4.3 A. Sizes fuse and SSR margin |
| 3 | Safety thermostat type and setpoint | Read the marking on the existing stat | Keep it in series; note its trip point |
| 4 | **Manometer port thread** | Thread gauge + caliper, or try a known fitting | Likely 1/8″ BSP or G1/4. Decides the sender adapter — the single biggest fit risk |
| 5 | Port depth and clearance behind the tray | Caliper | Sender + adapter must not foul the case or drip tray |
| 6 | 3-way solenoid present? | Count solenoids, trace hoses | Changes valve wiring and whether GPIO 27 is used at all |
| 7 | Solenoid coil voltage / current | Measure coil terminals while powered | 230 V AC typical; confirms relay rating |
| 8 | Pump type and supply | Trace from pump to mains/transformer | Vibration pumps are usually 230 V AC |
| 9 | Grinder motor and run capacitor | Visual + continuity | Confirms it is a mains motor behind a relay |
| 10 | Brew lever: microswitch or relay? | Continuity while moving lever | Decides whether the lever still commands the pump in parallel |
| 11 | Tank dimensions and sensor space | Ruler | Float must not hit the tank wall or the intake |
| 12 | Free volume for the box | L × W × H inside the case | 200 × 150 × 75 mm box + heatsink is not small |
| 13 | Earth continuity | 4-wire or low-range ohm from plug PE to boiler | <0.1 Ω. Must be re-verified after reassembly |
| 14 | Existing fuse rating and location | Read the label / open the fuse holder | Match; do not upsize |
| 15 | Cable route box → element/valve/pump | Dry-fit with a string | Gland positions and cable length |
| 16 | Display mounting area | Cardboard template 190 × 121 mm | Flat, rigid, in view, away from steam |
| 17 | Ambient at the planned box location | Thermometer after 30 min brewing | Electronics dislike >50 °C |

---

## 11. Safety and compliance (Sweden / EU)

This is a **modified domestic appliance**, not a fixed installation — but it is still
230 V work.

- **RCD:** plug into a socket protected by a 30 mA jordfelsbrytare. Test it before first
  power-up.
- **Competence:** in Sweden, fixed-installation work requires an authorised electrician
  (ELSÄK-FS 2017:3). Appliance modification is not "fixed installation", but if you are not
  confident with mains wiring, have an electrician do the 230 V side and do only the
  low-voltage side yourself. Your home insurance may ask who did the work.
- **Never bypass the mechanical safety thermostat.** It is the only protection against a
  shorted SSR. The SSR fails *closed*; the 144 °C thermal fuse is the second line of defence
  and must be in intimate contact with the boiler shell, in series with the element.
- **Earth bonding:** boiler, element flange, SSR heatsink and any metal part to PE. Verify
  <0.1 Ω before and after closing the box.
- **Separation:** 230 V and SELV in separate compartments, ≥6 mm clearance, slotted barrier.
  Ferrules on every stranded conductor; no exposed strands.
- **Strain relief:** every cable through a gland, tied inside so a pull cannot reach a
  terminal.
- **Fusing:** keep the machine's original mains fuse; add the 5 V branch fuse on the DIN rail.
- **Labelling:** mark the machine "modified — 230 V + 5 V control, Raspberry Pi inside" and
  keep the original rating plate legible.
- **Ingress:** the enclosure is IP65, the display is not. Do not put the display where steam
  or splash lands; a small hood or a gasket behind the bezel is cheap insurance.
- **Compliance of parts:** the HDR-15-5 is Class II and carries UL/EN 62368-1; the SSR is an
  industrial component, not a household-rated switch — that is acceptable inside an
  enclosure with a thermal fuse, but it means *you* own the safety case.
- **Grinder:** treat it as a mains motor — relay rated for inductive load plus RC snubber,
  and never the heater SSR.

---

## 12. What you do **not** need

- HDMI cable, USB hub, USB touch controller — the DSI panel replaces all three.
- WiFi dongle — Pi 4 has WiFi and Ethernet.
- RTC module — the Pi has NTP, and the app tolerates being offline.
- Separate 3.3 V regulator — the Pi's rail is enough for MAX31865 and ADS1115.
- A fan on the Pi — passive heatsink is sufficient at this load.
- A second display or physical buttons — the kiosk UI is the interface.

---

## 13. Sources

All accessed 2026-12-12. Prices inclusive of 25 % VAT, Electrokit Sweden.

| Topic | URL |
| --- | --- |
| Isomac Brio distributor spec sheet (230 V, 1000 W, 0.2 L, 3.5 L, 12–14 bar) | http://www.bella-italia.com/gondola/coffee/specbrio.htm |
| Touch Display 2 — connections, included cables, 720×1280, M2.5 screws | https://www.raspberrypi.com/documentation/accessories/touch-display-2.html |
| Touch Display 2 product brief (dimensions, 500 cd/m², −20…+70 °C) | https://www.electrokit.com/upload/touch-display-2-product-brief.pdf |
| Pi 4 4 GB, 1 249 SEK | https://www.electrokit.com/raspberry-pi-4-model-b/4gb |
| Pi 4 15 W USB-C PSU, 129 SEK | https://www.electrokit.com/raspberry-pi-4-stromforsorjning-5v-3a-usb-c-svart |
| Touch Display 2, 929 SEK | https://www.electrokit.com/raspberry-pi-touch-display-2 |
| Touch Display 2, 5″ variant, 579 SEK (space-constrained option) | https://www.electrokit.com/raspberry-pi-touch-display-2-5portrait |
| MAX31865 430 Ω board, 229 SEK | https://www.electrokit.com/pt100-rtd-temperature-sensor-amplifier-max31865 |
| PT100 3-wire 1 m, 185 SEK | https://www.electrokit.com/platinum-rtd-sensor-pt100-3-wire-1m |
| SSR-2548ZD3 zero-cross, 25 A, 149 SEK + datasheet | https://www.electrokit.com/halvledarrela-ssr-3-32vdc-/-44-440vac-25a |
| 40 A alternative, 179 SEK | https://www.electrokit.com/halvledarrela-ac-3-32v-/-24-280vac-40a |
| SSR heatsink, 54 SEK | https://www.electrokit.com/kylflans-for-halvledarrela-ssr-40-qlt-mfl |
| 5 V relay module, 3.3 V logic, 42 SEK | https://www.electrokit.com/relamodul-5v |
| 2-channel opto relay board, 129 SEK | https://www.electrokit.com/relakort-x2-5v-opto-isolerat-250vac/10a |
| ADS1115 module, 149 SEK | https://www.electrokit.com/ads1115-16-bit-adc-4ch-med-16x-pga |
| Joy-It ADS1115 HAT, 199 SEK (not recommended — blocks the header) | https://www.electrokit.com/16-bit-4x-adc-hat-for-raspberry-pi |
| Mean Well HDR-15-5, 165 SEK | https://www.electrokit.com/switchat-nataggregat-5v-2.4a-din-skena-hdr-15-5 |
| Mean Well HDR-30-5, 199 SEK (if you add more relays) | https://www.electrokit.com/switchat-nataggregat-5v-3a-din-skena-hdr-30-5 |
| DIN rail TS35/7.5, 150 mm, 29 SEK | https://www.electrokit.com/din-skena-150x35x7.5mm |
| IP65 enclosure 200 × 150 × 75 mm, 169 SEK | https://www.electrokit.com/apparatlada-morkgra-abs-ip65-200x150x75mm |
| DIN enclosure 4-module (alternative), 62.10 SEK | https://www.electrokit.com/kapsling-for-din-skena-4-modul-med-transparent-fonster-1 |
| Thermal cut-off 144 °C 10 A, 19 SEK | https://www.electrokit.com/temperatursakring-144c-250vac-10a |
| Fused terminal block 5×20 mm, 7.10 SEK | https://www.electrokit.com/kopplingsplint-2.5mm1-vags-med-5x20mm-sakring |
| M16 cable gland, 5.60 SEK | https://www.electrokit.com/kabelforskruvning-m16-x-1.5-6mm |
| Ferrules 0.75 mm², 0.70 SEK | https://www.electrokit.com/andhylsa-0.75mmvit |
| 6.3 mm flat-pin receptacles, 1.60 SEK | https://www.electrokit.com/flatstifthylsa-6.3x0.8mm-bla-isolerad |
| 32 GB microSD (Verbatim), 129 SEK | https://www.electrokit.com/minneskort-microsdhc-32gb-verbatim |
| Pi A2 32 GB listing (109 SEK; page says discontinued — verify) | https://www.electrokit.com/minneskort-microsd-a2-class-32gb-raspberry-pi |
| X2 100 nF 275 VAC for snubbers, 19 SEK | https://www.electrokit.com/x2-kondensator-100nf-275vac |
| Pi heatsink set, 25 SEK | https://www.electrokit.com/kylflansset-for-raspberry-pi |
| Sensata PTE7100 0–16 bar 0.5–4.5 V, G1/4, −40…+125 °C | https://www.sensata.com/products/pressure-sensors/pte7100-series-hermetic-analog-pressure-sensor-pte7100-12ac-1b016bn |
| Sensata PTE7100 datasheet (ratiometric output, thread, media range) | https://www.sensata.com/sites/default/files/a/sensata-pte7100-series-hermetic-analog-pressure-sensor-datasheet.pdf |
| DFRobot SEN0257 (0–16 bar, 0.5–4.5 V, media only to 85 °C) | https://www.dfrobot.com/product-2029.html |
| gpiozero changelog (Pi 5 chip detection fixed in 2.0.1.post1, 2026-07) | https://gpiozero.readthedocs.io/en/stable/changelog.html |
| gpiozero Pi 5 / lgpio pin-factory notes | https://gpiozero.readthedocs.io/en/stable/api_pins.html |
| Pi 4 power requirements (5 V/3 A USB-C) | https://www.raspberrypi.com/documentation/computers/raspberry-pi.html#power-supply |

*Electrokit article numbers are the stable identifier — paste them into the site search if a
slug changes.*

---

## 14. Direct buy links (every line item)

All Electrokit links were checked and returned HTTP 200 on **2026-12-12**. Prices are per
unit unless a unit is given. Where two options exist, both are listed.

### Tier 1 — minimum viable

| Item | Qty | Buy link |
| --- | ---: | --- |
| Raspberry Pi 4 Model B 4 GB | 1 | [Electrokit 4101 7110](https://www.electrokit.com/raspberry-pi-4-model-b/4gb) |
| Official 15 W USB-C PSU 5 V/3 A | 1 | [Electrokit 4101 7115](https://www.electrokit.com/raspberry-pi-4-stromforsorjning-5v-3a-usb-c-svart) |
| microSD 32 GB A2/U3 | 1 | [Electrokit 4103 8500](https://www.electrokit.com/minneskort-microsdhc-32gb-verbatim) |
| Touch Display 2, 7″ DSI | 1 | [Electrokit 4102 2957](https://www.electrokit.com/raspberry-pi-touch-display-2) |
| MAX31865 RTD board, 430 Ω | 1 | [Electrokit 4101 5597](https://www.electrokit.com/pt100-rtd-temperature-sensor-amplifier-max31865) |
| PT100 probe — capsule (needs thermowell) | 1 | [Electrokit 4101 5598](https://www.electrokit.com/platinum-rtd-sensor-pt100-3-wire-1m) |
| PT100 probe — threaded G1/4 alternative | 1 | [autosen AT114](https://autosen.com/sv/Processgivare/Temperaturgivare/Temperaturgivare/Gaengade-temperaturgivare/Gaengad-temperaturgivare-PT100-G1-4A-50-180-degC-AT114) + [M12 cable AA066](https://autosen.com/en/Sensor-cable-M12-4P-PVC-2m-IP67-AA066) |
| SSR 25 A zero-cross, 3–32 VDC control | 1 | [Electrokit 4103 5414](https://www.electrokit.com/halvledarrela-ssr-3-32vdc-/-44-440vac-25a) |
| SSR heatsink | 1 | [Electrokit 4103 2091](https://www.electrokit.com/kylflans-for-halvledarrela-ssr-40-qlt-mfl) |
| 5 V relay module, 3.3 V logic | 2 | [Electrokit 4101 5704](https://www.electrokit.com/relamodul-5v) |
| Mean Well HDR-15-5 DIN PSU | 1 | [Electrokit 4102 1466](https://www.electrokit.com/switchat-nataggregat-5v-2.4a-din-skena-hdr-15-5) |
| DIN rail TS35/7.5, 150 mm | 1 | [Electrokit 4103 8332](https://www.electrokit.com/din-skena-150x35x7.5mm) |
| IP65 enclosure 200×150×75 mm | 1 | [Electrokit 4102 1753](https://www.electrokit.com/apparatlada-morkgra-abs-ip65-200x150x75mm) |
| Thermal fuse 144 °C 10 A | 2 | [Electrokit 4101 7606](https://www.electrokit.com/temperatursakring-144c-250vac-10a) |
| Fused terminal 2.5 mm², 5×20 mm | 3 | [Electrokit 4103 2282](https://www.electrokit.com/kopplingsplint-2.5mm1-vags-med-5x20mm-sakring) |
| M16 cable gland, IP68 | 5 | [Electrokit 4101 0952](https://www.electrokit.com/kabelforskruvning-m16-x-1.5-6mm) |
| Ferrules 0.75 mm² (100-pack) | 1 | [Electrokit 4101 1402](https://www.electrokit.com/andhylsa-0.75mmvit) |
| 6.3 mm flat-pin receptacles | 1 | [Electrokit 4101 4935](https://www.electrokit.com/flatstifthylsa-6.3x0.8mm-bla-isolerad) |
| Wire 1.5 mm² H07V-K (panel, 70 °C) | m | [Electrokit 41032199](https://www.electrokit.com/kopplingskabel-rk1.5-h07v-k-vit-450/750v) |
| Silicone SIHF cable (hot runs, 180 °C) | m | [el-materiel.se](https://el-materiel.se/products/kablar/installationskabel/sihf-varmetalig-silikonkabel-pa-lopmeter) |
| Pi heatsink set | 1 | [Electrokit 4103 2761](https://www.electrokit.com/kylflansset-for-raspberry-pi) |

### Tier 2 — add-ons

| Item | Qty | Buy link |
| --- | ---: | --- |
| ADS1115 16-bit ADC module | 1 | [Electrokit 4101 7430](https://www.electrokit.com/ads1115-16-bit-adc-4ch-med-16x-pga) |
| Pressure sender PTE7100-12AC-1B016BN | 1 | [Mouser EU](https://eu.mouser.com/en/ProductDetail/Sensata-Technologies/PTE7100-12AC-1B016BN?qs=HFfMDpzxxd3WW7WQQBMZ9A%3D%3D) |
| Sensata datasheet | — | [PDF](https://www.sensata.com/sites/default/files/a/sensata-pte7100-series-hermetic-analog-pressure-sensor-datasheet.pdf) |
| 5 V relay module (grinder) | 1 | [Electrokit 4101 5704](https://www.electrokit.com/relamodul-5v) |
| X2 100 nF 275 VAC (snubber) | 2 | [Electrokit 4101 0742](https://www.electrokit.com/x2-kondensator-100nf-275vac) |
| Thermal paste 7 g, 2.8 W/mK | 1 | [Electrokit 4102 4118](https://www.electrokit.com/varmeledande-pasta-hpx-7g-2.8w/mk) |

### Optional / alternatives

| Item | Why | Buy link |
| --- | --- | --- |
| 2-channel opto-isolated relay board 250 VAC/10 A | Replaces two relay modules; opto-isolated | [Electrokit 4103 7042](https://www.electrokit.com/relakort-x2-5v-opto-isolerat-250vac/10a) |
| 40 A SSR alternative | More margin, larger heatsink footprint | [Electrokit 4103 5415](https://www.electrokit.com/halvledarrela-ac-3-32v-/-24-280vac-40a) |
| 5″ Touch Display 2 | If 189×120 mm will not fit | [Electrokit 4102 2958](https://www.electrokit.com/raspberry-pi-touch-display-2-5portrait) |
| HDR-30-5 5 V/3 A PSU | If you add more relays | [Electrokit 4102 1467](https://www.electrokit.com/switchat-nataggregat-5v-3a-din-skena-hdr-30-5) |

> All 29 links in this section were checked on 2026-12-12: Electrokit, Mouser EU and
> el-materiel.se returned HTTP 200. The autosen page blocks HEAD requests but loads normally
> in a browser; its prices are shown in EUR incl. Swedish VAT at checkout.
