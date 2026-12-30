'use client';

/**
 * Розділ «Профіль» кабінету: аватар, нік і прапор із записом на сервер, плашка пасу, блок «Як ти входиш».
 * Стрімер (SPEC-27, власник 2026-12-23) у тій самій формі має ще картинку й посилання на канал, а нік підписано «Назва
 * каналу»: це одне значення, і сервер отримує його і в профіль, і в канал. «Зберегти» одна, записів два: якщо другий не
 * пройшов, причина біля свого поля, введене лишається, «Збережено» не показуємо.
 */

import { useTranslations } from 'next-intl';
import { normalizeChannelUrl, platformOfUrl } from '@time2fest/contracts';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useHeaderUser } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { HeaderAvatar } from '@/components/shell/HeaderAvatar';
import { FlagField } from '@/components/chat/FlagField';
import { usePrefestData } from '@/components/prefest/PrefestContext';
import { profileActions, useProfile, useSession } from '@/lib/api/hooks/auth';
import { streamerActions, useMyStreamer } from '@/lib/api/hooks/streamers';
import { ok, type ApiError, type ApiResult } from '@/lib/api/result';
import { STREAMER_SECTION_ID } from '@/components/streamers/useStreamerSection';
import type { StreamerChannel } from '@/lib/api/contracts/streamers';
import { validateNick, type NickIssue } from '@/lib/chat/nick';
import { NICK_MAX } from '@/lib/chat/send';
import { getData } from '@/lib/data/load';
import { detectFlag } from '@/lib/geo/detectFlag';
import { useGuestStore } from '@/stores/guest';
import { AccountLogin } from './AccountLogin';
import { ChannelLinkField, notStreamer, PictureActions, pictureProblem, StreamerPicture, StreamerWait, type PictureDraft } from './AccountStreamer';
import { PassPlaque } from './PassPlaque';
import { useSave } from './useSave';
import s from './account.module.css';
import p from './accountStreamer.module.css';

const sameChannel = (a: StreamerChannel | null, b: StreamerChannel | null) => a?.name === b?.name && a?.url === b?.url && a?.platform === b?.platform;

export function AccountProfile({ hasPass }: { hasPass: boolean }) {
  const t = useTranslations('account');
  const w = useTranslations('windows.nick');
  const c = useTranslations('chat.nick');
  const th = useTranslations('header');
  const user = useHeaderUser()!;
  const session = useSession().session;
  const email = session?.user?.email ?? '';
  // Профіль — з сервісу (`peek`: значення є вже в першому кадрі, тож початкові значення полів ті самі).
  const profile = useProfile();
  const storedNick = profile?.nick ?? undefined;
  const storedFlag = profile?.flagCode ?? profile?.detectedFlag ?? undefined;
  const detected = useMemo(() => useGuestStore.getState().detectedFlag ?? detectFlag(), []);
  // Чернетка - лише те, що людина змінила сама: профіль із сервера може прийти після першого кадру.
  const [nickDraft, setNick] = useState<string | null>(null);
  const [flagDraft, setFlag] = useState<string | null>(null);
  const nick = nickDraft ?? storedNick ?? user.name;
  const flag = flagDraft ?? storedFlag ?? detected ?? 'earth';
  const [touched, setTouched] = useState(false);
  const save = useSave();
  const sv = useTranslations('account.save');
  const saved = save.state === 'saved';
  const setSaved = (v: boolean) => {
    if (!v) {
      save.reset();
      setRefused(null);
    }
  };
  // Назви країн — мовою сторінки (у мовному дереві каталог перекладено, `name.uk` там — назва цією мовою).
  const prefestData = usePrefestData();
  const flags = useMemo(() => (prefestData ?? getData()).countries.map((x) => ({ code: x.flagCode, name: x.name.uk })), [prefestData]);
  const uid = useId();
  const issue: NickIssue | null = validateNick(nick);
  const nickText = (x: string) => (x === 'forbidden' ? w('forbidden') : x === 'taken' ? w('taken') : x === 'link' ? c('errors.link') : x === 'long' ? c('errors.long') : c('errors.short'));

  const ts = useTranslations('streamer.account');
  const mine = useMyStreamer();
  const { streamer } = mine;
  const channel = streamer?.channel ?? null;
  const refunded = !hasPass && !streamer && mine.ready && session?.passRefund?.status === 'refunded';
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const [urlTouched, setUrlTouched] = useState(false);
  /** Що не прийняв сервер і біля якого поля це сказати. */
  const [refused, setRefused] = useState<{ at: 'nick' | 'url' | 'picture' | 'form'; text: string } | null>(null);
  /** Профіль записано, а канал - ні: «Зберегти» лишається активною. */
  const [channelBehind, setChannelBehind] = useState(false);
  // Картинка - така сама чернетка: видно одразу, на сервер іде з «Зберегти».
  const [picture, setPicture] = useState<PictureDraft>(undefined);
  useEffect(() => (picture ? () => URL.revokeObjectURL(picture.url) : undefined), [picture]);
  const savedPicture = streamer?.avatar ?? null;
  const shownPicture = picture === undefined ? savedPicture : (picture?.url ?? null);
  const pictureDirty = picture === null ? savedPicture !== null : picture !== undefined;
  const url = urlDraft ?? channel?.url ?? '';
  const link = normalizeChannelUrl(url);
  const urlBad = url.trim() !== '' && link === null;

  const err = refused?.at === 'nick' ? refused.text : touched && issue ? nickText(issue) : undefined;
  const urlErr = refused?.at === 'url' ? refused.text : urlTouched && urlBad ? ts('errUrl') : null;
  // Стрімеру нік потрібен і каналу, тож запропонований (ще не записаний) теж можна зберегти.
  const savedNick = storedNick ?? (streamer && profile ? '' : user.name);
  const profileDirty = nick.trim() !== savedNick || flag !== (storedFlag ?? detected ?? 'earth');
  const dirty = profileDirty || (streamer !== null && (pictureDirty || channelBehind || (link ?? url.trim()) !== (channel?.url ?? '')));

  // Прийшли кнопкою «Мій канал» (`#streamer`): поля з’являються після читання свого запису - тоді й прокручуємо.
  const [wanted] = useState(() => typeof window !== 'undefined' && window.location.hash === `#${STREAMER_SECTION_ID}`);
  const section = useRef<HTMLElement>(null);
  const isStreamer = streamer !== null;
  useEffect(() => {
    if (wanted && isStreamer) section.current?.scrollIntoView({ block: 'start' });
  }, [wanted, isStreamer]);

  const refuse = (e: ApiError, step: 'profile' | 'channel') => {
    if (notStreamer(e)) return setRefused({ at: 'form', text: ts('errNotStreamer') });
    if (step === 'profile') {
      const known = ['forbidden', 'taken', 'link', 'long', 'short'].includes(e.reason ?? '');
      return setRefused(known ? { at: 'nick', text: nickText(e.reason!) } : { at: 'form', text: sv('failed') });
    }
    if (e.reason === 'channel-name') return setRefused({ at: 'nick', text: ts('errNameSave') });
    setRefused({ at: 'url', text: e.reason === 'channel-url' ? ts('errUrl') : ts('errUrlSave') });
  };
  const saveStreamer = async (): Promise<ApiResult<void>> => {
    if (profileDirty) {
      const res = await profileActions.update({ nick: nick.trim(), flagCode: flag });
      if (!res.ok) {
        refuse(res.error, 'profile');
        return res;
      }
    }
    // Платформу каже сама адреса; у незміненого посилання лишається записана раніше.
    const next = link === null ? null : { name: nick.trim(), url: link, platform: channel?.url === link ? channel.platform : platformOfUrl(link) };
    if (!sameChannel(next, channel)) {
      const res = await streamerActions.update({ channel: next });
      if (!res.ok) {
        setChannelBehind(true);
        refuse(res.error, 'channel');
        return res;
      }
    }
    setChannelBehind(false);
    if (pictureDirty) {
      const res = picture ? await streamerActions.putAvatar(picture.image) : await streamerActions.removeAvatar();
      if (!res.ok) {
        setRefused(notStreamer(res.error) ? { at: 'form', text: ts('errNotStreamer') } : { at: 'picture', text: pictureProblem(res.error, ts) });
        return res;
      }
    }
    setPicture(undefined);
    setUrlDraft(null);
    setUrlTouched(false);
    return ok(undefined);
  };

  return (
    <section ref={section} id="profile" aria-labelledby="profile-h" className={s.card}>
      <h2 id="profile-h" className={s.h2}>
        {t('profile.title')}
      </h2>
      <p className={s.lead}>{t('profile.lead')}</p>

      {/* Чекає чи не дійшло - кажемо лише тому, хто йшов саме до каналу: решта людей не стрімери. */}
      {!streamer && wanted && (!mine.ready || mine.failed) ? <StreamerWait failed={mine.failed} /> : null}
      <div id={streamer ? STREAMER_SECTION_ID : undefined} className={cn(s.who, streamer && p.anchor)}>
        {streamer ? (
          <StreamerPicture avatar={shownPicture} flag={flag} />
        ) : (
          <span className={s.bigAvatar}>
            <HeaderAvatar user={{ name: nick.trim() || user.name, flag, picture: user.picture }} pass={hasPass} label={th('passLabel')} />
          </span>
        )}
        <div className={s.whoText}>
          <div className={s.whoName}>{storedNick ?? user.name}</div>
          <div className={s.whoEmail} title={email}>
            {email}
          </div>
          <span className={cn(s.chip, hasPass || streamer ? s.chipOn : s.chipOff)}>
            <Icon name="ticket" size={14} />
            {streamer ? ts('passActive') : hasPass ? t('profile.passActive') : refunded ? t('profile.passOff') : t('profile.passInactive')}
          </span>
        </div>
      </div>

      {streamer?.hidden ? (
        <p className={s.err} role="status" data-row="streamer-hidden">
          {ts('hidden')}
        </p>
      ) : null}
      {streamer ? (
        <PictureActions
          avatar={shownPicture}
          busy={save.state === 'saving'}
          refused={refused?.at === 'picture' ? refused.text : null}
          onChange={(draft) => {
            setPicture(draft);
            setSaved(false);
          }}
        />
      ) : null}

      <form
        noValidate
        data-block={streamer ? 'streamer-profile' : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (streamer) {
            setUrlTouched(true);
            if (issue || urlBad || save.state === 'saving') return;
            setRefused(null);
            void save.run(saveStreamer());
            return;
          }
          if (issue || save.state === 'saving') return;
          void save.run(profileActions.update({ nick: nick.trim(), flagCode: flag }));
        }}
        className={cn(s.form, streamer && p.form)}
      >
        <div className={s.field}>
          <div className={s.fieldHead}>
            <label htmlFor={`${uid}-nick`} className={s.label}>
              {streamer ? ts('name') : t('profile.nick')}
            </label>
            <span className={s.count}>
              {nick.length}/{NICK_MAX}
            </span>
          </div>
          <input
            id={`${uid}-nick`}
            value={nick}
            autoComplete="nickname"
            aria-invalid={err ? true : undefined}
            aria-describedby={`${uid}-nick-hint`}
            onChange={(e) => {
              setNick(e.target.value);
              setSaved(false);
            }}
            onBlur={() => setTouched(true)}
            className="t2f-nk-input"
          />
          <p id={`${uid}-nick-hint`} className={err ? s.err : s.hint} aria-live="polite">
            {err ?? (streamer ? ts('nameHint') : t('profile.nickHint'))}
          </p>
        </div>
        {streamer ? (
          <ChannelLinkField
            value={url}
            error={urlErr}
            onChange={(v) => {
              setUrlDraft(v);
              setSaved(false);
            }}
            onBlur={() => setUrlTouched(true)}
          />
        ) : null}
        <div className={s.field}>
          <FlagField
            value={flag}
            onChange={(v) => {
              setFlag(v);
              setSaved(false);
            }}
            detectedFlag={detected}
            undetected={!detected}
            flags={flags}
          />
        </div>
        <div className={s.formFoot}>
          {saved && !dirty ? (
            <span className={s.saved} role="status">
              <Icon name="check" size={16} />
              {t('profile.saved')}
            </span>
          ) : null}
          {save.state === 'failed' && (!refused || refused.at === 'form') ? (
            <span className={s.err} role="alert" data-save="failed">
              {refused?.text ?? sv('failed')}
            </span>
          ) : null}
          <button
            type="submit"
            disabled={!dirty && save.state !== 'saving'}
            aria-busy={save.state === 'saving' || undefined}
            className={cn('t2f-focus t2f-transition', s.btn, s.coral)}
          >
            {save.state === 'saving' ? <span className={s.spin} aria-hidden="true" /> : null}
            {save.state === 'saving' ? sv('saving') : t('profile.save')}
          </button>
        </div>
      </form>

      <PassPlaque hasPass={hasPass} />
      <AccountLogin />
    </section>
  );
}
