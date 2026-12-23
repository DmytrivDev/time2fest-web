'use client';

/**
 * «Канал стрімера» (SPEC-27) у розділі «Профіль» - лише в того, хто має пас для стрімера: картинка (квадрат по центру, `lib/streamers/avatar`),
 * назва, посилання й платформа каналу. Причина помилки - біля свого поля.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { normalizeChannelUrl, platformOfUrl } from '@time2fest/contracts';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { Flag } from '@/components/primitives/Flag';
import { CHANNEL_NAME_MAX, CHANNEL_URL_MAX, type MyStreamer, type StreamerChannel, type StreamerPlatform } from '@/lib/api/contracts/streamers';
import { useProfile } from '@/lib/api/hooks/auth';
import { myStreamer, streamerActions, useMyStreamer } from '@/lib/api/hooks/streamers';
import type { ApiError } from '@/lib/api/result';
import { cropAvatar } from '@/lib/streamers/avatar';
import { STREAMER_SECTION_ID } from '@/components/streamers/useStreamerSection';
import { Seg } from './AccountParts';
import { useSave } from './useSave';
import s from './account.module.css';

const gone = (e: ApiError) => e.reason === 'not-streamer';

export function AccountStreamer() {
  const t = useTranslations('streamer.account');
  const { ready, failed, streamer } = useMyStreamer();
  // Прийшли за посиланням «Заповнити канал»: розділ з’являється вже після читання - тоді й прокручуємо до нього.
  const [wanted] = useState(() => typeof window !== 'undefined' && window.location.hash === `#${STREAMER_SECTION_ID}`);
  const ref = useRef<HTMLElement>(null);
  const shown = streamer !== null;
  useEffect(() => {
    if (wanted && shown) ref.current?.scrollIntoView({ block: 'start' });
  }, [wanted, shown]);

  if (!streamer) {
    // Чекає чи не дійшло - кажемо лише тому, хто йшов саме сюди: решта людей не стрімери й розділу не бачать.
    if (!wanted || (ready && !failed)) return null;
    return (
      <section id={STREAMER_SECTION_ID} aria-labelledby="streamer-h" className={s.login} data-state={failed ? 'failed' : 'loading'}>
        <h3 id="streamer-h" className={s.h3}>
          {t('title')}
        </h3>
        {failed ? (
          <>
            <p className={s.err} role="alert">
              {t('loadError')}
            </p>
            <button type="button" className={cn('t2f-focus t2f-transition', s.btn, s.line)} onClick={() => void myStreamer.refresh()}>
              {t('retry')}
            </button>
          </>
        ) : (
          <p className={cn(s.hint, s.saveLine)} role="status">
            <span className={s.spin} aria-hidden="true" />
            {t('loading')}
          </p>
        )}
      </section>
    );
  }
  return (
    <section id={STREAMER_SECTION_ID} ref={ref} aria-labelledby="streamer-h" className={s.login} data-state="ready">
      <h3 id="streamer-h" className={s.h3}>
        {t('title')}
      </h3>
      <p className={s.lead}>{t('lead')}</p>
      {streamer.hidden ? (
        <p className={s.err} role="status" data-row="streamer-hidden">
          {t('hidden')}
        </p>
      ) : null}
      <Picture streamer={streamer} />
      <ChannelForm channel={streamer.channel} />
    </section>
  );
}

type PictureState = 'idle' | 'uploading' | 'removing';

function Picture({ streamer }: { streamer: MyStreamer }) {
  const t = useTranslations('streamer.account');
  const profile = useProfile();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [state, setState] = useState<PictureState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const { avatar } = streamer;

  const problem = (e: ApiError) => {
    if (gone(e)) return t('errNotStreamer');
    if (e.reason === 'avatar-type') return t('errType');
    if (e.reason === 'avatar-size') return t('errSize');
    return t('errPicture');
  };
  const upload = async (file: File) => {
    setError(null);
    setState('uploading');
    const cut = await cropAvatar(file);
    if (!cut.ok) {
      setState('idle');
      setError(cut.issue === 'type' ? t('errType') : t('errSize'));
      return;
    }
    const res = await streamerActions.putAvatar(cut.image);
    setState('idle');
    if (!res.ok) setError(problem(res.error));
  };
  const remove = async () => {
    setError(null);
    setState('removing');
    const res = await streamerActions.removeAvatar();
    setState('idle');
    if (!res.ok) setError(problem(res.error));
  };

  return (
    <div className={s.who} data-block="streamer-picture">
      <span className={s.streamerPicture} aria-busy={state !== 'idle' || undefined}>
        {avatar && avatar !== broken ? (
          // eslint-disable-next-line @next/next/no-img-element -- своя картинка зі своєї адреси, експорт без оптимізації
          <img src={avatar} alt={t('pictureAlt')} onError={() => setBroken(avatar)} />
        ) : (
          <Flag code={profile?.flagCode ?? profile?.detectedFlag ?? 'earth'} decorative className={s.streamerFlag} />
        )}
      </span>
      <div className={s.streamerPictureText}>
        <div className={s.label}>{t('picture')}</div>
        <div className={s.streamerActs}>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            data-row="streamer-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Той самий файл можна вибрати ще раз.
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            aria-describedby={`${id}-hint`}
            aria-busy={state === 'uploading' || undefined}
            disabled={state !== 'idle'}
            onClick={() => input.current?.click()}
            className={cn('t2f-focus t2f-transition', s.btn, s.line)}
            data-action="picture-upload"
          >
            {state === 'uploading' ? <span className={s.spin} aria-hidden="true" /> : null}
            {state === 'uploading' ? t('uploading') : avatar ? t('replace') : t('upload')}
          </button>
          {avatar ? (
            <button type="button" disabled={state !== 'idle'} onClick={() => void remove()} className={cn('t2f-focus t2f-transition', s.link)} data-action="picture-remove">
              {state === 'removing' ? t('removing') : t('remove')}
            </button>
          ) : null}
        </div>
        <p id={`${id}-hint`} className={error ? s.err : s.hint} aria-live="polite">
          {error ?? t('pictureHint')}
        </p>
      </div>
    </div>
  );
}

function ChannelForm({ channel }: { channel: StreamerChannel | null }) {
  const t = useTranslations('streamer.account');
  const sv = useTranslations('account.save');
  const uid = useId();
  const [name, setName] = useState(channel?.name ?? '');
  const [url, setUrl] = useState(channel?.url ?? '');
  const [platform, setPlatform] = useState<StreamerPlatform>(channel?.platform ?? 'twitch');
  const [touched, setTouched] = useState({ name: false, url: false });
  /** Поле, яке не прийняв сервер. */
  const [refused, setRefused] = useState<'name' | 'url' | 'gone' | null>(null);
  const save = useSave();
  const saving = save.state === 'saving';

  const clean = name.replace(/\s+/g, ' ').trim();
  const length = [...name].length;
  const link = normalizeChannelUrl(url);
  const nameBad = clean === '' || [...clean].length > CHANNEL_NAME_MAX;
  const nameErr = refused === 'name' || (touched.name && nameBad);
  const urlErr = refused === 'url' || (touched.url && link === null);
  const dirty = clean !== (channel?.name ?? '') || (link ?? url.trim()) !== (channel?.url ?? '') || (channel !== null && platform !== channel.platform);
  const changed = () => {
    save.reset();
    setRefused(null);
  };
  const send = async (next: StreamerChannel | null) => {
    setRefused(null);
    const res = await save.run(streamerActions.update({ channel: next }));
    if (res.ok) {
      setName(res.value.channel?.name ?? '');
      setUrl(res.value.channel?.url ?? '');
      setTouched({ name: false, url: false });
    } else if (res.error.reason === 'channel-name') setRefused('name');
    else if (res.error.reason === 'channel-url') setRefused('url');
    else if (gone(res.error)) setRefused('gone');
  };

  return (
    <form
      noValidate
      className={s.form}
      data-block="streamer-channel"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched({ name: true, url: true });
        if (nameBad || link === null || saving) return;
        void send({ name: clean, url: link, platform });
      }}
    >
      <div className={s.field}>
        <div className={s.fieldHead}>
          <label htmlFor={`${uid}-name`} className={s.label}>
            {t('name')}
          </label>
          <span className={s.count}>
            {length}/{CHANNEL_NAME_MAX}
          </span>
        </div>
        <input
          id={`${uid}-name`}
          value={name}
          autoComplete="off"
          aria-invalid={nameErr || undefined}
          aria-describedby={`${uid}-name-hint`}
          onChange={(e) => {
            setName(e.target.value);
            changed();
          }}
          onBlur={() => setTouched((x) => ({ ...x, name: x.name || name !== '' }))}
          className="t2f-nk-input"
        />
        <p id={`${uid}-name-hint`} className={nameErr ? s.err : s.hint} aria-live="polite">
          {nameErr ? t('errName', { max: CHANNEL_NAME_MAX }) : t('nameHint')}
        </p>
      </div>
      <div className={s.field}>
        <div className={s.fieldHead}>
          <label htmlFor={`${uid}-url`} className={s.label}>
            {t('url')}
          </label>
        </div>
        <input
          id={`${uid}-url`}
          value={url}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={CHANNEL_URL_MAX}
          aria-invalid={urlErr || undefined}
          aria-describedby={`${uid}-url-hint`}
          onChange={(e) => {
            setUrl(e.target.value);
            changed();
            // Адреса сама каже, де канал; вибір руками лишається за людиною.
            const next = normalizeChannelUrl(e.target.value);
            if (next) setPlatform(platformOfUrl(next));
          }}
          onBlur={() => setTouched((x) => ({ ...x, url: x.url || url !== '' }))}
          className="t2f-nk-input"
        />
        <p id={`${uid}-url-hint`} className={urlErr ? s.err : s.hint} aria-live="polite">
          {urlErr ? t('errUrl') : t('urlHint')}
        </p>
      </div>
      <div className={cn(s.field, s.streamerPlatform)}>
        <div className={s.label}>{t('platform')}</div>
        <Seg
          label={t('platform')}
          value={platform}
          options={[
            { value: 'twitch', label: 'Twitch' },
            { value: 'youtube', label: 'YouTube' },
            { value: 'other', label: t('other') },
          ]}
          onChange={(v) => {
            setPlatform(v);
            changed();
          }}
        />
      </div>
      <div className={s.formFoot}>
        {save.state === 'saved' && !dirty ? (
          <span className={s.saved} role="status">
            <Icon name="check" size={16} />
            {t('saved')}
          </span>
        ) : null}
        {save.state === 'failed' && refused !== 'name' && refused !== 'url' ? (
          <span className={s.err} role="alert" data-save="failed">
            {refused === 'gone' ? t('errNotStreamer') : sv('failed')}
          </span>
        ) : null}
        {channel && !dirty ? (
          <button type="button" disabled={saving} onClick={() => void send(null)} className={cn('t2f-focus t2f-transition', s.link)} data-action="channel-clear">
            {t('clear')}
          </button>
        ) : null}
        <button type="submit" disabled={!dirty && !saving} aria-busy={saving || undefined} className={cn('t2f-focus t2f-transition', s.btn, s.coral)}>
          {saving ? <span className={s.spin} aria-hidden="true" /> : null}
          {saving ? sv('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
