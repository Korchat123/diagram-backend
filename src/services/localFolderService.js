import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanMarkdownFiles } from '../../../../convert/src/scanner.js';
import { HttpError } from '../utils/httpError.js';
import { convertProjectFolder } from './conversionService.js';
import { extractSourceFacts } from './sourceFactService.js';

const currentFile = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(currentFile), '../../../..');
const webappRoot = path.join(repoRoot, 'webapp');
const diagramRoot = path.join(repoRoot, 'diagrams');
const sourceExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const ignoredDirs = new Set(['.git', '.next', '.nuxt', '.turbo', 'build', 'coverage', 'diagrams', 'dist', 'node_modules', 'out', 'target']);

function resolveInputFolder(folderPath) {
  const requested = folderPath.trim();
  const resolved = path.resolve(repoRoot, requested);
  if (resolved === webappRoot || resolved.startsWith(`${webappRoot}${path.sep}`)) {
    throw new HttpError(400, 'Input folder must be outside webapp/');
  }
  if (!resolved.startsWith(`${repoRoot}${path.sep}`)) {
    throw new HttpError(400, 'Input folder must stay inside this project');
  }
  return resolved;
}

function safeName(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'diagram';
}

async function collectSourceFiles(root) {
  const files = [];

  async function walk(dir) {
    if (files.length >= 100) return;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ignoredDirs.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile() || !sourceExtensions.has(path.extname(entry.name).toLowerCase())) continue;
      const info = await stat(fullPath);
      if (info.size > 140_000) continue;
      files.push({
        path: path.relative(root, fullPath).replaceAll(path.sep, '/'),
        content: await readFile(fullPath, 'utf8')
      });
      if (files.length >= 100) break;
    }
  }

  await walk(root);
  return files;
}

export async function convertLocalFolder(folderPath) {
  const inputFolder = resolveInputFolder(folderPath);
  const paths = await scanMarkdownFiles(inputFolder, true);
  const sourceFiles = await collectSourceFiles(inputFolder);
  if (paths.length === 0 && sourceFiles.length === 0) throw new HttpError(404, 'No readable Markdown or source files found in local folder');

  const files = [];
  for (const filePath of paths) {
    files.push({
      path: path.relative(inputFolder, filePath).replaceAll(path.sep, '/'),
      content: await readFile(filePath, 'utf8')
    });
  }
  const conversion = await convertProjectFolder(inputFolder);
  const outputBase = safeName(path.basename(inputFolder));
  const outputFolder = path.join(diagramRoot, outputBase);
  await mkdir(outputFolder, { recursive: true });

  const outputs = {
    diagram: path.join(outputFolder, `${outputBase}.diagram`),
    mdmap: path.join(outputFolder, `${outputBase}.mdmap`),
    html: path.join(outputFolder, `${outputBase}.html`),
    css: path.join(outputFolder, `${outputBase}.css`),
    markdown: path.join(outputFolder, `${outputBase}.md`)
  };

  const typedOutputFiles = Object.fromEntries(
    conversion.diagrams.map((diagram) => [diagram.id, path.join(outputFolder, `${diagram.id}.mdmap`)])
  );

  await Promise.all([
    writeFile(outputs.diagram, conversion.diagram, 'utf8'),
    writeFile(outputs.mdmap, conversion.mdmap, 'utf8'),
    writeFile(outputs.html, conversion.html, 'utf8'),
    writeFile(outputs.css, conversion.css, 'utf8'),
    writeFile(outputs.markdown, conversion.markdown, 'utf8'),
    ...conversion.diagrams.map((diagram) => writeFile(typedOutputFiles[diagram.id], diagram.mdmap, 'utf8'))
  ]);

  return {
    sourceType: 'folder',
    folderPath,
    outputFolder: path.relative(repoRoot, outputFolder).replaceAll(path.sep, '/'),
    outputFiles: Object.fromEntries(
      Object.entries(outputs).map(([key, value]) => [key, path.relative(repoRoot, value).replaceAll(path.sep, '/')])
    ),
    typedOutputFiles: Object.fromEntries(
      Object.entries(typedOutputFiles).map(([key, value]) => [key, path.relative(repoRoot, value).replaceAll(path.sep, '/')])
    ),
    sourceFacts: extractSourceFacts([...files, ...sourceFiles]),
    files: files.map((file) => ({ path: file.path, bytes: Buffer.byteLength(file.content, 'utf8') })),
    ...conversion
  };
}
