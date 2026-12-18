# Natural-language chat for shippers and carriers

Status: built and tested with the fake model; not yet run against the live Azure model (December 2026, not committed). Contract: `backend/src/modules/assistant/understand/understand.types.ts`.

## 1. Architecture as found

| Layer | Where | What it does |
|---|---|---|
| Chat panel | `frontend/src/components/assistant/AssistantPopup.tsx` | One panel for both workspaces. `route()` sends typed or spoken text: open question → `talk.say`, else `talk.free`, else the AI |
| Click flows | `frontend/src/hooks/useAssistantGuide.ts`, `utils/assistant-guide*.ts` | Menus, lists, shipment cards, carrier forms; read existing company-scoped APIs; prepare cards via `POST /assistant/guide/action` |
| Booking talk | `frontend/src/hooks/useAssistantTalk.ts` (1,644 lines), `utils/assistant-talk/*` | Shipper booking asked step by step; typed text parsed by regex (`phrases.ts`, `extract.ts`, `parse.ts`, `answer.ts`) |
| AI turn | `backend/src/modules/assistant/assistant.service.ts` | Azure OpenAI tool loop (5 rounds), role toolset and prompt (`assistant.toolsets.ts`), history of the last 10 messages, SSE stream |
| Actions | `backend/src/modules/assistant/actions/**` | `prepare()` validates with the screen's rules and stores a PENDING card; `confirm()` re-checks roles and staleness in one transaction and audits |
| Voice | `useAssistantVoice.ts`, `voice.ts` | Speech to text lands in the message box for review; nothing is sent until Send |

Both roles share the panel, the AI loop and the action framework. Every lookup is by the signed-in company (`ToolContext`); ids never go to or come from the model.

## 2. Why the chat felt rigid

1. **Keywords decide first.** Typed text goes through about 1,000 lines of frontend regex before the AI sees it. A sentence that half-matches a rule (a menu word, an open search box) is taken literally: "are there any shipments from Kochi?" becomes a search for that whole sentence, or the generic shipments menu.
2. **Carriers have no typed understanding.** The carrier side of `free()` only knows menu labels and `SH-` numbers; everything else goes to the AI, which in tests (fake model) only understands `KIND: key=value`.
3. **No context outside the AI.** Click lookups are not saved, so "accept this one" after opening a shipment card has no "this" on the server, and the AI starts from nothing.
4. **No structured intent.** Nothing states what was understood, what is missing or what needs confirming, so the panel cannot ask only for the missing piece; it re-asks or re-offers the menu.
5. **The AI is a last resort.** When it is not configured or fails, the user gets the menu again ("I didn't understand").

## 3. Design

One shared understanding layer on the server, used by both roles:

```
browser route()
  ├─ open booking question → existing talk.say (unchanged); a question it can't parse → understand (answer and keep the booking open) or the AI
  ├─ greeting, help, "I don't know", exact menu label, bare SH number → local, instant (unchanged)
  └─ everything else → POST /api/assistant/understand { message, conversationId?, source?, focus? }
          server: context (AssistantConversation.context) ─► model JSON (no tools, 8 s) ─► validate
                  └─ model off / timeout / invalid JSON ─► rules (same output shape, source "rules")
                  ─► merge with pending workflow / focus ─► role handler decide():
                       answer | clarify (≤2 options) | retrieve (real records) | workflow (existing flow) | confirm (prepared card) | chat
          browser renders the reply, options (+ More options), records, card, or runs the flow; "chat" → the AI turn as before
          understand fails (network, 404) → the old free() rules → the AI
```

Rules every handler keeps:

- The model returns only an intent and plain entities. Ids come only from the server's own lookups of the signed-in company.
- A consequential intent (book, accept, pass, assign, trip step, problem, POD, invoice, cancel, edit) at most calls the existing action's `prepare()`; the user confirms the card. A typed "yes" right after a card presses that card's own Confirm (same API, same checks).
- Shipments are found with the same company-scoped services the screens use; another company's number is "not found".
- Missing details are asked once, only the missing ones. Pending workflow and focus are stored per conversation (own user and company only).
- Answers to general questions come from the role's knowledge (the app's real rules); unknown questions go to the AI chat.

## 4. What each role can say

Words in italics are examples, not fixed phrases.

| Shipper | What happens |
|---|---|
| *I want to send 5 tonnes of rice from Kochi to Thrissur tomorrow* | The existing booking flow opens with the details filled. First question: Contract or Broadcast. Then only what is missing |
| *repeat my previous shipment* | The repeat flow |
| *where is my shipment?*, *where is SH-1043?* | The real shipment; if several are on the road, asks which |
| *show shipments in transit*, *show more*, *the first one* | Real list, two at a time, then More options |
| *change the pickup date of SH-1043 to Friday*, *cancel SH-1043 because…* | A card with the change; nothing is saved until Confirm. A change the app does not support is explained |
| *what is delayed?*, *any approvals waiting?*, *show my carriers* | Real records |
| *What is Contract Booking?* (also in the middle of a booking) | A direct answer; the booking stays open |

| Carrier | What happens |
|---|---|
| *Show my new requests*, *requests from Pune to Hyderabad?* | Offers made to this carrier only |
| *What is the offered rate for SH-1042?* | The real contract rate and details |
| *Accept SH-1042*, *pass on this one* | A card; accepted or passed only on Confirm. Interest alone never accepts |
| *Who is available to drive?*, *Assign KL08AB1234 with Ramesh to SH-1042* | Free trucks and drivers of this carrier; the assign step or card |
| *Show my active trips*, *trips in transit* | Own shipments |
| *Reached pickup for SH-1042* | A card for that trip step; the existing step order is enforced |
| *Which PODs are pending?*, *Upload POD for SH-1042* | The list, or the existing POD form |
| *My truck has broken down…*, *make it a breakdown instead* | A problem card; on Confirm the shipment goes on hold |
| *Show unresolved exceptions*, *show my trucks*, *show billing* | Real records |

## 5. Files and API

- **API:** new `POST /api/assistant/understand` `{ message, conversationId?, source?, focus? }`. No existing endpoint changed shape. Both calls count once towards the existing usage limit.
- **Database:** `AssistantConversation.context Json?`, migration `20261218090000_assistant_conversation_context`.
- **Backend:** `assistant/understand/*` (new); `assistant.{controller,routes,validation,mapper,service,limits}.ts`; `llm/{chat-model,azure-openai.model,fake.model}.ts` (JSON mode).
- **Frontend:** `hooks/useAssistantUnderstand.ts` (new); `AssistantPopup.tsx`; `useAssistant{Chat,Guide,Talk}.ts`; `types/assistant.types.ts`; `utils/assistant-talk/extract.ts`.
- **Tests:** `e2e/tests/assistant.nl.{api,ui,phone}.spec.ts`, `assistant.nl.helpers.ts`. Screenshots: `docs/assistant/screenshots/nl/`.

## 6. Test results

18 December 2026, Playwright, test database only:

| Suite | Result |
|---|---|
| New natural-language tests, shipper (API) | 19 of 19 passed |
| New natural-language tests, carrier (API) | 16 of 16 passed |
| New natural-language tests, both chats (desktop 16, phone 2) | 18 of 18 passed |
| Full run with all older assistant, carrier and booking suites | 285 passed, 6 failed, 1 skipped |

Of the 6: two were API cases (a fix in "where is my shipment?" and a wrong test assumption) and one was a page error while a file was being saved; all three pass on rerun. The other three (`assistant.guided.phone`, two in `assistant.simple-booking.phone`) look for the separate route step that a parallel change to the booking form, made during the run, replaced with one combined form. They belong to that change and were not rerun.

The tests use the fake model. Its JSON mode answers from the rules, so they prove the request path, validation, context, permissions, cards and fallbacks (bad JSON, timeout, wrong types), and the wording the rules understand. They do not prove how well the live model understands free wording.

## 7. Known limits

1. **The live Azure model has not been tried**: no keys on the development machine. Set them, then try the sentences in section 4 and others in your own words.
2. *Which carriers run Chennai to Bengaluru?* opens the general carrier choice and ignores the route.
3. A trip step typed out of order can show a card; it is refused at Confirm, nothing is recorded.
4. A tracking reply partly repeats the shipment card under it.
5. A typed "yes" confirms the card waiting on screen, whichever it is.
6. The fake model is blocked only when `NODE_ENV=production`; every deployed server must set it.
7. Pickup and drop of a placed shipment cannot be changed (the app has no such feature). *Change the pickup* asks which shipment first, then offers only what can change.
