# YellowDogxy

YellowDogxy is a Manifest V3 browser extension for switching proxies. Profiles, rule lists, and PAC scripts choose which proxy a site uses.

## Development

Requires [Bun](https://bun.sh).

```bash
bun install
bun run test
bun run build
bun run release
```

`bun run build` writes the unpacked development extension to `yellow-dogxy-extension/build/`.
It keeps the development key and legacy migration tools.

`bun run release` rebuilds that directory for the Chrome Web Store, checks the permissions
and bundled pages, then writes `yellow-dogxy-extension/release.zip` using the system `zip` command.
Run `bun run build` again before reloading a development installation.

See the [release guide](docs/release.md) for GitHub Releases, Chrome Web Store review modes,
required settings and retrying the original ZIP.

## License

GPLv3. See [COPYING](COPYING).
