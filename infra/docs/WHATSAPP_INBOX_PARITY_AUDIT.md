# WhatsApp inbox vs the WhatsApp Business app: parity audit

Audited 2026-12-03 against `feat/feature-release` at `8dbb1a5cc`, which includes the profile, catalog and template work (`958e649c5`, `712075d87`). This is a read-only audit: no code was changed.

Scope: Admin → Conversations → WhatsApp (`/admin/whatsapp`) on a store's own number linked through Embedded Signup in **Cloud API mode**. In that mode the number cannot be used in the WhatsApp Business app at all, so this inbox is the owner's only way to see and answer chats. Messages from an admin's own verified mobile go to the admin assistant (`routeAdminWhatsApp`), which is by design and not counted as a gap.

Main code paths:
- Inbound: `controller-service/src/lib/messaging/meta-webhook.ts` → `controller-service/src/lib/support/inbound.ts`
- Outbound: `infra/shared/store-core/src/lib/support/whatsapp.ts` (relay), `infra/shared/store-core/src/lib/shared/messaging/meta-provider.ts`, `infra/shared/api-contracts/src/wa-cloud.ts`
- API: `infra/shared/store-core/src/lib/whatsapp/*`, `admin-service/src/app/api/(admin)/admin/whatsapp/**`
- UI: `infra/shared/store-core/src/components/admin/whatsapp/app/**`
- Templates: `messaging-service/src/wa-meta.ts`

## Ranked gaps: what a store owner would notice first

| # | Gap | Why it hurts | Where |
|---|---|---|---|
| 1 | **Nobody is alerted when a customer writes.** No bell entry, native notification, push, sound or tab badge. The owner only sees a message if `/admin/whatsapp` is open. | In Cloud API mode the phone gets nothing either, so chats go unanswered. The bell already shows native notifications (`NotificationBell.tsx`), but inbound WhatsApp messages never call `createAdminNotification`. | `meta-webhook.ts` `onMessages`, `wa-ai/index.ts` `onInboxMessage` |
| 2 | **Catalog carts arrive as `[unsupported message type: order]`.** The settings drawer offers "Let customers add items to a cart… send you the whole cart as one message", but `order` is not a known type. A customer asking about a catalog product (`context.referred_product`) also loses the product. | This contradicts the feature that just shipped. The first cart a customer sends reads as an error. | `inbound.ts:111` `KNOWN_TYPES`, `BusinessSections.tsx:306` |
| 3 | **Archived chats swallow new messages.** An inbound message never clears `archived_at`, and the Archived chip shows no count. | WhatsApp unarchives a chat when the customer writes. Here the message stays in Archived with no unread badge anywhere, so it's easy to miss for days. | `chats.ts:57,150`, `ChatList.tsx:35-36,394` |
| 4 | **Voice notes from the inbox don't arrive as voice notes.** `cloudMedia` never sets `voice: true`. The recorder prefers ogg/opus, but Chrome can't record ogg, so it falls back to `audio/mp4` or `audio/webm`, and webm goes out as a document file. | The customer gets a file or a plain audio clip instead of a voice note. This is the first thing they would notice. | `wa-cloud.ts:66`, `VoiceRecorder.tsx:6`, `meta-provider.ts` `metaMediaPlan` |
| 5 | **Only the first part of a multi-part send is tracked.** Text plus N files becomes N+1 WhatsApp messages, but only the first id is stored. Ticks, customer reactions and customer quote-replies on parts 2+ are lost. The id is also written only after every part has gone out, so a "delivered" status that arrives during the uploads probably misses the row. | Ticks stay grey on messages the customer has read. A customer's ❤️ on a photo never shows. | `support/whatsapp.ts:69-92` |
| 6 | **Closing a chat splits the conversation.** After a close, the next inbound message opens a new session (`openSessionFor` / `openContactSession` look only at open chats), so the customer appears twice in the list and the new thread has no earlier messages. Staff also can't reply in a closed chat (409) without reopening it. | WhatsApp has one continuous thread per contact. | `sessions.ts:119-134`, `whatsapp/api.ts:215` |
| 7 | **Search covers only name, number, email and ticket.** There is no message-text search, no search inside a chat, and no media/links/docs view in the info pane. | "Find the chat where they sent the GST number" is impossible. | `chats.ts:64-69`, `WaInfoPane.tsx` |
| 8 | **Customer edits show as `[unsupported message type: edit]`** in a new bubble, and the original stays unchanged. | Customers edit often. Each edit looks like a broken message. | `inbound.ts:126` |
| 9 | **No typing indicator** while staff type. The Cloud API supports one on the same read-receipt call (`typing_indicator: { type: 'text' }`, about 25 s). The header's "is typing…" never fires for WhatsApp because the Cloud API doesn't report customer typing. | Small, but it is part of the WhatsApp feel. Cheap to add. | `meta-graph.ts:313` `markMessageRead` |
| 10 | **Staff can't send a location, contact card or sticker. Products go out as image + link,** not native catalog product messages, even with a catalog connected. | Owners often share the shop location or a contact. Native product cards let the customer add to cart. | `WaComposer.tsx`, `lib/whatsapp/products.ts` |
| 11 | **List actions are missing:** mark as unread, delete or clear a chat, block a contact (Cloud API `block_users` exists), and message info (`delivered_at` / `read_at` are stored but never shown). | These are everyday WhatsApp habits. | `ChatList.tsx` row menu, `WaBubble.tsx:59-107` |
| 12 | **Quick replies live in each browser's localStorage.** They aren't shared with the team and have no `/` shortcut. There is no fixed greeting or away message: only the AI timer, which is off by default. | The Business app's quick replies, greeting and away messages are account-wide. | `WaComposer.tsx:54` |
| 13 | **STOP / START / UNSUBSCRIBE (and CANCEL from someone with no orders) never reach the inbox.** They are answered automatically and dropped. | The owner never sees that the customer said "stop". | `inbound.ts:225` |
| 14 | **Smaller inbound holes:** files over 25 MB fail with `[could not save the document]` (WhatsApp documents go up to 100 MB). A Flow reply (`interactive.nfm_reply`) stores an empty bubble. A `system` message (customer changed number) and a click-to-WhatsApp ad `referral` are dropped. | Rare, but confusing when they happen. | `inbound.ts:83`, `meta-webhook.ts:18` |
| 15 | **Template edge cases:** marketing templates are submitted but can't be sent from the inbox (`sendable` drops MARKETING). `template_category_update` is passed to the status handler, which reads `event`, so Meta moving `chat/start` to marketing is never recorded. | Billing surprise, and staff can't send an offer outside the 24 h window. | `wa-meta.ts:185`, `meta-webhook.ts:68` |
| 16 | **Deleting a message isn't possible** in either direction. The Cloud API offers no business-side delete for everyone, and customer deletions (`revoke`) reach only coexistence numbers. There is also no local "hide" for a message sent by mistake. | Expected, but it should be explained in the UI. | `messages/[messageId]/` has only `reaction` and `translate` |

## Feature table

API column: what Meta's Cloud API offers. "Ours": what the code does today.

### Receiving

| Feature | Cloud API | Ours | Gap |
|---|---|---|---|
| Text | `text.body` | Stored, linkified, auto-translate on demand | None |
| Image / video | Media id → download | Saved to the chat's Drive folder (private, signed), image grid, video player, viewer | None |
| Audio / voice note | ogg/opus audio | Saved; waveform player, speed control, AI transcript | Check that Safari can play ogg/opus |
| Document | Up to 100 MB, with filename | Saved with filename, doc tile, download | 25 MB save cap (#14) |
| Sticker | webp (static or animated) | Saved, shown without bubble chrome | None |
| Location | lat/lng/name/address | Text with a maps link, plus a location card | None |
| Contacts | vCard-like array | Text plus contact cards (name, phones) | Emails and org dropped (minor) |
| Reactions | `reaction` on a wamid | Stored per side and shown under the bubble; `''` removes | Lost on parts 2+ of our multi-part sends (#5) |
| Replies / quoted context | `context.id` | Quote resolved within the chat; tap to jump | Lost on parts 2+ (#5). `context.forwarded` and `referred_product` ignored |
| Template quick-reply buttons | `button.text/payload` | Title as text | None |
| Interactive button / list replies | `interactive.button_reply/list_reply` | Title as text; replies engine reads it | List row description dropped; Flow `nfm_reply` stores an empty bubble |
| Order (cart) messages | `type: order`, `product_items[] {product_retailer_id, quantity, item_price}` | `[unsupported message type: order]` | **#2.** `retailer_id` = SKU in our Meta catalog sync (`social/catalog.ts`), so items can be mapped back |
| Customer edits / deletes | `edit` (Cloud API); `revoke` (coexistence only) | Unsupported bubble | #8 / #16 |

### Sending

| Feature | Cloud API | Ours | Gap |
|---|---|---|---|
| Text | `text`, link preview | Yes, `preview_url: true`, up to 4096 chars | None |
| Image / video / document | Upload or link, caption | Yes; non-jpeg/png converted to JPEG; oversize or odd types go as a document; up to 10 per send, one message each | Tracking of parts 2+ (#5) |
| Voice note | ogg/opus mono + `voice: true` | Recorded in the browser; sent as plain audio, or as a document on webm | **#4** |
| Sticker | webp ≤ 500 KB | Provider supports it (`metaMediaPlan` `sticker`), but no UI sends one | #10 |
| Location / contacts | `location`, `contacts` types | Not offered | #10 |
| Reaction | `reaction` | Yes; quick emojis plus picker; tap to remove | None |
| Quoted reply | `context.message_id` | Yes; the first part carries the quote | None |
| Interactive buttons / list | Up to 3 buttons, list up to 10 rows | Yes (`InteractivePanel`, `lib/whatsapp/interactive.ts`) | None |
| Product / catalog messages | `product`, `product_list`, `catalog_message` | Products go as image + storefront link with UTM tags | #10 |
| Templates | Approved on the store's WABA | Inbox set (utility) with header documents and a pay button; status synced every 10 min plus webhook | #15 |

### Receipts, status and the 24-hour window

| Feature | Cloud API | Ours | Gap |
|---|---|---|---|
| Read receipts (blue ticks) | `status: read` on the newest inbound | Sent when an agent with `whatsapp:write` has the chat open and the tab visible; "Mark read" in the list | None |
| Typing indicator (ours → customer) | `typing_indicator` on the read call | None | #9 |
| Customer typing → us | Not provided | Header label exists but can't fire | API limitation |
| Delivery / read ticks on our bubbles | `statuses[]` sent / delivered / read / failed | Live over SSE; only moves forward; failure shows Meta's error title and a Retry button | #5. Error text is raw Meta wording. `delivered_at` / `read_at` never shown (#11) |
| 24-hour window | Free-form only within 24 h of the customer's last message | Countdown badge in the header; outside the window the composer becomes the template picker (`chat/start`, `chat/followup`, document and payment templates) | #15. Note: the Business app has no window. That difference is inherent to the API |

### Organising, search, media, deleting

| Feature | Business app | Ours | Gap |
|---|---|---|---|
| Labels | Coloured, preset labels | Free-text, up to 10 per chat, filter chips; shared by the team | No colours or presets (minor). No sync: the Cloud API has no labels |
| Archive | Unarchives when the customer writes | Manual archive / unarchive | **#3** |
| Pin | Up to 3 | Unlimited, store-wide | None |
| Unread / mark unread | Both | Unread counts and "Mark read" | No mark-unread (#11) |
| Search | Contacts and message text, media filters | Name, number, email, ticket | #7 |
| Media download | Save from chat | Download in the viewer and on doc tiles (Drive signed URL) | None (25 MB inbound cap, #14) |
| Delete message | Delete for me / for everyone | None | #16 |
| Assignment, notes, reminders, AI timer | n/a | Yes | Beyond the app |

### Profile and catalog controls (just added)

| Control | Cloud API | Ours | Gap |
|---|---|---|---|
| About, description, address, email, category, websites | `whatsapp_business_profile` | Yes, owner-only, with length limits | None |
| Profile photo | Resumable upload handle | JPEG/PNG ≤ 5 MB | None |
| Display name | Request; Meta reviews it | Request, show status; webhook records the decision | None |
| Catalog connect / disconnect | `product_catalogs` on the WABA | By ID or picked from the list | The list comes from the Facebook Page / social token (`profile-api.ts:100`), so a listed catalog may not be connectable with the WhatsApp token. Check that the Embedded Signup config grants `catalog_management` |
| Catalog visible / cart on | `whatsapp_commerce_settings` | Toggles | Carts can't be received (#2). Nothing shows whether the catalog is in sync with the store (the sync lives in Social Posts) |

## To verify (could not confirm by reading code)

- Chrome's recorder output: whether `isTypeSupported('audio/mp4')` is true, which codec it uses, and whether WhatsApp plays it.
- Safari playback of inbound ogg/opus voice notes in `VoiceNote`.
- The #5 race: send text plus two photos and watch whether the bubble reaches ✓✓ before the customer reads it.
- Whether the Embedded Signup business token can attach the catalog the drawer lists.

## Proposed fix order

1. **Alert staff on every inbound message** (#1): `createAdminNotification` per chat, throttled (to the assignee if there is one, else everyone with `whatsapp:read`), plus an unread count in the tab title and a soft sound while the page is open. Small change, biggest effect.
2. **Unarchive on inbound, and show the Archived count** (#3). A few lines in `postMessage` (or `handleInboundWhatsApp`) and `ChatList`.
3. **Handle `order` and `referred_product`** (#2): parse `product_items`, map `product_retailer_id` → SKU → product/variant, show a cart card, and add "Make quotation / order from this cart" using the existing `quotations` and `sell` routes.
4. **Handle `edit`** (#8): update the original message's text, mark it edited and keep the previous text. Handle `revoke` the same way for coexistence numbers. Show a short "can't delete on WhatsApp" note in the bubble menu (#16).
5. **One stored message per WhatsApp message** (#5): either split a multi-part send into separate `support_messages` rows, or add a parts table. Write each id as soon as Meta returns it.
6. **Real voice notes** (#4): transcode server-side to mono ogg/opus (ffmpeg in the admin image) and send `audio` with `voice: true`.
7. **Typing indicator** (#9): when an agent types in a chat inside the window, send the read call with `typing_indicator`, throttled to about once per 20 s.
8. **One thread per contact** (#6): reopen the latest Meta chat for a number instead of creating a new one (or show earlier sessions in the thread), and let a reply reopen a closed chat.
9. **Search** (#7): message-text search (`ILIKE` first, then a tsvector index), search inside a chat, and a media/docs tab in the info pane.
10. **Later:** native product messages once the catalog is connected and SKUs are synced, location and contact sends, mark unread, block (`block_users`), team-shared quick replies with `/`, greeting and away messages, inbound files up to 100 MB, and recording template category changes (#10–#15).

## Implementation status (4 Dec 2026)

Built on the `claude/sharp-khorana-79422a` worktree branch. The checks (tsc, unit and integration tests, build) have not been run yet.

| # | Item | Status |
|---|---|---|
| 1 | Alert on every inbound message | Done. Each message replaces the chat's unread bell row, so it toasts every time. While the page is open: a sound (mutable), a desktop notification when the tab is hidden, and the unread count in the tab title. The bell skips its own toast on the WhatsApp page. |
| 2 | Unarchive on inbound, Archived count | Done. |
| 3 | `order` / `referred_product` | Done. A cart card and a product card are resolved by SKU (variant SKU, else product SKU). Make quotation drafts lines from the cart without the AI. Make order uses the existing sell preview/create and is refused while any line is unmatched. |
| 4 | `edit` / `revoke` | Done. The text is replaced, with an "Edited" label; the original stays server-side. A deleted message shows "This message was deleted" and its files are hidden. |
| 5 | One stored message per WhatsApp message | Done, using a parts table (`support_message_parts`) rather than split rows. Each id is written as soon as Meta returns it. Ticks roll up to the slowest part, and a failed part keeps the message failed. |
| 6 | Real voice notes | Done, without ffmpeg. Chrome records webm/opus, which is remuxed to OGG/Opus in TypeScript (`lib/messaging/ogg-opus.ts`) and sent with `voice: true`; mono is enforced. Safari's mp4 recordings still go out as plain audio. |
| 7 | Typing indicator | Done. The first keystroke sends it, then at most once per 20 s, only inside the window and never in note mode. |
| 8 | One thread per contact, reply reopens | Done. Inbound reuses the contact's newest Meta chat and reopens it if closed. The list shows one row per contact, and the thread, search and media cover all of the contact's sessions. Staff sends reopen a closed chat. |
| 9 | Search | Done. List search also matches message text (trigram index) and shows the hit, and picking it jumps to the message. There is an in-chat search, and the info pane has Media / Docs / Links. |
| 10 | Later items | Location and contact sends, mark unread, block/unblock (`block_users`), team quick replies with `/` (an import moves the old per-browser replies), and greeting/away messages are done. Template category changes are now recorded too. |

Skipped, and what each needs:
- **Native product messages** (sending catalog items): the Meta catalog must be connected to the WABA with SKUs synced as `retailer_id`. The Embedded Signup token also needs `catalog_management`, which it does not request today (see below).
- **Inbound files up to 100 MB**: the save cap is still 25 MB (`inbound.ts`). Raising it means streaming the Meta download into Drive rather than buffering it, and checking the controller pod's memory limit.
- **Sticker sends**: this needs a sticker picker and webp stickers (512x512, under 100 KB) hosted for the Cloud API. It was not in scope.

To-verify results:
- **Chrome recorder**: confirmed in code. The old order (ogg, mp4, webm) made Chromium builds that support `audio/mp4` record mp4, which never became a voice note. The order is now ogg, then webm/opus, then mp4.
- **#5 race**: confirmed by reading the code. Statuses for the second and third WhatsApp ids of a reply were dropped, so the bubble showed the first part's ticks. This is fixed by the parts table.
- **ES token and catalog**: `debugToken` reads only `whatsapp_business_management` and `whatsapp_business_messaging`, and the documented Embedded Signup config has no `catalog_management`. A catalog listed through the social token may therefore not attach with the WhatsApp token. The fix is to add `catalog_management` to the ES config in Meta.
- **Safari playback of inbound ogg/opus**: can't be settled from code; it needs a manual check on Safari.

Follow-ups:
- `lib/whatsapp/interactive.ts` sends buttons and lists through `sendCloudMessage` directly, which bypasses the Site Controls switch and the wallet gate. It should use `sendWhatsAppDirect({ cloud })`.
- `lib/whatsapp/block.ts` repeats the store-sender lookup from `interactive.ts`. One shared `metaSender()` would do.
- `postMessage` keeps a quote only when it points into the same session. With one thread per contact, quoting a message from an older session of the thread loses the quote.
