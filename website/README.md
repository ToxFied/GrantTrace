# GrantTrace documentation site

The Fumadocs app renders the Markdown and MDX files in `../docs`. The landing
page runs GrantTrace's own code from `../src` in the browser and reads
`../case-studies/results.json`, so install both sets of dependencies.

```bash
pnpm --dir .. install --frozen-lockfile
pnpm install --frozen-lockfile
pnpm dev
```

From the repository root, the equivalent command is `pnpm docs:dev`.

Create a production export with:

```bash
pnpm build
```

The production site is deployed through `.github/workflows/docs-pages.yml`:

- Documentation: <https://toxfied.github.io/GrantTrace/docs/>
- Landing page and playground: <https://toxfied.github.io/GrantTrace/>

The static export uses the `/GrantTrace` repository base path whenever
`GITHUB_ACTIONS=true`.
