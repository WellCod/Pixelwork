import { TILESETS, TILE_PX, compileMap, frameOf, isWalkable, zoneAt, type TilesetId } from '@pixelwork/shared';
import { apply, objectLayer, placeFurniture, type TiledDoc } from '@pixelwork/shared/editor';

const additions = [
  { zone: 'engenharia', set: 'furniture-2x2', item: 'corkboard', x: 21, bottom: 10 },
  { zone: 'engenharia', set: 'furniture-2x1', item: 'bench', x: 21, bottom: 11 },
  { zone: 'copa', set: 'furniture-3x2', item: 'kitchen-counter', x: 14, bottom: 23 },
  { zone: 'copa', set: 'furniture-3x2', item: 'kitchen-counter', x: 19, bottom: 23 },
] as const satisfies readonly { zone: string; set: TilesetId; item: string; x: number; bottom: number }[];

/** Decora somente os pontos livres dessas duas salas do mapa da demo. */
export function withDemoFurniture(original: TiledDoc): TiledDoc {
  let doc = original;
  let compiled = compileMap(doc);
  if (!compiled.ok) return doc;
  for (const { zone, set, item, x, bottom } of additions) {
    const { tileWidth, tileHeight } = TILESETS[set];
    const top = bottom + 1 - tileHeight / TILE_PX;
    const right = x + tileWidth / TILE_PX;
    const occupied = objectLayer(doc, 'furniture').objects.some((object) =>
      object.x < right * TILE_PX && object.x + Math.max(TILE_PX, object.width) > x * TILE_PX &&
      object.y > top * TILE_PX && object.y - Math.max(TILE_PX, object.height) < (bottom + 1) * TILE_PX);
    if (occupied) continue;
    let free = true;
    for (let ty = top; ty <= bottom; ty++) {
      for (let tx = x; tx < right; tx++) {
        if (!isWalkable(compiled.map, tx, ty) || zoneAt(compiled.map, tx, ty).key !== zone) free = false;
      }
    }
    if (!free) continue;
    const place = placeFurniture(doc, set, frameOf(set, item), x, bottom);
    if (!place) continue;
    const candidate = apply(doc, place).doc;
    const result = compileMap(candidate);
    if (!result.ok || result.map.furnitureSeats.length !== compiled.map.furnitureSeats.length) continue;
    doc = candidate;
    compiled = result;
  }
  return doc;
}
