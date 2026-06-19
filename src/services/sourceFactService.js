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
  const content = file.content || '';
  const pattern = /\b(?:router|app)\.(get|post|put|patch|delete|use)\s*\(/gi;
  for (const match of content.matchAll(pattern)) {
    const args = splitCallArguments(content, match.index + match[0].length);
    const endpointMatch = args[0]?.match(/^['"`]([^'"`]+)['"`]$/);
    if (!endpointMatch || args.length < 2) continue;
    const method = match[1].toUpperCase();
    const endpoint = normalizeEndpoint(endpointMatch[1]);
    const handlerArg = args.at(-1);
    const isInlineHandler = /^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|^(?:async\s+)?function\b/.test(handlerArg);
    const response = isInlineHandler ? summarizeJsonResponse(handlerArg) : '';
    const handler = isInlineHandler
      ? (response ? `returns ${response}` : `${method} handler`)
      : handlerArg.match(/(?:asyncHandler\s*\(\s*)?([A-Za-z_$][\w$]*)/)?.[1] || '';
    const middleware = args.slice(1, -1)
      .map((arg) => arg.match(/^(?:asyncHandler\s*\(\s*)?([A-Za-z_$][\w$]*)/)?.[1])
      .filter(Boolean)
      .filter((name) => !/^asyncHandler$/i.test(name));
    routes.push({
      path: file.path,
      method,
      endpoint,
      middleware,
      handler,
      inlineHandler: isInlineHandler,
      response,
      _handlerText: isInlineHandler ? handlerArg : ''
    });
  }
  return routes;
}

function summarizeJsonResponse(handlerText) {
  const responses = [];
  const pattern = /\bres(?:\.status\s*\([^)]*\))?\.json\s*\(/g;
  for (const match of String(handlerText || '').matchAll(pattern)) {
    const expression = splitCallArguments(handlerText, match.index + match[0].length)[0];
    if (expression) responses.push(expression.trim());
  }
  const expression = responses.at(-1) || '';
  if (!expression) return '';
  if (expression.startsWith('[')) return 'list';
  if (expression.startsWith('{')) {
    const keys = [...expression.matchAll(/(?:^|[,\s{])([A-Za-z_$][\w$]*)\s*(?=:|,|})/g)]
      .map((match) => match[1])
      .filter((key) => key !== 'message')
      .slice(0, 3);
    if (keys.length) return keys.join(', ');
    const message = expression.match(/\bmessage\s*:\s*['"`]([^'"`]+)['"`]/)?.[1];
    return message || 'result';
  }
  const ternary = expression.match(/\?\s*([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)/);
  if (ternary) return `${ternary[1]} or ${ternary[2]}`;
  const identifiers = [...expression.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)]
    .map((match) => match[1])
    .filter((name) => !/^(return|true|false|null|undefined|Array|from|map|sort)$/i.test(name));
  return [...new Set(identifiers)].slice(0, 2).join(' or ') || 'result';
}

function splitCallArguments(content, startIndex) {
  const args = [];
  let start = startIndex;
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = startIndex; index < content.length; index += 1) {
    const char = content[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '(' || char === '[' || char === '{') depth += 1;
    if (char === ']' || char === '}') depth -= 1;
    if (char === ')' && depth === 0) {
      const value = content.slice(start, index).trim();
      if (value) args.push(value);
      return args;
    }
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      args.push(content.slice(start, index).trim());
      start = index + 1;
    }
  }
  return [];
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

function extractMiddlewareExports(file) {
  return extractExports(file, /middleware|validate|auth|guard|cors|error/i).filter((item) => {
    if (/(^|\/)(middleware|middlewares)(\/|$)|\.middleware\.[cm]?[jt]sx?$/i.test(file.path)) return true;
    const escapedName = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escapedName}\\s*\\([^)]*\\bnext\\b`).test(file.content || '');
  });
}

function extractControllerExports(file) {
  if (!/(^|\/)controllers?(\/|$)|\.controller\.[cm]?[jt]sx?$/i.test(file.path)) return [];
  return extractExports(file, /./);
}

function resolveImportPath(importerPath, specifier, sourceFiles) {
  if (!specifier) return '';
  if (!specifier.startsWith('.')) {
    const suffix = specifier.replace(/^[@~]\//, '').replace(/^src\//, '');
    const suffixes = [suffix, ...['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].map((extension) => `${suffix}${extension}`)];
    return sourceFiles.find((file) => suffixes.some((candidate) => file.path.replaceAll('\\', '/').endsWith(candidate)))?.path || '';
  }
  const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(importerPath.replaceAll('\\', '/')), specifier));
  const candidates = [normalized, ...['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].map((extension) => `${normalized}${extension}`)];
  for (const extension of ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']) candidates.push(`${normalized}/index${extension}`);
  return sourceFiles.find((file) => candidates.includes(file.path.replaceAll('\\', '/')))?.path || '';
}

function resolveSymbolPath(routeFile, symbol, sourceFiles) {
  const text = routeFile.content || '';
  for (const match of text.matchAll(/\bimport\s+([\s\S]*?)\s+from\s+['"`]([^'"`]+)['"`]/g)) {
    const clause = match[1].trim();
    const specifier = match[2];
    const bindings = [];
    const defaultBinding = clause.match(/^([A-Za-z_$][\w$]*)/);
    if (defaultBinding) bindings.push(defaultBinding[1]);
    const named = clause.match(/\{([\s\S]*?)\}/)?.[1] || '';
    for (const item of named.split(',').map((value) => value.trim()).filter(Boolean)) {
      bindings.push(item.split(/\s+as\s+/i).at(-1));
    }
    if (bindings.includes(symbol)) return resolveImportPath(routeFile.path, specifier, sourceFiles) || routeFile.path;
  }

  const definitionPattern = new RegExp(`\\b(?:function|const|let|var)\\s+${symbol}\\b`);
  if (definitionPattern.test(text)) return routeFile.path;
  return sourceFiles.find((file) => definitionPattern.test(file.content || ''))?.path || routeFile.path;
}

function referencedDataStores(file, handlerText, sourceFiles) {
  const stores = [];
  function isDataStoreImport(specifier) {
    const resolvedPath = resolveImportPath(file.path, specifier, sourceFiles);
    const resolvedFile = sourceFiles.find((candidate) => candidate.path === resolvedPath);
    return {
      path: resolvedPath,
      isStore: /(^|\/)(models?|schemas?|entities|repositories?)(\/|$)/i.test(specifier)
        || Boolean(resolvedFile && extractModels(resolvedFile).length)
    };
  }
  function addStore(name, specifier) {
    if (!name || !new RegExp(`\\b${name}\\s*\\.`).test(handlerText)) return;
    stores.push({ name, path: resolveImportPath(file.path, specifier, sourceFiles) || file.path });
  }
  for (const match of (file.content || '').matchAll(/\bimport\s+([\s\S]*?)\s+from\s+['"`]([^'"`]+)['"`]/g)) {
    const specifier = match[2];
    if (!isDataStoreImport(specifier).isStore) continue;
    const defaultName = match[1].trim().match(/^([A-Za-z_$][\w$]*)/)?.[1];
    const named = (match[1].match(/\{([\s\S]*?)\}/)?.[1] || '').split(',')
      .map((item) => item.trim().split(/\s+as\s+/i).at(-1))
      .filter(Boolean);
    for (const name of [defaultName, ...named].filter(Boolean)) addStore(name, specifier);
  }
  for (const match of (file.content || '').matchAll(/\bconst\s+([A-Za-z_$][\w$]*|\{[^}]+\})\s*=\s*require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
    const specifier = match[2];
    if (!isDataStoreImport(specifier).isStore) continue;
    const names = match[1].startsWith('{')
      ? match[1].slice(1, -1).split(',').map((item) => item.trim().split(/\s*:\s*/).at(-1)).filter(Boolean)
      : [match[1]];
    for (const name of names) addStore(name, specifier);
  }
  return uniqueFacts(stores, (store) => `${store.path}:${store.name}`);
}

function extractNamedFunctionText(content, functionName) {
  if (!functionName) return '';
  const escapedName = functionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`\\b(?:export\\s+)?(?:async\\s+)?function\\s+${escapedName}\\s*\\(`),
    new RegExp(`\\b(?:export\\s+)?(?:const|let|var)\\s+${escapedName}\\s*=`)
  ];
  const match = patterns.map((pattern) => pattern.exec(content)).find(Boolean);
  if (!match) return '';
  const openIndex = content.indexOf('{', match.index);
  if (openIndex === -1) return content.slice(match.index, content.indexOf(';', match.index) + 1 || undefined);
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = openIndex; index < content.length; index += 1) {
    const char = content[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth === 0) return content.slice(match.index, index + 1);
  }
  return content.slice(match.index);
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

  const routes = uniqueFacts(sourceFiles.flatMap(extractRoutes), (item) => `${item.path}:${item.method}:${item.endpoint}`, 250).map((route) => {
    const routeFile = sourceFiles.find((file) => file.path === route.path) || { path: route.path, content: '' };
    const handlerPath = route.inlineHandler ? route.path : resolveSymbolPath(routeFile, route.handler, sourceFiles);
    const handlerFile = sourceFiles.find((file) => file.path === handlerPath) || routeFile;
    const handlerText = route.inlineHandler
      ? route._handlerText
      : extractNamedFunctionText(handlerFile.content || '', route.handler) || handlerFile.content || '';
    const { _handlerText, ...publicRoute } = route;
    return {
      ...publicRoute,
      routeKey: `${route.path}:${route.method}:${route.endpoint}`,
      handlerPath,
      middlewareFunctions: route.middleware.map((name) => ({
        name,
        path: resolveSymbolPath(routeFile, name, sourceFiles)
      })),
      dataStores: referencedDataStores(handlerFile, handlerText, sourceFiles)
    };
  });
  const components = uniqueFacts(sourceFiles.flatMap(extractComponents), (item) => `${item.path}:${item.name}`);
  const clientCalls = uniqueFacts(sourceFiles.flatMap(extractClientCalls), (item) => `${item.path}:${item.method}:${item.endpoint}`);
  const ignoredHandlerNames = /^(?:next|req|res|request|response|router|app|asyncHandler)$/i;
  const middlewares = uniqueFacts(
    [
      ...routes.flatMap((route) => {
        const routeFile = sourceFiles.find((file) => file.path === route.path);
        return route.middleware
          .filter((name) => !ignoredHandlerNames.test(name))
          .map((name) => ({ path: resolveSymbolPath(routeFile || { path: route.path, content: '' }, name, sourceFiles), name }));
      }),
      ...sourceFiles.flatMap(extractMiddlewareExports)
    ],
    (item) => `${item.path}:${item.name}`,
    100
  );
  const controllers = uniqueFacts(
    [
      ...routes.filter((route) => route.handler && !ignoredHandlerNames.test(route.handler)).map((route) => {
        const routeFile = sourceFiles.find((file) => file.path === route.path);
        return {
          path: route.handlerPath || (route.inlineHandler ? route.path : resolveSymbolPath(routeFile || { path: route.path, content: '' }, route.handler, sourceFiles)),
          name: route.handler,
          inline: route.inlineHandler,
          routeKey: route.routeKey
        };
      }),
      ...sourceFiles.flatMap(extractControllerExports)
    ].filter((item) => !ignoredHandlerNames.test(item.name)),
    (item) => item.routeKey || `${item.path}:${item.name}`,
    250
  );
  const models = uniqueFacts(sourceFiles.flatMap(extractModels), (item) => `${item.path}:${item.name}`, 100);

  return {
    components: components.slice(0, 10),
    clientCalls: clientCalls.slice(0, 100),
    routes,
    middlewares,
    controllers,
    models
  };
}
