'use client';

/**
 * Підтвердження «+» → кімната перегляду (варіант B, дошка `Desk-Room-Plus-2`, рішення власника 2026-11-05): під рядком
 * трансляції, в одній картці з ним. Мініатюри — вікна, з якими кімната відкриється: ті, що в ній уже є (порожня — те, що
 * грає зараз), і «+ N · додаєш» (жовта рамка); «Відкрити кімнату» на всю ширину, «Скасувати» під нею.
 *
 * Кімната повна (рішення власника 2026-12-27; телефон — 2 вікна, комп’ютер — 4, однаково): нова трансляція стоїть на місці
 * останнього вікна (`defaultReplaceSlot`), під мініатюрами — замість чого; натиск на іншу мініатюру міняє вікно. Заміна
 * відбувається тут же, до переходу. На десктопі, поки є місце, «+» додає одразу — у панель кімнати (`RoomTray`).
 */
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { useAddToRoom, useRoomViewport } from '@/components/room/hooks/useRoomViewport';
import { sourceTitle } from '@/components/room/roomShare';
import { useLiveData } from '@/lib/api/hooks/live';
import type { StreamRowData } from '@/lib/live/countryData';
import { windowThumb } from '@/lib/live/thumb';
import { defaultReplaceSlot, roomLimit, useRoom, useRoomStore, type RoomTarget } from '@/stores/room';
import s from './roomAddConfirm.module.css';

type TileRow = Pick<StreamRowData, 'id' | 'eventId' | 'title'>;

export interface RoomAddConfirmProps {
  id?: string;
  /** Трансляція, яку додаємо; `auto` — місце (картка події), а не обрана трансляція. */
  row: TileRow & { auto?: true };
  /** Що грає зараз (перше вікно порожньої кімнати); невідоме — лише одна мініатюра. */
  current?: TileRow | null;
  /** Без рядка «Кімната перегляду · N вікон»: його каже заголовок вікна (`RoomAddSheet`). */
  bare?: boolean;
  onConfirm(): void;
  onCancel(): void;
  className?: string;
}

function TileBody({ row, tag, accent }: { row: TileRow; tag: ReactNode; accent?: boolean }) {
  const src = windowThumb(row);
  return (
    <>
      <span className={cn(s.thumb, accent && s.thumbAccent)}>
        {src ? (
          // Мініатюра YouTube: зовнішня адреса, next/image без оптимізації тут зайвий.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" loading="lazy" decoding="async" />
        ) : (
          <Icon name="broadcast" size={18} />
        )}
        <span className={cn(s.tag, accent && s.tagAccent)}>{tag}</span>
      </span>
      <span className={s.tileTitle}>{row.title}</span>
    </>
  );
}

export function RoomAddConfirm({ id, row, current, bare = false, onConfirm, onCancel, className }: RoomAddConfirmProps) {
  const t = useTranslations('country.streams.confirm');
  const tReplace = useTranslations('room.replace');
  const data = useLiveData();
  const viewport = useRoomViewport();
  const limit = roomLimit(viewport);
  const room = useRoom();
  const [picked, setPicked] = useState<number | null>(null);

  // Телефон показує перші два вікна кімнати, зібраної на ширшому екрані.
  const shown = room.windows.slice(0, limit);
  const has = room.windows.some((w) => w.sourceId === row.id);
  const full = !has && shown.length >= limit;
  const seed = !shown.length && current && current.id !== row.id ? current : null;
  const tiles = seed ? [{ ...seed, slot: -1, sound: true }] : shown.map((w) => ({ id: w.sourceId, eventId: w.eventId, title: sourceTitle(data, w), slot: w.slot, sound: w.slot === room.soundSlot }));
  const outSlot = full ? (shown.some((w) => w.slot === picked) ? picked : defaultReplaceSlot({ windows: shown, soundSlot: room.soundSlot })) : null;
  const out = tiles.find((x) => x.slot === outSlot);
  const count = tiles.length + (has || full ? 0 : 1);

  const tagOf = (n: number, sound: boolean) =>
    sound ? (
      <>
        <Icon name="speaker" size={12} />
        {t('sound', { n })}
      </>
    ) : (
      n
    );
  const confirm = () => {
    if (outSlot !== null) useRoomStore.getState().replace(outSlot, { sourceId: row.id, eventId: row.eventId, ...(row.auto ? { auto: true as const } : {}) });
    onConfirm();
  };

  return (
    <div id={id} role="group" aria-labelledby={id && !bare ? `${id}-title` : undefined} aria-label={bare ? t('title') : undefined} data-room-confirm="" data-full={full ? '' : undefined} className={cn(s.box, className)}>
      {bare ? null : (
        <div className={s.head}>
          <span aria-hidden="true" className={s.icon}>
            <Icon name="grid4" size={18} />
          </span>
          <p id={id ? `${id}-title` : undefined} className={s.title}>
            {t('title')}
          </p>
          <span className={s.meta}>{viewport === 'phone' && count === 2 ? t('meta') : t('metaCount', { count, limit })}</span>
        </div>
      )}
      {full ? (
        <div role="radiogroup" aria-label={tReplace('hintPhone')} className={cn(s.tiles, tiles.length > 2 && s.tilesGrid)}>
          {tiles.map((x, i) => {
            const on = x.slot === outSlot;
            return (
              <button
                key={x.slot}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={tReplace('pickLabel', { position: i + 1, title: x.title })}
                data-replace-slot={x.slot}
                onClick={() => setPicked(x.slot)}
                className={cn('t2f-focus', s.tile, s.tileBtn)}
              >
                <TileBody row={on ? row : x} tag={on ? t('adding', { n: i + 1 }) : tagOf(i + 1, x.sound)} accent={on} />
              </button>
            );
          })}
        </div>
      ) : (
        <div aria-hidden="true" className={cn(s.tiles, count > 2 && s.tilesGrid)}>
          {tiles.map((x, i) => (
            <span key={x.slot} className={s.tile}>
              <TileBody row={x} tag={tagOf(i + 1, x.sound)} accent={has && x.id === row.id} />
            </span>
          ))}
          {has ? null : (
            <span className={s.tile}>
              <TileBody row={row} tag={t('adding', { n: count })} accent />
            </span>
          )}
        </div>
      )}
      {out ? (
        <p className={s.note} role="status" data-room-replaces={out.slot}>
          {t('replaces', { title: out.title })}
        </p>
      ) : has ? (
        <p className={s.note}>{t('already')}</p>
      ) : null}
      <button type="button" data-action="open-room" onClick={confirm} className={cn('t2f-focus t2f-press', s.open)}>
        <Icon name="grid4" size={18} />
        {t('open')}
      </button>
      <button type="button" onClick={onCancel} className={cn('t2f-focus', s.cancel)}>
        {t('cancel')}
      </button>
    </div>
  );
}

/** Те саме вікном на місці чату: «+» на картках комп’ютера, коли кімната повна (`useRoomToggle`). */
export function RoomAddSheet({ target, onClose }: { target: RoomTarget; onClose(): void }) {
  const data = useLiveData();
  const addRoom = useAddToRoom();
  return (
    <div className="px-4 pb-4 pt-2">
      <RoomAddConfirm
        bare
        row={{ id: target.sourceId, eventId: target.eventId, title: sourceTitle(data, target), ...(target.auto ? { auto: true as const } : {}) }}
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          addRoom(target, null);
        }}
      />
    </div>
  );
}
