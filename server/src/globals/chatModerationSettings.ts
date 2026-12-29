/** Chat moderation settings (SPEC-16 AC-25, AC-43). Read-only in Payload admin; edits go through the owner endpoint (journal). */
import type { GlobalConfig } from 'payload';
import { ownerOnly } from '../access/policies';

const never = () => false;
const ro = { readOnly: true } as const;

export const chatModerationSettings: GlobalConfig = {
  slug: 'chat-moderation-settings',
  label: 'Модерація чату',
  admin: { group: 'Модерація' },
  access: { read: ownerOnly, update: never, readVersions: ownerOnly },
  fields: [
    { name: 'newAuthorMessages', type: 'number', label: 'Повідомлень до довіри', defaultValue: 3, min: 1, max: 20, admin: ro },
    { name: 'holdNewAuthorsRooms', type: 'json', label: 'Кімнати з утриманням нових авторів', defaultValue: ['world'], admin: ro },
    { name: 'reviewHoldMinutes', type: 'number', label: 'Утримання до рішення, хв', defaultValue: 10, min: 1, max: 120, admin: ro },
    { name: 'fallbackSlowSeconds', type: 'number', label: 'Повільний режим при запасному фільтрі, с', defaultValue: 10, min: 0, max: 300, admin: ro },
    { name: 'spikePerMinute', type: 'number', label: 'Сплеск, повідомлень за хвилину', defaultValue: 600, min: 50, max: 10000, admin: ro },
    { name: 'spikeSlowSeconds', type: 'number', label: 'Повільний режим при сплеску, с', defaultValue: 5, min: 0, max: 300, admin: ro },
    { name: 'reportLimit', type: 'number', label: 'Скарг від одного глядача за вікно', defaultValue: 10, min: 1, max: 100, admin: ro },
    { name: 'reportWindowMinutes', type: 'number', label: 'Вікно скарг, хв', defaultValue: 10, min: 1, max: 1440, admin: ro },
    { name: 'nightReportHide', type: 'number', label: 'Скарг для автоприховування вночі', defaultValue: 3, min: 1, max: 20, admin: ro },
    { name: 'unattendedWorldSlowSeconds', type: 'number', label: 'Повільний режим «світу» без нагляду, с', defaultValue: 15, min: 0, max: 300, admin: ro },
    { name: 'commentPassPercent', type: 'number', label: 'Межа коментарів, %', defaultValue: 50, min: 0, max: 100, admin: ro },
    { name: 'quietPassPercent', type: 'number', label: 'Межа тихого режиму, %', defaultValue: 30, min: 0, max: 100, admin: ro },
    { name: 'version', type: 'number', label: 'Версія', defaultValue: 0, admin: ro },
  ],
};
