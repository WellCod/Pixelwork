import { compileMap, findPath, type CompiledMap } from '@pixelwork/shared';
import { objectLayer, type TiledDoc } from '@pixelwork/shared/editor';
import { expect, it } from 'vitest';
import { withDemoFurniture } from './demo-furniture.ts';
import { loadTemplate } from './demo.ts';

function compiled(doc: TiledDoc): CompiledMap {
  const result = compileMap(doc);
  if (!result.ok) throw new Error('Mapa da demo inválido');
  return result.map;
}

it('decora a engenharia e a copa uma vez e mantém os assentos acessíveis', () => {
  const template = loadTemplate('small-office') as TiledDoc;
  const original = objectLayer(template, 'furniture').objects;
  const decorated = withDemoFurniture(template);
  expect(objectLayer(decorated, 'furniture').objects).toHaveLength(original.length + 4);
  expect(withDemoFurniture(decorated)).toEqual(decorated);

  const previous = compiled(template);
  const map = compiled(decorated);
  expect(map.desks).toEqual(previous.desks);
  expect(map.arcades).toEqual(previous.arcades);
  expect(map.furnitureSeats.map(({ key }) => key)).toEqual(previous.furnitureSeats.map(({ key }) => key));
  for (const seat of map.furnitureSeats) {
    expect(seat.approaches.some(([x, y]) => findPath(map, map.spawn, { x, y }) !== null)).toBe(true);
  }
});
