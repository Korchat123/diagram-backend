import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createFromGithub } from '../src/controllers/diagramController.js';
import { convertDiagramText, convertMarkdownFiles } from '../src/services/conversionService.js';
import { renderDiagramHtml } from '../src/services/htmlRendererService.js';
import { convertLocalFolder } from '../src/services/localFolderService.js';
import { extractSourceFacts } from '../src/services/sourceFactService.js';

const currentFile = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(currentFile), '../..');

test('converts multiple markdown files to reversible mdmap and markdown', () => {
  const result = convertMarkdownFiles([
    { path: 'AGENTS.md', content: '# Guide\n\n- Keep modules focused.\n' },
    { path: 'docs/CODEX.md', content: '## Backend\n\nReturn mdmap.\n' }
  ]);

  assert.match(result.mdmap, /mdmap\/1/);
  assert.match(result.diagram, /# agent-markdown\.diagram/);
  assert.match(result.mdmap, /file AGENTS.md/);
  assert.match(result.mdmap, /file docs\/CODEX.md/);
  assert.match(result.markdown, /# agent-markdown.diagram/);
  assert.match(result.markdown, /Keep modules focused/);
  assert.equal(result.outputs.mdmap.content, result.mdmap);
  assert.equal(result.outputs.diagram.content, result.diagram);
  assert.equal(result.outputs.html.content, result.html);
  assert.equal(result.outputs.css.content, result.css);
  assert.ok(result.diagrams.length >= 6);
  assert.ok(result.diagrams.some((diagram) => diagram.id === 'agent-markdown'));
  assert.ok(result.diagrams.every((diagram) => diagram.outputs.mdmap.content === diagram.mdmap));
});

test('renders escaped readable html from shared converter for mdmap', () => {
  const { html, css } = renderDiagramHtml('mdmap/1\nfile AGENTS.md\nh1 <Guide>\np Use & return mdmap.\n');

  assert.match(html, /<!doctype html>/);
  assert.match(html, /class="diagram-page is-active"/);
  assert.match(html, /class="mdmap-document"/);
  assert.match(html, /&lt;Guide&gt;/);
  assert.match(html, /Use &amp; return mdmap/);
  assert.match(html, /application\/vnd\.mdmap/);
  assert.match(css, /\.diagram-page/);
});

test('converts local folder and writes generated diagram files', async () => {
  const result = await convertLocalFolder('backend/tests/fixtures/project');

  assert.equal(result.outputFolder, 'diagrams/project');
  assert.match(result.mdmap, /file architecture.md/);
  assert.match(result.diagram, /# architecture\.md/);
  assert.equal(result.outputs.markdown.content, result.markdown);
  assert.ok(result.diagrams.some((diagram) => diagram.id === 'folder-structure'));
  assert.ok(result.typedOutputFiles['folder-structure'].endsWith('folder-structure.mdmap'));
  await access(path.join(repoRoot, 'diagrams/project/project.diagram'));
  await access(path.join(repoRoot, 'diagrams/project/project.mdmap'));
  await access(path.join(repoRoot, 'diagrams/project/project.html'));
  await access(path.join(repoRoot, 'diagrams/project/project.css'));
  await access(path.join(repoRoot, 'diagrams/project/project.md'));
  await access(path.join(repoRoot, 'diagrams/project/folder-structure.mdmap'));
});

test('converts example diagram text back to AI-readable markdown', () => {
  const result = convertDiagramText(`# Agent Guide
[Architecture]
goal: Convert AI Markdown guides
diagram-parser -> md-writer: Markdown document model
- Keep output compact.

[Folders]
convert/
  src/
    diagram-parser.js
    md-writer.js
`);

  assert.match(result.mdmap, /mdmap\/1/);
  assert.match(result.diagram, /\[Architecture\]/);
  assert.match(result.markdown, /# Agent Guide/);
  assert.match(result.markdown, /## Architecture/);
  assert.match(result.markdown, /- \*\*goal:\*\* Convert AI Markdown guides/);
  assert.match(result.markdown, /```text\nconvert\//);
});

test('classifies frontend and backend GitHub pair by repository names', async () => {
  const originalFetch = globalThis.fetch;
  const trees = {
    'shop-frontend': [
      { path: 'package.json', type: 'blob', size: 120 },
      { path: 'src/App.jsx', type: 'blob', size: 120 },
      { path: 'src/services/api.js', type: 'blob', size: 120 }
    ],
    'shop-backend': [
      { path: 'package.json', type: 'blob', size: 120 },
      { path: 'src/server.js', type: 'blob', size: 120 },
      { path: 'src/routes/orderRoutes.js', type: 'blob', size: 120 },
      { path: 'src/models/Order.js', type: 'blob', size: 120 }
    ]
  };
  const contents = {
    'shop-frontend/package.json': '{"dependencies":{"react":"latest","vite":"latest"}}',
    'shop-frontend/src/App.jsx': 'export default function App() { return <main />; }',
    'shop-frontend/src/services/api.js': "export function getOrders() { return fetch('/api/orders'); }",
    'shop-backend/package.json': '{"dependencies":{"express":"latest","mongoose":"latest"}}',
    'shop-backend/src/server.js': "import express from 'express'; const app = express();",
    'shop-backend/src/routes/orderRoutes.js': "router.get('/orders', listOrders);",
    'shop-backend/src/models/Order.js': 'const OrderSchema = new Schema({ total: Number });'
  };

  globalThis.fetch = async (url) => {
    const address = String(url);
    const repo = address.includes('shop-frontend') ? 'shop-frontend' : 'shop-backend';
    if (address.includes('/git/trees/')) {
      return new Response(JSON.stringify({ tree: trees[repo] }), { status: 200 });
    }
    if (address.startsWith('https://api.github.com/repos/')) {
      return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
    }
    if (address.startsWith('https://raw.githubusercontent.com/')) {
      const filePath = decodeURIComponent(address.split('/main/')[1]);
      return new Response(contents[`${repo}/${filePath}`] ?? '', { status: 200 });
    }
    return new Response('', { status: 404 });
  };

  try {
    const body = await callCreateFromGithub([
      'https://github.com/example/shop-frontend',
      'https://github.com/example/shop-backend'
    ]);

    assert.deepEqual(
      body.repositories.map((repository) => [repository.repository, repository.role]),
      [
        ['example/shop-frontend', 'frontend'],
        ['example/shop-backend', 'backend']
      ]
    );
    assert.ok(body.entries.some((entry) => entry.path === 'example/shop-frontend/src/App.jsx'));
    assert.ok(body.entries.some((entry) => entry.path === 'example/shop-backend/src/routes/orderRoutes.js'));
    assert.match(body.mdmap, /example\/shop-frontend\/src\/App\.jsx/);
    assert.match(body.mdmap, /example\/shop-backend\/src\/routes\/orderRoutes\.js/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolves inline route handlers and middleware in a full-stack monorepo', () => {
  const facts = extractSourceFacts([
    {
      path: 'backend/src/middleware/auth.js',
      content: 'export function requireAuth(req, res, next) { next(); }\nexport function requireAdmin(req, res, next) { next(); }'
    },
    {
      path: 'backend/src/routes/admin.routes.js',
      content: `import User from '../models/User.js';
        import { requireAuth, requireAdmin } from '../middleware/auth.js';
        router.get('/users', requireAuth, requireAdmin, async (req, res, next) => {
          try { const users = await User.find(); res.json(users); } catch (error) { next(error); }
        });`
    },
    {
      path: 'backend/src/models/User.js',
      content: "export default mongoose.model('User', new Schema({ name: String }));"
    }
  ]);

  assert.deepEqual(facts.routes[0].middleware, ['requireAuth', 'requireAdmin']);
  assert.equal(facts.routes[0].handler, 'returns users');
  assert.deepEqual(facts.routes[0].dataStores, [{ name: 'User', path: 'backend/src/models/User.js' }]);
  assert.deepEqual(facts.middlewares.map(({ name, path }) => [name, path]), [
    ['requireAuth', 'backend/src/middleware/auth.js'],
    ['requireAdmin', 'backend/src/middleware/auth.js']
  ]);
  assert.deepEqual(facts.controllers[0], {
    path: 'backend/src/routes/admin.routes.js',
    name: 'returns users',
    inline: true,
    routeKey: 'backend/src/routes/admin.routes.js:GET:/users'
  });
  assert.ok(!facts.controllers.some((controller) => controller.name === 'next'));
});

test('keeps route files beyond the former diagram limit', () => {
  const files = Array.from({ length: 16 }, (_, index) => ({
    path: `backend/src/routes/route-${index}.routes.js`,
    content: `router.get('/route-${index}', async (_req, res) => { res.json({ item${index}: true }); });`
  }));
  const facts = extractSourceFacts(files);

  assert.equal(facts.routes.length, 16);
  assert.equal(facts.controllers.length, 16);
  assert.ok(facts.routes.some((route) => route.path.endsWith('route-15.routes.js')));
});

test('links CommonJS route handlers to required model files', () => {
  const facts = extractSourceFacts([
    {
      path: 'api/routes/orderRoutes.js',
      content: `const Order = require('../models/Order');
        router.get('/orders', async (_req, res) => {
          const orders = await Order.find();
          res.json(orders);
        });`
    },
    {
      path: 'api/models/Order.js',
      content: `module.exports = mongoose.model('Order', new Schema({ total: Number }));`
    }
  ]);

  assert.equal(facts.routes[0].handler, 'returns orders');
  assert.deepEqual(facts.routes[0].dataStores, [{ name: 'Order', path: 'api/models/Order.js' }]);
});

test('links imported feature-module controllers to colocated models', () => {
  const facts = extractSourceFacts([
    {
      path: 'shop-backend/src/routes/order.js',
      content: `import { getOrders } from '../modules/orders/orderController.js';
        router.get('/', getOrders);`
    },
    {
      path: 'shop-backend/src/modules/orders/orderController.js',
      content: `import Order from './Order.js';
        export async function getOrders(_req, res) {
          const orders = await Order.find();
          res.json(orders);
        }`
    },
    {
      path: 'shop-backend/src/modules/orders/Order.js',
      content: `export default mongoose.model('Order', new Schema({ total: Number }));`
    }
  ]);

  assert.equal(facts.routes[0].handlerPath, 'shop-backend/src/modules/orders/orderController.js');
  assert.deepEqual(facts.routes[0].dataStores, [{ name: 'Order', path: 'shop-backend/src/modules/orders/Order.js' }]);
});

test('resolves imported controllers when frontend and backend repositories are merged', () => {
  const facts = extractSourceFacts([
    {
      path: 'example/shop-backend/src/middleware/auth.js',
      content: 'export function authenticate(req, res, next) { next(); }'
    },
    {
      path: 'example/shop-backend/src/controllers/orderController.js',
      content: 'export async function listOrders(req, res) { res.json([]); }'
    },
    {
      path: 'example/shop-backend/src/routes/orderRoutes.js',
      content: `import { authenticate } from '../middleware/auth.js';
        import { listOrders } from '../controllers/orderController.js';
        router.get('/orders', authenticate, listOrders);`
    },
    {
      path: 'example/shop-frontend/src/pages/Orders.jsx',
      content: "export default function Orders() { fetch('/api/orders'); return null; }"
    }
  ]);

  assert.ok(facts.components.some((component) => component.path.includes('shop-frontend')));
  assert.ok(facts.middlewares.some((middleware) => middleware.name === 'authenticate' && middleware.path.endsWith('/middleware/auth.js')));
  assert.ok(facts.controllers.some((controller) => controller.name === 'listOrders' && controller.path.endsWith('/controllers/orderController.js')));
});

async function callCreateFromGithub(repoUrls) {
  let responseBody;
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      responseBody = payload;
      return this;
    }
  };

  await createFromGithub({ body: { repoUrls } }, response);
  assert.equal(response.statusCode, 200);
  return responseBody;
}
