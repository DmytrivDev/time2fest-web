/** Перелік вікна «Що дає пас для стрімера» - у вигляді кроків «Як подарувати пас» (власник 2026-12-23). */
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon, type IconName } from '@/components/primitives/Icon';
import g from '@/components/gift/gift.module.css';

const ITEMS: readonly { n: 1 | 2 | 3 | 4; icon: IconName }[] = [
  { n: 1, icon: 'ticket' },
  { n: 2, icon: 'link' },
  { n: 3, icon: 'tick' },
  { n: 4, icon: 'users' },
];

export function StreamerHowToSteps() {
  const t = useTranslations('streamer.howto');
  return (
    <ul className={cn(g.giftSteps, g.giftStepsCompact)} data-row="streamer-perks">
      {ITEMS.map(({ n, icon }) => (
        <li key={n} className={g.giftStep}>
          <span aria-hidden="true" className={g.giftStepIcon}>
            <Icon name={icon} size={18} />
          </span>
          <span className={g.giftStepBody}>
            <span className={g.giftStepTitle}>{t(`p${n}t`)}</span>
            <span className={g.giftStepText}>{t(`p${n}`)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
