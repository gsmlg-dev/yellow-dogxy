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

`bun run build` writes the unpacked extension to `yellow-dogxy-extension/build/`.
`bun run release` writes `yellow-dogxy-extension/release.zip`.

## License

GPLv3. See [COPYING](COPYING).
