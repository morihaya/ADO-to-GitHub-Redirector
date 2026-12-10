// Shared logic for ADO to GitHub Redirector.
// Loaded by the service worker (importScripts), the popup (script tag),
// and the content script (listed before content.js in the manifest).

const DEFAULT_SETTINGS = {
  adoOrg: '',
  githubOrg: '',
  // Comma-separated prefixes stripped from the ADO repository name when
  // building the GitHub URL (repos are often renamed e.g. "hoge" -> "moved_hoge"
  // after migration instead of being archived).
  excludeKeywords: 'moved_'
};

function getSettings() {
  return chrome.storage.sync.get(DEFAULT_SETTINGS);
}

function isADORepoUrl(url) {
  return parseAdoUrl(url) !== null;
}

function parseAdoUrl(adoUrl) {
  if (typeof adoUrl !== 'string') return null;

  try {
    const url = new URL(adoUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'dev.azure.com' ||
        url.port || url.username || url.password) return null;

    const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/_git\/([^/]+)(?:\/(.*))?$/);
    if (!match) return null;

    const [adoOrg, projectName, repoName] = match.slice(1, 4).map(decodeURIComponent);
    if ([adoOrg, projectName, repoName].some((part) => /[/\\\u0000-\u001f\u007f]/.test(part))) {
      return null;
    }
    return {
      adoOrg,
      projectName,
      repoName,
      isPullRequest: /^pullrequest(?:\/|$)/.test(match[4] || '')
    };
  } catch (error) {
    if (error instanceof TypeError || error instanceof URIError) return null;
    throw error;
  }
}

function isValidGitHubOrg(org) {
  return typeof org === 'string' && org.length <= 39 &&
    /^[a-z\d]+(?:-[a-z\d]+)*$/i.test(org);
}

// Strips the first matching excluded prefix from a repository name.
// `excludeKeywords` is a comma-separated list, e.g. "moved_, archived_".
function stripExcludedKeywords(repoName, excludeKeywords) {
  const keywords = (excludeKeywords || '')
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean);

  for (const keyword of keywords) {
    if (repoName.startsWith(keyword)) {
      return repoName.slice(keyword.length);
    }
  }
  return repoName;
}

function convertToGitHubUrl(adoUrl, settings) {
  const parsed = parseAdoUrl(adoUrl);
  if (!parsed || !settings || !isValidGitHubOrg(settings.githubOrg)) return null;

  const repoName = stripExcludedKeywords(parsed.repoName, settings.excludeKeywords);
  if (!repoName) return null;
  const repoUrl = `https://github.com/${settings.githubOrg}/${encodeURIComponent(`${parsed.projectName}-${repoName}`)}`;

  if (parsed.isPullRequest) {
    // Migrated PRs are typically closed on GitHub, so link to the closed PR list.
    return `${repoUrl}/pulls?q=is%3Aclosed+is%3Apr`;
  }
  return repoUrl;
}
