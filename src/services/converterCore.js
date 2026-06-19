import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const diagramTypes = [
  ['agent-markdown', 'Agent Markdown'],
  ['folder-structure', 'Folder Structure'],
  ['architecture', 'Architecture'],
  ['front-backend', 'Frontend and Backend'],
  ['api-flow', 'API Flow'],
  ['data-model', 'Data Model']
];

function clean(value) {
  return String(value ?? '').replace(/\r/g, '').trim();
}

function mdmapLine(kind, value) {
  return `${kind} ${clean(value).replace(/\n+/g, ' ')}`;
}

function markdownToMdmap(file) {
  const lines = ['mdmap/1', `file ${file.path}`];
  for (const rawLine of String(file.content ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      lines.push(mdmapLine(`h${heading[1].length}`, heading[2]));
    } else if (/^[-*]\s+/.test(line)) {
      lines.push(mdmapLine('list', line.replace(/^[-*]\s+/, '')));
    } else {
      lines.push(mdmapLine('p', line));
    }
  }
  return lines.join('\n');
}

function entriesToMdmap(entries, rootLabel) {
  const lines = ['mdmap/1', `file ${rootLabel}`, 'h1 Folder Structure'];
  for (const entry of entries) {
    const path = clean(entry.path);
    if (path) lines.push(mdmapLine('list', path));
  }
  return lines.join('\n');
}

function combineMdmaps(parts) {
  const body = parts.flatMap((part) => part.split('\n').filter((line) => line !== 'mdmap/1'));
  return ['mdmap/1', ...body].join('\n').trimEnd() + '\n';
}

function selectTypedMdmap(id, combined, files, entries, rootLabel) {
  if (id === 'folder-structure' && entries.length) return entriesToMdmap(entries, rootLabel);
  const terms = {
    architecture: /architecture|module|service|component|src\//i,
    'front-backend': /frontend|backend|client|server|api/i,
    'api-flow': /api|route|request|response|controller|->/i,
    'data-model': /model|schema|entity|mongoose|database/i
  }[id];
  if (!terms) return combined;
  const selected = files.filter((file) => terms.test(`${file.path}\n${file.content}`));
  return selected.length ? combineMdmaps(selected.map(markdownToMdmap)) : combined;
}

export function markdownFilesToDiagramOutputs(files, rootLabel = '<content>') {
  const safeFiles = files.map((file) => ({ path: clean(file.path) || '<content>', content: String(file.content ?? '') }));
  const mdmap = combineMdmaps(safeFiles.map(markdownToMdmap));
  return makeOutputs(mdmap, safeFiles, [], rootLabel);
}

export function repositorySnapshotToDiagramOutputs({ files = [], entries = [], rootLabel = '<repository>' }) {
  const safeFiles = files.map((file) => ({ path: clean(file.path) || '<content>', content: String(file.content ?? '') }));
  const parts = [entriesToMdmap(entries, rootLabel), ...safeFiles.map(markdownToMdmap)];
  return makeOutputs(combineMdmaps(parts), safeFiles, entries, rootLabel);
}

function makeOutputs(mdmap, files, entries, rootLabel) {
  const diagrams = diagramTypes.map(([id, title]) => {
    const typedMdmap = selectTypedMdmap(id, mdmap, files, entries, rootLabel);
    return {
      id,
      type: id,
      title,
      files: files.map((file) => file.path),
      mdmap: typedMdmap,
      content: typedMdmap,
      diagram: diagramTextToExample(typedMdmap),
      markdown: diagramTextToMarkdown(typedMdmap)
    };
  });
  return {
    mdmap,
    diagram: diagramTextToExample(mdmap),
    markdown: diagramTextToMarkdown(mdmap),
    diagrams
  };
}

export function diagramTextToDiagram(text) {
  const input = String(text ?? '').trim();
  if (input.startsWith('mdmap/1')) return input.endsWith('\n') ? input : `${input}\n`;
  const lines = ['mdmap/1', 'file agent-markdown.diagram'];
  let inCode = false;
  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    if (/^```/.test(line.trim())) {
      inCode = !inCode;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const section = line.match(/^\[([^\]]+)\]$/);
    if (heading) lines.push(mdmapLine(`h${heading[1].length}`, heading[2]));
    else if (section) lines.push(mdmapLine('h2', section[1]));
    else if (/^[-*]\s+/.test(line.trim())) lines.push(mdmapLine('list', line.trim().replace(/^[-*]\s+/, '')));
    else if (inCode || /^\s+/.test(rawLine) || /\/$/.test(line)) lines.push(mdmapLine('code', rawLine));
    else lines.push(mdmapLine('p', line));
  }
  return `${lines.join('\n')}\n`;
}

export function diagramTextToExample(mdmap) {
  const lines = ['# agent-markdown.diagram'];
  for (const rawLine of String(mdmap ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === 'mdmap/1') continue;
    if (line.startsWith('file ')) lines.push('', `# ${line.slice(5)}`);
    else if (/^h[1-6]\s/.test(line)) lines.push('', `[${line.slice(3)}]`);
    else if (line.startsWith('list ')) lines.push(`- ${line.slice(5)}`);
    else if (line.startsWith('code ')) lines.push(line.slice(5));
    else if (line.startsWith('p ')) lines.push(line.slice(2));
  }
  return `${lines.join('\n').trim()}\n`;
}

export function diagramTextToMarkdown(mdmap) {
  const lines = ['# agent-markdown.diagram'];
  let codeOpen = false;
  for (const rawLine of String(mdmap ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === 'mdmap/1') continue;
    if (!line.startsWith('code ') && codeOpen) {
      lines.push('```', '');
      codeOpen = false;
    }
    if (line.startsWith('file ')) lines.push('', `## ${line.slice(5)}`);
    else if (/^h[1-6]\s/.test(line)) lines.push('', `${'#'.repeat(Math.min(Number(line[1]) + 1, 6))} ${line.slice(3)}`);
    else if (line.startsWith('list ')) lines.push(`- ${line.slice(5)}`);
    else if (line.startsWith('code ')) {
      if (!codeOpen) {
        lines.push('', '```text');
        codeOpen = true;
      }
      lines.push(line.slice(5));
    } else if (line.startsWith('p ')) {
      const value = line.slice(2);
      const field = value.match(/^([^:]+):\s*(.+)$/);
      lines.push(field ? `- **${field[1]}:** ${field[2]}` : value);
    }
  }
  if (codeOpen) lines.push('```');
  return `${lines.join('\n').trim()}\n`;
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function diagramTextToHtml(mdmap) {
  const rows = String(mdmap ?? '').split(/\r?\n/).filter(Boolean).map((line) => `<div class="mdmap-line">${escapeHtml(line)}</div>`).join('\n');
  return `<!doctype html>\n<html><head><meta charset="utf-8"><style>${diagramCss}</style></head><body><main class="diagram-page is-active"><section class="mdmap-document">${rows}</section><script type="application/vnd.mdmap">${escapeHtml(mdmap)}</script></main></body></html>`;
}

const diagramCss = `.diagram-page { max-width: 960px; margin: 0 auto; padding: 24px; font-family: system-ui, sans-serif; }\n.mdmap-document { white-space: pre-wrap; }\n.mdmap-line { margin: 4px 0; }`;

const ignoredDirectories = new Set(['.git', '.next', '.nuxt', '.turbo', 'build', 'coverage', 'diagrams', 'dist', 'node_modules', 'out', 'target']);
const readableExtensions = new Set(['.md', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json']);

export async function scanMarkdownFiles(root, recursive = true) {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ignoredDirectories.has(entry.name)) continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory() && recursive) await walk(fullPath);
      else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.md') files.push(fullPath);
    }
  }
  await walk(root);
  return files.sort();
}

export async function scanRootToDiagramOutputs(root, includeAllMd = true) {
  const files = [];
  const entries = [];
  async function walk(directory) {
    if (files.length >= 180 || entries.length >= 500) return;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ignoredDirectories.has(entry.name)) continue;
      const fullPath = path.join(directory, entry.name);
      const relative = path.relative(root, fullPath).replaceAll(path.sep, '/');
      if (entry.isDirectory()) {
        entries.push({ path: `${relative}/`, kind: 'dir', size: 0 });
        await walk(fullPath);
      } else if (entry.isFile()) {
        const info = await stat(fullPath);
        entries.push({ path: relative, kind: 'file', size: info.size });
        const extension = path.extname(entry.name).toLowerCase();
        if (info.size <= 140_000 && readableExtensions.has(extension) && (includeAllMd || extension !== '.md' || /^(readme|agents|codex|gemini|claude)\.md$/i.test(entry.name))) {
          files.push({ path: relative, content: await readFile(fullPath, 'utf8') });
        }
      }
    }
  }
  await walk(root);
  return repositorySnapshotToDiagramOutputs({ files, entries, rootLabel: path.basename(root) });
}
