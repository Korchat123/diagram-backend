import { HttpError } from './httpError.js';

export function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

export function normalizeContentFiles(body) {
  if (Array.isArray(body.files)) {
    if (body.files.length === 0) throw new HttpError(400, 'files must contain at least one Markdown file');
    return body.files.map((file, index) => ({
      path: requireNonEmptyString(file?.path, `files[${index}].path`),
      content: requireNonEmptyString(file?.content, `files[${index}].content`)
    }));
  }

  if (typeof body.markdown === 'string') {
    return [
      {
        path: typeof body.filePath === 'string' && body.filePath.trim() ? body.filePath.trim() : '<stdin>',
        content: body.markdown
      }
    ];
  }

  throw new HttpError(400, 'Provide either files[] or markdown content');
}

export function normalizeDiagramRequest(body) {
  return {
    diagram: requireNonEmptyString(body?.diagram, 'diagram')
  };
}

export function normalizeFolderRequest(body) {
  return {
    folderPath: requireNonEmptyString(body?.folderPath, 'folderPath')
  };
}

export function normalizeGithubRequest(body) {
  const repoUrls = Array.isArray(body?.repoUrls)
    ? body.repoUrls.map((repoUrl) => requireNonEmptyString(repoUrl, 'repoUrls[]'))
    : typeof body?.repoUrl === 'string'
      ? [requireNonEmptyString(body.repoUrl, 'repoUrl')]
      : [];

  if (repoUrls.length === 0) {
    throw new HttpError(400, 'At least one repoUrl or repoUrls must be provided');
  }

  return {
    repoUrls,
    branch: typeof body?.branch === 'string' && body.branch.trim() ? body.branch.trim() : null,
    paths: Array.isArray(body?.paths) ? body.paths : [],
    includeAllMd: Boolean(body?.includeAllMd),
    persist: Boolean(body?.persist)
  };
}
