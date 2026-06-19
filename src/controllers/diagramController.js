import { convertDiagramText, convertMarkdownFiles, convertRepositorySnapshot } from '../services/conversionService.js';
import { saveDiagramRun, findDiagramRun } from '../services/diagramRunService.js';
import { fetchMarkdownFromGithub } from '../services/githubService.js';
import { convertLocalFolder } from '../services/localFolderService.js';
import { extractSourceFacts } from '../services/sourceFactService.js';
import { HttpError } from '../utils/httpError.js';
import {
  normalizeContentFiles,
  normalizeDiagramRequest,
  normalizeFolderRequest,
  normalizeGithubRequest
} from '../utils/validation.js';

export async function createFromContent(req, res) {
  const { files, persist } = req.diagramRequest ?? {
    files: normalizeContentFiles(req.body || {}),
    persist: Boolean(req.body?.persist)
  };
  const result = buildResponse({ sourceType: 'content', files });
  const saved = persist ? await saveDiagramRun(result.persistence) : null;

  res.status(200).json({ ...result.body, id: saved?._id?.toString() });
}

export async function createFromDiagram(req, res) {
  const { diagram } = req.diagramRequest ?? normalizeDiagramRequest(req.body || {});
  const conversion = convertDiagramText(diagram);

  res.status(200).json({
    sourceType: 'diagram',
    files: [{ path: '<diagram>', bytes: Buffer.byteLength(diagram, 'utf8') }],
    ...conversion
  });
}

export async function createFromGithub(req, res) {
  const { repoUrls, branch, paths, includeAllMd, persist } = req.diagramRequest ?? normalizeGithubRequest(req.body || {});

  const results = await Promise.all(repoUrls.map(async (repoUrl) => {
    return fetchMarkdownFromGithub({
      repoUrl,
      branch,
      paths,
      includeAllMd
    });
  }));

  const repositories = results.map((github, index) => {
    const repository = `${github.owner}/${github.repo}`;
    return {
      repository,
      repoUrl: repoUrls[index],
      branch: github.branch,
      role: inferRepositoryRole(github.files, github.entries, repository)
    };
  });
  const shouldNamespace = results.length > 1;
  const mergedFiles = results.flatMap((github) => namespaceFiles(github, shouldNamespace));
  const mergedEntries = results.flatMap((github) => namespaceEntries(github, shouldNamespace));
  const repository = results.map((github) => `${github.owner}/${github.repo}`).join(', ');
  const repoUrl = repoUrls.join(', ');

  const result = buildResponse({
    sourceType: 'github',
    repoUrl,
    branch: results[0]?.branch,
    files: mergedFiles,
    entries: mergedEntries,
    repository,
    repositories
  });
  const saved = persist ? await saveDiagramRun(result.persistence) : null;

  res.status(200).json({ ...result.body, id: saved?._id?.toString() });
}

export async function createFromFolder(req, res) {
  const { folderPath } = req.diagramRequest ?? normalizeFolderRequest(req.body || {});
  const result = await convertLocalFolder(folderPath);
  res.status(200).json(result);
}

export async function getRun(req, res) {
  const run = await findDiagramRun(req.params.id);
  if (!run) throw new HttpError(404, 'Diagram run not found');
  res.status(200).json(run);
}

function namespaceFiles(github, shouldNamespace) {
  if (!shouldNamespace) return github.files;
  const prefix = `${github.owner}/${github.repo}`;
  return github.files.map((file) => ({
    ...file,
    path: `${prefix}/${file.path}`
  }));
}

function namespaceEntries(github, shouldNamespace) {
  if (!shouldNamespace) return github.entries;
  const prefix = `${github.owner}/${github.repo}`;
  return github.entries.map((entry) => ({
    ...entry,
    path: `${prefix}/${entry.path}`
  }));
}

function inferRepositoryRole(files, entries, repository) {
  const paths = [
    repository,
    ...files.map((file) => file.path),
    ...entries.map((entry) => entry.path)
  ].filter(Boolean).map((value) => String(value).toLowerCase());
  const text = files.map((file) => file.content).join('\n').toLowerCase();

  const backendScore = scoreMatches(paths, text, [
    /(^|[/\\])[^/\\]*backend[^/\\]*([/\\]|$)/,
    /(^|[/\\])(backend|server|api|routes?|controllers?|models?|schemas?|middleware)([/\\]|$)/,
    /\.(controller|route|model|schema|service)\.[cm]?[jt]sx?$/,
    /\b(express|fastify|koa|nestjs|mongoose|prisma|sequelize|controller|middleware|schema)\b/
  ]);
  const frontendScore = scoreMatches(paths, text, [
    /(^|[/\\])[^/\\]*(frontend|front-end)[^/\\]*([/\\]|$)/,
    /(^|[/\\])(frontend|client|web|ui|pages|components|views)([/\\]|$)/,
    /\.(jsx|tsx|vue|svelte)$/,
    /\b(react|vite|next\.js|component|jsx|tsx|tailwind|browser|dom)\b/
  ]);

  if (backendScore > frontendScore) return 'backend';
  if (frontendScore > backendScore) return 'frontend';
  return 'fullstack';
}

function scoreMatches(paths, text, patterns) {
  return patterns.reduce((score, pattern) => {
    const pathHits = paths.filter((path) => pattern.test(path)).length;
    pattern.lastIndex = 0;
    const textHit = pattern.test(text) ? 2 : 0;
    pattern.lastIndex = 0;
    return score + pathHits + textHit;
  }, 0);
}

function buildResponse({ sourceType, repoUrl = null, branch = null, files, entries = [], repository = null, repositories = [] }) {
  const conversion = entries.length > 0
    ? convertRepositorySnapshot({ files, entries, rootLabel: repository ?? repoUrl ?? '<repository>' })
    : convertMarkdownFiles(files);
  const fileSummaries = files.map((file) => ({ path: file.path, bytes: Buffer.byteLength(file.content, 'utf8') }));

  const body = {
    sourceType,
    repoUrl,
    branch,
    repository,
    repositories,
    sourceFacts: extractSourceFacts(files),
    files: fileSummaries,
    entries: entries.map((entry) => ({ path: entry.path, kind: entry.kind, size: entry.size })),
    ...conversion
  };

  return {
    body,
    persistence: {
      ...body,
      files
    }
  };
}
