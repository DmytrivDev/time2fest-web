import { getService } from '@/lib/api/services';
import { describeDomain, expectedCatalog } from '../../contract/catalog.suite';

describeDomain('catalog (sim)', () => getService('catalog'), expectedCatalog(true));
