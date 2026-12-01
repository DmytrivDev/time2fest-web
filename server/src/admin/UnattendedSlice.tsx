/** Unattended slice of the first screen (AC-38): reads the mode and windows (open alarms are listed in the «Моніторинг» slice); the controls are a client part. */
import { processDeps } from '../adapters/processDeps';
import { unattendedDepsOf } from '../endpoints/deps';
import { kyivTime as at } from './format';
import { UnattendedControls } from './UnattendedControls';

const CAUSES: Record<string, string> = { schedule: 'за розкладом', manual: 'вручну', alarm: 'через тривогу' };

export async function UnattendedSlice() {
  const deps = await processDeps();
  const { readUnattended } = await import('../unattended/service');
  const view = await readUnattended(unattendedDepsOf(deps).store);
  return (
    <UnattendedControls
      on={view.state.on}
      causeText={view.state.cause ? (CAUSES[view.state.cause] ?? view.state.cause) : 'без причини'}
      manualUntil={view.manualUntil === null ? null : at(view.manualUntil)}
      windows={view.windows.map((w) => ({ id: String(w.id ?? `${w.startsAt}`), startsAt: at(w.startsAt), endsAt: at(w.endsAt) }))}
    />
  );
}
