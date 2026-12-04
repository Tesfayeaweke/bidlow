import { loadEnv } from './config/env';
import { runMigrationsUp } from './db/migrate';
import { createHowlowApp } from './app';

async function main(): Promise<void> {
  const env = loadEnv();
  const ctx = await createHowlowApp(env);

  await runMigrationsUp(ctx.pool);
  ctx.bidWriter.start(200);
  ctx.closeService.startScheduler(1000);

  ctx.server.listen(env.PORT, () => {
    console.log(`HOWLOW Stage 2 API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const gracefulExit = async () => {
    await ctx.shutdown();
    ctx.server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void gracefulExit());
  process.on('SIGTERM', () => void gracefulExit());
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
