import path from 'node:path';

const sourceExtPattern = /\.(cjs|mjs|js|jsx|ts|tsx)$/i;
const componentPathPattern = /(^|\/)(app|pages?|components?|component|views?|screens)(\/|$)|\/App\.(jsx|tsx)$/i;
const nonComponentPathPattern = /(^|\/)(api|services?|utils|hooks|assets|configs?|constants?|styles?)(\/|$)/i;

function baseName(filePath) {
  return path.basename(String(filePath || '').replaceAll('\\', '/'));
}

function withoutSourceExt(filePath) {
  return baseName(filePath).replace(/\.[cm]?[jt]sx?$/i, '');
}

function normalizeEndpoint(value) {
  const raw = String(value || '')
    .replace(/\$\{[^}]+\}/g, '')
    .split(/[?#]/)[0]
    .trim()
    .replace(/^['"`]|['"`]$/g, '');
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      return new URL(raw).pathname || '/';
    } catch {
      return '';
    }
  }
  return raw.startsWith('/') ? raw.replace(/\/+/g, '/') : `/${raw}`;
}

function componentName(content, filePath) {
  const match = content.match(/\bexport\s+default\s+function\s+([A-Z][A-Za-z0-9_]*)/)
    || content.match(/\bfunction\s+([A-Z][A-Za-z0-9_]*)\s*\(/)
    || content.match(/\bconst\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/)
    || content.match(/\bclass\s+([A-Z][A-Za-z0-9_]*)\s+extends\b/);
  return match?.[1] || withoutSourceExt(filePath);
}

function extractClientCalls(file) {
  const content = file.content || '';
  const calls = [];
  const patterns = [
    /\bfetch\s*\(\s*([^,\n]+)(?:,\s*\{([\s\S]*?)\})?/gi,
    /\baxios\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/gi,
    /\bapi\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/gi
  ];

  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      if (pattern.source.startsWith('\\bfetch')) {
        const method = match[2]?.match(/\bmethod\s*:\s*['"`](get|post|put|patch|delete)['"`]/i)?.[1] || 'request';
        const endpoint = normalizeEndpoint(match[1]);
        if (endpoint) calls.push({ path: file.path, method: method.toUpperCase(), endpoint });
        continue;
      }
      const endpoint = normalizeEndpoint(match[2]);
      if (endpoint) calls.push({ path: file.path, method: match[1].toUpperCase(), endpoint });
    }
  }

  return calls;
}

function extractComponents(file) {
  const content = file.content || '';
  if (!componentPathPattern.test(file.path) || nonComponentPathPattern.test(file.path)) return [];
  const usesApiData = /\b(fetch|axios|api\.|useQuery|queryFn)\b/.test(content)
    || /\bimport\b[\s\S]{0,160}\bfrom\s+['"`][^'"`]*(?:\/api\/|\/services?\/|utils\/api|api\.js)/i.test(content)
    || /\bawait\s+(?:fetch|get|load|create|update|delete|save|request)[A-Z][A-Za-z0-9_]*\s*\(/.test(content)
    || /\bresult\.[A-Za-z_$][\w$]*\b/.test(content);
  if (!usesApiData) return [];

  const stateNames = [...new Set([...content.matchAll(/\bset([A-Z][A-Za-z0-9_]*)\s*\(/g)]
    .map((match) => match[1])
  )].slice(0, 3);
  return [{
    path: file.path,
    name: componentName(content, file.path),
    detail: stateNames.length ? `uses ${stateNames.join(', ')}` : 'uses API data'
  }];
}

function extractRoutes(file) {
  const routes = [];
  const pattern = /\b(?:router|app)\.(get|post|put|patch|delete|use)\s*\(\s*['"`]([^'"`]+)['"`]\s*,([\s\S]*?)\)/gi;
  for (const match of (file.content || '').matchAll(pattern)) {
    const args = match[3].split(',').map((part) => part.trim()).filter(Boolean);
    const handler = args.at(-1)?.match(/([A-Za-z_$][\w$]*)\s*\)?$/)?.[1] || '';
    const middleware = args.slice(0, -1)
      .map((arg) => arg.match(/^([A-Za-z_$][\w$]*)/)?.[1])
      .filter(Boolean)
      .filter((name) => !/^asyncHandler$/i.test(name));
    routes.push({
      path: file.path,
      method: match[1].toUpperCase(),
      endpoint: normalizeEndpoint(match[2]),
      middleware,
      handler
    });
  }
  return routes;
}

function extractExports(file, pattern) {
  const names = [];
  const exportPattern = /\bexport\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*=/g;
  for (const match of (file.content || '').matchAll(exportPattern)) {
    const name = match[1] || match[2];
    if (name && pattern.test(name)) names.push({ path: file.path, name });
  }
  return names;
}

function extractModels(file) {
  const models = [];
  for (const match of (file.content || '').matchAll(/mongoose\.model\s*\(\s*['"`]([^'"`]+)['"`]/gi)) {
    models.push({ path: file.path, name: match[1] });
  }
  if (models.length === 0 && /(^|\/)(models?|schemas?|repositories?)(\/|$)|\.(model|schema)\.[cm]?[jt]sx?$/i.test(file.path)) {
    models.push({ path: file.path, name: withoutSourceExt(file.path).replace(/\.(model|schema)$/i, '') });
  }
  return models;
}

function uniqueFacts(items, keyOf, limit = 20) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const key = keyOf(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}

export function extractSourceFacts(files = []) {
  const sourceFiles = files
    .filter((file) => sourceExtPattern.test(file.path || '') && typeof file.content === 'string')
    .filter((file) => Buffer.byteLength(file.content, 'utf8') <= 140_000);

  const routes = uniqueFacts(sourceFiles.flatMap(extractRoutes), (item) => `${item.path}:${item.method}:${item.endpoint}`);
  const components = uniqueFacts(sourceFiles.flatMap(extractComponents), (item) => `${item.path}:${item.name}`);
  const clientCalls = uniqueFacts(sourceFiles.flatMap(extractClientCalls), (item) => `${item.path}:${item.method}:${item.endpoint}`);
  const middlewares = uniqueFacts(
    [
      ...routes.flatMap((route) => route.middleware.map((name) => ({ path: route.path, name }))),
      ...sourceFiles.flatMap((file) => extractExports(file, /middleware|validate|auth|guard|cors/i))
    ],
    (item) => `${item.path}:${item.name}`
  );
  const controllers = uniqueFacts(
    [
      ...routes.filter((route) => route.handler).map((route) => ({ path: route.path, name: route.handler })),
      ...sourceFiles.flatMap((file) => extractExports(file, /create|convert|get|post|put|patch|delete|handle|controller|repository|run|order|menu|user|auth|payment/i))
    ],
    (item) => `${item.path}:${item.name}`
  );
  const models = uniqueFacts(sourceFiles.flatMap(extractModels), (item) => `${item.path}:${item.name}`);

  return {
    components: components.slice(0, 10),
    clientCalls: clientCalls.slice(0, 12),
    routes: routes.slice(0, 12),
    middlewares: middlewares.slice(0, 12),
    controllers: controllers.slice(0, 12),
    models: models.slice(0, 12)
  };
}
