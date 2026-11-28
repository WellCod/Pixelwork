import { compileMap } from '@pixelwork/shared';
import { spaceMembers } from '@pixelwork/shared/schema';
import { CommandStack, objectLayer, placeReceptionCabin, receptionCabinOf, removeObject, type TiledDoc } from '@pixelwork/shared/editor';
import { buildTestMap } from '@pixelwork/shared/testing';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { loadDemoTemplate } from '../demo.ts';
import { FakeMedia } from '../test/fake-media.ts';
import { api, Bot, loginGuest, startTestServer, until } from '../test/harness.ts';

describe('configuração por coworking da recepção', () => {
  it('publica uma cabine pelo editor e encerra o atendimento ao publicar sua remoção', async () => {
    const map = buildTestMap({ width: 20, height: 12, spawns: [[1, 1]],
      zones: [{ key: 'aurora', name: 'Aurora', type: 'meeting', x: 8, y: 3, w: 3, h: 3 }] }) as unknown as TiledDoc;
    const stack = new CommandStack(map);
    expect(placeReceptionCabin(map, 2, 1)).toBeNull();
    const placement = placeReceptionCabin(map, 2, 3);
    expect(placement?.kind).toBe('batch');
    stack.execute(placement);
    const published = stack.doc;
    const compiled = compileMap(published);
    expect(compiled.ok && compiled.map.reception).toEqual({ x: 3, y: 1, seated: true });
    expect(placeReceptionCabin(published, 5, 3)).toBeNull();
    stack.undo();
    expect(stack.doc).toEqual(map);
    stack.redo();
    expect(stack.doc).toEqual(published);

    const [seatedPoint] = objectLayer(published, 'reception').objects;
    if (!seatedPoint) throw new Error('ponto da recepção ausente');
    const legacyPoint = { ...seatedPoint, x: 24, y: 24, properties: [] };
    const legacy = new CommandStack({
      ...map, layers: [...map.layers, { name: 'reception', type: 'objectgroup', objects: [legacyPoint] }],
    });
    legacy.execute(placeReceptionCabin(legacy.doc, 2, 3));
    expect(objectLayer(legacy.doc, 'reception').objects).toMatchObject([{ id: legacyPoint.id, x: seatedPoint.x, y: seatedPoint.y }]);
    legacy.undo();
    expect(objectLayer(legacy.doc, 'reception').objects).toEqual([legacyPoint]);

    const media = new FakeMedia();
    const stopVoice = vi.fn(() => Promise.resolve());
    const server = await startTestServer({ map, media, receptionVoice: {
      mode: 'local', ready: () => true, start: () => Promise.resolve(), stop: stopVoice,
    } });
    let bot: Bot | undefined;
    try {
      const guest = await loginGuest(server);
      const root = `/spaces/${server.spaceId}`;
      await server.db.update(spaceMembers).set({ role: 'admin' })
        .where(and(eq(spaceMembers.spaceId, server.spaceId), eq(spaceMembers.userId, guest.id)));
      bot = await Bot.connect(server, guest);
      expect((await bot.next('welcome')).reception).toBeUndefined();
      expect((await api(server, guest, 'PUT', `${root}/map`, { map: published, baseVersion: 1 })).status).toBe(200);
      expect((await api(server, guest, 'GET', `${root}/reception`)).json)
        .toEqual({ enabled: false, installationEnabled: true, hasMarker: true });
      expect((await api(server, guest, 'PUT', `${root}/reception`, { enabled: true })).status).toBe(200);
      const state = await bot.next('reception.state', (message) => Boolean(message.reception));
      expect(state.reception).toMatchObject({ x: 3, y: 1, voice: 'local', status: 'available' });
      bot.send({ t: 'reception.ask', text: 'Onde fica a Sala Aurora?' });
      expect((await bot.next('reception.answer')).text).toContain('Aurora');
      bot.send({ t: 'reception.start', consent: true });
      const session = await bot.next('reception.session', (message) => message.state === 'active');
      if (session.state !== 'active') throw new Error('sessão de voz ausente');

      const cabin = receptionCabinOf(stack.doc);
      if (!cabin) throw new Error('balcão da recepção ausente');
      stack.execute(removeObject(stack.doc, 'furniture', cabin.id));
      const removed = stack.doc;
      expect(receptionCabinOf(removed)).toBeUndefined();
      const withoutReception = compileMap(removed);
      expect(withoutReception.ok && withoutReception.map.reception === undefined).toBe(true);
      stack.undo();
      expect(stack.doc).toEqual(published);
      stack.redo();
      expect(stack.doc).toEqual(removed);

      expect((await api(server, guest, 'PUT', `${root}/map`, { map: removed, baseVersion: 2 })).status).toBe(200);
      expect(await bot.next('reception.session', (message) => message.state === 'ended'))
        .toMatchObject({ state: 'ended', reason: 'unavailable' });
      expect((await bot.next('reception.state', (message) => message.reception === null)).reception).toBeNull();
      await until(() => media.removed.some(({ identity }) => identity === session.identity));
      expect(stopVoice).toHaveBeenCalledOnce();
      expect((await api(server, guest, 'GET', `${root}/reception`)).json)
        .toEqual({ enabled: true, installationEnabled: true, hasMarker: false });

      bot.send({ t: 'reception.ask', text: 'Onde fica a Sala Aurora?' });
      bot.send({ t: 'reception.start', consent: true });
      expect(await bot.next('reception.session', (message) => message.state === 'ended'))
        .toMatchObject({ state: 'ended', reason: 'unavailable' });
      await bot.flush();
      expect(bot.inbox.some(({ t }) => t === 'reception.answer')).toBe(false);
    } finally {
      await bot?.close();
      await server.stop();
    }
  });

  it('tem default desligado e só um admin pode habilitar a configuração', async () => {
    const server = await startTestServer({ map: loadDemoTemplate() });
    try {
      const guest = await loginGuest(server);
      const path = `/spaces/${server.spaceId}/reception`;
      expect((await api(server, guest, 'GET', path)).status).toBe(403);
      expect((await api(server, guest, 'PUT', path, { enabled: true })).status).toBe(403);
      await server.db.update(spaceMembers).set({ role: 'admin' })
        .where(and(eq(spaceMembers.spaceId, server.spaceId), eq(spaceMembers.userId, guest.id)));
      expect((await api(server, guest, 'GET', path)).json).toEqual({ enabled: false, installationEnabled: false, hasMarker: true });
      expect((await api(server, guest, 'PUT', path, { enabled: 'true' })).status).toBe(400);
      expect((await api(server, guest, 'PUT', path, { enabled: true })).json).toEqual({ enabled: true, installationEnabled: false, hasMarker: true });
      expect((await api(server, guest, 'GET', path)).json).toEqual({ enabled: true, installationEnabled: false, hasMarker: true });
    } finally {
      await server.stop();
    }
  });
});
