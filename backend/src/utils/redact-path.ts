/** Invite, delivery and webhook links carry their one-time secret in the path: it must never reach the logs. */
export const redactPath = (path: string) => path.replace(/(\/(?:invites|delivery-links|webhooks\/wati)\/)[^/]+/gi, '$1[redacted]');
