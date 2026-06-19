import { diagramTextToHtml } from './converterCore.js';

export function renderDiagramHtml(mdmap) {
  const html = diagramTextToHtml(mdmap);
  const style = html.match(/<style>([\s\S]*?)<\/style>/i)?.[1] ?? '';
  return {
    html,
    css: style
  };
}
