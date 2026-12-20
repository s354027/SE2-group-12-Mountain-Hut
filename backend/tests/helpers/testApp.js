// Boots a throwaway instance of the backend app against a temporary SQLite
// database, for integration tests that need a real HTTP server.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function startTestApp(dbPrefix) {
  const tmpDir = mkdtempSync(join(tmpdir(), dbPrefix));
  process.env.DB_PATH = join(tmpDir, 'test.sqlite');

  const { default: app } = await import('../../src/app.js');
  const { sequelize, models } = await import('../../src/db/index.js');
  const { hashPassword } = await import('../../src/services/authService.js');

  await sequelize.sync({ force: true });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function stop() {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await sequelize.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }

  return { app, sequelize, models, hashPassword, baseUrl, stop };
}
