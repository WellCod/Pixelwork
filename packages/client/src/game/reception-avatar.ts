import { DIR_DELTA, TILE_PX, type AvatarSpec, type Dir } from '@pixelwork/shared';
import type * as Phaser from 'phaser';
import { idleFrame, seatedFrame } from './avatar-compose.ts';
import { ensureAvatarTexture } from './avatar-texture.ts';

const RECEPTION_AVATAR: AvatarSpec = {
  body: 'base', skin: 'medium', hair: 'bun', hairColor: 'black', outfit: 'cardigan', outfitColor: 'green', accessory: 'glasses',
};

/** Banco para uma pose sentada sem cadeira desenhada no móvel. */
export function drawStool(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  return scene.add.graphics()
    .fillStyle(0x2e222f).fillRect(-6, -6, 2, 6).fillRect(4, -6, 2, 6)
    .fillStyle(0x006a6a).fillRect(-7, -9, 14, 5)
    .fillStyle(0x56ded6).fillRect(-5, -9, 10, 1)
    .fillStyle(0x374e4a).fillRect(-5, -2, 10, 1);
}

/** Desenha a recepção na mesma pose no editor e no escritório. */
export function drawReceptionAvatar(scene: Phaser.Scene, tileX: number, tileY: number, seated: boolean,
  facing: Dir = 'down', depth?: number) {
  const [dx] = DIR_DELTA[facing];
  const x = (tileX + 0.5) * TILE_PX + (seated ? dx * 6 : 0);
  // Aproxima o banco do tampo, mantendo o tile de interação atrás do balcão.
  const y = (tileY + 1) * TILE_PX + (seated ? facing === 'down' ? 12 : facing === 'up' ? -5 : 0 : 0);
  const spriteDepth = depth ?? y;
  const sprite = scene.add.sprite(x, y, ensureAvatarTexture(scene, RECEPTION_AVATAR),
    seated ? seatedFrame(facing) : idleFrame(facing)).setOrigin(0.5, 1).setDepth(spriteDepth);
  const stool = seated ? drawStool(scene).setPosition(x, y).setDepth(spriteDepth - 0.3) : undefined;
  return { x, y, sprite, stool };
}
