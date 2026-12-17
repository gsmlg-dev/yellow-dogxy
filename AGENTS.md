# Repository Guidelines

YellowDogxy is a Manifest V3 browser extension that selects proxies using profiles, rules, and proxy auto-configuration (PAC) scripts.

## Project Structure

- `yellow-dogxy-pac/src/` handles conditions, rule lists, profiles, and PAC generation.
- `yellow-dogxy-target/src/` manages options, storage, and synchronization.
- `yellow-dogxy-web/` uses TypeScript, native DOM APIs, and Duskmoon Web. Settings live in `src/options/`, the toolbar popup in `src/popup/`, shared controls and services in `src/shared/`, and images in `img/`.
- `yellow-dogxy-extension/` contains browser integrations in `src/module/`, the service worker in `src/js/`, and the source manifest in `overlay/manifest.json`.
- `yellow-dogxy-locales/` holds translation catalogs in `<locale>/LC_MESSAGES/yellow-dogxy-web.po`.
- `yellow-dogxy-build/` coordinates workspace scripts and bundling. Both web and extension builds replace their `build/` directories. Edit the source files directly.

## Build and Local Development

Run these commands from the repository root.

- `bun install` installs workspace dependencies.
- `bun run test` runs the PAC, target, extension, and web suites, including TypeScript checks.
- `bun run build` builds the web UI, then assembles the unpacked extension.
- `bun run release` rebuilds in release mode and uses the system `zip` command to create `yellow-dogxy-extension/release.zip`.

At `chrome://extensions/`, enable **Developer mode**, choose **Load unpacked**, and select `yellow-dogxy-extension/build/`. Rebuild and reload the extension after edits.

## Coding Style and Naming

Use two-space indentation, single quotes, and semicolons in JavaScript. Use `snake_case` filenames, `camelCase` functions, and `PascalCase` classes. Preserve each file’s module style. PAC and target use CommonJS, while `.mjs` entry points use ES modules. No lint or format script is configured.

## Testing Guidelines

Use Mocha and Chai, with Sinon for test doubles. Mirror module names in each workspace’s `test/` directory, such as `src/rule_list.js` and `test/rule_list.js`. Add regression cases for fixes. Run `bun run --cwd yellow-dogxy-pac test` to isolate PAC tests with the required `Europe/London` time zone.

CI sets no coverage threshold. Check popup and options changes manually in the unpacked extension.

## Commits and Pull Requests

Use short imperative subjects with a type and optional scope, such as `refactor(options): remove first-run guide tours`.

Follow `.github/PULL_REQUEST_TEMPLATE.md`. Classify the change, explain its purpose, and describe upgrade compatibility or surprising behavior. Link related issues when available and include screenshots for visible changes. Confirm CircleCI passes and prefer rebasing to resolve conflicts.
