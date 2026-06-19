import { HttpError } from '../utils/httpError.js';

const markdownCandidates = ['AGENTS.md', 'CODEX.md', 'GEMINI.md', 'CLAUDE.md', 'README.md'];
const ignoredTreeParts = new Set([
  '.git',
  '.next',
  '.nuxt',
  '.turbo',
  '.vite',
  'build',
  'coverage',
  'diagrams',
  'dist',
  'node_modules',
  'out',
  'target'
]);
const readableExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.md']);
const maxReadableFiles = 180;
const maxReadableBytes = 90_000;

export function parseGitHubRepoUrl(repoUrl) {
  const url = new URL(repoUrl);
  if (url.hostname !== 'github.com') {
    throw new HttpError(400, 'Only github.com repository URLs are supported');
  }
  const [owner, repo] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo) {
    throw new HttpError(400, 'GitHub URL must include owner and repository');
  }
  return { owner, repo: repo.replace(/\.git$/, '') };
}

async function githubFetch(url) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'md-diagram-webapp'
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new HttpError(response.status, `GitHub request failed: ${response.status}`);
  return response;
}

async function githubFetchJson(url) {
  const response = await githubFetch(url);
  return response.json();
}

function isIgnoredTreePath(filePath) {
  return filePath.split('/').some((part) => part.startsWith('.') || ignoredTreeParts.has(part));
}

function shouldDescendContentsDir(filePath) {
  const parts = filePath.split('/');
  const name = parts.at(-1)?.toLowerCase() || '';
  if (parts.length <= 2) return true;
  return [
    'api',
    'app',
    'client',
    'component',
    'components',
    'config',
    'configs',
    'context',
    'controllers',
    'db',
    'hooks',
    'middleware',
    'models',
    'modules',
    'pages',
    'routes',
    'schemas',
    'server',
    'services',
    'src',
    'utils',
    'web'
  ].includes(name);
}

async function fetchContentsTree(owner, repo, branch, dirPath = '', depth = 0, tree = []) {
  if (depth > 6 || tree.length >= 220) return tree;
  const pathPart = dirPath ? `/${dirPath.split('/').map(encodeURIComponent).join('/')}` : '';
  let items;
  try {
    items = await githubFetchJson(`https://api.github.com/repos/${owner}/${repo}/contents${pathPart}?ref=${encodeURIComponent(branch)}`);
  } catch (error) {
    if (tree.length > 0 && error.status === 403) return tree;
    throw error;
  }
  const list = Array.isArray(items) ? items : [items];

  for (const item of list) {
    if (!item?.path || isIgnoredTreePath(item.path)) continue;
    tree.push({
      path: item.path,
      type: item.type === 'dir' ? 'tree' : 'blob',
      size: item.size ?? 0
    });
    if (item.type === 'dir' && shouldDescendContentsDir(item.path)) {
      await fetchContentsTree(owner, repo, branch, item.path, depth + 1, tree);
    }
    if (tree.length >= 220) break;
  }

  return tree;
}

function extensionOf(filePath) {
  const index = filePath.lastIndexOf('.');
  return index === -1 ? '' : filePath.slice(index).toLowerCase();
}

function toTreeEntries(tree) {
  const entries = [];
  for (const item of tree) {
    if (!item.path || isIgnoredTreePath(item.path)) continue;
    entries.push({
      path: item.type === 'tree' ? `${item.path}/` : item.path,
      kind: item.type === 'tree' ? 'dir' : 'file',
      size: item.size ?? 0,
      depth: item.path.split('/').length - 1
    });
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

function selectReadableTreeFiles(tree, includeAllMd) {
  const eligible = [];
  const markdownNames = new Set(markdownCandidates.map((name) => name.toLowerCase()));

  for (const item of tree) {
    if (item.type !== 'blob' || !item.path || isIgnoredTreePath(item.path)) continue;
    if ((item.size ?? 0) > maxReadableBytes) continue;

    const name = item.path.split('/').at(-1).toLowerCase();
    const ext = extensionOf(item.path);
    const isAgentMarkdown = markdownNames.has(name) || item.path.toLowerCase().endsWith('/project.md');
    const shouldRead = isAgentMarkdown || (includeAllMd && ext === '.md') || readableExtensions.has(ext);
    if (!shouldRead) continue;

    eligible.push(item);
  }

  return eligible
    .sort((a, b) => sourcePriority(a.path) - sourcePriority(b.path) || a.path.localeCompare(b.path))
    .slice(0, maxReadableFiles);
}

function sourcePriority(filePath) {
  const lower = filePath.toLowerCase();
  if (/\/?(agents|codex|gemini|claude|readme|project)\.md$/.test(lower)) return 0;
  if (/(^|\/)(src|app|pages?|components?|component|views?|screens)(\/|$)/.test(lower) && /\.(jsx|tsx)$/.test(lower)) return 1;
  if (/(^|\/)(api|services?|utils|hooks)(\/|$)/.test(lower) && /\.(js|jsx|ts|tsx|mjs|cjs)$/.test(lower)) return 2;
  if (/(^|\/)(routes?|controllers?|middleware|models?|schemas?|modules)(\/|$)/.test(lower) && /\.(js|ts|mjs|cjs)$/.test(lower)) return 3;
  if (/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(lower)) return 4;
  if (lower.endsWith('.json')) return 5;
  return 6;
}

async function fetchRawFile(owner, repo, branch, filePath) {
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
  const response = await fetch(rawUrl, {
    headers: { 'User-Agent': 'md-diagram-webapp' }
  });
  if (!response.ok) return null;
  return response.text();
}

export async function fetchRepositoryMarkdown(repoUrl, options = {}) {
  const { owner, repo } = parseGitHubRepoUrl(repoUrl);
  const repoInfo = await githubFetchJson(`https://api.github.com/repos/${owner}/${repo}`);
  const branch = options.branch || repoInfo.default_branch;
  let tree = [];

  try {
    const treeData = await githubFetchJson(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
    tree = Array.isArray(treeData.tree) ? treeData.tree : [];
  } catch (error) {
    if (error.status !== 504 && error.status !== 502 && error.status !== 503) throw error;
    tree = await fetchContentsTree(owner, repo, branch);
  }

  const entries = toTreeEntries(tree);
  const files = [];

  for (const item of selectReadableTreeFiles(tree, Boolean(options.includeAllMd))) {
    const content = await fetchRawFile(owner, repo, branch, item.path);
    if (content !== null) files.push({ path: item.path, content });
  }

  if (files.length === 0) {
    throw new HttpError(404, 'No readable Markdown or source files found');
  }
  return { owner, repo, branch, files, entries, defaultBranch: repoInfo.default_branch };
}

export async function fetchMarkdownFromGithub({ repoUrl, branch = null, includeAllMd = false }) {
  return fetchRepositoryMarkdown(repoUrl, { branch, includeAllMd });
}
