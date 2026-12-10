const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const files = [
  'build-extension.sh', 'manifest.json', 'popup.html', 'popup.js',
  'content.js', 'background.js', 'shared.js',
  'icon16.png', 'icon32.png', 'icon48.png', 'icon128.png',
];

for (const includeDocs of [false, true]) {
  test(`build ${includeDocs ? 'includes' : 'does not require'} optional documentation`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ado-redirector-build-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const file of files) {
      fs.copyFileSync(path.join(root, file), path.join(dir, file));
    }
    if (includeDocs) {
      fs.writeFileSync(path.join(dir, 'README.md'), 'readme');
      fs.writeFileSync(path.join(dir, 'LICENSE'), 'license');
    }

    execFileSync('bash', ['build-extension.sh'], { cwd: dir });
    const version = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;
    const chrome = path.join(dir, 'dist', `ado-to-github-redirector-chrome-v${version}.zip`);
    const edge = path.join(dir, 'dist', `ado-to-github-redirector-edge-v${version}.zip`);
    assert.deepEqual(fs.readFileSync(chrome), fs.readFileSync(edge));
    const entries = execFileSync('unzip', ['-Z1', chrome], { encoding: 'utf8' }).trim().split('\n');
    for (const file of ['README.md', 'LICENSE']) {
      assert.equal(entries.includes(file), includeDocs);
      if (includeDocs) {
        assert.equal(execFileSync('unzip', ['-p', chrome, file], { encoding: 'utf8' }),
          fs.readFileSync(path.join(dir, file), 'utf8'));
      }
    }
  });
}
