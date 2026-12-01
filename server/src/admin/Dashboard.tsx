/**
 * First admin screen (AC-26 … AC-28): tabs on top (`?tab=`, the first by default), then the slots of the
 * active tab in order, each inside its own error boundary as a card; the journal panel sits on the
 * «Моніторинг і тривоги» tab. Server component, `admin.components.views.dashboard`. The registry is the only
 * place that names a slice component; a row whose component cannot be loaded renders a visible error.
 * Only the active tab's slices are rendered, so hidden tabs do not poll.
 */
import Link from 'next/link';
import type { AdminViewServerProps } from 'payload';
import { envClass } from '../platform/env';
import { adminTabs, adminTestSliceFails, slotsOfTab, tabOf } from '../registries/adminSlots';
import { JournalPanel } from './JournalPanel';
import { SliceBoundary } from './SliceBoundary';

type Props = AdminViewServerProps & { searchParams?: Record<string, string | string[] | undefined> };

export async function Dashboard({ initPageResult, searchParams }: Props) {
  const { req } = initPageResult;
  const tab = tabOf(searchParams?.tab ?? req.searchParams?.get('tab'));
  const fail = adminTestSliceFails();
  const slots = await Promise.all(
    slotsOfTab(envClass(process.env), tab).map(async (slot) => ({ slot, Slice: await slot.load().catch(() => undefined) })),
  );
  return (
    <div className="t2f-dash gutter--left gutter--right" data-testid="dashboard" data-tab={tab}>
      <header className="t2f-dash__head">
        <p className="t2f-dash__brand">Time2Fest</p>
        <h1 className="t2f-dash__title">Панель власника</h1>
      </header>
      <nav className="t2f-tabs" aria-label="Розділи панелі">
        {adminTabs.map((t) => (
          <Link
            key={t.key}
            href={`?tab=${t.key}`}
            className="t2f-tabs__tab"
            aria-current={t.key === tab ? 'page' : undefined}
            data-testid={`tab-${t.key}`}
            scroll={false}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="t2f-dash__body">
        {slots.map(({ slot, Slice }) => (
          <section key={slot.key} data-slice={slot.key} className="t2f-card">
            <h2 className="t2f-card__title">{slot.label}</h2>
            <SliceBoundary label={slot.label}>
              {Slice ? <Slice fail={fail} /> : <p role="alert" data-testid="slice-missing">{`Зріз «${slot.label}» не знайдено`}</p>}
            </SliceBoundary>
          </section>
        ))}
        {tab === 'ops' ? (
          <section className="t2f-card" data-slice="journal">
            <SliceBoundary label="Журнал змін">
              <JournalPanel req={req} />
            </SliceBoundary>
          </section>
        ) : null}
      </div>
    </div>
  );
}
