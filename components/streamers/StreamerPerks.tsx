/** Що дає пас для стрімера (SPEC-27): перелік у картці оформлення, на успіху й на запрошенні. */
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon, type IconName } from '@/components/primitives/Icon';
import s from '@/components/pass/pass.module.css';

const PERKS: readonly { key: 'perkPass' | 'perkChannel' | 'perkBadge' | 'perkTab'; icon: IconName }[] = [
  { key: 'perkPass', icon: 'ticket' },
  { key: 'perkChannel', icon: 'link' },
  { key: 'perkBadge', icon: 'tick' },
  { key: 'perkTab', icon: 'users' },
];

/** `note` - рядок «Пас не запускає й не перевіряє твою трансляцію» під переліком. */
export function StreamerPerks({ note = false }: { note?: boolean }) {
  const t = useTranslations('streamer.buy');
  return (
    <div data-row="streamer-perks">
      <ul aria-label={t('perksLabel')} className={s.works}>
        {PERKS.map((p) => (
          <li key={p.key}>
            <span aria-hidden="true" className={cn(s.dot, s.dot28)}>
              <Icon name={p.icon} size={15} />
            </span>
            {t(p.key)}
          </li>
        ))}
      </ul>
      {note ? <p className={s.streamerNote}>{t('note')}</p> : null}
    </div>
  );
}
