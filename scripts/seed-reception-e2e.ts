import { compileMap, nextProximity } from '@pixelwork/shared';
import { apply, moveSpawn, receptionCabinOf } from '@pixelwork/shared/editor';
import { orgs, spaces } from '@pixelwork/shared/schema';
import { createDb } from '../packages/server/src/db.ts';
import { findDemoSpaceId, loadDemoTemplate } from '../packages/server/src/demo.ts';
import { loadEnv } from '../packages/server/src/env.ts';
import { isUuid, uuidv7 } from '../packages/server/src/ids.ts';

const { DATABASE_URL, DEMO_SPACE_SLUG, PUBLIC_URL } = loadEnv();
const labId = process.env.VITE_RECEPTION_TEST_SPACE_ID;
const loopback = ['localhost', '127.0.0.1', '[::1]'];
if (!labId || !isUuid(labId) || !loopback.includes(new URL(DATABASE_URL).hostname) ||
  !loopback.includes(new URL(PUBLIC_URL).hostname)) {
  throw new Error('Configure o ID do laboratório e use o servidor e o Postgres locais do E2E.');
}

const start = { x: 33, y: 13 };
const template = loadDemoTemplate();
const command = moveSpawn(template, start.x, start.y);
if (!command) throw new Error('Não foi possível posicionar o spawn do laboratório.');
const map = apply(template, command).doc;
const compiled = compileMap(map);
if (!compiled.ok || !compiled.map.reception || !receptionCabinOf(map) ||
  !nextProximity(compiled.map, { ...compiled.map.spawn, id: 'visitante' },
    [{ ...compiled.map.reception, id: 'recepcao' }], new Set()).has('recepcao')) {
  throw new Error('O mapa do laboratório precisa ter uma cabine ao alcance do spawn.');
}

const { db, pool } = createDb(DATABASE_URL);
try {
  const sharedId = await findDemoSpaceId(db, DEMO_SPACE_SLUG);
  if (!sharedId || sharedId === labId) throw new Error('O coworking público deve existir e ser distinto do laboratório.');
  await db.transaction(async (tx) => {
    const orgId = uuidv7();
    await tx.insert(orgs).values({ id: orgId, name: 'Laboratório de E2E', slug: 'laboratorio-e2e-recepcao' });
    await tx.insert(spaces).values({
      id: labId, orgId, name: 'Teste da recepção', slug: 'teste-recepcao', map, receptionEnabled: true,
    });
  });
  console.log('Coworking de teste da recepção criado.');
} finally {
  await pool.end();
}
