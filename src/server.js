import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { env } from './config/env.js';

async function start() {
  await connectDatabase();
  const app = createApp();
  app.listen(env.port, () => {
    console.log(`md-diagram backend listening on ${env.port}`);
  });
}

start().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

