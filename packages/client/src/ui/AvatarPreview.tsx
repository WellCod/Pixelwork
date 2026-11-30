import { characterImageUrl, type AvatarSpec, type CharacterLayer } from '@pixelwork/shared';
import { useEffect, useRef } from 'react';
import { COLS, FRAME_H, FRAME_W, composeAvatar, idleFrame, layersOf, seatedFrame, walkFrames } from '../game/avatar-compose.ts';

/** Cache por URL das camadas já pedidas: várias prévias abertas compartilham o mesmo download. */
const layerImagesByUrl = new Map<string, Promise<HTMLImageElement>>();

/** Carrega a imagem de uma camada do personagem, reaproveitando o pedido em andamento ou já feito. */
function loadLayer(layer: CharacterLayer, id: string): Promise<HTMLImageElement> {
  const url = characterImageUrl(layer, id);
  let layerImage = layerImagesByUrl.get(url);
  if (!layerImage) {
    layerImage = new Promise((resolve, reject) => {
      const imageElement = new Image();
      imageElement.onload = () => resolve(imageElement);
      imageElement.onerror = () => reject(new Error(`falha ao carregar ${url}`));
      imageElement.src = url;
    });
    layerImagesByUrl.set(url, layerImage);
  }
  return layerImage;
}

const CROPS = {
  full: { top: 0, height: FRAME_H },
  head: { top: 3, height: 17 },
  outfit: { top: 17, height: 15 },
} as const;

/** Avatar composto, recortado em escala inteira para o editor. */
export function AvatarPreview({ spec, scale = 3, direction = 'down', crop = 'full', pose = 'idle' }: {
  spec: AvatarSpec;
  scale?: number;
  direction?: Parameters<typeof idleFrame>[0];
  crop?: keyof typeof CROPS;
  pose?: 'idle' | 'walk' | 'seated';
}) {
  const { top, height } = CROPS[crop];
  const canvas = useRef<HTMLCanvasElement>(null);

  // Carrega as camadas e compõe a folha para a pose escolhida. `cancelled` descarta o
  // desenho de um avatar antigo quando a escolha muda antes de as imagens chegarem.
  useEffect(() => {
    let cancelled = false;
    let cycle: number | undefined;
    const layers = layersOf(spec);
    void Promise.all(layers.map(([layer, id]) => loadLayer(layer, id))).then((loadedImages) => {
      const targetCanvas = canvas.current;
      if (cancelled || !targetCanvas) return;
      const imageByLayerKey = new Map(layers.map(([layer, id], i) => [`${layer}:${id}`, loadedImages[i]]));
      const sheet = composeAvatar(spec, (layer, id) => {
        const layerImage = imageByLayerKey.get(`${layer}:${id}`);
        if (!layerImage) throw new Error(`camada ausente ${layer}:${id}`);
        return layerImage;
      });
      const context2d = targetCanvas.getContext('2d');
      if (!context2d) return;
      // Pixel art: ampliar sem suavização para os pixels continuarem nítidos.
      context2d.imageSmoothingEnabled = false;
      const draw = (frame: number) => {
        context2d.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
        context2d.drawImage(sheet, (frame % COLS) * FRAME_W, Math.floor(frame / COLS) * FRAME_H + top, FRAME_W, height,
          0, 0, FRAME_W * scale, height * scale);
      };
      const first = idleFrame(direction);
      draw(pose === 'seated' ? seatedFrame(direction) : first);
      if (pose === 'walk' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const frames = walkFrames(direction);
        let step = 0;
        cycle = window.setInterval(() => {
          step = (step + 1) % frames.length;
          draw(frames[step] ?? first);
        }, 125);
      }
    });
    return () => {
      cancelled = true;
      window.clearInterval(cycle);
    };
  }, [spec, scale, direction, top, height, pose]);

  return <canvas ref={canvas} width={FRAME_W * scale} height={height * scale} className="avatar-preview" />;
}
