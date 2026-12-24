import { NotFoundContent } from './NotFoundContent';
import { StaticShell } from './StaticShell';

/** 404 демо: проста сторінка в оболонці службових. */
export function DemoNotFound() {
  return (
    <StaticShell>
      <NotFoundContent />
    </StaticShell>
  );
}
