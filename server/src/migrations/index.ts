import * as migration_20261116_221920_initial from './20261116_221920_initial';
import * as migration_20261117_133657_admin_catalog from './20261117_133657_admin_catalog';
import * as migration_20261118_102304_clock_server from './20261118_102304_clock_server';
import * as migration_20261119_212709_moderation from './20261119_212709_moderation';
import * as migration_20261120_165256_site_state from './20261120_165256_site_state';
import * as migration_20261123_105845_live from './20261123_105845_live';
import * as migration_20261124_060324_ops from './20261124_060324_ops';
import * as migration_20261124_141222_stream_sources from './20261124_141222_stream_sources';
import * as migration_20261125_001708_spec10_auth from './20261125_001708_spec10_auth';
import * as migration_20261125_224924_spec11_rights from './20261125_224924_spec11_rights';
import * as migration_20261126_205719_spec14_presence from './20261126_205719_spec14_presence';
import * as migration_20261127_010737_spec14_events_index from './20261127_010737_spec14_events_index';
import * as migration_20261127_135900_spec15_chat from './20261127_135900_spec15_chat';
import * as migration_20261129_225623_spec16_chat_moderation from './20261129_225623_spec16_chat_moderation';
import * as migration_20261130_122614_spec17_payments from './20261130_122614_spec17_payments';
import * as migration_20261130_210000_spec17_payments_mail from './20261130_210000_spec17_payments_mail';
import * as migration_20261202_110110_spec19_notifications from './20261202_110110_spec19_notifications';
import * as migration_20261204_074501_spec19_rating from './20261204_074501_spec19_rating';
import * as migration_20261210_190928_spec24_zone_pages from './20261210_190928_spec24_zone_pages';
import * as migration_20261218_210000_schedule_shares from './20261218_210000_schedule_shares';
import * as migration_20261219_010000_gift_pass from './20261219_010000_gift_pass';
import * as migration_20261221_120000_order_marketing from './20261221_120000_order_marketing';
import * as migration_20261223_010000_streamer_pass from './20261223_010000_streamer_pass';
import * as migration_20261224_120000_streamer_invite_opens from './20261224_120000_streamer_invite_opens';
import * as migration_20261225_170000_streams_modes from './20261225_170000_streams_modes';
import * as migration_20261225_210000_streams_world from './20261225_210000_streams_world';
import * as migration_20261225_220000_streams_cities from './20261225_220000_streams_cities';
import * as migration_20261225_230000_streams_facebook from './20261225_230000_streams_facebook';
import * as migration_20261226_120000_streamer_applications from './20261226_120000_streamer_applications';
import * as migration_20261229_190000_chat_pass_mark from './20261229_190000_chat_pass_mark';
import * as migration_20261229_230000_chat_quiet_mark from './20261229_230000_chat_quiet_mark';
import * as migration_20261230_180000_site_stats from './20261230_180000_site_stats';
import * as migration_20270101_220000_survey from './20270101_220000_survey';

export const migrations = [
  {
    up: migration_20261116_221920_initial.up,
    down: migration_20261116_221920_initial.down,
    name: '20261116_221920_initial',
  },
  {
    up: migration_20261117_133657_admin_catalog.up,
    down: migration_20261117_133657_admin_catalog.down,
    name: '20261117_133657_admin_catalog',
  },
  {
    up: migration_20261118_102304_clock_server.up,
    down: migration_20261118_102304_clock_server.down,
    name: '20261118_102304_clock_server',
  },
  {
    up: migration_20261119_212709_moderation.up,
    down: migration_20261119_212709_moderation.down,
    name: '20261119_212709_moderation',
  },
  {
    up: migration_20261120_165256_site_state.up,
    down: migration_20261120_165256_site_state.down,
    name: '20261120_165256_site_state',
  },
  {
    up: migration_20261123_105845_live.up,
    down: migration_20261123_105845_live.down,
    name: '20261123_105845_live',
  },
  {
    up: migration_20261124_060324_ops.up,
    down: migration_20261124_060324_ops.down,
    name: '20261124_060324_ops',
  },
  {
    up: migration_20261124_141222_stream_sources.up,
    down: migration_20261124_141222_stream_sources.down,
    name: '20261124_141222_stream_sources',
  },
  {
    up: migration_20261125_001708_spec10_auth.up,
    down: migration_20261125_001708_spec10_auth.down,
    name: '20261125_001708_spec10_auth',
  },
  {
    up: migration_20261125_224924_spec11_rights.up,
    down: migration_20261125_224924_spec11_rights.down,
    name: '20261125_224924_spec11_rights',
  },
  {
    up: migration_20261126_205719_spec14_presence.up,
    down: migration_20261126_205719_spec14_presence.down,
    name: '20261126_205719_spec14_presence',
  },
  {
    up: migration_20261127_010737_spec14_events_index.up,
    down: migration_20261127_010737_spec14_events_index.down,
    name: '20261127_010737_spec14_events_index',
  },
  {
    up: migration_20261127_135900_spec15_chat.up,
    down: migration_20261127_135900_spec15_chat.down,
    name: '20261127_135900_spec15_chat',
  },
  {
    up: migration_20261129_225623_spec16_chat_moderation.up,
    down: migration_20261129_225623_spec16_chat_moderation.down,
    name: '20261129_225623_spec16_chat_moderation',
  },
  {
    up: migration_20261130_122614_spec17_payments.up,
    down: migration_20261130_122614_spec17_payments.down,
    name: '20261130_122614_spec17_payments',
  },
  {
    up: migration_20261130_210000_spec17_payments_mail.up,
    down: migration_20261130_210000_spec17_payments_mail.down,
    name: '20261130_210000_spec17_payments_mail',
  },
  {
    up: migration_20261202_110110_spec19_notifications.up,
    down: migration_20261202_110110_spec19_notifications.down,
    name: '20261202_110110_spec19_notifications',
  },
  {
    up: migration_20261204_074501_spec19_rating.up,
    down: migration_20261204_074501_spec19_rating.down,
    name: '20261204_074501_spec19_rating',
  },
  {
    up: migration_20261210_190928_spec24_zone_pages.up,
    down: migration_20261210_190928_spec24_zone_pages.down,
    name: '20261210_190928_spec24_zone_pages',
  },
  {
    up: migration_20261218_210000_schedule_shares.up,
    down: migration_20261218_210000_schedule_shares.down,
    name: '20261218_210000_schedule_shares',
  },
  {
    up: migration_20261219_010000_gift_pass.up,
    down: migration_20261219_010000_gift_pass.down,
    name: '20261219_010000_gift_pass',
  },
  {
    up: migration_20261221_120000_order_marketing.up,
    down: migration_20261221_120000_order_marketing.down,
    name: '20261221_120000_order_marketing',
  },
  {
    up: migration_20261223_010000_streamer_pass.up,
    down: migration_20261223_010000_streamer_pass.down,
    name: '20261223_010000_streamer_pass',
  },
  {
    up: migration_20261224_120000_streamer_invite_opens.up,
    down: migration_20261224_120000_streamer_invite_opens.down,
    name: '20261224_120000_streamer_invite_opens',
  },
  {
    up: migration_20261225_170000_streams_modes.up,
    down: migration_20261225_170000_streams_modes.down,
    name: '20261225_170000_streams_modes',
  },
  {
    up: migration_20261225_210000_streams_world.up,
    down: migration_20261225_210000_streams_world.down,
    name: '20261225_210000_streams_world',
  },
  {
    up: migration_20261225_220000_streams_cities.up,
    down: migration_20261225_220000_streams_cities.down,
    name: '20261225_220000_streams_cities',
  },
  {
    up: migration_20261225_230000_streams_facebook.up,
    down: migration_20261225_230000_streams_facebook.down,
    name: '20261225_230000_streams_facebook',
  },
  {
    up: migration_20261226_120000_streamer_applications.up,
    down: migration_20261226_120000_streamer_applications.down,
    name: '20261226_120000_streamer_applications',
  },
  {
    up: migration_20261229_190000_chat_pass_mark.up,
    down: migration_20261229_190000_chat_pass_mark.down,
    name: '20261229_190000_chat_pass_mark',
  },
  {
    up: migration_20261229_230000_chat_quiet_mark.up,
    down: migration_20261229_230000_chat_quiet_mark.down,
    name: '20261229_230000_chat_quiet_mark',
  },
  {
    up: migration_20261230_180000_site_stats.up,
    down: migration_20261230_180000_site_stats.down,
    name: '20261230_180000_site_stats',
  },
  {
    up: migration_20270101_220000_survey.up,
    down: migration_20270101_220000_survey.down,
    name: '20270101_220000_survey',
  },
];
