## Summary

Provide a concise overview of what this pull request changes and why.

## Related Issue

Fixes #(issue)

## Type of Change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature (non-breaking change that adds functionality)
- [ ] Performance or physics solver optimization
- [ ] Documentation or workflow improvement
- [ ] Breaking change (schema, CLI contract, or public API change)

## Verification

Confirm that you ran the full verification suite locally:

- [ ] `pnpm typecheck` passes with zero errors
- [ ] `pnpm build:cli` compiles cleanly to `dist-cli/`
- [ ] `pnpm test` passes all unit and CLI tests
- [ ] `pnpm build` builds the production web studio cleanly
- [ ] Manual browser check in WebGL2 studio (for visual/UI/shader changes)

## Visual Evidence (if applicable)

Attach before/after screenshots or CLI output snippets for visual, shader, or UX changes.
