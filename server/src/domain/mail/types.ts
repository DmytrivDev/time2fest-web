/** Типи пошти, які потрібні чистим правилам ring 1 (SPEC-10 W17); `mail/ports.ts` їх реекспортує. */
export type MailClass = 'code' | 'other' | 'reminder';

export interface MailSendError {
  readonly code?: string;
  readonly responseCode?: number;
  readonly command?: string;
  /** Лише для класифікації; не логувати й не зберігати. */
  readonly response?: string;
  /**
   * Готова класифікація від транспорту, що знає свого постачальника (HTTP API, `adapters/cloudflareMail.ts`):
   * `recipient` — адреса; `quota` — квота каналу; `channel` — відмова чи збій каналу. SMTP її не ставить.
   */
  readonly fault?: 'recipient' | 'quota' | 'channel';
}
