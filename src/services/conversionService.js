import {
  diagramTextToDiagram,
  diagramTextToExample,
  diagramTextToMarkdown,
  markdownFilesToDiagramOutputs,
  repositorySnapshotToDiagramOutputs,
  scanRootToDiagramOutputs
} from '../../../../convert/src/converters.js';
import { renderDiagramHtml } from './htmlRendererService.js';

const outputTypes = {
  mdmap: 'mdmap',
  diagram: 'diagram',
  markdown: 'markdown',
  html: 'html',
  css: 'css'
};

export function convertMarkdownFiles(files, rootLabel = '<content>') {
  const conversion = markdownFilesToDiagramOutputs(files, rootLabel);
  return buildConversionOutputs(conversion.mdmap, conversion.diagrams);
}

export function convertRepositorySnapshot(snapshot) {
  const conversion = repositorySnapshotToDiagramOutputs(snapshot);
  return buildConversionOutputs(conversion.mdmap, conversion.diagrams, {
    diagram: conversion.diagram,
    markdown: conversion.markdown
  });
}

export async function convertProjectFolder(root, options = {}) {
  const conversion = await scanRootToDiagramOutputs(root, options.includeAllMd ?? true);
  return buildConversionOutputs(conversion.mdmap, conversion.diagrams, {
    diagram: conversion.diagram,
    markdown: conversion.markdown
  });
}

export function convertDiagramText(diagramText) {
  const mdmap = diagramTextToDiagram(diagramText);
  return buildConversionOutputs(mdmap, [{
    id: 'reverse-markdown',
    type: 'reverse-markdown',
    title: 'Reverse Markdown',
    files: ['<diagram>'],
    mdmap,
    content: mdmap,
    diagram: diagramTextToExample(mdmap),
    markdown: diagramTextToMarkdown(mdmap)
  }]);
}

export function buildConversionOutputs(mdmap, diagrams = [], overrides = {}) {
  const rendered = renderDiagramHtml(mdmap);
  const renderedDiagrams = diagrams.map((diagram) => {
    const page = renderDiagramHtml(diagram.mdmap || diagram.content || '');
    return {
      ...diagram,
      html: page.html,
      css: page.css,
      outputs: buildOutputMap({
        mdmap: diagram.mdmap,
        diagram: diagram.diagram,
        markdown: diagram.markdown,
        html: page.html,
        css: page.css
      })
    };
  });
  const values = {
    mdmap,
    diagram: overrides.diagram ?? diagramTextToExample(mdmap),
    markdown: overrides.markdown ?? diagramTextToMarkdown(mdmap),
    html: rendered.html,
    css: rendered.css
  };

  return {
    ...values,
    diagrams: renderedDiagrams,
    outputs: buildOutputMap(values)
  };
}

function buildOutputMap(values) {
  return Object.fromEntries(
    Object.entries(values).map(([name, content]) => [
      name,
      {
        type: outputTypes[name],
        content: content ?? ''
      }
    ])
  );
}
