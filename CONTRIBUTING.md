# Contributing to FluxLab

Thank you for your interest in contributing to **FluxLab**! Whether you are refining a WebGL2 Navier-Stokes shader, tuning a Gray-Scott reaction-diffusion preset, improving CLI diagnostics, or polishing documentation, your contributions are warmly welcomed.

## Development Setup

### Prerequisites

- **Node.js** 20 or newer (Node.js 22 LTS recommended)
- **pnpm** 9 or newer (`corepack enable` or `npm install -g pnpm`)
- A browser with **WebGL2** support (Chrome, Edge, Firefox, or Safari) for interactive studio testing

### Local Installation

```bash
git clone https://github.com/eddgd357/fluxlab.git
cd fluxlab
pnpm install
```

### Everyday Commands

| Command | Description |
| --- | --- |
| `pnpm dev` | Launch the interactive Vite studio on `http://127.0.0.1:5175` |
| `pnpm typecheck` | Run strict TypeScript checking across `src/`, `cli/`, and `tests/` |
| `pnpm build:cli` | Compile the standalone Node.js CLI to `dist-cli/` |
| `pnpm cli -- help` | Run the CLI directly from TypeScript via `tsx` |
| `pnpm test` | Execute the Vitest unit and CLI integration test suite |
| `pnpm build` | Build the production web bundle into `dist/` |
| `pnpm preview` | Preview the production bundle locally on `http://127.0.0.1:4177` |

> **Important:** Always run `pnpm build:cli` before `pnpm test` so compiled CLI integration tests exercise your latest changes in `dist-cli/cli/index.js`.

## Project Conventions

### Code Style & Type Safety

- **Strict TypeScript**: `strict`, `noUnusedLocals`, `noUnusedParameters`, and `noFallthroughCasesInSwitch` are enabled across the project.
- **Pure English**: All source code, shader comments, preset descriptions, CLI output, and documentation must be written in clear, idiomatic English.
- **Zero External CLI Dependencies**: `cli/index.ts` must import only Node.js built-ins (`node:fs`, `node:path`, `node:process`) and relative modules under `../src/core/...`.
- **Portable Configuration**: Never commit hardcoded machine-specific paths, personal usernames, or secrets.

### Simulation & Preset Guidelines

- Keep all solver parameters strictly bounded and validated in `src/core/serialization.ts`.
- Ensure every built-in preset passes `validateConfig` with zero errors and runs deterministically in headless CPU simulation (`fluxlab simulate`).
- When modifying WebGL2 shaders, verify both floating-point (`EXT_color_buffer_float` / `EXT_color_buffer_half_float`) and fallback paths cleanly release GPU resources on dispose.

### Commit Messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(fluid): add adjustable vorticity confinement curve`
- `fix(cli): return exit code 1 on malformed JSON input`
- `docs(architecture): document ping-pong FBO lifecycle`
- `test(serialization): add boundary checks for wave speed`

## Pull Request Checklist

Before opening a pull request against `https://github.com/eddgd357/fluxlab`:

1. Create a focused feature or fix branch from `main`.
2. Run the full local verification pipeline:
   ```bash
   pnpm typecheck
   pnpm build:cli
   pnpm test
   pnpm build
   ```
3. Add or update unit tests in `tests/` for any new simulation physics, preset validation rules, or CLI subcommands.
4. Update `README.md`, `docs/ARCHITECTURE.md`, or `CHANGELOG.md` if user-facing behavior or architecture changes.
5. Fill out the Pull Request template completely, including screenshots for visual or UI changes.

## Community

Please review our [Code of Conduct](CODE_OF_CONDUCT.md) before participating in discussions, issues, or pull requests.
