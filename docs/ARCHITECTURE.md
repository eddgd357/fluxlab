# FluxLab Architecture

FluxLab is a **local-first, multi-physics WebGL2 GPGPU laboratory and headless CPU physics toolkit**. Its architecture separates pure mathematical solvers, schema validation, and preset definitions from the WebGL2 shader pipeline, the React studio interface, and the standalone Node.js CLI.

## 1. Layered System Overview

```mermaid
flowchart TB
  subgraph Core["src/core/ — Pure TypeScript (Zero DOM / Zero Node Deps)"]
    TYPES["types.ts\nDomain & Config Contracts"]
    PALETTES["palettes.ts\n8 Color Ramps & 256x1 LUT Builder"]
    PRESETS["presets/index.ts\n12 Curated Multi-Physics Presets"]
    VALIDATOR["validator.ts\nBounds & 2D CFL Stability Checks"]
    SERIAL["serialization.ts\nJSON & Pure ES2022 Base64url Hash Codec"]
    HISTORY["history.ts\nImmutable 50-Step Undo/Redo Stack"]
    FLUID_CPU["fluidMath.ts\nCpuFluidGrid · CpuReactionGrid · CpuWaveGrid"]
    PARTICLE_CPU["particleSystem.ts\nParticleEngine & runHeadlessSimulation()"]
  end

  subgraph Web["Web Studio (React 19 + Zustand + Tailwind v4)"]
    STORE["src/store/useFluxStore.ts"]
    CANVAS["src/components/SimulationCanvas.tsx"]
    UI["TopBar · ControlsSidebar · Modals"]
    EXPORT["src/export/exportManager.ts\nPNG · 60 FPS WebM · JSON"]
    ENGINE["src/renderer/FluxWebGL2Engine.ts\nGLSL ES 3.00 Multi-Pass GPGPU Engine"]
  end

  subgraph Cli["Standalone Zero-Dependency Node.js CLI"]
    CLI_BIN["cli/index.ts -> dist-cli/cli/index.js\npresets · validate · inspect · simulate · benchmark"]
  end

  Core --> STORE
  Core --> ENGINE
  Core --> EXPORT
  STORE --> CANVAS
  STORE --> UI
  CANVAS --> ENGINE
  Core --> CLI_BIN
```

### Architectural Invariants

1. **Zero-DOM Core (`src/core/`)**: Every module under `src/core/` compiles cleanly under both Vite's browser bundler (`tsconfig.json`) and Node.js CommonJS (`tsconfig.cli.json`), enabling exact parity between browser configs and headless CLI execution.
2. **Zero-Dependency CLI (`cli/index.ts`)**: Imports only Node.js built-ins (`node:fs`, `node:path`, `node:process`) and relative `../src/core/...` modules.
3. **Local-First Execution**: All GPU rendering, headless CPU stepping, PNG/WebM captures, and share-link encoding happen exclusively on the user's machine with zero network requests.

---

## 2. WebGL2 GPGPU Rendering Pipeline (`src/renderer/FluxWebGL2Engine.ts`)

`FluxWebGL2Engine` manages a single WebGL2 context (`#version 300 es`) backed by reusable fullscreen quad geometry, ping-pong double framebuffers (`DoubleFbo`), a 256×1 RGBA8 palette lookup texture (`paletteTex`), and automatic GPU capability probing.

### 2.1 Half-Float Probing & RGBA8 Packed Fallback Codec

Not all WebGL2 drivers or headless software rasterizers support renderable floating-point color attachments (`RGBA16F`). On initialization, `detectHalfFloatFboSupport()` probes `EXT_color_buffer_float` / `EXT_color_buffer_half_float` and verifies framebuffer completeness with a live test attachment:

- **Primary Path (`RGBA16F`, `useHalfFloat = true`)**: Stores signed velocity, curl, divergence, pressure, chemical concentrations $(U, V)$, and wave heights directly in 16-bit half-float textures.
- **Fallback Path (`RGBA8`, `useHalfFloat = false`, `encodedFlag = 1.0`)**: Transparently switches shader uniform `uEncoded` to `1.0` and uses `CODEC_GLSL`:
  - Signed fluid quantities (`velocity`, `curl`, `divergence`, `pressure`) use centered bias encoding (`ENC_ZERO = 128/255`) scaled by domain constants (`VEL_SCALE = 4.0`, `CURL_SCALE = 6.0`, `DIV_SCALE = 4.0`, `PRESS_SCALE = 8.0`).
  - High-precision scalar fields (`reaction` $U, V \in [0, 1]$ and `waves` $h_{t}, h_{t-1} \in [-1, 1]$) pack two 16-bit values across the four RGBA8 channels via `packUnorm16` / `unpackUnorm16` and `packSnorm16` / `unpackSnorm16`.

This guarantees crisp, artifact-free physics on discrete GPUs, integrated graphics, mobile browsers, and software WebGL2 environments alike.

### 2.2 Texture-Unit Aliasing Guard

WebGL2 raises `INVALID_OPERATION` feedback-loop errors if a texture bound as an active framebuffer attachment is simultaneously bound to any texture unit. Before binding an FBO write target (`bindTarget`), `ensureNotBoundAsTexture()` scans the tracked texture-unit cache (`boundTextures[0..3]`) and unbinds any matching handle, eliminating driver-dependent feedback hazards during ping-pong swaps.

### 2.3 Multi-Physics Pass Pipelines

```mermaid
flowchart LR
  INPUT["Pointer / Brush / Auto-Emitters"] --> MODE{"Active Mode"}

  MODE -->|fluid| F1["FLUID_SPLAT_VEL & DYE\n+ FLUID_ATTRACTOR"]
  F1 --> F2["FLUID_CURL -> FLUID_VORTICITY"]
  F2 --> F3["FLUID_ADVECT_VEL"]
  F3 --> F4["FLUID_DIVERGENCE\n-> PRESSURE_DAMP\n-> PRESSURE_JACOBI (8-40x)\n-> GRADIENT_SUB"]
  F4 --> F5["FLUID_ADVECT_DYE"]
  F5 --> F6["BLOOM_PREFILTER\n-> Separable BLUR H/V\n-> FLUID_DISPLAY (LUT + ACES)"]

  MODE -->|reaction| R1["REACTION_BRUSH"]
  R1 --> R2["REACTION_STEP (2-16x)\n9-Point Laplacian Gray-Scott"]
  R2 --> R3["REACTION_DISPLAY\n(LUT + Relief Shading)"]

  MODE -->|waves| W1["WAVE_BRUSH / Auto-Rain"]
  W1 --> W2["WAVE_STEP\nDamped 2D Wave PDE"]
  W2 --> W3["WAVE_DISPLAY\n(Normals + Caustics + LUT)"]

  MODE -->|particles| P1["SoA CPU Integrator\nGalaxy / Curl / Boids / Vortex"]
  P1 --> P2["Dynamic VBO Upload\n(x, y, speedNorm)"]
  P2 --> P3["TRAIL_FADE + PARTICLE_VS/FS\n-> PARTICLE_DISPLAY (LUT)"]
```

---

## 3. Physics Solvers & Mathematical Models

### 3.1 2D Incompressible Navier-Stokes Fluid Dynamics

FluxLab solves the incompressible Euler/Navier-Stokes equations on a staggered-free collocated grid of resolution $N \in \{128, 256, 384\}$:

$$\frac{\partial \mathbf{u}}{\partial t} + (\mathbf{u} \cdot \nabla)\mathbf{u} = -\nabla p + \mathbf{f}_{\text{vort}} + \mathbf{f}_{\text{ext}}, \qquad \nabla \cdot \mathbf{u} = 0$$

Each simulation frame executes:
1. **External Forces & Brush Injection**: Applies Gaussian splats for four brush tools (`splat`, `vortex` tangential swirl, `repel` radial push, `erase` damping), optional ambient vortex emitters, and attractor forces.
2. **Vorticity Confinement**: Computes scalar curl $\omega = \frac{\partial v}{\partial x} - \frac{\partial u}{\partial y}$, normalizes the curl-magnitude gradient $\mathbf{N} = \frac{\nabla |\omega|}{\|\nabla |\omega|\| + \varepsilon}$, and injects $\mathbf{f}_{\text{vort}} = \epsilon_{\text{curl}} (\mathbf{N} \times \omega)$ to counteract numerical dissipation and preserve crisp eddies.
3. **Semi-Lagrangian Advection**: Traces backward characteristics $\mathbf{x}_{\text{prev}} = \mathbf{x} - \Delta t\,\mathbf{u}(\mathbf{x})$ with bilinear texture filtering and exponential dissipation.
4. **Helmholtz-Hodge Pressure Projection**: Evaluates velocity divergence $\nabla \cdot \mathbf{u}$, warm-starts damped pressure, iterates the Jacobi Poisson solver $\nabla^2 p = \nabla \cdot \mathbf{u}$ for `pressureIterations` ($8\text{--}40$) passes, and subtracts $\nabla p$ to enforce $\nabla \cdot \mathbf{u} \approx 0$.
5. **Dye Advection & HDR Post-Processing**: Advects density/color/energy channels, extracts bright highlights via `FLUID_BLOOM_PREFILTER_FS`, applies two-pass separable Gaussian blur (`bloomA`/`bloomB`), maps luminance through the 256×1 palette LUT, and finishes with ACES filmic tone mapping (`acesToneMap`).

### 3.2 Gray-Scott Reaction-Diffusion

Models two coupled diffusing chemical species $U$ (feed substrate) and $V$ (autocatalyst) over a periodic domain:

$$\frac{\partial U}{\partial t} = D_u \nabla^2 U - U V^2 + f(1 - U), \qquad \frac{\partial V}{\partial t} = D_v \nabla^2 V + U V^2 - (f + k)V$$

- Uses a **9-point isotropic Laplacian stencil** (cardinal weights `0.2`, diagonal weights `0.05`, center `-1.0`) to eliminate grid-axis anisotropy.
- Runs `stepsPerFrame` ($2\text{--}16$) GPU substeps per display frame for responsive morphogenesis across Pearson regimes (mitosis, labyrinth ridges, bioluminescent spots).
- The CPU reference solver (`CpuReactionGrid`) automatically subdivides micro-steps whenever $\max(D_u, D_v) \cdot 1.6 > 0.85$ to guarantee monotone explicit stability.

### 3.3 Shallow-Water Wave Tank

Solves the damped 2D acoustic / shallow-water heightfield wave equation:

$$h^{n+1}_{i,j} = \gamma \left(2 h^n_{i,j} - h^{n-1}_{i,j} + c^2 \nabla^2_5 h^n_{i,j}\right)$$

- Enforces the **2D 5-point stencil Courant-Friedrichs-Lewy (CFL) stability condition** $c^2 < 0.5$ both in `validator.ts` (`waveSpeed` bounded to `[0.05, 0.48]`) and at runtime.
- Reconstructs surface normals from finite-difference height gradients in `WAVE_DISPLAY_FS` to compute refractive specular caustics modulated by `causticStrength`.

### 3.4 100K-Particle Swarm Engine

Supports up to 100,000 live particles stored in cache-friendly **Structure-of-Arrays (`Float32Array`)** buffers (`px`, `py`, `vx`, `vy`) packed into an interleaved `[x, y, speedNorm]` VBO (`PARTICLE_VS` / `PARTICLE_FS`) composited onto ping-pong motion-trail framebuffers (`trailFbo`, `TRAIL_FADE_FS`):

- **`galaxy`**: Softened inverse-square gravitational pull toward configurable attractors with prograde frame-dragging that sustains logarithmic spiral arms.
- **`curl`**: Exact divergence-free 2D velocity field derived analytically from a 3-octave rotated streamfunction $\psi(x, y, t)$ where $(v_x, v_y) = (\partial\psi/\partial y, -\partial\psi/\partial x)$.
- **`boids`**: $O(N)$ uniform spatial-hash grid (`32×20` GPU studio / `24×24` headless CPU) aggregating cell centroids and mean velocities for Reynolds separation, alignment, and cohesion around attractor beacons.
- **`vortex`**: Combined radial confinement and strong tangential swirl around attractors perturbed by curl turbulence.

---

## 4. Headless CPU Solvers & Reproducible CLI Metrics

`src/core/fluidMath.ts` and `src/core/particleSystem.ts` provide deterministic, zero-GPU reference implementations (`CpuFluidGrid`, `CpuReactionGrid`, `CpuWaveGrid`, `ParticleEngine`) orchestrated by `runHeadlessSimulation(config, steps)`:

| Mode | CPU Solver | Deterministic Seed | Reported Physics Metrics |
| --- | --- | --- | --- |
| `fluid` | `CpuFluidGrid` | Opposing shear jets | `kineticEnergy`, `maxSpeed`, `meanDye`, `meanDivergence` |
| `reaction` | `CpuReactionGrid` | `mulberry32(1337)` nuclei | `meanU`, `meanV`, `patternVariance` |
| `waves` | `CpuWaveGrid` | Attractors / `mulberry32(9001)` | `waveEnergy`, `maxAmplitude` |
| `particles` | `ParticleEngine` | `createMulberry32(42)` | `count`, `meanSpeed`, `spread` |

Because every headless solver uses deterministic Mulberry32 seeding and bounded floating-point clamps, `fluxlab simulate` and `fluxlab benchmark` produce reproducible numerical telemetry in CI pipelines and automated parameter sweeps.

---

## 5. Configuration Schema, Validation & Portability

Every experiment is represented by a single versioned `SimulationConfig` (`version: 1`):

- **Schema & Physics Validator (`src/core/validator.ts`)**: Produces typed `ValidationDiagnostic[]` entries with `error` vs. `warning` severities. Rejects non-finite numbers, invalid modes/palettes, integer violations, out-of-range solver bounds, and CFL-violating wave speeds ($c^2 \ge 0.5$); warns on non-standard fluid resolutions, high time scales, $D_v \ge D_u$ in Gray-Scott, or unusually large attractor forces.
- **URL Hash & JSON Codec (`src/core/serialization.ts`)**: Implements a self-contained ES2022 UTF-8 and base64url encoder/decoder (zero reliance on browser `atob`/`btoa` or Node `Buffer`) so shareable studio links (`#...`) and `.fluxlab.json` files round-trip identically in any runtime.
- **Undo/Redo History (`src/core/history.ts`)**: Pure functional 50-entry immutable history stack (`createHistory`, `pushHistory`, `undoHistory`, `redoHistory`) driving `Ctrl+Z` / `Ctrl+Shift+Z` inside `useFluxStore.ts`.

---

## 6. Studio UI & Export Pipeline

- **State Management (`src/store/useFluxStore.ts`)**: Zustand store holding active `SimulationConfig`, immutable history, brush tool, playback state, live telemetry (`fps`, `frameMs`, viewport dimensions, grid/particle readout), modals, and toast notifications. Initializes from `window.location.hash` if a valid encoded config is present, falling back to `neon-vortex-smoke`.
- **Interactive Viewport (`src/components/SimulationCanvas.tsx`)**: Mounts `FluxWebGL2Engine`, tracks resize events via `ResizeObserver`, renders a dynamic circular brush-radius ring cursor, captures pointer drag deltas into `engine.pointerSplat()`, and displays a graceful recovery card on WebGL2 initialization errors.
- **Export Studio (`src/export/exportManager.ts` & `src/components/ExportModal.tsx`)**:
  - **Lossless PNG**: Direct `canvas.toBlob('image/png')` with `toDataURL` fallback.
  - **60 FPS WebM Video Loop**: `canvas.captureStream(60)` piped into `MediaRecorder` preferring `video/webm;codecs=vp9` → `vp8` → `video/webm` at 8 Mbps with real-time progress reporting.
  - **Portable `.fluxlab.json`**: Validated JSON export and drag/file-picker import.
- **Context Lifecycle**: `FluxWebGL2Engine` handles `webglcontextlost` and `webglcontextrestored` events cleanly and releases every shader program, texture, FBO, VAO, and VBO inside `dispose()`.
