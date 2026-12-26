/**
 * Контракт домену «Стрімери» (SPEC-27): публічний довідник стрімерів (картинка, галочка, канал, «на сайті»), свій запис
 * стрімера (поля каналу й картинка в кабінеті), «я на сайті» та запрошення `/streamer/<код>`.
 * Типи й перелік причин відмов живуть у `@time2fest/contracts` (`streamer.ts`) - тут реекспорт і інтерфейс сервісу.
 */
import type { ApplyInput, ApplyLocale, ApplyUtm, MyStreamer, MyStreamerPatch, StreamerClaimResult, StreamerDirectory, StreamerInvitePublic } from '@time2fest/contracts';
import type { ApiResult } from '../result';

export {
  APPLY_CHANNEL_NAME_MAX,
  APPLY_FIELDS,
  APPLY_NAME_MAX,
  APPLY_PATH,
  APPLY_TRAP,
  AVATAR_MAX_BYTES,
  AVATAR_SIDE,
  AVATAR_TYPES,
  CHANNEL_NAME_MAX,
  CHANNEL_URL_MAX,
  STREAMER_BEAT_MS,
  STREAMER_PLATFORMS,
  applyUtmOf,
  checkApply,
  normalizeChannelUrl,
  normalizeStreamerCode,
  platformOfUrl,
} from '@time2fest/contracts';
export type {
  ApplyField,
  ApplyFieldError,
  ApplyInput,
  MyStreamer,
  MyStreamerPatch,
  StreamerChannel,
  StreamerClaimResult,
  StreamerDirectory,
  StreamerInvitePublic,
  StreamerPlatform,
  StreamerPublic,
} from '@time2fest/contracts';

export interface StreamersService {
  /** `GET /api/streamers`: усі активні стрімери й ціна паса для стрімера (`product`; немає - не продається). */
  directory(): Promise<ApiResult<StreamerDirectory>>;
  /** `GET /api/me/streamer`: `null` - не стрімер. */
  me(): Promise<ApiResult<MyStreamer | null>>;
  /** `PATCH /api/me/streamer`. Відмови `validation`: `channel-name`, `channel-url`; `forbidden/not-streamer`. */
  update(patch: MyStreamerPatch): Promise<ApiResult<MyStreamer>>;
  /** `PUT /api/me/streamer/avatar` (тіло - сама картинка). Відмови: `avatar-type`, `avatar-size`. */
  putAvatar(image: Blob): Promise<ApiResult<MyStreamer>>;
  /** `DELETE /api/me/streamer/avatar`. */
  removeAvatar(): Promise<ApiResult<MyStreamer>>;
  /** `POST /api/me/streamer/beat`; `forbidden/not-streamer` - більше не слати. */
  beat(): Promise<ApiResult<{ nextBeatMs: number }>>;
  /** `POST /api/streamers/invite/lookup`. Невідомий код - `not_found`. */
  inviteLookup(code: string): Promise<ApiResult<StreamerInvitePublic>>;
  /** `POST /api/streamers/invite/claim`. Відмови `conflict`: `invite-used` / `-revoked` / `-expired`, `streamer-owned`. */
  inviteClaim(code: string): Promise<ApiResult<StreamerClaimResult>>;
  /** `POST /api/streamers/apply` (відповідає край): заявка зі сторінки `/apply/`. `trap` - приховане поле. Повтор - та сама відповідь. */
  apply(input: ApplyInput & { locale: ApplyLocale; trap: string; utm?: ApplyUtm }): Promise<ApiResult<{ status: 'received' }>>;
}
