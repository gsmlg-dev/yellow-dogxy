const {expect} = require('chai');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const {validateInputs, verifyZip, releaseDigest, downloadRelease, sha256} = require('../scripts/release');

const version = '3.1.0';
const name = 'yellow-dogxy-3.1.0.zip';
const main = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'gsmlg-dev/yellow-dogxy',
  GITHUB_REPOSITORY_ID: '950999001',
  GITHUB_REPOSITORY_OWNER_ID: '65638344',
  VERSION: version,
  MODE: 'publish'
};

describe('release inputs', function() {
  it('only allows canonical three-part Chrome versions newer than the protected release', function() {
    for (const bad of ['3.0.1', '3.0.0', '0.0.0', '3.1', '3.1.0.0', '3.01.0', '65536.0.0',
      'v3.1.0', '3.1.0-rc1', '3.1.0\n', '3.1.0\nOTHER=1', '3.1.0;id']) {
      expect(() => validateInputs({...main, VERSION: bad})).to.throw(/version/i);
    }
    validateInputs({...main, VERSION: '65535.0.0'});
  });

  it('only permits GitHub-only releases from other branches and rejects tag dispatch', function() {
    const branch = {...main, GITHUB_REF: 'refs/heads/topic'};
    validateInputs({...branch, MODE: 'github-only'});
    for (const ref of ['refs/heads/topic', 'refs/heads/Main', 'refs/tags/main']) {
      expect(() => validateInputs({...main, GITHUB_REF: ref})).to.throw();
    }
    expect(() => validateInputs({...main, MODE: 'github-only', GITHUB_REF: 'refs/tags/v4'})).to.throw();
    expect(() => validateInputs({...main, MODE: 'github-only'}, true)).to.throw();
  });

  it('rejects foreign identities and invalid modes', function() {
    for (const change of [{GITHUB_REPOSITORY_ID: '1'}, {GITHUB_REPOSITORY_OWNER_ID: '1'},
      {GITHUB_REPOSITORY: 'fork/yellow-dogxy'}, {GITHUB_EVENT_NAME: 'pull_request'},
      {MODE: 'draft'}]) {
      expect(() => validateInputs({...main, ...change}, true)).to.throw();
    }
  });
});

describe('release workflows', function() {
  function workflow(file) {
    const input = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows', file));
    return JSON.parse(execFileSync('bun', ['--no-install', '-e',
      'console.log(JSON.stringify(Bun.YAML.parse(await Bun.stdin.text())))'], {input}));
  }

  const release = workflow('release.yml');
  const store = workflow('chrome-web-store.yml');

  it('passes the single version and selected mode to the same store workflow used for retry', function() {
    const inputs = release.on.workflow_dispatch.inputs;
    expect(Object.keys(inputs)).to.eql(['version', 'mode']);
    expect(inputs.mode.options).to.eql(['github-only', 'staged', 'publish']);
    expect(inputs.mode.default).to.equal('publish');
    expect(release.jobs.store.needs).to.equal('release');
    expect(release.jobs.store.uses).to.equal('./.github/workflows/chrome-web-store.yml');
    expect(release.jobs.store.with).to.eql({version: '${{ inputs.version }}', mode: '${{ inputs.mode }}'});
    expect(store.on.workflow_dispatch.inputs.mode.options).to.eql(['staged', 'publish']);
    expect(store.on.workflow_dispatch.inputs.mode.default).to.equal('publish');
    expect(Object.keys(store.on.workflow_call.inputs)).to.eql(['version', 'mode']);
    const steps = store.jobs.submit.steps;
    expect(steps.findIndex(s => s.id === 'zip')).to.be.below(steps.findIndex(s => s.id === 'auth'));
    expect(steps.find(s => s.id === 'zip').run).to.match(/release\.js download$/);
    expect(JSON.stringify(store)).not.to.match(/bun run release|bun install|gh release create|git push/);
  });

  it('passes only the two store ID secrets and exposes them only to the submission step', function() {
    const ids = {
      CWS_PUBLISHER_ID: '${{ secrets.CWS_PUBLISHER_ID }}',
      CWS_EXTENSION_ID: '${{ secrets.CWS_EXTENSION_ID }}'
    };
    expect(release.jobs.store.secrets).to.eql(ids);
    expect(store.on.workflow_call.secrets).to.eql({
      CWS_PUBLISHER_ID: {required: true}, CWS_EXTENSION_ID: {required: true}
    });
    const {package: build, release: publish} = release.jobs;
    const {guard, submit} = store.jobs;
    const {steps, ...job} = submit;
    expect(JSON.stringify([release.env, build, publish, guard, job, steps.slice(0, -1)])).not.to.match(/secrets\.CWS_/);
    const last = steps[steps.length - 1];
    expect(last.run).to.match(/chrome_web_store\.js$/);
    for (const key of Object.keys(ids)) expect(last.env[key]).to.equal(ids[key]);
  });

  it('isolates write permissions and pins external actions', function() {
    expect(release.jobs.package.permissions).to.eql({contents: 'read'});
    expect(release.jobs.release.permissions).to.eql({contents: 'write'});
    expect(store.jobs.submit.permissions).to.eql({contents: 'read', 'id-token': 'write'});
    expect(store.jobs.submit.concurrency).to.eql(release.jobs.release.concurrency);
    expect(store.jobs.submit.concurrency['cancel-in-progress']).to.equal(false);
    const auth = store.jobs.submit.steps.find(step => step.id === 'auth').with;
    expect(auth.token_format).to.equal('access_token');
    expect(auth.access_token_scopes).to.equal('https://www.googleapis.com/auth/chromewebstore');
    expect(auth.create_credentials_file).to.equal(false);
    for (const definition of [release, store]) {
      expect(definition.permissions).to.eql({});
      expect(JSON.stringify(definition)).not.to.match(/vars\.CWS_(PUBLISHER|EXTENSION)_ID/);
      for (const job of Object.values(definition.jobs)) {
        for (const step of job.steps || []) {
          if (step.uses) expect(step.uses).to.match(/@[a-f0-9]{40}$/);
          if (step.run) execFileSync('bash', ['-n', '-c', step.run]);
        }
      }
    }
  });

  it('runs the permissionless branch guard before the OIDC job', function() {
    expect(store.jobs.submit.needs).to.equal('guard');
    const guard = store.jobs.guard.steps[0].run;
    const check = changes => spawnSync('bash', ['-c', guard], {env: {...main, ...changes}}).status;
    expect(check({})).to.equal(0);
    for (const change of [{GITHUB_REF: 'refs/heads/Main'}, {GITHUB_REF: 'refs/tags/main'},
      {GITHUB_REPOSITORY_ID: '0'}, {GITHUB_REPOSITORY_OWNER_ID: '0'}, {GITHUB_EVENT_NAME: 'push'}]) {
      expect(check(change)).to.equal(1);
    }
  });
});

describe('GitHub Release ZIP', function() {
  const bot = {login: 'github-actions[bot]'};
  let dir, file, digest, asset, release, message;
  function pack(manifest) {
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    execFileSync('zip', ['-q', file, 'manifest.json'], {cwd: dir});
    return sha256(fs.readFileSync(file));
  }

  beforeEach(function() {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yellow-dogxy-release-'));
    file = path.join(dir, name);
    digest = pack({manifest_version: 3, version});
    asset = {name, state: 'uploaded', uploader: bot, digest: 'sha256:' + digest};
    release = {tag_name: 'v' + version, draft: false, prerelease: false, author: bot,
      published_at: '2026-01-01T00:00:00Z', assets: [asset]};
    message = 'chore(release): v3.1.0\n\nRelease-Ref: refs/heads/main\nRelease-ZIP-SHA256: ' + digest;
  });

  afterEach(function() {
    fs.rmSync(dir, {recursive: true});
  });

  it('binds the published asset to the main release commit and the actual ZIP', function() {
    expect(releaseDigest(release, version, message)).to.equal(digest);
    expect(verifyZip(file, version)).to.equal(digest);
    for (const change of [{tag_name: 'v3.1.1'}, {draft: true}, {prerelease: true}, {author: {}},
      {assets: []}, {assets: [asset, asset]}, {assets: [{...asset, uploader: {}}]},
      {assets: [{...asset, name: 'source.zip'}]}, {assets: [{...asset, state: 'new'}]},
      {assets: [{...asset, digest: 'sha256:' + '0'.repeat(64)}]}]) {
      expect(() => releaseDigest({...release, ...change}, version, message)).to.throw();
    }
    for (const bad of ['', message.replace('main', 'topic'), message.replace(version, '3.1.1')]) {
      expect(() => releaseDigest(release, version, bad)).to.throw();
    }
  });

  it('accepts only the independently verified pre-automation v3.0.2 release', function() {
    const commit = '94a2ebacd3122f5942d9fde6dcbeda0fdbc833bb';
    const original = '12a3c1c78fd56ab8568b69457e71d1e77cb9718ae33edca030f3eaecf4a5a787';
    const zip = {...asset, id: 926412505, name: 'yellow-dogxy-3.0.2.zip', digest: 'sha256:' + original};
    const legacy = {...release, id: 494157422, target_commitish: 'main', tag_name: 'v3.0.2', assets: [zip]};
    const check = (info, sha) => releaseDigest(info, '3.0.2', 'chore(release): v3.0.2', sha);
    expect(check(legacy, commit)).to.equal(original);
    expect(() => check(legacy, '0'.repeat(40))).to.throw();
    for (const change of [{id: 1}, {target_commitish: 'topic'}, {assets: [{...zip, id: 2}]},
      {assets: [{...zip, digest: 'sha256:' + digest}]}, {assets: [{...zip, uploader: {}}]}]) {
      expect(() => check({...legacy, ...change}, commit)).to.throw();
    }
    expect(() => releaseDigest(release, version, 'chore(release): v' + version, commit)).to.throw();
  });

  it('rejects corrupt, development and mismatched packages', function() {
    for (const manifest of [{manifest_version: 3, version: '3.0.1'}, {manifest_version: 2, version},
      {manifest_version: 3, version, key: 'dev'}]) {
      pack(manifest);
      expect(() => verifyZip(file, version)).to.throw();
    }
    fs.writeFileSync(file, 'invalid archive');
    expect(() => verifyZip(file, version)).to.throw();
  });

  it('requires tag ancestry, matching main and tag versions, and the original bytes on retry', function() {
    function retry({ancestor = true, tagVersion = version, mainVersion = version} = {}) {
      return downloadRelease(version, file, (program, args) => {
        if (program === 'git') {
          if (args[0] === 'merge-base') {
            expect(args).to.eql(['merge-base', '--is-ancestor', 'refs/tags/v3.1.0', 'refs/remotes/origin/main']);
            if (!ancestor) throw new Error('not on main');
            return '';
          }
          if (args.includes('--format=%H%n%B')) return 'a'.repeat(40) + '\n' + message;
          return JSON.stringify({version: args[1].startsWith('refs/tags/') ? tagVersion : mainVersion});
        }
        expect(program).to.equal('gh');
        if (args[0] === 'api') {
          expect(args[1]).to.equal('repos/gsmlg-dev/yellow-dogxy/releases/tags/v3.1.0');
          return JSON.stringify(release);
        }
        expect(args).to.eql(['release', 'download', 'v3.1.0', '--repo', main.GITHUB_REPOSITORY,
          '--pattern', name, '--output', file]);
      });
    }
    expect(retry()).to.equal(digest);
    for (const change of [{ancestor: false}, {tagVersion: '3.0.1'}, {mainVersion: '3.2.0'}]) {
      expect(() => retry(change)).to.throw();
    }
    pack({manifest_version: 3, version, description: 'changed bytes'});
    expect(() => retry()).to.throw(/SHA-256/);
  });
});
