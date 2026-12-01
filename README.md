# AIRSIDE ARCHITECT

> **Airport Management Tycoon & Air Traffic Control Simulation for PC**  
> Transform a regional short-runway airfield into an intercontinental megahub — built with **TypeScript (strict)**, **Three.js (WebGPU + TSL / WebGL2)**, **Deterministic ECS Web Workers**, **Web Audio 3D**, and **Tauri 2**.

---

## Screenshots (Captured Directly In-Engine)

| Amanecer Despejado (`06:15`) | Mediodía · Corte Terminal (`13:00`) |
| :---: | :---: |
| ![Amanecer Despejado](docs/screenshots/ref_01_dawn_clear.png) | ![Mediodía Detalle](docs/screenshots/ref_02_noon_detail.png) |

| Hora Dorada · Plataforma (`18:45`) | Noche con Lluvia · Balizamiento (`22:30`) |
| :---: | :---: |
| ![Atardecer Dorado](docs/screenshots/ref_03_sunset_golden.png) | ![Noche con Lluvia](docs/screenshots/ref_04_night_rain.png) |

| Isla Brisa · Isla Turística | Fjordvik · Ciudad Nórdica (Nieve) |
| :---: | :---: |
| ![Isla Brisa](docs/screenshots/scenario_isla_brisa.png) | ![Fjordvik Nieve](docs/screenshots/scenario_fjordvik_snow.png) |

| Solis Mesa · Desierto de Altura | Puerto Metrópoli · Megahub Nocturno |
| :---: | :---: |
| ![Solis Mesa](docs/screenshots/scenario_solis_mesa.png) | ![Puerto Metrópoli](docs/screenshots/scenario_puerto_metropoli_hub.png) |

---

## Key Features

- **5 Transformative Progression Phases:** Airfield -> Regional -> National -> International -> Intercontinental Hub — every phase unlocks genuinely new mechanics (ILS CAT I/III, security & baggage belts, animated jetbridges, AI controllers & unions, customs & Duty Free, cargo terminals, connecting passengers, parallel runways, and metro/rail links).
- **5 Mutually Conflicting Specializations:** Connection Hub, Cargo Megahub, Low-Cost Base, Premium Airport, and Green Airport (SAF fuel, solar arrays, electric GSE).
- **Direct Tower & Ramp Control + AI Delegation:** Manually clear landings, takeoffs, go-arounds, holding patterns, taxiway routes, stands, push-backs, and de-icing — or hire Junior/Senior/Master AI controllers and shift to strategic policy & contract management.
- **5 Handcrafted Scenarios + Campaign & Sandbox:** Valcumbres (Alpine crosswinds), Isla Brisa (Coastal seasonality), Solis Mesa (High-altitude desert heat), Fjordvik (Snow accumulation, snowplows & de-icing), and Puerto Metrópoli (Expensive urban land & strict night noise curfews).
- **Deep Economy & Rival AI Airport:** Aeronautical & non-aeronautical revenues, bank loans & municipal bonds, 8 original airlines with distinct personalities and contracts, and an AI rival airport actively competing for regional carriers.
- **15 Causal Systemic Events:** Weather fronts, dense fog (CAT III), thunderstorms, blizzards, wind shifts, medical diversions, bird strikes, engine failures, union strikes, regulator audits, major demand surges, fuel crises, airline bankruptcies, power outages, and baggage system faults.
- **Photorealistic Real-Time Rendering:** Physical Rayleigh/Mie 24-hour sky, dynamic PMREM reflections, volumetric drifting clouds, texel-snapped shadows, procedural PBR asphalt with rubber touchdown marks, wet puddle reflections, snow accumulation, 8 original aircraft families with animated props/fans/gear/reversers/lights/vapor, cutaway terminal interiors with up to 3,000 flow-field passengers, full ICAO lighting (ALS sequential strobes, PAPI, edge/centerline/stop bars), 5 colorblind-safe 3D data overlays, and Cinematic Photo Mode (DoF & Tilt-Shift).
- **Full Accessibility & Localization:** Complete Spanish (`ES`) and English (`EN`), UI scaling (85%–130%), 3 colorblind palettes, ATC radio subtitles, rebindable hotkeys, and versioned save/load with migrations + autosave.

---

## Controls

| Action | Default Key / Mouse |
| :--- | :--- |
| Pan Camera | `W A S D` / Arrow Keys / Left-Click Drag |
| Orbit / Tilt Camera | Right-Click Drag / Middle-Click Drag / `Shift` + Drag |
| Zoom | Mouse Wheel |
| Pause / Resume | `Space` |
| Time Speed `1x` / `3x` / `10x` | `1` / `2` / `3` |
| Tower ATC Mode | `T` |
| Ramp Ops Mode | `R` |
| Build Mode | `B` |
| Photo Mode | `P` (`H` hides UI) |
| Terminal Cutaway Roof | `C` |
| Undo / Redo Build | `Ctrl+Z` / `Ctrl+Y` |
| Dev Performance Metrics | `F3` |

*(All gameplay hotkeys can be rebound in **Settings -> Key Bindings**.)*

---

## Development & Build Instructions

### Prerequisites
- Node.js 22+ & `pnpm`
- Rust stable toolchain (only required for building native Tauri 2 desktop installers)

### Commands
```bash
pnpm install        # Install dependencies
pnpm dev            # Run local development server (http://127.0.0.1:5173)
pnpm typecheck      # Strict TypeScript check
pnpm lint           # ESLint check
pnpm test           # Vitest unit, economy & 2-hour accelerated soak tests
pnpm build          # Production web bundle
pnpm test:e2e       # Playwright end-to-end verification
pnpm visual:capture # Capture 4 reference cameras + 5 scenario screenshots
```

### Desktop Installers (Tauri 2)
Pushing any semver tag (`v0.x.0`) automatically builds native installers via `.github/workflows/release.yml`:
- **Windows:** `.msi` (WiX) and `.exe` (NSIS)
- **macOS:** `.dmg`
- **Linux:** `.deb` and `.AppImage`

---

## Documentation
- [Game Design Document](docs/GDD.md)
- [Technical Architecture](docs/ARCHITECTURE.md)
- [Art Bible & Visual Standards](docs/ART_BIBLE.md)
- [Decision Log](docs/DECISIONS.md)
- [Progress & Visual Rubric Log](docs/PROGRESS.md)
- [Credits & Licenses](CREDITS.md)
