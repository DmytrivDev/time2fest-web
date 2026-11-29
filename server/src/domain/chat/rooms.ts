/** Chat rooms (SPEC-15 AC-2, [А3]): `world` or `country:<ISO>` of the season catalog. */
export type ChatRoomId = 'world' | `country:${string}`;

/** `catalogIsos` — upper-case ISO codes of the season catalog. Anything else (`World`, `region:*`, unknown ISO) gives null. */
export function parseRoom(raw: unknown, catalogIsos: ReadonlySet<string> | readonly string[]): ChatRoomId | null {
  if (typeof raw !== 'string') return null;
  if (raw === 'world') return 'world';
  const m = /^country:([A-Z]{2})$/.exec(raw);
  if (!m) return null;
  const iso = m[1]!;
  const has = Array.isArray(catalogIsos)
    ? (catalogIsos as readonly string[]).includes(iso)
    : (catalogIsos as ReadonlySet<string>).has(iso);
  return has ? (raw as ChatRoomId) : null;
}
