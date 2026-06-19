import 'dotenv/config';

export const env = {
  port: Number(process.env.PORT ?? 4000),
  mongodbUri: process.env.MONGODB_URI ?? '',
  githubToken: process.env.GITHUB_TOKEN ?? ''
};

