# effect-decider

Single-package TypeScript library providing typed `decide` / `evolve` tables for Effect.

## Commands

- `npm run format` — format files with `oxfmt`
- `npm run format:check` — verify formatting
- `npm run lint` — lint with `oxlint` (type-aware)
- `npm run lint:effect` — run `@effect/tsgo` diagnostics
- `npm run check` — typecheck `src/`, `test/`, and `typetest/` (`tsc --noEmit`)
- `npm run test` — run unit tests (`vitest run`)
- `npm run test-types` — run type tests (`tstyche`)
- `npm run test:readme` — compile every `ts` code block in `README.md`
- `npm run build` — emit ESM JS, `.d.ts`, and sourcemaps into `dist/`
- `npm run test:package` — run `publint`, pack tarball, install in a clean consumer project, run in plain Node, and typecheck with `skipLibCheck: false` under both `nodenext` and `bundler`
- `npm run verify` — run every check above in order

## Code rules

- ESM only (`"type": "module"`). Relative imports use `.ts` extensions; `tsconfig.build.json` rewrites them to `.js` with `rewriteRelativeImportExtensions`.
- Strict TypeScript with `exactOptionalPropertyTypes: true` and `erasableSyntaxOnly: true`. Keep `src/` free of Node globals (`types: []`).
- Pin `devDependencies` to exact versions in `package.json`. Never install with `--force` or `--legacy-peer-deps`.
- Keep runtime behavior covered in `test/` (`@effect/vitest`) and type-level guarantees covered in `typetest/` (`tstyche`).
- Run `npm run verify` before committing.

## Release

Releases are published by hand: raise `version`, commit, run `npm publish` (it runs `npm run verify` first through `prepublishOnly`), tag the commit `v<version>` and push the tag, then create a GitHub Release with short notes covering what is new and what breaks.
