# Changelog

All notable changes to **FluxLab** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-25

### Added

- **Multi-Physics WebGL2 GPGPU Engine**:
  - Real-time 2D **Navier-Stokes fluid dynamics** solver with semi-Lagrangian advection, curl/vorticity confinement, Jacobi pressure projection, divergence-free velocity projection, ambient auto-emitters, and HDR bloom post-processing.
  - **Gray-Scott reaction-diffusion** solver supporting customizable feed (`f`) and kill (`k`) rates, differential diffusion (`diffU`, `diffV`), multi-substep integration, and interactive chemical painting.
  - **Shallow-water wave tank** heightfield PDE solver with surface normal reconstruction, specular caustic lighting, and ambient raindrop ripples.
  - **100K-particle GPU/CPU dynamics engine** supporting `galaxy`, `curl`, `boids`, and `vortex` behaviors with interactive gravity attractors and additive motion trails.
- **Scientific & Artistic Color Palettes**:
  - 8 perceptually tuned color ramps: `inferno`, `plasma`, `viridis`, `cyber`, `biolum`, `thermal`, `aurora`, and `monochrome`.
- **12 Curated Multi-Physics Presets**:
  - Built-in gallery spanning all four simulation modes with instant switching, search/filtering, and `.fluxlab.json` import/export.
- **Interactive Studio Interface**:
  - Floating darkroom HUD with collapsible parameter inspector, mode switcher, interactive brush tools (`splat`, `vortex`, `repel`, `erase`), live telemetry overlay, PNG snapshot export, keyboard shortcuts, and responsive WebGL2 canvas.
- **Standalone Zero-Dependency Node.js CLI (`fluxlab`)**:
  - Subcommands: `help`, `presets`, `validate`, `inspect`, `simulate`, and `benchmark`.
  - Structured `--json` output mode for CI pipelines, automated parameter sweeps, and reproducible headless physics metrics.
- **Headless CPU Simulation & Automated Test Suite**:
  - Deterministic headless solvers reporting kinetic energy, divergence, pattern variance, wave energy, particle spread, and runtime milliseconds.
  - Comprehensive Vitest test suite covering palettes, presets, serialization/validation, headless physics kernels, and compiled CLI execution.
- **Open-Source Documentation & CI/CD**:
  - Architecture documentation, contributor guidelines, Code of Conduct, Security Policy, GitHub issue/PR templates, CI validation workflow, and GitHub Pages deployment workflow.
