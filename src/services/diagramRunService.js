import { DiagramRun } from '../models/DiagramRun.js';

export async function saveDiagramRun(payload) {
  return DiagramRun.create(payload);
}

export async function findDiagramRun(id) {
  return DiagramRun.findById(id).lean();
}
