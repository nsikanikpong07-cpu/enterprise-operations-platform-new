import { AppDataSource } from './data-source.js';

try {
  await AppDataSource.initialize();
  const applied = await AppDataSource.runMigrations({ transaction: 'all' });
  for (const migration of applied) console.log(`Applied migration: ${migration.name}`);
  if (!applied.length) console.log('Database migrations are up to date.');
} catch (error) {
  console.error('Database migrations failed. The backend will not start.', error instanceof Error ? error.message : 'Unknown migration error');
  process.exitCode = 1;
} finally {
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
}
