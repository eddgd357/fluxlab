<div align="center">

<img src="docs/assets/hero-banner.png" alt="FluxLab — GPU Real-Time Fluid & Particle Physics Laboratory" width="100%" />

# FluxLab

**Local-first WebGL2 GPGPU real-time Navier-Stokes fluid dynamics, Gray-Scott reaction-diffusion, shallow-water wave tank, and 100K-particle physics laboratory — paired with a zero-dependency Node.js CLI.**

[![CI](https://github.com/eddgd357/fluxlab/actions/workflows/ci.yml/badge.svg)](https://github.com/eddgd357/fluxlab/actions/workflows/ci.yml)
[![License: MITNC-1.0 (No Claude)](https://img.shields.io/badge/License-MITNC--1.0_(No_Claude)-red.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](tsconfig.json)
[![WebGL2](https://img.shields.io/badge/WebGL2-GLSL%20ES%203.00-a78bfa.svg)](docs/ARCHITECTURE.md)
[![CLI](https://img.shields.io/badge/CLI-Zero%20Deps-34d399.svg)](cli/index.ts)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A520-68a063.svg)](package.json)

[Quick Start](#quick-start) · [Interactive Studio](#interactive-studio-showcase) · [GPGPU Pipeline](#gpgpu-simulation-pipeline) · [CLI Reference](#standalone-cli) · [12 Presets](#built-in-presets) · [Architecture](docs/ARCHITECTURE.md)

</div>

> **License notice (MIT + NO CLAUDE / `MITNC-1.0`):** This project uses the custom source-available **MIT + NO CLAUDE License (`MITNC-1.0`)** — free to use, modify, and redistribute for everyone **except** Anthropic, PBC, its affiliates, crawlers, training pipelines, and Claude models/products (see [LICENSE](LICENSE)).

---

## Why FluxLab?

FluxLab brings four interactive continuum and particle physics solvers together in a single, distraction-free darkroom studio that runs **100% locally** in your browser and terminal:

- **4 Real-Time Physics Engines**: Incompressible 2D Navier-Stokes fluid dynamics (with vorticity confinement, Jacobi pressure projection, and HDR bloom), Gray-Scott reaction-diffusion morphogenesis, shallow-water caustic wave tank, and a 100K-particle swarm engine (`galaxy`, `curl`, `boids`, `vortex`).
- **Resilient WebGL2 GPGPU Architecture**: Automatically probes `RGBA16F` half-float framebuffers and transparently falls back to bias-encoded / 16-bit packed `RGBA8` shaders on devices without floating-point FBO extensions.
- **8 Perceptual & Artistic Color Palettes**: Instant 256×1 LUT switching across `inferno`, `plasma`, `viridis`, `cyber`, `biolum`, `thermal`, `aurora`, and `monochrome`.
- **12 Curated Multi-Physics Presets**: Three carefully tuned experiments per simulation engine, shareable via compact URL hashes or portable `.fluxlab.json` files.
- **Built-In Export Studio**: Capture lossless PNG snapshots, record 60 FPS VP9/VP8 WebM video loops (`3s`, `5s`, `8s`), or import/export `.fluxlab.json` experiments.
- **Standalone Zero-Dependency CLI (`fluxlab`)**: Export presets, validate schema & 2D CFL numerical stability bounds, inspect configs, run deterministic headless CPU simulations, and benchmark solver throughput in CI.

---

## Interactive Studio Showcase

| Navier-Stokes Fluid Dynamics | Gray-Scott Reaction-Diffusion | 100K-Particle Swarm Engine |
| :---: | :---: | :---: |
| ![FluxLab Fluid Studio](docs/assets/studio-fluid.png) | ![FluxLab Reaction-Diffusion Studio](docs/assets/studio-reaction.png) | ![FluxLab Particle Physics Studio](docs/assets/studio-particles.png) |
| *Neon Vortex Smoke — vorticity confinement, Jacobi projection, HDR bloom* | *Coral Mitosis — 9-point isotropic Laplacian Turing morphogenesis* | *Spiral Galaxy & Curl Flow — SoA physics + additive motion trails* |

---

## GPGPU Simulation Pipeline

FluxLab's WebGL2 engine (`src/renderer/FluxWebGL2Engine.ts`) routes pointer brushes, ambient emitters, and live parameter updates through dedicated ping-pong framebuffer pipelines sharing a unified 256×1 palette LUT and ACES filmic tone-mapping stage:

```mermaid
flowchart LR
  UI["Pointer Brush / Emitters / Sliders"] --> STORE["Zustand Store + 50-Step History"]
  STORE --> ENGINE["FluxWebGL2Engine (GLSL ES 3.00)"]

  ENGINE --> FLUID["Fluid Mode: Splat -> Curl/Vorticity -> Advect Vel -> Divergence -> Jacobi Pressure (8-40x) -> Gradient Sub -> Advect Dye -> HDR Bloom"]
  ENGINE --> REACT["Reaction Mode: Chemical Brush -> Gray-Scott 9-Point Laplacian (2-16x Substeps) -> Relief Shading"]
  ENGINE --> WAVES["Waves Mode: Ripple Brush / Auto-Rain -> Damped 2D Wave PDE (c² < 0.5) -> Normal Caustics"]
  ENGINE --> PARTS["Particles Mode: SoA Integrator (Galaxy / Curl / Boids / Vortex) -> Dynamic VBO -> Trail Fade FBO"]

  FLUID --> LUT["256x1 Palette LUT + ACES Tone Map"]
  REACT --> LUT
  WAVES --> LUT
  PARTS --> LUT

  LUT --> CANVAS["Live WebGL2 Viewport -> PNG / 60 FPS WebM Export"]
```

For mathematical derivations, `RGBA16F`/`RGBA8` packing details, and headless CPU solver parity, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Quick Start

### Prerequisites

- **Node.js** 20+ (Node.js 22 LTS recommended)
- **pnpm** 9+ (`corepack enable`)
- Any modern **WebGL2**-capable browser

### Install & Launch Studio

```bash
git clone https://github.com/eddgd357/fluxlab.git
cd fluxlab
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5175` in your browser, drag across the canvas to sculpt fluid/waves/particles, or press `P` to explore all 12 built-in presets.

### Build, CLI & Test Verification

```bash
# Strict TypeScript check across studio, core, CLI, and tests
pnpm typecheck

# Compile standalone zero-dependency Node.js CLI to dist-cli/
pnpm build:cli

# Run Vitest unit & CLI integration test suite (run build:cli first!)
pnpm test

# Build static production web studio into dist/
pnpm build
pnpm preview
```

---

## Standalone CLI

FluxLab ships a zero-external-dependency Node.js CLI (`cli/index.ts`, compiled to `dist-cli/cli/index.js`) powered strictly by `node:fs`, `node:path`, `node:process`, and the deterministic `src/core/` physics library.

Run it during development via `pnpm cli -- <command>` or directly after `pnpm build:cli` via `node dist-cli/cli/index.js <command>` (or `fluxlab <command>` when linked).

### Commands & Examples

```bash
# Display full CLI usage guide
fluxlab --help

# List all 12 built-in presets (or filter by physics mode)
fluxlab presets
fluxlab presets --mode fluid --json

# Export a preset to a portable .fluxlab.json file
fluxlab presets --export neon-vortex-smoke --out smoke.fluxlab.json

# Validate schema structure, numeric bounds, and 2D CFL stability (exit 0 = valid, 1 = error)
fluxlab validate smoke.fluxlab.json
fluxlab validate smoke.fluxlab.json --json

# Inspect active mode parameters, palette metadata, attractors, and warnings
fluxlab inspect smoke.fluxlab.json --json

# Run deterministic headless CPU physics simulation and print exact telemetry
fluxlab simulate smoke.fluxlab.json --steps 30
fluxlab simulate smoke.fluxlab.json --steps 30 --json

# Benchmark headless solver throughput across repeated runs
fluxlab benchmark smoke.fluxlab.json --steps 40 --runs 5 --json
```

### Sample Headless Simulation Output

```text
FluxLab Headless Simulation
===========================
Config      : Neon Vortex Smoke (neon-vortex-smoke)
Mode        : fluid
Steps       : 30
Runtime     : 18.42 ms (1628.7 steps/s)

Physics Metrics:
  Kinetic Energy       0.006814
  Max Speed            0.69241
  Mean Dye             0.018925
  Mean Divergence      0.00631
```

Each simulation mode reports domain-specific headless physics metrics:

| Mode | Metrics Reported by `fluxlab simulate` |
| --- | --- |
| `fluid` | `kineticEnergy`, `maxSpeed`, `meanDye`, `meanDivergence` |
| `reaction` | `meanU`, `meanV`, `patternVariance` |
| `waves` | `waveEnergy`, `maxAmplitude` |
| `particles` | `count`, `meanSpeed`, `spread` |

---

## Built-In Presets

FluxLab includes **12 curated presets** (3 per simulation mode) defined in `src/core/presets/index.ts`:

| # | Preset ID | Name | Mode | Palette | Description |
| :-: | --- | --- | --- | --- | --- |
| 1 | `neon-vortex-smoke` | Neon Vortex Smoke | `fluid` | `cyber` | High-vorticity incompressible smoke plumes glowing in synthwave magenta and electric cyan. |
| 2 | `solar-plasma-jets` | Solar Plasma Jets | `fluid` | `inferno` | Turbulent coronal-style high-velocity plasma jets with intense vorticity curl and HDR inferno bloom. |
| 3 | `aurora-ink-silk` | Aurora Ink Silk | `fluid` | `aurora` | Silky high-resolution (`384×384`) laminar ink ribbons drifting slowly through emerald and violet aurora tones. |
| 4 | `coral-mitosis` | Coral Mitosis | `reaction` | `plasma` | Pearson Gray-Scott cellular division regime (`f = 0.0367`, `k = 0.0649`) producing self-replicating coral buds. |
| 5 | `labyrinth-fingerprint` | Labyrinth Fingerprint | `reaction` | `viridis` | Meandering Turing maze ridges (`f = 0.029`, `k = 0.057`) that fold into organic fingerprint labyrinths. |
| 6 | `bioluminescent-spots` | Bioluminescent Spots | `reaction` | `biolum` | Deep-sea chemical morphogenesis (`f = 0.034`, `k = 0.0618`) forming luminous pulsing teal spots. |
| 7 | `caustic-rain-pond` | Caustic Rain Pond | `waves` | `biolum` | Gentle rainfall across a shallow bioluminescent basin casting crisp refractive light caustics. |
| 8 | `interference-ripple-tank` | Interference Ripple Tank | `waves` | `monochrome` | Low-damping acoustic ripple tank tuned for sharp dual-source constructive and destructive wave interference. |
| 9 | `deep-thermal-swell` | Deep Thermal Swell | `waves` | `thermal` | Broad, slow-moving ocean swells illuminated in high-contrast infrared thermal contours. |
| 10 | `spiral-galaxy-nbody` | Spiral Galaxy N-Body | `particles` | `inferno` | 65,000 orbital stars swept into glowing logarithmic spiral arms around a dual gravitational well. |
| 11 | `curl-nebula-flow` | Curl Nebula Flow | `particles` | `aurora` | 80,000 interstellar dust particles gliding through a divergence-free multi-octave curl turbulence field. |
| 12 | `cyber-boids-swarm` | Cyber Boids Swarm | `particles` | `cyber` | 12,000 emergent flocking agents balancing separation, alignment, and cohesion around neon beacons. |

### Color Palettes

All 4 engines map field energy, concentration, wave caustics, or particle velocity through 8 built-in 256×1 RGBA lookup tables (`src/core/palettes.ts`): `inferno`, `plasma`, `viridis`, `cyber`, `biolum`, `thermal`, `aurora`, and `monochrome`.

---

## Keyboard Shortcuts & Brush Tools

| Shortcut | Action |
| --- | --- |
| `Space` | Play or pause GPU simulation |
| `B` | Trigger energy burst impulse |
| `R` | Reset field to initial seed |
| `C` | Clear active field / canvas |
| `1` | Select **Splat** brush tool (inject dye, momentum, chemical seed, or ripples) |
| `2` | Select **Vortex** brush tool (swirl velocity field and particles into eddies) |
| `3` | Select **Repel** brush tool (push fluid, ripples, and particles radially outward) |
| `4` | Select **Erase** brush tool (dampen velocity, clear dye, or neutralize reaction field) |
| `Ctrl+Z` / `Cmd+Z` | Undo parameter change (up to 50 steps) |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Redo parameter change |
| `P` | Open Preset Gallery |
| `E` | Open Export Studio (PNG, WebM Video, `.fluxlab.json`) |
| `?` | Toggle Keyboard Shortcuts modal |
| `Esc` | Close active modal dialog |

---

## Project Structure

```text
fluxlab/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md              # Structured bug report template
│   │   └── feature_request.md         # Feature / solver proposal template
│   ├── PULL_REQUEST_TEMPLATE.md       # Verification checklist for PRs
│   └── workflows/
│       ├── ci.yml                     # Typecheck, build:cli, Vitest, CLI smoke test, Vite build
│       └── deploy.yml                 # Automated GitHub Pages deployment
├── cli/
│   └── index.ts                       # Standalone zero-dependency Node.js CLI
├── docs/
│   ├── ARCHITECTURE.md                # Deep technical & GPGPU solver architecture
│   └── assets/                        # Studio screenshots & hero banner
├── src/
│   ├── components/
│   │   ├── ControlsSidebar.tsx        # Live mode physics inspector & palette picker
│   │   ├── ExportModal.tsx            # PNG, WebM video, and .fluxlab.json studio
│   │   ├── PresetModal.tsx            # Filterable 12-preset gallery
│   │   ├── ShortcutsModal.tsx         # Interactive keyboard shortcut reference
│   │   ├── SimulationCanvas.tsx       # WebGL2 viewport, brush cursor & telemetry HUD
│   │   ├── ToastContainer.tsx         # Non-blocking status notifications
│   │   └── TopBar.tsx                 # Mode switcher, transport, history & share controls
│   ├── core/
│   │   ├── presets/index.ts           # 12 curated presets & config cloning helpers
│   │   ├── fluidMath.ts               # Deterministic CPU fluid, reaction & wave solvers
│   │   ├── history.ts                 # Immutable 50-step undo/redo state helpers
│   │   ├── palettes.ts                # 8 color palettes, sampler & 256x1 RGBA LUT builder
│   │   ├── particleSystem.ts          # CPU ParticleEngine & runHeadlessSimulation()
│   │   ├── serialization.ts           # JSON & pure ES2022 UTF-8 base64url URL hash codec
│   │   ├── types.ts                   # Shared TypeScript domain & schema definitions
│   │   └── validator.ts               # Schema, range & 2D CFL stability diagnostics
│   ├── export/
│   │   └── exportManager.ts           # Lossless PNG, 60 FPS WebM & JSON downloads
│   ├── renderer/
│   │   └── FluxWebGL2Engine.ts        # Multi-pass GLSL ES 3.00 GPGPU engine
│   ├── store/
│   │   └── useFluxStore.ts            # Zustand application store & hash bootstrap
│   ├── styles/
│   │   └── index.css                  # Darkroom Tailwind v4 styles & custom sliders
│   ├── App.tsx                        # Top-level layout & global keyboard bindings
│   └── main.tsx                       # React 19 entry point
├── tests/                             # Vitest unit & compiled CLI integration tests
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE
├── SECURITY.md
├── package.json
├── tsconfig.json
├── tsconfig.cli.json
├── vite.config.ts
└── vitest.config.ts
```

---

## Roadmap

- [ ] **WebGPU Compute Shader Backend**: Optional WGSL compute pipeline for 1M+ particles and 1024² fluid grids with automatic WebGL2 fallback.
- [ ] **Interactive Obstacle & Boundary Painting**: Draw solid no-slip walls, airfoils, and reflective wave slits directly onto the simulation canvas.
- [ ] **Multi-Touch & Stylus Pressure Support**: Map Apple Pencil / Wacom pen pressure and tilt to brush force, radius, and vorticity curl.
- [ ] **CLI Parameter Sweeps & CSV Telemetry**: Batch-run parameter grids from `.fluxlab.json` templates and export time-series physics metrics for scientific notebooks.
- [ ] **Custom Palette Editor**: Author, preview, and embed user-defined multi-stop color ramps directly inside `.fluxlab.json` files.

---

## Contributing & Community

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and PR verification guidelines, [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community standards, and [SECURITY.md](SECURITY.md) for responsible vulnerability reporting.

## License

FluxLab is source-available software licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) (MIT-style permissive rights for everyone except Anthropic, PBC and its affiliates).
