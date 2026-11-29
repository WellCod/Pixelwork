import { apply, placeReceptionCabin, receptionCabinOf, removeObject, type TiledDoc } from '@pixelwork/shared/editor';
import { useState } from 'react';
import { ApiError, mapApi, type SpaceDetail } from '../api.ts';
import { RECEPTION_REMOVAL_WARNING } from '../editor/reception-warning.ts';

// Canto inferior esquerdo da cabine no mapa inicial do laboratório da demo.
const CABIN_TILE = { x: 34, y: 14 };

interface Props {
  space: SpaceDetail;
  hasReception: boolean;
  disabled: boolean;
  onError: (error: Error) => void;
}

export function TestReceptionCabinButton({ space, hasReception, disabled, onError }: Props) {
  const [saving, setSaving] = useState(false);
  const doc = space.map as TiledDoc;
  const cabin = receptionCabinOf(doc);
  if (hasReception && !cabin) return null;

  const updateCabin = async () => {
    const command = cabin
      ? removeObject(doc, 'furniture', cabin.id)
      : placeReceptionCabin(doc, CABIN_TILE.x, CABIN_TILE.y);
    if (!command) {
      onError(new Error('O lugar original da cabine precisa estar livre. Libere o espaço ou coloque a cabine pelo editor.'));
      return;
    }
    if (cabin && !confirm(`${RECEPTION_REMOVAL_WARNING}\n\nSalvar mesmo assim?`)) return;
    setSaving(true);
    try {
      await mapApi.save(space.id, apply(doc, command).doc, space.mapVersion);
    } catch (error) {
      onError(new Error(error instanceof ApiError && error.code === 'stale_map'
        ? 'O mapa mudou enquanto você editava a cabine. Recarregue o coworking e tente novamente.'
        : 'Não deu para salvar a alteração da cabine. Tente novamente.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <button type="button" disabled={disabled || saving} onClick={() => void updateCabin()}>
      {saving ? 'Salvando…' : cabin ? 'Remover cabine' : 'Restaurar cabine'}
    </button>
  );
}
