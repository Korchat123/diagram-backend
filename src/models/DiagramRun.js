import mongoose from 'mongoose';

const fileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    content: { type: String, required: true }
  },
  { _id: false }
);

const outputSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    content: { type: String, default: '' }
  },
  { _id: false }
);

const typedDiagramSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    files: { type: [String], default: [] },
    mdmap: { type: String, required: true },
    diagram: { type: String, required: true },
    markdown: { type: String, required: true },
    html: { type: String, required: true },
    css: { type: String, default: '' },
    outputs: {
      mdmap: { type: outputSchema, required: true },
      diagram: { type: outputSchema, required: true },
      markdown: { type: outputSchema, required: true },
      html: { type: outputSchema, required: true },
      css: { type: outputSchema, required: true }
    }
  },
  { _id: false }
);

const diagramRunSchema = new mongoose.Schema(
  {
    sourceType: { type: String, enum: ['github', 'content', 'diagram', 'folder'], required: true },
    repoUrl: { type: String, default: null },
    branch: { type: String, default: null },
    files: { type: [fileSchema], default: [] },
    mdmap: { type: String, required: true },
    diagram: { type: String, required: true },
    markdown: { type: String, required: true },
    html: { type: String, required: true },
    css: { type: String, default: '' },
    outputs: {
      mdmap: { type: outputSchema, required: true },
      diagram: { type: outputSchema, required: true },
      markdown: { type: outputSchema, required: true },
      html: { type: outputSchema, required: true },
      css: { type: outputSchema, required: true }
    },
    diagrams: { type: [typedDiagramSchema], default: [] }
  },
  { timestamps: true }
);

export const DiagramRun = mongoose.models.DiagramRun || mongoose.model('DiagramRun', diagramRunSchema);
