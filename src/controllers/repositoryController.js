import { createFromGithub } from './diagramController.js';

export async function convertRepository(req, res) {
  await createFromGithub(req, res);
}
