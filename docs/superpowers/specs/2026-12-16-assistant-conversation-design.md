# AI assistant as a natural, messaging-style conversation

Requested and scoped by the user on 2026-12-16 (implementation asked for in the same message). Covers both workspaces.
Supersedes the card layout of the five-step booking in the chat (`2026-12-16-booking-method-first-availability-design.md`
still holds for the Book a shipment page and for the rules: method first, live availability, nothing booked before Confirm).

## 1. Problems today

| # | Problem | Where |
|---|---|---|
| 1 | Booking is a card with 5 steps, progress bars, asterisks and up to 10 fields on one step | `booking/BookingForm`, `StepShipment` |
| 2 | Carrier actions and the AI's questions are the same kind of card | `AssistantForm` |
| 3 | 7 (shipper) or 11 (carrier) menu cards, then grids of records, filters, links and navigation on every reply | `StarterCards`, `GuideBlock` |
| 4 | "Hi", "I don't know", "no", "skip" go to the AI as text, or are used as a search term ("No shipment matches “hi”") | `AssistantPopup.submit` |
| 5 | Typed text cannot answer an open booking question; the card only accepts taps | `BookingForm` |
| 6 | Dead ends: no address match, no truck, no rate for the date, empty lists with only Main menu | several |
| 7 | The panel covers the screen (920 px wide, blurred page behind), avatars and cards widen every turn | `AssistantPopup`, `MessageBubble` |
| 8 | Robotic wording ("Step 3 of 5", "Pick a group", "could not be prepared") | guide texts |

## 2. Approaches

1. Restyle the cards. Cheapest, but it stays a form. Rejected: it does not do what was asked.
2. Let the AI model drive every question. Natural, but slower, costs tokens, and can skip rules. Rejected.
3. **Chosen: one conversation engine in the browser.** A form is asked as one question per message. Answers are taps or
   typed text, validated by the rules that already exist, over the APIs that already exist. The AI still answers
   anything that is not an answer to the open question. The same engine runs the shipper's booking, the carrier's
   action forms and the AI's `request_details` forms, so there is one behaviour everywhere.

## 3. Rules of the conversation

1. One question per message, 1 or 2 short sentences. Acknowledge the last answer in a few words when it helps
   ("Great, Pune it is."); vary it, do not praise every answer. No step numbers, "mandatory", "proceed", "select one".
2. **At most two choices and one "More options" chip on any message.** Everything a reply offers (records, options, page
   links, back, main menu) is one ordered list; the first two show, the rest are behind More options.
3. **More options** adds an assistant message with a short lead-in ("Here are some more things I can help with.") and the
   remaining choices as one compact single-column list (rows, like a WhatsApp list message; a filter box above 8 rows; it scrolls
   inside 240 px). The question stays open: typing or tapping still answers it. No user bubble for More options.
4. Every answer is a user bubble with the chip's words. The chosen chip is shown selected. Tapping a choice of an earlier
   question changes that answer, keeps the others, and updates only what depends on it.
5. Never a dead end: every reply has at least one useful next step.
6. Labels are sentence case, like the rest of the app: "Book a shipment", "More options", "Skip for now".
7. Nothing is created or changed until Confirm on the existing card.

## 4. Typed text: what wins

While a question is open ("talk"), in this order:

| Text | Result |
|---|---|
| Greeting (hi, hello, hey, good morning / afternoon / evening, namaste) | Greets back, says what we were doing, repeats the question with its chips |
| stop, cancel, cancel booking | "Okay, I've stopped. Nothing was booked." [Continue booking] [Main menu] |
| back, go back | The previous question again, its answer kept until changed |
| change pickup / change the date ... | That question again |
| skip | Optional: skipped. Required: "I do need this one to book the truck, but I can help." plus the recovery choices |
| I don't know, not sure, no idea, idk, can't find it, help | The question's recovery (section 5) |
| no, nope, none | Optional question: skipped. Otherwise recovery |
| An answer (option text, part of it, number, date, time) | Accepted. Several options match: "I found 3 places for “pune”. Which one?" |
| A question, or a long sentence that is not an answer | Goes to the AI; its reply also offers [Continue booking] |
| Anything else | "I didn't quite catch that." plus recovery |

With nothing open: greeting → greeting and the two main actions; "help" or "I need help" → what I can do, with the two main
actions; unsure / no / skip → "No problem!" with the two main actions; a menu action said in other words ("book
shipment", "book", "track shipment") → that action; a shipment number → that shipment; an open search → the search; else the AI.
Greetings and recovery words are never used as a search term. Attachments: as today, except a POD question keeps the files waiting in the
composer and takes the text as its answer. Voice: first tried as an answer to the open question; if it is not one, sent to the AI as today
(answers so far, then `Spoken: ...`).

## 5. Shipper booking as a conversation

Asked in this order; anything already answered is never asked again.

| Key | Question | Two chips | Behind More options | Recovery when unsure |
|---|---|---|---|---|
| sourcingMode | "Sure! Let's get your shipment booked. How would you like to arrange transportation?" | Contract, Broadcast | Help me choose, Repeat a recent shipment (each recent one), Use the booking page, Main menu | Explains both in one sentence each, same chips |
| pickup | "Where should we pick up your shipment?" | two recent (else first two) saved addresses | all saved addresses (filter), Add an address (Master data) | "No problem! Here are a few ways we can continue." [Recent locations] [Saved locations] [More options: Repeat a recent shipment, Add an address, Main menu] |
| drop | "And where is it going?" | same, without the pickup | same | same |
| truckType | after `/assistant/guide/route-availability` (mode and places, no `carrierIds`; `suggestTrucks`): "Good news, 4 carriers run Pune → Chennai. What type of truck do you need?" | the first two suggested trucks, with "3 free today" or the rate as the hint | the other trucks with capacity, carriers and free state; Help me choose | "That's okay! You can choose based on your shipment requirements." [Show truck types] [Help me choose] |
| material | "Got it. What are you shipping?" | two materials | all materials (typed new ones are accepted) | "A short description is enough, like 'Cotton bales'." |
| packageQty + packageUnit | "How many packages, and what kind? For example, 200 cartons." "200 cartons" answers both; a bare number asks "200 of what?" with the units | two quick numbers | more quick numbers | "An estimate is fine." |
| weight + weightUnit | "Roughly how much does it weigh?" | two figures from the chosen truck's capacity in master data (no capacity: no chips, an example in the text) | Type another weight | "An estimate is fine. A 32ft SXL carries 7–9 T." A bare number asks "Is that 12 tonnes or 12 kg?"; never assumed |
| pickupDate | "When should we pick it up?" | Today, Tomorrow | Day after, Pick a date (native date input in the message) | "Tomorrow works for most carriers; you can change it later." Only said as a suggestion, no claim from data |
| reportingAt | "What time should the truck report at the pickup?" | the first two times still ahead (9:00 am, 12:00 pm) | other times, Pick a time | same chips |
| contracts (Contract only, after route, truck and date are known) | "Kaveri and 2 others have a contract rate for this. Who should I offer it to?" from `/assistant/guide/booking-carriers`: only carriers with a rate for this route, truck and date | the first two, the server's recommended one first (hint: rate, "Suggested") | a tick list with rates, transit days and Done; "All of them"; Try broadcast | "I can offer it to all of them; the first to accept gets it." [All of them] [Try broadcast] |
| details (optional group) | "Anything else to add, like a budget or receiver contact? You can skip this for now." | Skip for now, Enter details | Review the booking, Change something | skipped |

- **Enter details** lists budget, body type, quote window (Broadcast), reference, delivery order no., receiver contact, notes (two plus More
  options), asks the one tapped, then "Anything else?" [That's all] [Add another].
- **Help me choose (truck)** asks only the weight (if not known), calls route-availability again with it, and offers the suggested trucks the
  server marks as matching, smallest capacity first. The weight is kept and not asked again.
- **No truck on the route**: the server's message in plain words, "Would you like to try another way?" [Change route] [Try broadcast] (or Try
  contract; only when `otherMode` has carriers) [More options: Change pickup, Change drop, Main menu].
- **Contract check** once route, truck and date are known (`/assistant/guide/booking-carriers`): `carriers` is derived from the chosen contracts as today
  (`deriveCarriers`). A ticked contract without a rate is said, never silently dropped. If none is left:
  "I couldn't find a contract rate for that date. Would you like to check another date?" [Try the next day] [Choose a date]
  [More options: Use another contract, Try broadcast, Change truck, Change route].
- **Changes**: pickup, drop, method or contracts → availability is fetched again; the truck stays if still offered, else it is cleared and
  said. Date → reporting time follows (existing `applyChange`) and rates are fetched again. Then the next unanswered question, or the summary again.
- **Review**: "Here's your booking. Have a look, and confirm when you're happy." with the existing card (Confirm booking, Edit details, Cancel).
  Edit details asks "What would you like to change?" with the answers as choices ("Pickup: Pune plant"). After a change the new summary
  is prepared at once. Server refusals reopen the question of the refused field with the server's words.
- The prepared request, the card, Confirm, stale checks and audit are unchanged (`POST /assistant/guide/booking`, same body).

## 6. Carrier

Same engine and rules. Menu order: the first two a role may use, by what is most common: **Available shipments** (today's "Quote requests"
list) and **Manage trips** (the status list), then Assign truck and driver, View shipments, Submit POD, Problems and exceptions, Billing and
payments, Approvals, Fleet availability, Performance, Ask something else. Roles without Manage trips (accounts) get their next allowed option.
Action forms (pass, loaded, location, delivered, problem, POD, invoice, dispute) are asked one question at a time, with a `question` and a `help` text per
field; optional fields offer Skip for now. Assigning offers the usable trucks first, then free drivers (usual driver first); if none is
usable: [Fleet availability] [View shipments]. Role checks and the confirm card are unchanged.

## 7. Look

- **Window**: floating chat bottom right, 400 px wide, `min(640px, 100dvh - 48px)` tall, no blurred backdrop, the page stays usable; under 640 px wide it
  fills the screen. The round button hides while it is open (Close is in the header).
- **Header** 48 px: mark, "AI assistant" 16 px, "Online" 11 px; Menu, New chat, Past chats, Close as icons.
- **Bubbles**: assistant left, white; user right, soft brand tint with dark text; max 85 %, padding 10 × 6 px, 14 px text, time 10 px inside bottom right.
  No avatars. 2 px between messages of one side, 8 px when the side changes.
- **Chips**: 12.5–13 px, 28–30 px high with a mouse, 40 px on touch, under the bubble they belong to; selected is filled. Selected and disabled states stay readable.
- **Typing indicator**: three dots in an assistant bubble; what is loading is only for screen readers, except the AI's tool status.
- **Input**: one compact row, "Type a message…", Enter sends, Shift+Enter adds a line, grows to 4 lines. The large voice card goes; the mic is in the input.
- **Scrolling**: follows new messages only when the user is near the bottom or has just answered; otherwise a small "New messages" button.
- Tokens, focus rings, `aria-live` and keyboard use stay as the design system has them.

## 8. Build contract

`frontend/src/types/assistant.types.ts`

- `AssistantFormField.question?: string` (how the chat asks it), `.help?: string` (recovery text), `.quick?: string[]` (suggested values for number/text).
- `AssistantForm.intro?: string` (said once before the first question).
- `ChatMessage.at?: string` (ISO time), `ChatMessage.talk?: { id: string; key: string }`.
- `GuideIntent` gains the engine's intents (answer, skip, ask a question again, recover, stop, resume).
- `GuideBlock.list?` marks the expanded More options list; `.multi?` a tick list with Done; `.picker?` a date or date-time input.

Files

- `frontend/src/utils/assistant-talk/` pure logic, no React: `phrases.ts` (greeting, unsure, skip, ... detection), `parse.ts` (text → answer by field kind:
  options, "200 cartons", "1200 kg", "tomorrow", "20 dec", "10 am"), `questions.ts` (question, help and choices per key), `flow.ts` (next question,
  dependants). `booking.utils.ts` validation stays the single source of the rules and moves here if its folder empties.
- `frontend/src/hooks/useAssistantTalk.ts` the open talk: values, history, API calls, submit. Reset with New chat.
- `frontend/src/components/assistant/`: `ChatBubble`, `SuggestionChips` (the only chips; splits 2 + More), `OptionList`, `TypingBubble`. `GuideBlock` uses them.
- Deleted once unused: `AssistantForm.tsx`, `booking/*` components, `StarterCards`.
- Test ids: keep `assistant-*` ids that still make sense; new: `assistant-chip` (a choice), `assistant-more` (More options), `assistant-list` /
  `assistant-list-option`, `assistant-typing`, `assistant-new-messages`, `assistant-picker`. Message rows keep `assistant-message` with `data-role`.

Backend: only wording. The system prompts gain a short tone section (short, natural, one question, offer alternatives when the user is unsure), suggestions
are ordered most useful first, and the fixed guided replies are reworded. No new data reaches the model, no rule is relaxed, no endpoint changes.

## 9. Tests

Playwright, both workspaces: greetings; 2 + More everywhere (a helper asserts it after every step); More options; unsure / no / skip on required and
optional questions; a booking made only with taps; typed answers; changing pickup mid-way refetches availability and keeps the rest; confirm creates
the shipment; carrier flows per action; window size, font sizes, input in view, scroll behaviour; phone width without sideways scroll; before and after
screenshots. Specs that tested the old cards are rewritten to the conversation, keeping what they protected (validation, server refusals, dropped
contracts, stale answers).

## 10. My calls

- More options opens one list instead of paging two by two: with 11 carrier actions or 40 addresses, paging would take many taps. Chips never exceed 2 + More.
- Sentence-case labels, as the app uses, rather than Title Case from the examples.
- Contract carriers are asked after route, truck and date, with none chosen for the user. This keeps the order approved earlier the same day
  (`2026-12-16-booking-truck-suggestion-design.md`); the example conversation in the request would list contracts right after "Contract".
- The chat survives closing the window and moving between pages; a full browser reload starts fresh (saved chats are in Past chats), as today.
