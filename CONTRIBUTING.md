# Contributing

## Package Dependency Rules

- `@kitsy/coop-core` (`packages/core`) should avoid runtime dependencies beyond essential parsing/runtime utilities.
- `@kitsy/coop` (`packages/cli`) depends on `@kitsy/coop-core`.
- Other packages (`ai`, `ui`, `mcp`) can depend on `@kitsy/coop-core`.
- No circular dependencies between workspace packages.

## Branch Naming

- Use `feat/<short-topic>` for new features.
- Use `fix/<short-topic>` for fixes.
- Use `chore/<short-topic>` for tooling, docs, and maintenance changes.

## Adding A New Package

1. Create `packages/<name>/` with `package.json`, `tsconfig.json`, and `src/index.ts`.
2. Add `build` and `typecheck` scripts aligned with existing package conventions.
3. Ensure dependencies follow the rules above.
4. Run `pnpm build`, `pnpm typecheck`, `pnpm test`, and `pnpm lint`.
