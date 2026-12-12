# Wiring Guide — Isomac Brio + Raspberry Pi

Companion to [`wiring-schematic.svg`](wiring-schematic.svg) (the drawing) and
[`hardware-shopping-list.md`](hardware-shopping-list.md) (what to buy).
The renovation plan and the safety rationale are in [`renovation.md`](renovation.md).

This guide covers **your** configuration: a Brio with the **external grinder**, so the
grinder relay in the drawing is optional and only needed if you want the app to run the
grinder for you.

> **This document does not make the work safe.** It describes low-voltage and 230 V
> connections to a machine that stores boiling water under pressure. Read
> §2 of `renovation.md` first, work unplugged, prove dead, and have the mains side
> inspected before first power-up.

---

## 1. What connects to what

Five groups, deliberately separated:

| Group | Powered by | Touches mains? |
| --- | --- | --- |
| Pi 4 + touch display | Official 15 W USB-C PSU | No |
| Sensors: MAX31865, ADS1115, switches | Pi 3.3 V | No |
| Relay coils | HDR-15-5 DIN supply (5 V) | No |
| SSR control input | Pi GPIO 3.3 V | No (opto-isolated) |
| SSR output, relays' contacts, pump, valve, heater | 230 V mains | **Yes** |

The only intentional bridge between the two worlds is inside the SSR and the relay
modules. Nothing on the 3.3 V side may touch a mains conductor, and the two harnesses
must not share a conduit.

---

## 2. 230 V side

Work with the machine unplugged and the element proved dead at its terminals.

### 2.1 Element circuit

Keep the machine's own safety thermostat in series. Add the 144 °C thermal fuse
**bonded to the boiler shell**, not to the element flange, so it sees boiler
temperature rather than element temperature.

| From | To | Conductor |
| --- | --- | --- |
| Mains L (brown) | F1 10 A fuse holder | 1.5 mm² |
| F1 | Thermal fuse 144 °C | 1.5 mm², 200 °C rated near the boiler |
| Thermal fuse | Existing safety thermostat | 1.5 mm² |
| Safety thermostat | SSR terminal **1** | 1.5 mm² |
| SSR terminal **2** | Heater element | 1.5 mm², silicone/SIHF if it runs near the boiler |
| Heater element (other side) | N bus | 1.5 mm² |

Why 10 A: a 1000 W element at 230 V draws ~4.35 A. A 10 A fuse protects the 1.5 mm²
conductor and the SSR without nuisance trips. Do **not** upsize to "be safe" — the fuse
protects the wire, not the element.

**SSR terminals.** On the common Fotek-style SSR-25DA: terminals 1 and 2 are the AC
switch, terminal 3 is control **+**, terminal 4 is control **−/GND**. The control side is
opto-isolated, so the Pi's 0 V does not connect to neutral.

> ⚠️ Check the SSR's own label before wiring. Some clones swap 3 and 4, and a few are
> AC-control. A miswired control input destroys the Pi's GPIO.

### 2.2 Loads

| Load | Switching | Notes |
| --- | --- | --- |
| Vibration pump | Relay 1 (NO contact) | Keep the machine's brew lever / microswitch working in parallel if practical |
| 3-way solenoid valve | Relay 2 (NO contact) | Solenoid is inductive: fit the RC snubber |
| Grinder (optional) | Relay 3 (NO contact) | Your grinder is external; only if you want app-controlled dosing |

Contact rating: the pump and valve are small (a few watts), but an inductive 230 V load
produces a kick when it opens. Use a relay rated ≥ 10 A / 250 VAC and fit
**100 nF X2 + 100 Ω** across the load terminals (or across the contacts) — the X2
capacitor is in the Tier 2 BOM.

### 2.3 Neutral and protective earth

- **N bus:** one terminal block fed from the mains N. Heater, pump, valve, grinder and
  the HDR-15-5 all return here. Do not daisy-chain N through device terminals.
- **PE:** bond the chassis, boiler, element flange, SSR heatsink, DIN rail and the
  enclosure to the mains earth. Measure **< 0.1 Ω** from each to the plug's earth pin
  after reassembly. The HDR-15-5 is Class II (no PE terminal) — that is fine, but the
  metal enclosure and heatsink still need PE.
- Use a **30 mA RCD** on the circuit. A residual-current trip is the only protection
  that helps you if you become the path to earth.

### 2.4 Cable and terminations

- 1.5 mm² for all mains runs. **H07V-K (PVC) is only rated 70 °C** — use silicone/SIHF
  180–200 °C for anything within ~10 cm of the boiler or element.
- Ferrules on every stranded conductor; no tinned strands in screw terminals (they cold-
  flow and loosen).
- Separate mains and SELV by ≥ 6 mm, or use a barrier. Cable glands on every entry.
- Keep a drip loop in every cable that leaves the top of the machine.

---

## 3. 5 V rail

| From | To | Notes |
| --- | --- | --- |
| Mains L | HDR-15-5 **L** | Fuse the branch (F2, 1 A) |
| Mains N | HDR-15-5 **N** | |
| HDR-15-5 **+V** | Relay module VCC, sender V+ | 5 V, 2.4 A available |
| HDR-15-5 **−V** | 0 V bus → Pi GND (one point) | Tie the two 0 V systems together **once** |

The Pi keeps its own 15 W USB-C supply. Do not power the Pi through the header from
this rail: the display's backlight and the Pi's brown-out detector both suffer, and you
lose the ability to power the logic without mains.

Relay modules with a **JD-VCC** jumper: remove the jumper, feed VCC from 3.3 V and
JD-VCC from 5 V. The coils then get 5 V while the opto inputs are driven at 3.3 V — this
is the reliable way to use 5 V relay boards from a Pi. See §8.

---

## 4. Raspberry Pi header

Physical pin numbers, BCM GPIO names. This matches `.env.example` and `config.py`.

| Pin | BCM | Net | Connects to |
| ---: | --- | --- | --- |
| 1 | — | 3V3 | MAX31865 **VIN**, ADS1115 **VDD** |
| 2 | — | 5V | Touch Display 2 power (red wire) |
| 3 | GPIO2 | SDA | ADS1115 **SDA** |
| 5 | GPIO3 | SCL | ADS1115 **SCL** |
| 6 | — | GND | Display power (black), 0 V bus |
| 11 | GPIO17 | HEATER | SSR control **+** |
| 13 | GPIO27 | VALVE | Relay 2 **IN** |
| 15 | GPIO22 | PUMP | Relay 1 **IN** |
| 16 | GPIO23 | GRINDER | Relay 3 **IN** (optional) |
| 18 | GPIO24 | HOPPER | Hopper switch → GND (optional) |
| 22 | GPIO25 | TANK | Tank float switch → GND |
| 23 | GPIO11 | SCLK | MAX31865 **CLK** |
| 24 | GPIO8 | CE0 | MAX31865 **CS** |
| 19 | GPIO10 | MOSI | MAX31865 **SDI** |
| 21 | GPIO9 | MISO | MAX31865 **SDO** |
| 17 | — | 3V3 | spare 3.3 V |

Also connect the SSR control **−** to a Pi **GND** pin (6, 9, 14, 20, 25, 30, 34 or 39).
One ground is enough; do not run a separate ground return for every device.

The display's 3-pin power plug covers pins 2, 4 and 6; pin 4 is not used by the
Touch Display 2. **Red to pin 2 (5 V), black to pin 6 (GND)** — reversed power can
destroy the display.

---

## 5. MAX31865 and the PT100

### 5.1 Pi to board

| MAX31865 | Pi pin | Note |
| --- | --- | --- |
| VIN | 1 (3V3) | 3.3 V; the board's regulator and level shifters follow VIN |
| GND | 6 | |
| CLK | 23 | SPI0 SCLK |
| SDI | 19 | MOSI |
| SDO | 21 | MISO |
| CS | 24 | CE0 |
| 3Vo | — | leave unconnected |

Keep the SPI leads short (< 20 cm) and away from the mains harness. If you must run
longer, use twisted pairs with a ground return and lower `RTD_FILTER_HZ` to 50.

### 5.2 Probe wiring

**4-wire probe** (e.g. the autosen AT114 threaded probe): connect the four leads to the
four terminals, leave all jumpers as shipped, set `RTD_WIRES=4`. This is the most
accurate option and removes the thermowell fit problem.

**3-wire probe** (the Electrokit capsule): the Adafruit board ships configured for
4-wire, so it must be modified:

1. Cut the thin trace between the 2-way jumper on the right side of the board.
2. Solder closed the pad on the right side, labelled **3**.
3. Solder closed the **2/3** jumper next to the terminal block.

Then wire it as Adafruit specifies: the two leads that are joined at the probe go into
the two **right-most** terminals (**F+** and **RTD+**, order does not matter); the single
lead on the other side of the element goes into a left-hand terminal (**F− / RTD−**).
Set `RTD_WIRES=3`.

Use a multimeter to find the joined pair: it reads a couple of ohms, while the pair that
goes through the element reads ~108 Ω at room temperature.

### 5.3 Settings

```dotenv
RTD_R0_OHMS=100.0
RTD_RREF_OHMS=430.0     # Adafruit PT100 board; 4300 for the PT1000 board
RTD_WIRES=3             # or 4
RTD_FILTER_HZ=50        # 50 Hz in Europe; .env.example ships 60
RTD_SPI_BUS=0
RTD_SPI_DEVICE=0
```

If `RTD_WIRES` does not match the jumpers, the reading is wrong by roughly the lead
resistance — a plausible-looking error of 0.5–2 °C that is easy to miss. Match them.

---

## 6. ADS1115 and the pressure sender

### 6.1 Pi to ADC

| ADS1115 | Pi pin | Note |
| --- | --- | --- |
| VDD | 1 (3V3) | **3.3 V only.** At 5 V the I2C lines become 5 V and can damage the Pi |
| GND | 6 | |
| SDA | 3 | |
| SCL | 5 | |
| ADDR | GND | address 0x48; leave floating/3V3 for 0x49–0x4B |
| AIN0 | divider node | single-ended channel 0 |

### 6.2 Divider

The sender outputs 0.5–4.5 V on a 5 V supply. The ADC runs at 3.3 V, so halve it:

```
sender S ──[ 10k ]──┬── AIN0
                    │
                 [ 10k ]
                    │
                   GND
        AIN0 ──[ 100 nF ]── GND
```

- Use 1 % resistors; a 5 % pair shifts the bar reading by a few percent.
- The 100 nF is there to keep pump noise out of the ADC. Fit it at the ADC end.
- `PRESSURE_DIVIDER=2.0`, `PRESSURE_ADS_PGA=4.096`, `PRESSURE_ADS_DATA_RATE=128`.

### 6.3 Sender wiring

Sensata PTE7100-12AC-1B016BN: 0–16 bar, 0.5–4.5 V ratiometric, G1/4 DIN 3852-E,
3-pin Packard connector, 5 V supply.

| Sender | Connects to |
| --- | --- |
| Supply + | HDR-15-5 +5 V (fused branch) |
| Ground | 0 V bus |
| Signal | 10k divider → AIN0 |

> ⚠️ **Verify the pinout before applying power.** The Packard shell has three pins and
> the assignment is not printed on the body. Check the Sensata datasheet for the exact
> variant, or identify ground with a multimeter (it usually has continuity to the metal
> port), then confirm + and signal by powering through a 100 Ω series resistor and
> measuring: ~0.5 V on the signal pin at rest. Reversed supply can destroy the sender.

Mechanically: fit it to the brew circuit after the pump, not the steam side. The Brio's
manometer port thread is not documented — measure it (G1/4 or 1/8" BSP) and use the
matching adapter and a new sealing washer. Tighten to the sender's specified torque, not
"as hard as it goes". Leak-test with the case open and the pump running before you
button the machine up.

### 6.4 What the software does with it

Pressure is monitoring plus preinfusion guidance (`PREINFUSION_TARGET_BAR`). A vibration
pump cannot be dimmed, so there is no pressure profiling — the valve is binary and the
pump runs at one speed. A faulty sender changes nothing: the loop falls back to the timed
preinfusion pulse and the UI shows a dash, not a fake zero.

---

## 7. Tank and hopper switches

Both are plain switches to ground, read with the Pi's internal pull-up. The code treats
**closed = present** (`is_active` is `has_water` / `has_beans`).

| Switch | Pi | Behaviour |
| --- | --- | --- |
| Tank float | GPIO25, pin 22 | Open (or broken wire) = no water → heater off, pours refused with HTTP 409 |
| Hopper | GPIO24, pin 18 | Open (or broken wire) = empty → grinding refused unless forced |

Wire each switch between the GPIO pin and **GND**; no external resistor. Keep the pull-up
enabled (`TANK_PULL_UP=true`, `GRINDER_HOPPER_PULL_UP=true`).

Mount the float so that "down" is the dry state and a stuck float reads dry, not full.
That is the fail-safe direction.

---

## 8. Relay modules: the 3.3 V problem

Most cheap 5 V relay boards are designed for a 5 V microcontroller. Two things bite:

1. **Input threshold.** The opto LED with its series resistor may not conduct enough at
   3.3 V, especially on cold boards. Some channels click, some don't.
2. **Logic polarity.** Many boards are **active-low** (IN pulled to ground turns the
   relay on). The config has per-channel `*_ACTIVE_HIGH` flags for exactly this.

Do this:

- Remove the **JD-VCC** jumper. Wire **VCC = 3.3 V**, **JD-VCC = 5 V**, **GND = 0 V**.
  The coil sees 5 V; the opto input sees 3.3 V.
- Test each channel with the load disconnected and listen for the click.
- If a channel still will not trigger, drive IN through a small NPN (BC337) or
  N-channel MOSFET (2N7000) level shifter, or replace the board with a 3.3 V-compatible
  opto board.
- Set `VALVE_ACTIVE_HIGH`, `PUMP_ACTIVE_HIGH`, `GRINDER_ACTIVE_HIGH` to `false` if the
  board is active-low, and re-test before connecting any load.

---

## 9. Touch Display 2

- **Video and touch:** the DSI ribbon, 15-way at both ends on a Pi 4. Metal contacts face
  **up** at the display and **towards the USB/Ethernet ports** at the Pi. Insert it before
  powering anything.
- **Power:** the supplied 3-pin cable, small end into the display's **J1**, the 3-pin end
  onto GPIO pins **2 (5 V, red)** and **6 (GND, black)**; the middle position covers pin 4
  and is unused.
- Native resolution is 720 × 1280 **portrait**. Rotate in
  **Control Centre → Screens → Orientation**, or with `wlr-randr` on the desktop.
  `display_rotate`/`lcd_rotate` in `config.txt` no longer work on current Raspberry Pi OS.
- Kiosk: autologin, screen blanking off, and a Chromium line in
  `~/.config/labwc/autostart` pointing at `http://127.0.0.1:8000/kiosk`.

Mount the display **off the group head and away from the steam wand**. Steam finds every
seam, and a warm display fogs from the inside.

---

## 10. `.env` for the first power-up

Start conservative: sensors on, actuators off until each is proven.

```dotenv
HARDWARE_MODE=rtd

# Sensors
RTD_WIRES=3                 # 4 for the threaded probe
RTD_FILTER_HZ=50            # Europe
PRESSURE_ENABLED=false      # true only after the sender reads ~0.5 V at rest

# Actuators: enable one at a time
TANK_SENSOR_ENABLED=false   # true after the float is fitted and tested
GRINDER_ENABLED=false       # true after the grinder relay is proven
GRINDER_HOPPER_ENABLED=false

# Polarity: flip to false for active-low relay boards
HEATER_ACTIVE_HIGH=true
VALVE_ACTIVE_HIGH=true
PUMP_ACTIVE_HIGH=true
GRINDER_ACTIVE_HIGH=true
```

`HARDWARE_MODE=sim` still works with everything wired; use it to test the UI without
touching the machine.

---

## 11. Commissioning, in order

Do not skip stages, and do not connect a load until the stage before it passes.

**Stage 0 — dead machine**
- [ ] Photograph the original wiring. Label every conductor.
- [ ] Continuity of every new run; no shorts between L, N and PE.
- [ ] Earth bond < 0.1 Ω from chassis, boiler, element flange, heatsink and enclosure.
- [ ] Insulation resistance L–N, L–PE, N–PE with a 500 V tester (or have it done).

**Stage 1 — Pi alone**
- [ ] Pi on the USB-C PSU, display on, no wiring to the machine.
- [ ] App runs (`HARDWARE_MODE=sim`), `/health` returns 200.

**Stage 2 — sensors, no mains**
- [ ] `i2cdetect -y 1` shows `0x48`; `ls /dev/spidev0.0` exists.
- [ ] RTD reads room temperature (±1 °C against a thermometer).
- [ ] Sender at rest reads ~0.5 V at the sender, ~0.25 V at AIN0, ~0 bar in the UI.
- [ ] Lift the float: `/state` reports no water; lower it: water present.

**Stage 3 — relays, loads disconnected**
- [ ] Each channel clicks in the UI's manual test, in the right direction.
- [ ] Measure continuity across the NO contact when energised.
- [ ] Confirm the module is off at boot (no relay chatter when the Pi starts).

**Stage 4 — SSR, element disconnected**
- [ ] GPIO17 toggles the SSR (LED or a 230 V lamp on the output).
- [ ] Time-proportioning behaves: duty follows the PID output over a 10 s window.

**Stage 5 — mains loads, boiler filled**
- [ ] Element heats; the safety thermostat still cuts at its rating.
- [ ] Pump and valve respond to the UI; no leaks at the sender or the group.
- [ ] Thermal fuse and F1 are in series and correct.
- [ ] Current draw ~4.4 A with the element on, near zero with it off.

**Stage 6 — thermal and coffee**
- [ ] Closed-case soak: the enclosure stays below ~45 °C, the Pi below 80 °C.
- [ ] PID tune on the actual boiler (0.2 L — expect a lively response).
- [ ] First shots: log temperature, pressure and dose; adjust `BREW_FLOW_ML_S` from a
      weighed pour.

---

## 12. Fault finding

| Symptom | Likely cause | Check |
| --- | --- | --- |
| RTD reads −242 °C or a fault | Probe open/short, 3-wire jumper not made | `RTD_WIRES`, jumpers, terminal screws |
| RTD reads ~0 °C always | Wrong CS or SPI not enabled | `raspi-config` SPI, pin 24, `/dev/spidev0.0` |
| RTD reads plausible but ~1 °C off | Wire count/jumper mismatch | Match `RTD_WIRES` to the board |
| Pressure shows a dash | ADS1115 not detected or disabled | `i2cdetect`, 3.3 V on VDD, `PRESSURE_ENABLED` |
| Pressure pinned at max | Divider wrong or sender miswired | 0.25 V at AIN0 at rest, resistor values |
| Pressure reads high at rest | Sender not at 0 bar / pinout | Bleed the brew circuit, re-check pins |
| Relay clicks, pump silent | Contact not in the L path, or pump microswitch | Continuity across NO, pump switch |
| Relay never clicks | 3.3 V input threshold or active-low board | JD-VCC mod, polarity flag |
| Heater never on | SSR control polarity, open safety stat | 3.3 V at SSR +, stat continuity |
| Heater always on | **SSR failed short** | Replace SSR; the thermal fuse should have opened |
| Display black | DSI orientation, 5 V/GND on pins 2/6 | Re-seat ribbon, measure 5 V at J1 |
| Touch offset after rotating | Rotation applied to video only | Set orientation in Control Centre, not config.txt |
| Pi browns out when the display wakes | Pi powered from the 5 V rail | Use the dedicated USB-C PSU |

---

## 13. Known risks in this design

1. **SSR control margin.** A 3–32 VDC SSR at 3.3 V has ~0.3 V of margin. Measure the
   control current; if a unit is marginal, add a MOSFET driver rather than "hoping".
2. **Relay board logic levels.** Covered in §8; prove every channel before connecting a
   load.
3. **ADS1115 supply.** 3.3 V only. This is the single easiest way to destroy the Pi's
   I2C pins.
4. **Sender port thread is unverified.** Budget for an adapter and do not force a
   fitting into a tapered thread.
5. **Capsule PT100 needs a thermowell.** The threaded 4-wire probe avoids the fit risk
   and is the better buy if the budget allows.
6. **0.2 L boiler.** Idle stability will look excellent and brew temperature will still
   sag. Tune for recovery, and expect the first shot after idle to be the worst.
7. **No flow or weight sensor yet.** Dosing is time-based and drifts with beans and burrs.
8. **The manual controls should keep working.** In particular, the grinder's own button
   and the brew lever: a machine you cannot use when the Pi is down is a machine you
   will resent.

---

## 14. Sources

- Adafruit MAX31865 — pinouts, configuration jumpers and 3-wire procedure:
  <https://learn.adafruit.com/adafruit-max31865-rtd-pt100-amplifier/pinouts>
  and <https://learn.adafruit.com/adafruit-max31865-rtd-pt100-amplifier/rtd-wiring-config>
- Raspberry Pi Touch Display documentation (cabling, power pins, rotation):
  <https://www.raspberrypi.com/documentation/accessories/display.html>
- TI ADS1115 datasheet (input range, PGA, single-ended impedance).
- Sensata PTE7100 series datasheet (supply, output span, port, connector).
- `README.md` §Hardware Setup and `.env.example` in this repository are the
  authoritative pin and default values.
