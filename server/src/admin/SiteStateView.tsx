'use client';
/**
 * «Стан сайту» view (SPEC-08 AC-17): pure props → markup. The switches with their values (rooms included), the
 * payments pause mode, the reason field and the product select of the pass. The reason is always text.
 * `part` splits it between the first-screen tabs: `site` (chat, rooms, viewers), `payments` (pass, payments,
 * pause, price); without it both parts render. Toast switches and toast products stay in the data but are not
 * shown: there are no toasts this season (owner decision 2026-11-26).
 */
import type { SiteState } from '@time2fest/contracts';
import type { SaleKey } from '../domain/site/products';
import { SITE_PRODUCT_LABELS, SITE_SWITCH_HINTS, SITE_SWITCH_LABELS, SITE_TEXT } from './messages';

export interface SiteProductOption {
  id: string;
  key: SaleKey;
  price: { amount: number; currency: string };
}

type Extra = { room?: string; tier?: string };

export type SitePart = 'site' | 'payments';

export interface SiteStateViewProps {
  state: SiteState;
  paymentsPause: 'manual' | 'auto' | null;
  products: readonly SiteProductOption[];
  /** The chosen product id by key. */
  selections: Readonly<Partial<Record<SaleKey, { productId: string }>>>;
  part?: SitePart;
  reason?: string;
  room?: string;
  message?: string;
  onReason?: (v: string) => void;
  onRoom?: (v: string) => void;
  onSwitch?: (key: string, value: boolean, extra?: Extra) => void;
  onProduct?: (key: SaleKey, productId: string) => void;
}

type BooleanKey = 'chat' | 'pass' | 'passGift' | 'payments' | 'viewersMap' | 'viewersCount' | 'passOffer';
const SITE_KEYS: readonly BooleanKey[] = ['chat', 'viewersMap', 'viewersCount'];
const PAYMENT_KEYS: readonly BooleanKey[] = ['pass', 'passGift', 'passOffer', 'payments'];
const PRODUCT_KEYS: readonly SaleKey[] = ['pass', 'pass:streamer'];
const PAUSE: Record<string, string> = { manual: SITE_TEXT.pauseManual, auto: SITE_TEXT.pauseAuto };

const money = (m: { amount: number; currency: string }) => `${m.currency === 'USD' ? '$' : `${m.currency} `}${(m.amount / 100).toFixed(2)}`;

function Pill({ on, text }: { on: boolean; text?: string }) {
  return <span className={`t2f-pill ${on ? 't2f-pill--on' : 't2f-pill--off'}`}>{text ?? (on ? SITE_TEXT.on : SITE_TEXT.off)}</span>;
}

export function SiteStateView(p: SiteStateViewProps) {
  const { switches } = p.state;
  const showSite = p.part !== 'payments';
  const showPayments = p.part !== 'site';
  const button = (testId: string, key: string, value: boolean, extra?: Extra) => (
    <button type="button" className={`t2f-btn ${value ? 't2f-btn--primary' : ''}`} data-testid={testId} onClick={() => p.onSwitch?.(key, value, extra)}>
      {value ? SITE_TEXT.turnOn : SITE_TEXT.turnOff}
    </button>
  );
  const row = (key: BooleanKey) => (
    <li key={key} data-testid={`switch-${key}`} className="t2f-switch">
      <div className="t2f-switch__text">
        <span className="t2f-switch__label">{`${SITE_SWITCH_LABELS[key]}: ${switches[key] ? SITE_TEXT.on : SITE_TEXT.off}`}</span>
        {SITE_SWITCH_HINTS[key] ? <span className="t2f-muted">{SITE_SWITCH_HINTS[key]}</span> : null}
      </div>
      <div className="t2f-switch__ctl">
        <Pill on={switches[key]} />
        {button(`toggle-${key}`, key, !switches[key])}
      </div>
    </li>
  );
  const closedRooms = Object.entries(switches.chatRooms)
    .filter(([, open]) => !open)
    .map(([name]) => name);
  const room = (p.room ?? '').trim();

  return (
    <div data-testid="site-slice" className="t2f-site">
      <div className="t2f-reason">
        <label className="t2f-field">
          <span className="t2f-field__label">{SITE_TEXT.reason}</span>
          <input name="reason" type="text" maxLength={200} value={p.reason ?? ''} placeholder={SITE_TEXT.reasonPlaceholder} onChange={(e) => p.onReason?.(e.target.value)} />
        </label>
        <p className="t2f-muted" data-testid="site-version">{`${SITE_TEXT.version}: ${p.state.version}`}</p>
      </div>
      {p.message ? (
        <p role="alert" className="t2f-alert">
          {p.message}
        </p>
      ) : null}
      {showSite ? (
        <ul className="t2f-switches">
          {SITE_KEYS.map(row)}
          <li data-testid="switch-chatRooms" className="t2f-switch t2f-switch--wide">
            <div className="t2f-switch__text">
              <span className="t2f-switch__label">{SITE_TEXT.rooms}</span>
              <span className="t2f-muted">
                {`${SITE_TEXT.closed}: ${closedRooms.length === 0 ? SITE_TEXT.roomsAllOpen : closedRooms.map((r) => `${r} — ${SITE_TEXT.off}`).join(', ')}`}
              </span>
            </div>
            <div className="t2f-switch__ctl">
              <input name="room" type="text" aria-label={SITE_TEXT.roomName} placeholder={SITE_TEXT.roomPlaceholder} value={p.room ?? ''} onChange={(e) => p.onRoom?.(e.target.value)} />
              {room ? button('toggle-room-close', 'chatRooms', false, { room }) : null}
              {room ? button('toggle-room-open', 'chatRooms', true, { room }) : null}
            </div>
          </li>
        </ul>
      ) : null}
      {showPayments ? (
        <>
          <ul className="t2f-switches">
            {PAYMENT_KEYS.map(row)}
            <li data-testid="payments-pause" className="t2f-switch">
              <div className="t2f-switch__text">
                <span className="t2f-switch__label">{`${SITE_TEXT.pause}: ${p.paymentsPause ? PAUSE[p.paymentsPause] : SITE_TEXT.pauseNone}`}</span>
                <span className="t2f-muted">{SITE_TEXT.pauseHint}</span>
              </div>
              <div className="t2f-switch__ctl">
                <Pill on={p.paymentsPause === null} text={p.paymentsPause ? SITE_TEXT.pauseOn : SITE_TEXT.pauseOff} />
              </div>
            </li>
          </ul>
          <section data-testid="site-products" className="t2f-sub">
            <h3>{SITE_TEXT.products}</h3>
            {p.products.length === 0 ? (
              <p data-testid="site-products-empty" className="t2f-muted">
                {SITE_TEXT.noProducts}
              </p>
            ) : (
              PRODUCT_KEYS.map((key) => (
                <label key={key} className="t2f-field">
                  <span className="t2f-field__label">{SITE_PRODUCT_LABELS[key]}</span>
                  <select
                    name={`product-${key}`}
                    data-testid={`product-${key}`}
                    value={p.selections[key]?.productId ?? ''}
                    onChange={(e) => (e.target.value ? p.onProduct?.(key, e.target.value) : undefined)}
                  >
                    <option value="">{SITE_TEXT.choose}</option>
                    {p.products
                      .filter((o) => o.key === key)
                      .map((o) => (
                        <option key={o.id} value={o.id}>{`${o.id} — ${money(o.price)}`}</option>
                      ))}
                  </select>
                </label>
              ))
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
