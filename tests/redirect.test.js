const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shared = fs.readFileSync(path.join(root, 'shared.js'), 'utf8');
const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const settings = { adoOrg: 'contoso', githubOrg: 'contoso-github', excludeKeywords: 'moved_, old_' };

function createContext(extras = {}) {
  const context = vm.createContext({ URL, TypeError, URIError, decodeURIComponent, ...extras });
  vm.runInContext(shared, context);
  return context;
}

test('converts repositories, renamed repositories, and pull request paths', () => {
  const { convertToGitHubUrl } = createContext();
  assert.equal(convertToGitHubUrl('https://dev.azure.com/contoso/Project/_git/Repo', settings),
    'https://github.com/contoso-github/Project-Repo');
  assert.equal(convertToGitHubUrl('https://dev.azure.com/contoso/Project/_git/moved_Repo/pullrequest/123', settings),
    'https://github.com/contoso-github/Project-Repo/pulls?q=is%3Aclosed+is%3Apr');
  assert.equal(convertToGitHubUrl('https://dev.azure.com/contoso/My%20Project/_git/old_My%20Repo?path=/pullrequest/1', settings),
    'https://github.com/contoso-github/My%20Project-My%20Repo');
});

test('rejects spoofed, malformed, and unsafe URLs and invalid destinations', () => {
  const { convertToGitHubUrl, isADORepoUrl } = createContext();
  for (const url of [
    'https://evil.example/https://dev.azure.com/contoso/Project/_git/Repo',
    'https://dev.azure.com.evil.example/contoso/Project/_git/Repo',
    'https://dev.azure.com@evil.example/contoso/Project/_git/Repo',
    'http://dev.azure.com/contoso/Project/_git/Repo',
    'https://dev.azure.com:444/contoso/Project/_git/Repo',
    'https://dev.azure.com/contoso/Project/_git/%2Fother',
    'https://dev.azure.com/contoso/Project/_git/%5Cother',
    'https://dev.azure.com/contoso/Project/_git/%00',
    'https://dev.azure.com/contoso/Project/_git/%zz',
    'https://dev.azure.com/contoso/Project/_git/',
  ]) {
    assert.equal(isADORepoUrl(url), false, url);
    assert.equal(convertToGitHubUrl(url, settings), null, url);
  }
  for (const githubOrg of ['evil.example/path', '<img src=x>', '-org', 'org--name', 'a'.repeat(40)]) {
    assert.equal(convertToGitHubUrl('https://dev.azure.com/contoso/Project/_git/Repo', { ...settings, githubOrg }), null);
  }
  assert.equal(convertToGitHubUrl('https://dev.azure.com/contoso/Project/_git/moved_', settings), null);
});

function popupFixture(savedSettings, tabs) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id, value: '', style: {}, textContent: '', innerHTML: '', listeners: {},
        addEventListener(event, callback) { this.listeners[event] = callback; },
        remove() {},
      });
    }
    return elements.get(id);
  }
  let onReady;
  const document = {
    getElementById: element,
    createElement() { return element('overlay'); },
    body: { appendChild() {} },
    addEventListener(event, callback) { if (event === 'DOMContentLoaded') onReady = callback; },
  };
  let stored;
  const chrome = {
    storage: { sync: {
      async get() { return savedSettings; },
      async set(value) { stored = value; },
    } },
    tabs: { async query() { return tabs; }, update() {} },
  };
  const context = createContext({
    document, chrome, window: { close() {} },
    setInterval() { return 1; }, clearInterval() {}, setTimeout() {},
  });
  vm.runInContext(popup, context);
  return { onReady, element, getStored: () => stored };
}

test('renders redirect destination as text and rejects invalid settings on save', async () => {
  const fixture = popupFixture(settings, [{ id: 1, url: 'https://dev.azure.com/contoso/Project/_git/Repo' }]);
  await fixture.onReady();
  assert.match(fixture.element('overlay').innerHTML, /<span id="redirectTarget"><\/span>/);
  assert.equal(fixture.element('redirectTarget').textContent, 'https://github.com/contoso-github/Project-Repo');
  fixture.element('githubOrg').value = '<img src=x>';
  await fixture.element('saveBtn').listeners.click();
  assert.equal(fixture.getStored(), undefined);
  assert.match(fixture.element('status').textContent, /valid GitHub organization/);
});

test('settings remain usable when no active tab is available', async () => {
  const fixture = popupFixture(settings, []);
  await fixture.onReady();
  await fixture.element('saveBtn').listeners.click();
  assert.equal(fixture.getStored().githubOrg, settings.githubOrg);
});
