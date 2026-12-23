'use client';

/**
 * Частини `ChatPanel` для кімнат: перемикач «Світ» / «Країна» (з меню країн для кімнати перегляду) і підпис порожньої
 * кімнати країни.
 */
import { useTranslations } from 'next-intl';
import { Flag } from '@/components/primitives/Flag';
import { SegmentedControl, type SegmentOption } from '@/components/primitives/SegmentedControl';
import { getData } from '@/lib/data/load';
import type { RoomKey } from '@/components/chat/hooks/useChatPanelRoom';
import s from './chatRooms.module.css';

/** Вкладка чату: кімната чи «Стрімери» (SPEC-27). */
export type ChatTab = RoomKey | 'streamers';

export function ChatRoomSwitcher({
  country,
  countries,
  onCountryChange,
  activeKey,
  onRoomChange,
  streamers,
}: {
  country?: { iso: string; name: string };
  countries?: { iso: string; name: string }[];
  onCountryChange?: (iso: string) => void;
  activeKey: ChatTab;
  onRoomChange: (key: ChatTab) => void;
  /** Скільки стрімерів зараз на сайті; без значення вкладки немає. */
  streamers?: number;
}) {
  const t = useTranslations('chat');
  const ts = useTranslations('streamer.chat');
  const multi = !!countries && countries.length > 1 && !!country;
  const options: SegmentOption[] = [
    { value: 'world', label: t('roomWorld') },
    ...(country
      ? [
          {
            value: 'country',
            label: country.iso.toUpperCase(),
            flag: country.iso,
            ariaLabel: t('roomCountryAria', { country: country.name }),
            ...(multi
              ? {
                  menu: {
                    selected: country.iso,
                    items: countries!.map((c) => ({ value: c.iso, label: c.name, flag: c.iso })),
                    onSelect: (iso: string) => {
                      onCountryChange?.(iso);
                      onRoomChange('country');
                    },
                  },
                }
              : {}),
          } satisfies SegmentOption,
        ]
      : []),
    ...(streamers === undefined ? [] : [{ value: 'streamers', label: ts('tab'), count: streamers, ariaLabel: ts('tabAria', { count: streamers }) }]),
  ];
  return (
    <SegmentedControl
      label={t('roomsLabel')}
      value={activeKey}
      onValueChange={(v) => onRoomChange(v as ChatTab)}
      options={options}
      className={streamers === undefined ? undefined : s.rooms}
    />
  );
}

/** Рядок під заголовком порожньої кімнати країни: «Тут ще нікого…» і прапор глядача. */
export function ChatEmptyCountrySub({ country, ownFlag }: { country: { iso: string; name: string }; ownFlag: string | null | undefined }) {
  const t = useTranslations('chat');
  return (
    <>
      {t('emptyCountryRoom', { country: country.name })}
      {ownFlag ? (
        <>
          {' '}
          {t('emptyCountryFlag')}{' '}
          <Flag code={ownFlag} size="xs" name={getData().countries.find((c) => c.flagCode === ownFlag)?.name.uk} className="inline-block align-text-bottom" />
        </>
      ) : null}
    </>
  );
}
