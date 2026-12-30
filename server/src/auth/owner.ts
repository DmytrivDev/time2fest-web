/**
 * The project's own account: the id of its user row, from `T2F_OWNER_USER_ID` (an id, never an e-mail: the repository is
 * public). Absent → nobody is special. It only shows: the people count on the site and the `owner` badge in the chat.
 */
import type { AppEnv } from '../endpoints/types';

export function ownerIdOf(env: Pick<AppEnv, 'vars'>): string | undefined {
  const id = env.vars.T2F_OWNER_USER_ID;
  return typeof id === 'string' && id !== '' ? id : undefined;
}
