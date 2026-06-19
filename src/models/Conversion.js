import mongoose from 'mongoose';

const conversionSchema = new mongoose.Schema(
  {
    repoUrl: { type: String, required: true },
    repository: { type: String, required: true },
    files: { type: [String], default: [] }
  },
  { timestamps: true }
);

export default mongoose.models.Conversion ?? mongoose.model('Conversion', conversionSchema);

