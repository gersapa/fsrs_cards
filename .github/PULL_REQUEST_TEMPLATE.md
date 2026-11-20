## Summary

<!-- What changed, and why? Link the slice record or ADR. -->

## Verification

- [ ] Relevant tests and the production build pass.
- [ ] `pnpm docs:check` passes.
- [ ] `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py -q` passes.
- [ ] Generated documentation indexes are current (`pnpm docs:generate` when docs were added or moved).

## Documentation and help

- [ ] Every new or changed user-facing surface (panel, action menu, dialog, or shortcut)
      has a help topic and an in-context `?` or visible tip.
- [ ] `docs/help`, the `HelpTopic` union, and the owning architecture/product/testing/roadmap
      documents are updated.
- [ ] The help-coverage map in `apps/api/tests/architecture/test_help_coverage.py` covers any
      new panel or action menu.
- [ ] The change does not leave a documentation update for a later merge.
