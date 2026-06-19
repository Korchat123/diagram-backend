import { convertRepositorySnapshot } from './conversionService.js';
import { fetchRepositoryMarkdown } from './githubService.js';

export async function convertGitHubRepository(repoUrl) {
  const repo = await fetchRepositoryMarkdown(repoUrl);
  const conversion = convertRepositorySnapshot({
    rootLabel: `${repo.owner}/${repo.repo}`,
    files: repo.files,
    entries: repo.entries
  });
  const result = {
    repository: `${repo.owner}/${repo.repo}`,
    branch: repo.branch,
    files: repo.files.map((file) => file.path),
    entries: repo.entries,
    ...conversion
  };
  return result;
}
