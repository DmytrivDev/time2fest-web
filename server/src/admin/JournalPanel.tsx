/**
 * Journal panel of the first screen (AC-26): the last 20 rows in a full-width table with a revert button for revertible
 * rows (AC-24); up to 80 older rows behind «Показати ще». Actions are shown in words, the raw code small and grey.
 * Server component.
 */
import type { PayloadRequest } from 'payload';
import { kyivTime } from './format';
import { actionText, JOURNAL_TEXT as J } from './messages';
import { RevertButton } from './RevertButton';

interface Row {
  id: number | string;
  at: string;
  action: string;
  revertible?: boolean;
  actor?: { label?: string };
  target?: { collection?: string; ref?: string };
}

const SHOWN = 20;
const MORE = 80;

function Rows({ rows, testId }: { rows: Row[]; testId: string }) {
  return (
    <>
      {rows.map((r) => (
        <tr key={String(r.id)} data-testid={testId} data-revertible={r.revertible === true ? 'true' : 'false'}>
          <td className="t2f-nowrap">{kyivTime(r.at)}</td>
          <td>{r.actor?.label ?? ''}</td>
          <td>
            {actionText(r.action)}
            {actionText(r.action) !== r.action ? <span className="t2f-code">{r.action}</span> : null}
          </td>
          <td>{`${r.target?.collection ?? ''} ${r.target?.ref ?? ''}`}</td>
          <td>{r.revertible === true ? <RevertButton id={String(r.id)} /> : null}</td>
        </tr>
      ))}
    </>
  );
}

function Table({ rows, testId }: { rows: Row[]; testId: string }) {
  return (
    <table className="t2f-table t2f-table--full">
      <thead>
        <tr>
          <th>{J.time}</th>
          <th>{J.who}</th>
          <th>{J.action}</th>
          <th>{J.what}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        <Rows rows={rows} testId={testId} />
      </tbody>
    </table>
  );
}

export async function JournalPanel({ req }: { req: PayloadRequest }) {
  const found = await req.payload.find({
    collection: 'audit-log',
    sort: '-at',
    limit: SHOWN + MORE,
    depth: 0,
    user: req.user,
    overrideAccess: false,
  });
  const rows = found.docs as unknown as Row[];
  const more = rows.slice(SHOWN);
  return (
    <section data-testid="journal">
      <h2>{J.title}</h2>
      {rows.length === 0 ? (
        <p>{J.empty}</p>
      ) : (
        <>
          <Table rows={rows.slice(0, SHOWN)} testId="journal-row" />
          {more.length > 0 ? (
            <details className="t2f-more">
              <summary>{`${J.showMore} (${more.length})`}</summary>
              <Table rows={more} testId="journal-row-more" />
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}
