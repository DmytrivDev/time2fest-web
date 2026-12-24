import { cn } from '@/components/primitives/cn';
import { roundFlagSrc } from '@/components/primitives/Flag';
import styles from './header.module.css';

export interface HeaderUser {
  /** Нік; з нього береться літера аватара й назва кнопки. */
  name: string;
  /** Прапор, обраний при реєстрації (ISO); фон аватара. */
  flag?: string;
  /** Своя картинка (стрімер, SPEC-27): замість прапора й літери. */
  picture?: string | null;
}

/** Аватар: круглий прапор під темною вуаллю й перша літера (у стрімера - його картинка); з пасом — золоте кільце й ярлик «ПАС». */
export function HeaderAvatar({ user, pass, label }: { user: HeaderUser; pass: boolean; label: string }) {
  const flag = user.flag ? roundFlagSrc(user.flag) : null;
  const picture = user.picture ?? null;
  // Картинка лежить поверх прапора: доки вона в дорозі чи не відкрилась, видно прапор.
  const background = picture
    ? [`url(${JSON.stringify(picture)})`, ...(flag ? [`url(${flag})`] : [])].join(', ')
    : flag
      ? `linear-gradient(rgb(0 0 0 / 0.55), rgb(0 0 0 / 0.55)), url(${flag})`
      : undefined;
  return (
    <span aria-hidden="true" data-header-avatar="" className={cn(styles.avatar, pass && styles.avatarPass)} data-shows={picture ? 'picture' : undefined} style={background ? { backgroundImage: background } : undefined}>
      {picture ? null : user.name.trim().charAt(0).toUpperCase()}
      {pass ? <span className={styles.passTag}>{label}</span> : null}
    </span>
  );
}

