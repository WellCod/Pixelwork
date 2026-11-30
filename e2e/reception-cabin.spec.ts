import { randomBytes } from 'node:crypto';
import { compileMap, type ClientMsg, type CompiledMap, type ServerMsg } from '@pixelwork/shared';
import { apply, receptionCabinOf, removeObject, type TiledDoc } from '@pixelwork/shared/editor';
import { invites } from '@pixelwork/shared/schema';
import { expect, test, type Page } from '@playwright/test';
import { RECEPTION_REMOVAL_WARNING } from '../packages/client/src/editor/reception-warning.ts';
import { hashToken } from '../packages/server/src/auth/sessions.ts';
import { createDb } from '../packages/server/src/db.ts';
import { findDemoSpaceId } from '../packages/server/src/demo.ts';

type ReceptionDebug = {
  world: {
    map: CompiledMap;
    receptionAnswer: string;
    receptionSession: Extract<ServerMsg, { t: 'reception.session' }> | null;
  };
  media: NonNullable<Window['__pixelwork']>['media'];
  connection: { send(message: ClientMsg): void };
};

test.skip(process.env.PIXELWORK_RECEPTION_E2E !== '1', 'Requer a demo local com voz e o coworking Teste da recepção.');
test.use({ trace: 'off' });

async function askAboutAurora(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Perguntar por texto', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Recepção por texto' });
  await dialog.getByRole('textbox', { name: 'Sua pergunta' }).fill('Onde fica a Sala Aurora?');
  await dialog.getByRole('button', { name: 'Perguntar', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Aurora');
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
}

async function startVoice(page: Page): Promise<string> {
  const enableMic = page.getByRole('button', { name: 'Ativar microfone para conversar' });
  if (await enableMic.isVisible()) await enableMic.click();
  await page.getByRole('button', { name: 'Conversar com IA', exact: true }).click();
  const subscribed = await page.waitForFunction(() => {
    const { world, media } = window.__pixelwork as unknown as ReceptionDebug;
    const session = world.receptionSession;
    return session?.state === 'active' && media.debugState()[session.identity]?.audio ? session.identity : '';
  }, null, { timeout: 25_000 });
  try {
    return await subscribed.jsonValue();
  } finally {
    await subscribed.dispose();
  }
}

async function probeReceptionText(page: Page, frames: ServerMsg[], pongId: number): Promise<string | undefined> {
  const firstProbeFrame = frames.length;
  await page.evaluate((id) => {
    const { connection } = window.__pixelwork as unknown as ReceptionDebug;
    connection.send({ t: 'reception.ask', text: 'Onde fica a Sala Aurora?' });
    connection.send({ t: 'ping', id });
  }, pongId);
  // O pong marca que o servidor já processou a pergunta neste WebSocket.
  await expect.poll(() => frames.slice(firstProbeFrame).some((frame) => frame.t === 'pong' && frame.id === pongId)).toBe(true);
  return frames.slice(firstProbeFrame).find((frame) => frame.t === 'reception.answer')?.text;
}

test('cancelar preserva a cabine e remover e restaurar altera voz e texto no mapa de teste', async ({ browser, baseURL, request }) => {
  test.setTimeout(120_000);
  const { DATABASE_URL, DEMO_SPACE_SLUG, PUBLIC_URL, VITE_RECEPTION_TEST_SPACE_ID: labId } = process.env;
  if (!DATABASE_URL || !DEMO_SPACE_SLUG || !PUBLIC_URL || !labId || !baseURL) {
    throw new Error('Carregue o ambiente do servidor e configure VITE_RECEPTION_TEST_SPACE_ID.');
  }
  const origin = new URL(baseURL).origin;
  if (origin !== new URL(PUBLIC_URL).origin || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(DATABASE_URL).hostname)) {
    throw new Error('Use a origem da demo e o Postgres local.');
  }
  const { db, pool } = createDb(DATABASE_URL);
  const contexts = new Set<Awaited<ReturnType<typeof browser.newContext>>>();
  const readSpace = (id: string) => db.query.spaces.findFirst({ where: (table, { eq }) => eq(table.id, id) });
  try {
    const sharedId = await findDemoSpaceId(db, DEMO_SPACE_SLUG);
    const lab = await readSpace(labId);
    if (!sharedId || labId === sharedId || lab?.slug !== 'teste-recepcao' || !lab.receptionEnabled) {
      throw new Error('O alvo precisa ser o coworking Teste da recepção com atendimento habilitado.');
    }
    const sharedBefore = await readSpace(sharedId);
    expect(sharedBefore).toBeDefined();

    const labSpaceId = lab.id;
    const frames: ServerMsg[] = [];
    async function join(role: 'admin' | 'member'): Promise<Page> {
      const token = randomBytes(32).toString('base64url');
      await db.insert(invites).values({
        tokenHash: hashToken(token), spaceId: labSpaceId, role, usesLeft: 1, expiresAt: new Date(Date.now() + 120_000),
      });
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, permissions: ['microphone'] });
      contexts.add(context);
      // Bloqueia gravação de mapa fora do laboratório, mesmo se a interface apontar para o coworking errado.
      await context.route('**/spaces/*/map', (route) => {
        const request = route.request();
        return request.method() === 'PUT' && request.url() !== origin + '/spaces/' + labSpaceId + '/map'
          ? route.abort() : route.continue();
      });
      const page = await context.newPage();
      if (role === 'member') page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return;
        socket.on('framereceived', ({ payload }) => {
          if (typeof payload === 'string') frames.push(JSON.parse(payload) as ServerMsg);
        });
      });
      await page.goto('/invite/' + token);
      await page.getByRole('button', { name: 'Entrar como convidado', exact: true }).click();
      await page.getByRole('button', { name: 'Aceitar convite', exact: true }).click();
      await expect(page.getByRole('combobox', { name: 'Coworking' })).toHaveValue(labSpaceId);
      const intro = page.getByRole('button', { name: 'Entendi', exact: true });
      if (await intro.isVisible()) await intro.click();
      await page.waitForFunction(() => window.__pixelwork?.media.connected);
      return page;
    }

    const admin = await join('admin');
    const visitor = await join('member');
    const anonymous = await browser.newContext({ ignoreHTTPSErrors: true, storageState: { cookies: [], origins: [] } });
    contexts.add(anonymous);
    const remove = admin.getByRole('button', { name: 'Remover cabine', exact: true });
    const restore = admin.getByRole('button', { name: 'Restaurar cabine', exact: true });
    const visitorCabinActions = visitor.getByRole('button', { name: /^(Remover|Restaurar) cabine$/ });
    const before = await readSpace(lab.id);
    const cabin = before && receptionCabinOf(before.map as TiledDoc);
    if (!before || !cabin) {
      throw new Error('Restaure a cabine no laboratório antes de executar o E2E.');
    }
    const originalMap = before.map as TiledDoc;
    const removalMap = apply(originalMap, removeObject(originalMap, 'furniture', cabin.id)).doc;
    const mapUrl = origin + '/spaces/' + lab.id + '/map';
    let publications = 0;
    admin.on('request', (request) => {
      if (request.url() === mapUrl && request.method() === 'PUT') publications++;
    });
    let removedVersion: number | undefined;

    const expectCabinChangeBlocked = async (map: unknown, current: typeof before) => {
      expect(compileMap(map).ok).toBe(true);
      await expect(visitorCabinActions).toHaveCount(0);
      const blocked = [
        { session: anonymous.request, status: 401, error: 'unauthenticated', role: 'usuário sem login' },
        { session: visitor.request, status: 403, error: 'admin_only', role: 'membro comum' },
        { session: request, status: 404, error: 'not_found', role: 'usuário sem vínculo' },
      ];
      for (const { session, status, error, role } of blocked) {
        const response = await session.put(mapUrl, {
          headers: { Origin: origin },
          data: { map, baseVersion: current.mapVersion },
        });
        if (response.ok() && current.mapVersion === before.mapVersion) {
          removedVersion = current.mapVersion + 1;
        }
        expect(response.status(), role).toBe(status);
        expect(await response.json()).toEqual({ error });
        expect(await readSpace(lab.id)).toEqual(current);
      }
    };

    const expectStaleChangeBlocked = async (map: TiledDoc, current: typeof before) => {
      const compiled = compileMap(map);
      if (!compiled.ok) throw new Error('A alteração da cabine precisa ser válida.');
      expect(current.mapVersion).toBeGreaterThan(before.mapVersion);
      const response = await admin.request.put(mapUrl, {
        headers: { Origin: origin },
        data: { map, baseVersion: before.mapVersion },
      });
      if (response.ok() && !compiled.map.reception) {
        removedVersion = current.mapVersion + 1;
      }
      expect(response.status()).toBe(409);
      expect(await response.json()).toEqual({ error: 'stale_map', version: current.mapVersion });
      expect(await readSpace(lab.id)).toEqual(current);
    };

    const expectInvalidChangeBlocked = async (map: TiledDoc, current: typeof before) => {
      const response = await admin.request.put(mapUrl, {
        headers: { Origin: origin },
        data: { map: { ...map, tilewidth: 0 }, baseVersion: current.mapVersion },
      });
      if (response.ok()) {
        removedVersion = current.mapVersion + 1;
      }
      expect(response.status()).toBe(422);
      expect(await response.json()).toEqual({ error: 'invalid_map', errors: [{ code: 'wrong_tile_size' }] });
      expect(await readSpace(lab.id)).toEqual(current);
    };

    const expectInvalidBodyBlocked = async (map: TiledDoc, current: typeof before) => {
      expect(compileMap(map).ok).toBe(true);
      const response = await admin.request.put(mapUrl, {
        headers: { Origin: origin },
        data: { map, baseVersion: String(current.mapVersion) },
      });
      if (response.ok()) {
        removedVersion = current.mapVersion + 1;
      }
      expect(response.status()).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'invalid_body', issues: [{ path: 'baseVersion' }] });
      expect(await readSpace(lab.id)).toEqual(current);
    };

    try {
      expect((await anonymous.request.get(origin + '/me')).status()).toBe(401);
      // A terceira sessão entra como convidado sem consumir um convite do laboratório.
      const outsideLogin = await request.post(origin + '/auth/guest', { headers: { Origin: origin }, data: {} });
      expect(outsideLogin.status()).toBe(201);
      expect((await request.get(origin + '/me')).status()).toBe(200);
      expect((await request.get(origin + '/spaces/' + lab.id)).status()).toBe(404);

      await test.step('Somente o admin pode remover a cabine', async () => {
        await expect(remove).toBeEnabled();
        await expectCabinChangeBlocked(removalMap, before);
      });
      await test.step('Remover a cabine com mapa inválido retorna 422', async () => {
        await expectInvalidChangeBlocked(removalMap, before);
      });
      await test.step('Remover a cabine com corpo inválido retorna 400', async () => {
        await expectInvalidBodyBlocked(removalMap, before);
      });
      await askAboutAurora(visitor);
      const firstVoice = await startVoice(visitor);

      await test.step('Cancelar mantém a cabine e a mesma sessão de voz e permite perguntas por texto', async () => {
        const cancellation = admin.waitForEvent('dialog', { timeout: 15_000 }).then(async (dialog) => {
          const message = dialog.message();
          await dialog.dismiss();
          return message;
        });
        const [message] = await Promise.all([cancellation, remove.click({ timeout: 15_000 })]);
        expect(message).toBe(RECEPTION_REMOVAL_WARNING + '\n\nSalvar mesmo assim?');
        await expect(remove).toBeEnabled();
        await expect(restore).toHaveCount(0);

        // Durante a voz, o painel exibe o atendimento ativo. Confere o texto pelo mesmo WebSocket da interface.
        expect(await probeReceptionText(visitor, frames, 1924112)).toContain('Aurora');
        const preserved = await visitor.evaluate((identity) => {
          const { world, media } = window.__pixelwork as unknown as ReceptionDebug;
          const session = world.receptionSession;
          return {
            seated: world.map.reception?.seated,
            sameSession: session?.state === 'active' && session.identity === identity,
            subscribed: media.debugState()[identity]?.audio,
          };
        }, firstVoice);
        expect(preserved).toEqual({ seated: true, sameSession: true, subscribed: true });
        expect(publications).toBe(0);
        expect(await readSpace(lab.id)).toEqual(before);
      });

      const confirmation = admin.waitForEvent('dialog', { timeout: 15_000 }).then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        return message;
      });
      const removal = admin.waitForResponse(
        (response) => response.url() === mapUrl && response.request().method() === 'PUT',
        { timeout: 15_000 },
      ).then((response) => {
        expect(response.ok()).toBe(true);
        removedVersion = before.mapVersion + 1;
      });
      const [message] = await Promise.all([confirmation, removal, remove.click({ timeout: 15_000 })]);
      expect(message).toBe(RECEPTION_REMOVAL_WARNING + '\n\nSalvar mesmo assim?');
      await visitor.waitForFunction((identity) => {
        const { world, media } = window.__pixelwork as unknown as ReceptionDebug;
        const session = world.receptionSession;
        return session?.state === 'ended' && session.reason === 'unavailable' &&
          !world.map.reception && !media.debugState()[identity]?.audio;
      }, firstVoice, { timeout: 15_000 });
      await expect(visitor.getByRole('button', { name: 'Perguntar por texto', exact: true })).toHaveCount(0);

      expect(await probeReceptionText(visitor, frames, 1924113)).toBeUndefined();
      expect(await visitor.evaluate(() => (window.__pixelwork as unknown as ReceptionDebug).world.receptionAnswer)).toBe('');

      const withoutCabin = await readSpace(lab.id);
      if (!withoutCabin || withoutCabin.mapVersion !== removedVersion) {
        throw new Error('A versão publicada sem a cabine não foi encontrada.');
      }
      await test.step('Somente o admin pode restaurar a cabine', async () => {
        await expect(restore).toBeEnabled();
        await expectCabinChangeBlocked(originalMap, withoutCabin);
      });
      await test.step('Restaurar com a versão anterior à remoção retorna 409', async () => {
        await expectStaleChangeBlocked(originalMap, withoutCabin);
      });
      await test.step('Restaurar a cabine com mapa inválido retorna 422', async () => {
        await expectInvalidChangeBlocked(originalMap, withoutCabin);
      });
      await test.step('Restaurar a cabine com corpo inválido retorna 400', async () => {
        await expectInvalidBodyBlocked(originalMap, withoutCabin);
      });
      await restore.click();
      await expect(remove).toBeEnabled();
      await askAboutAurora(visitor);
      const newVoice = await startVoice(visitor);
      expect(newVoice).not.toBe(firstVoice);
      await visitor.getByRole('button', { name: 'Encerrar', exact: true }).click();
      const restored = await readSpace(lab.id);
      if (!restored) throw new Error('O mapa restaurado não foi encontrado.');
      expect(restored.mapVersion).toBe(before.mapVersion + 2);
      const compiled = compileMap(restored.map);
      expect(compiled.ok && compiled.map.reception?.seated).toBe(true);
      await test.step('Remover com uma versão anterior à restauração retorna 409', async () => {
        await expectStaleChangeBlocked(removalMap, restored);
      });
    } finally {
      // Se uma asserção falhar após remover, restaura a versão inicial apenas se ninguém editou depois.
      const current = await readSpace(lab.id);
      if (removedVersion !== undefined && current?.mapVersion === removedVersion) {
        const response = await admin.request.put(mapUrl, {
          headers: { Origin: origin }, data: { map: before.map, baseVersion: removedVersion },
        });
        expect(response.ok(), 'restauração do laboratório após falha').toBe(true);
      }
      expect(await readSpace(sharedId)).toEqual(sharedBefore);
    }
  } finally {
    await Promise.all([...contexts].map((context) => context.close())).finally(() => pool.end());
  }
});
