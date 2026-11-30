import type * as Phaser from 'phaser';

/** Detalhes superficiais do console, sem novos tiles ou áreas de interação. */
export function decorateArcade(scene: Phaser.Scene, x: number, bottom: number, alternate: boolean): (time: number) => void {
  const screen = scene.add.graphics().setPosition(x, bottom - 32).setDepth(bottom + 0.01);
  const light = alternate ? 0xf3a833 : 0x56ded6;
  return (time) => {
    const step = Math.floor(time / 240) % 4;
    screen.clear()
      .fillStyle(light).fillRect(10, 2, 12, 2).fillRect(10, 21, 12, 4)
      .fillStyle(0x2e222f).fillRect(11, 5, 10, 7).fillRect(12, 22, 8, 2)
      .fillStyle(0xffffff, 0.7).fillRect(15, 5 + step * 2, 1, 1)
      .fillStyle(light).fillRect(alternate ? 17 : 12, 8, 3, 2);
    for (let i = 0; i < 4; i++) {
      if ((i % 2 === 0) !== alternate) screen.fillRect(12 + i * 2, 22, 2, 1);
    }
  };
}

export function animateAquarium(scene: Phaser.Scene, x: number, bottom: number): (time: number) => void {
  const water = scene.add.graphics().setPosition(x, bottom - 16).setDepth(bottom + 0.01);
  return (time) => {
    const step = Math.floor(time / 260);
    const progress = step % 24;
    const fishX = 9 + (progress > 12 ? 24 - progress : progress);
    const bubbleY = 8 - (step % 6);
    water.clear().fillStyle(0x2e222f, 0.45).fillRect(fishX, 6, 3, 1)
      .fillRect(fishX + (progress < 12 ? -1 : 3), 7, 1, 1)
      .fillStyle(0xffffff, 0.78).fillRect(26, bubbleY, 1, 1).fillRect(23, 3 + ((step + 3) % 5), 1, 1)
      .fillRect(9 + (step % 8), 2, 4, 1);
  };
}
