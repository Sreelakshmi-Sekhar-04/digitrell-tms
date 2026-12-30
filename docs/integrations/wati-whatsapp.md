# Driver WhatsApp through Wati: setup guide

DigitRell TMS sends trip assignments to drivers on WhatsApp and takes their replies, through a Wati account.

Who this is for:
- The person deploying DigitRell TMS and setting up the Wati account.
- Carrier ops leads, who only need "The driver flow" below.

## What this is

- Driver side only. Drivers get trips and reply with buttons, photos and short text.
- It runs through Wati. There are no new screens.
- It is not the removed bot. `docs/whatsapp-bot-removal.md` (November 2026) removed a planned shipper-side bot (booking intake on the Meta Cloud API) that was never built. The removed bot's addresses (`/webhooks/whatsapp` and others) still return 404.

## Environment variables

Set these in `backend/.env`. Never commit or share them.

| Name | Default | What it is |
|---|---|---|
| `WATI_API_KEY` | none | Bearer token from Wati, under Developers, API keys |
| `WATI_BASE_URL` | none | Host only, no path. Global: `https://live-mt-server.wati.io`. EU: `https://eu-api.wati.io`. KSA: `https://ksa-api.wati.io`. https is required in production |
| `WATI_WEBHOOK_TOKEN` | none | A random secret of at least 32 characters, for example `openssl rand -hex 32`. The webhook is off while this is unset or shorter |
| `WATI_TPL_TRIP_ASSIGNED` | `trip_assigned` | Name of the approved assignment template |
| `WATI_TPL_TRIP_UPDATE` | empty (off) | Optional template for unassign, cancel and reschedule notices, used when the driver has not messaged in the last 24 hours |
| `WATI_CHANNEL` | empty | Wati channel. Empty means Wati's default channel |

Restart the backend after changing them.

## Create the templates

Create these in Wati and wait for approval.

| Template | Body parameters, in this order | Buttons | Category and language |
|---|---|---|---|
| `trip_assigned` | `{{trip_number}}`, `{{route}}`, `{{reporting_time}}`, `{{truck_number}}`, `{{pickup_address}}` | Two quick replies, with exactly this text: `Accept` and `Reject` | Utility, English |
| `trip_update` (optional) | `{{message}}` | none | |

If you use other names, set `WATI_TPL_TRIP_ASSIGNED` and `WATI_TPL_TRIP_UPDATE`.

## Set up the webhook

1. Build the URL: `https://<backend host>/api/webhooks/wati/<WATI_WEBHOOK_TOKEN>`.
2. It must be public HTTPS. For the sandbox, use a tunnel such as ngrok or cloudflared.
3. Subscribe it in Wati, either in the dashboard webhooks or with `POST /api/ext/v3/webhooks`, to these events:
   - `message`
   - `sentMessageDELIVERED_v2`
   - `sentMessageREAD_v2`
   - the template and session "failed" events. Their exact names come from `GET /api/ext/v3/webhooks/event-types`.

How the backend answers:
- A request with the right token gets 200.
- A wrong token gets 404.
- Duplicates are ignored, using Wati's message id.

### Security and token rotation

- Wati documents no webhook signature. The secret token in the URL is the only proof that a call is from Wati.
- Treat the URL as a secret.
- To rotate: change `WATI_WEBHOOK_TOKEN`, restart the backend, then update the URL in Wati.
- The webhook has a per-IP rate limit of 600 a minute. Behind a load balancer, Express `trust proxy` must be set correctly. Otherwise all callers share one limit.

## Connection test

`GET /api/platform/integrations/wati/test`, for DigitRell platform admins only.

It returns:
- whether Wati is configured
- the HTTP status
- a safe error code
- the channel list

It proves the key and host work. It does not prove a message can be delivered.

Wati v3 calls the backend makes, all under `{WATI_BASE_URL}/api/ext/v3`:

| Call | Used for |
|---|---|
| `GET /channels` | The connection test |
| `GET /messageTemplates` | Listing templates |
| `POST /messageTemplates/send` | The assignment template |
| `POST /conversations/messages/text` | Session text (only within 24 hours of the driver's last message) |
| `POST /conversations/messages/interactive` | Buttons and lists (session only) |
| `GET /conversations/messages/file/{message_id}` | Downloading a driver's photo or document |

## The driver flow

![Mock Wati conversation from the automated test](whatsapp-screenshots/00-full-transcript.png)

*Mock Wati conversation from the automated test, not real WhatsApp.*

Step screenshots are in `whatsapp-screenshots/` (`01-assignment.png` to `07-receipt.png`).

1. **Assignment.** On a new driver, a truck change or a swap, the driver gets the `trip_assigned` template with Accept and Reject. Drivers get it whether or not they have the app.
2. **Accept.** The driver sees "SH-... accepted. Your carrier knows you have seen it." Then the buttons Reached pickup and Help.
3. **Reject.** The carrier gets a "<name> declined the trip" notice and reassigns. The shipper sees nothing. The trip is unchanged.
4. **On the way.** Reached pickup gives Loaded and Help. Loaded gives Reached drop, Delay and Breakdown.
   - Delay and Breakdown are offered only on the road, the same rule as the app.
   - The bot asks "What happened?". The driver's next message is the description.
   - With no reply within 15 minutes, it is filed as "Reported on WhatsApp".
   - A photo sent instead is filed as "Reported on WhatsApp (photo sent)".
5. **Reached drop.** The driver is told: "Get the consignee to confirm receipt with the code sent to them. Your carrier will mark it delivered." WhatsApp never marks a trip delivered.
6. **Photos and PDFs.** Accepted types are jpeg, png, webp and pdf, up to 5 MB. The type is read from the file itself. The driver picks what it is:

   | Pick | What happens |
   |---|---|
   | POD | Accepted only after the carrier marks the trip delivered |
   | Receipt | The driver picks Diesel, Toll, Food or Other, then types the amount. It becomes an expense waiting for the carrier's approval |
   | Other | "Send this in the app or to your carrier." Nothing is kept |

7. **Typed words never act on their own.** If the driver types "loaded", the bot replies "Did you mean: Loaded?" with a button. Only a tap records a step. The words `help`, `menu` and `trips`, and a trip number such as `SH-24132`, work as typed.
8. **Several open trips.** The driver is asked which trip, from a list.
9. **Unknown numbers and suspended carriers.** The driver of a suspended carrier, or an unknown number, gets one generic reply a day: "This number isn't registered with a carrier on DigitRell." No trip details.

## Sandbox checklist

Run this once and record what you see.

1. Set the env vars and restart the backend. Run the connection test. Expect `ok: true` with your channel.
2. In Wati, confirm `trip_assigned` is APPROVED.
3. Expose the backend over HTTPS (a tunnel) and subscribe the webhook URL to the events above.
4. Give a test driver your own WhatsApp number (Carrier, Fleet, Drivers).
5. Assign that driver to a trip. Check that the template arrives on the phone.
6. Tap Accept, then Reached pickup, Loaded, Delay (type a reason) and Reached drop. After each, check the trip page and the carrier's notices.
7. Have the carrier mark the trip delivered. Then send a POD photo and tap POD.
8. In the `WhatsAppOutbox` table, check that states moved to DELIVERED or READ from real webhooks.
9. Save one real `message` event payload for a button tap and one for a photo, with the phone number redacted. Hand them to the developers to tighten `webhook.validation.ts`.

## What is stored

| Table | Holds |
|---|---|
| `WhatsAppEvent` | The event log and duplicate check: event type, outcome code, masked phone. No message text or raw payload |
| `WhatsAppOutbox` | One row per message sent. State is QUEUED, ACCEPTED (Wati took it), DELIVERED, READ, FAILED, NOT_CONFIGURED or SKIPPED_NO_SESSION. ACCEPTED is not delivery |
| `WhatsAppSession` | The 24-hour window and what the bot is waiting for |
| `WhatsAppUnknownReply` | The once-a-day reply gate |

Photos go only to the TMS's private storage, through the existing POD and expense records. Wati media URLs are never stored.

## Known limits

- Automated tests use a mock Wati. Real delivery has not been tested until the sandbox run.
- Wati does not document the inner shape of button-reply and media payloads, or the exact failure event names. The parser accepts several shapes. Confirm them from the first real sandbox events.
- The template-send response carries no message id, so delivered and read updates for the assignment template may not match up. It then stays ACCEPTED, which is never shown as delivered.
- A failed assignment message is not retried automatically. It is sent again only when the driver or truck changes. Switching the truck from A to B and back to A does not resend.
- The carrier's decline notice is a normal notice. The TMS has no urgent-notice mechanism.
- English only. `Driver.language` is not used yet.
- Unclaimed temporary photos are cleaned up only when that driver next messages. There is no periodic sweep. Event-log rows are never purged yet.
- The phone hash in `WhatsAppUnknownReply` is a plain SHA-256. A follow-up should use an HMAC with a server key.
- A number stored with a leading 0 (11 digits) does not match a driver.
- Loading and unloading evidence photos are not accepted yet (a later phase).
