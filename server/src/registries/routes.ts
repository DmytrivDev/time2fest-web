/**
 * Route registry (AC-62): sorted, unique rows. A domain wave adds its row here and nowhere else.
 * No toast route: toasts are off this season (owner 2026-11-26), so `POST /api/toasts/check` is gone (404 like any
 * path with no route).
 */
import { authRoutes } from '../endpoints/auth';
import { catalogRoute } from '../endpoints/catalog';
import { chatAuthorPathRoute } from '../endpoints/chatAuthors';
import { chatHistoryRoute } from '../endpoints/chatHistory';
import { chatNickCheckRoute } from '../endpoints/chatNick';
import { chatReactRoute } from '../endpoints/chatReact';
import { chatRemoveRoute } from '../endpoints/chatRemove';
import { chatReportRoute } from '../endpoints/chatReport';
import { chatSendRoute } from '../endpoints/chatSend';
import { chatTranslateRoute } from '../endpoints/chatTranslate';
import { checkoutStartRoute } from '../endpoints/checkout';
import { creemWebhookRoute } from '../endpoints/creemWebhook';
import { healthRoute } from '../endpoints/health';
import { liveChainsRoute } from '../endpoints/liveChains';
import { liveSourceErrorsRoute } from '../endpoints/liveSourceErrors';
import { liveViewerTokenRoute } from '../endpoints/liveViewerToken';
import { liveViewersRoute } from '../endpoints/liveViewers';
import { meRoutes } from '../endpoints/me';
import { meAccountRoutes } from '../endpoints/meAccount';
import { notificationRoutes } from '../endpoints/notifications';
import { ratingRoutes } from '../endpoints/rating';
import { orderRoutes } from '../endpoints/orders';
import { giftRoutes } from '../endpoints/gifts';
import { presenceBeatRoute } from '../endpoints/presence';
import { realtimeTokenRoute } from '../endpoints/realtimeToken';
import { scheduleShareRoutes } from '../endpoints/scheduleShare';
import { siteStateRoute } from '../endpoints/siteState';
import { siteStatsIngestRoute } from '../endpoints/siteStats';
import { stampRoutes } from '../endpoints/stamps';
import { streamerRoutes } from '../endpoints/streamers';
import { supportContactRoute } from '../endpoints/supportContact';
import { timeRoute } from '../endpoints/time';
import { surveyRoutes } from '../endpoints/survey';
import { unsubscribeRoutes } from '../endpoints/unsubscribe';
import type { RouteRow } from '../endpoints/types';
import { youtubePushRoutes } from '../endpoints/youtubePush';
import { assertRegistry } from '../platform/registry';

export const routeRegistry: readonly RouteRow[] = [
  ...authRoutes,
  catalogRoute,
  chatAuthorPathRoute,
  chatHistoryRoute,
  chatNickCheckRoute,
  chatReactRoute,
  chatRemoveRoute,
  chatReportRoute,
  chatSendRoute,
  chatTranslateRoute,
  checkoutStartRoute,
  creemWebhookRoute,
  ...giftRoutes,
  healthRoute,
  liveChainsRoute,
  liveSourceErrorsRoute,
  liveViewerTokenRoute,
  liveViewersRoute,
  ...meAccountRoutes,
  ...meRoutes,
  ...notificationRoutes,
  ...orderRoutes,
  presenceBeatRoute,
  ...ratingRoutes,
  realtimeTokenRoute,
  ...scheduleShareRoutes,
  siteStateRoute,
  siteStatsIngestRoute,
  ...stampRoutes,
  ...streamerRoutes,
  supportContactRoute,
  ...surveyRoutes,
  timeRoute,
  ...unsubscribeRoutes,
  ...youtubePushRoutes,
];

assertRegistry('routes', routeRegistry, (r) => r.key);
