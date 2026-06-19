import express from 'express';
import { createFromContent, createFromDiagram, createFromFolder, createFromGithub, getRun } from '../controllers/diagramController.js';
import {
  validateContentRequest,
  validateDiagramRequest,
  validateFolderRequest,
  validateGithubRequest
} from '../middleware/diagramRequestMiddleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const diagramRouter = express.Router();

diagramRouter.post('/from-content', validateContentRequest, asyncHandler(createFromContent));
diagramRouter.post('/from-diagram', validateDiagramRequest, asyncHandler(createFromDiagram));
diagramRouter.post('/from-folder', validateFolderRequest, asyncHandler(createFromFolder));
diagramRouter.post('/from-github', validateGithubRequest, asyncHandler(createFromGithub));
diagramRouter.get('/:id', asyncHandler(getRun));
