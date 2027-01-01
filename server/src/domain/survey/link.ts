/** The personal survey link of a letter (owner decision 2027-01-01): `<site>/<locale>/survey/#t=<token>`. Pure, the key is passed in. */
import { createHmac } from 'node:crypto';
import { openSubject, sealSubject } from '../notifications/unsubscribe';

const PURPOSE = 'survey';

export const surveyKeyOf = (authSecret: string): Buffer => createHmac('sha256', authSecret).update('t2f:survey:v1').digest();
export const encodeSurvey = (subject: string, key: Buffer): string => sealSubject(subject, PURPOSE, key);
export const decodeSurvey = (token: string, key: Buffer): string | null => openSubject(token, PURPOSE, key);
