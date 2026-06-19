import { Router } from 'express';
import { convertRepository } from '../controllers/repositoryController.js';
import { validateGithubRequest } from '../middleware/diagramRequestMiddleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

router.post('/convert', validateGithubRequest, asyncHandler(convertRepository));

export default router;
