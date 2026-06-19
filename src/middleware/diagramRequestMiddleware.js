import {
  normalizeContentFiles,
  normalizeDiagramRequest,
  normalizeFolderRequest,
  normalizeGithubRequest
} from '../utils/validation.js';

function attachDiagramRequest(normalize) {
  return (req, res, next) => {
    try {
      req.diagramRequest = normalize(req.body || {});
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const validateContentRequest = attachDiagramRequest((body) => ({
  files: normalizeContentFiles(body),
  persist: Boolean(body?.persist)
}));

export const validateDiagramRequest = attachDiagramRequest(normalizeDiagramRequest);
export const validateFolderRequest = attachDiagramRequest(normalizeFolderRequest);
export const validateGithubRequest = attachDiagramRequest(normalizeGithubRequest);
