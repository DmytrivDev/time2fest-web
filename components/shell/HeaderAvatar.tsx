import { cn } from '@/components/primitives/cn';
import { roundFlagSrc } from '@/components/primitives/Flag';
import styles from './header.module.css';

export interface HeaderUser {
  /** Нік; з нього береться літера аватара й назва кнопки. */
  name: string;
  /** Прапор, обраний при реєстрації (ISO); фон аватара. */
  flag?: string;
}

/** Аватар: круглий прапор під темною вуаллю й перша літера; з пасом — золоте кільце й ярлик «ПАС». */
export function HeaderAvatar({ user, pass, label }: { user: HeaderUser; pass: boolean; label: string }) {
  const src = user.flag ? roundFlagSrc(user.flag) : null;
  return (
    <span aria-hidden="true" data-header-avatar="" className={cn(styles.avatar, pass && styles.avatarPass)} style={src ? { backgroundImage: `linear-gradient(rgb(0 0 0 / 0.55), rgb(0 0 0 / 0.55)), url(${src})` } : undefined}>
      {user.name.trim().charAt(0).toUpperCase()}
      {pass ? <span className={styles.passTag}>{label}</span> : null}
    </span>
  );
}

