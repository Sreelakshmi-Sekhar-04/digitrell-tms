/** Invite and delivery links carry their one-time secret in the path: it must never reach the logs. */
export const redactPath = (path: string) => path.replace(/(\/(?:invites|delivery-links)\/)[^/]+/gi, '$1[redacted]');
