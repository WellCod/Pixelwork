import { apply, placeReceptionCabin, type TiledDoc } from '@pixelwork/shared/editor';
import { useState } from 'react';
import { ApiError, mapApi, type SpaceDetail } from '../api.ts';

// Canto inferior esquerdo da cabine no mapa inicial do laboratório da demo.
const CABIN_TILE = { x: 34, y: 14 };

interface Props {
  space: SpaceDetail;
  disabled: boolean;
  onError: (error: Error) => void;
}

export function RestoreTestReceptionButton({ space, disabled, onError }: Props) {
  const [saving, setSaving] = useState(false);

  const restore = async () => {
    const doc = space.map as TiledDoc;
    const command = placeReceptionCabin(doc, CABIN_TILE.x, CABIN_TILE.y);
    if (!command) {
      onError(new Error('O lugar original da cabine precisa estar livre. Libere o espaço ou coloque a cabine pelo editor.'));
      return;
    }
    setSaving(true);
    try {
      await mapApi.save(space.id, apply(doc, command).doc, space.mapVersion);
    } catch (error) {
      onError(new Error(error instanceof ApiError && error.code === 'stale_map'
        ? 'O mapa mudou enquanto você restaurava a cabine. Recarregue o coworking e tente novamente.'
        : 'Não deu para restaurar a cabine. Tente novamente.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <button type="button" disabled={disabled || saving} onClick={() => void restore()}>
      {saving ? 'Restaurando cabine…' : 'Restaurar cabine'}
    </button>
  );
}
