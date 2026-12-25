# Security Policy

## Supported Versions

FluxLab follows semantic versioning. Security fixes are applied to the latest minor release of the active major version:

| Version | Supported |
| ------- | --------- |
| 1.x     | Yes       |
| < 1.0   | No        |

## Security Architecture

FluxLab is designed to be **local-first** and **privacy-preserving**:

- **Zero backend / zero telemetry**: All WebGL2 simulations, shader passes, audio-free particle solvers, and PNG/JSON exports execute entirely in the user's browser or local Node.js runtime.
- **Zero-dependency CLI**: The standalone `fluxlab` CLI (`cli/index.ts`) relies strictly on Node.js built-in modules (`node:fs`, `node:path`, `node:process`) plus the local `src/core/` TypeScript modules.
- **Strict schema validation**: Imported `.fluxlab.json` simulation presets are parsed defensively and validated against bounded numeric ranges before reaching GPU buffers or headless CPU solvers.
- **No dynamic code execution**: FluxLab never calls `eval`, `new Function`, or untrusted remote script loaders.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, malformed `.fluxlab.json` inputs causing unbounded memory allocation, prototype pollution, XSS in preset metadata, or GPU resource exhaustion issues), please **do not** open a public GitHub issue.

Instead, report it privately via GitHub's Private Vulnerability Reporting feature:

1. Navigate to `https://github.com/eddgd357/fluxlab/security/advisories/new`.
2. Provide a concise description of the issue, affected version, reproduction steps, and potential impact.
3. Include a minimal `.fluxlab.json` file or CLI command if applicable.

## Response Timeline

- **Acknowledgment**: Within 72 hours of submission.
- **Triage & Severity Assessment**: Within 7 calendar days.
- **Remediation & Coordinated Disclosure**: Security patches are prioritized and released with clear changelog notes once verified.
