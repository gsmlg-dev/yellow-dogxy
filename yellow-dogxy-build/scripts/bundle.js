import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

if (typeof Bun === 'undefined' || !Bun.build) {
  console.error('bundle.js must be run with bun');
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const workspaceEntries = {
  'yellow-dogxy-pac': path.join(repoRoot, 'yellow-dogxy-pac/index.js'),
  'yellow-dogxy-target': path.join(repoRoot, 'yellow-dogxy-target/index.js')
};

// Browser-field shims point at globals that existed when each file was a
// separate classic script. One ES module graph should use the packages.
function workspacePlugin() {
  return {
    name: 'yellowdogxy-workspace',
    setup(build) {
      build.onResolve({filter: /^(yellow-dogxy-pac|yellow-dogxy-target)$/}, args => ({
        path: workspaceEntries[args.path]
      }));
    }
  };
}

export async function bundle({entry, outfile, format, splitting = false}) {
  const release = process.env.BUILD === 'release';
  const result = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    define: {
      'process.env.BUILD': JSON.stringify(process.env.BUILD || 'development'),
      UglifyJS_NoUnsafeEval: 'true'
    },
    minifySyntax: release,
    format,
    splitting,
    ...(splitting && {
      outdir: path.dirname(outfile),
      naming: {entry: path.basename(outfile), chunk: 'chunks/[hash].[ext]'},
      minify: release
    }),
    sourcemap: 'none',
    packages: 'bundle',
    plugins: [workspacePlugin()]
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log.message || String(log));
    throw new Error('Failed to bundle ' + entry);
  }
  if (splitting) return;
  if (result.outputs.length !== 1) {
    throw new Error('Expected one output for ' + entry + ', got ' + result.outputs.length);
  }
  fs.mkdirSync(path.dirname(outfile), {recursive: true});
  fs.writeFileSync(outfile, await result.outputs[0].text());
  console.log('wrote ' + outfile);
}
