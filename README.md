# immortal.run

Static website and documentation for [immortal](https://github.com/immortal/immortal) — *A \*nix cross-platform (OS agnostic) supervisor* — built with [Zola](https://www.getzola.org/).

Documentation lives as plain Markdown under `content/`, with no JavaScript build pipeline or external frameworks, so improving a page or adding an example takes a single Markdown edit.

## Preview locally

Install the pinned versions of Just and Zola with [mise](https://mise.jdx.dev/installing-mise.html):

```sh
mise trust
mise install
just run
```

The preview listens on all interfaces (default port 1111). If `mise` is not
activated in your shell, run `mise exec -- just run`.

## Check and build

```sh
just check
just build
```

The static site is written to `public/`.

## Contributing

- Documentation and example pages live in `content/docs/`, `content/examples/`, `content/install.md`, `content/architecture.md`, and `content/security.md`.
- Interactive SVG architecture diagrams live in `templates/index.html`, `templates/architecture.html`, and `static/diagrams.js`.
- Run `just check` before opening a pull request to verify internal links and markup.

## Publish with Cloudflare Pages

GitHub Actions builds the site with the versions in `mise.toml` using `just build`:

- Pushes to `main` publish `public/` to the `cf-pages` branch.
- Pushes to `develop` publish `public/` to the `preview` branch.

After the first publish, connect this repository to a Cloudflare Pages project:

1. Set the production branch to `cf-pages`.
2. Set the build command to `exit 0` and the build output directory to `/`.
3. Under preview branch controls, allow `preview`.
4. Add `immortal.run` under **Custom domains**.
