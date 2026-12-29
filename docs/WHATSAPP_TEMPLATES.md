# WhatsApp campaign templates

Campaign WhatsApp messages are **Meta-approved Twilio Content templates**, not free-form text. The admin
picks an approved template per campaign, fills its variable slots, and (for media-header templates) sets a
header image — see the **WhatsApp message** panel in Marketing → Campaigns when WhatsApp is enabled.

## How it works
- The catalogue of selectable templates lives in `controller-service/src/lib/templates/whatsapp-registry.ts`
  (`WHATSAPP_TEMPLATES`). Each entry has a `key` (stored on the campaign in `campaigns.wa_template_sid`),
  a `sidEnv` (the env var holding the live Twilio Content SID), the `kinds` it's offered for, its numbered
  `slots`, `hasImageHeader`, and a `bodyPreview` used only for the admin chat-bubble preview.
- At send time `sendCampaignWhatsApp` (`controller-service/src/lib/campaigns/whatsapp-dispatch.ts`) resolves the campaign's
  chosen key → the SID from `process.env[sidEnv]` and sends via `sendCampaignTemplateWhatsApp`
  (`controller-service/src/lib/shared/whatsapp.ts`). If no key is chosen it falls back to the built-in per-kind dispatch; if
  the SID isn't configured the send returns false and the SMS fallback carries the message.
- Twilio/WhatsApp credentials are **platform-global** (`TWILIO_*` env). Tenants pick from the shared
  approved set; they don't register their own sender.

## Applying for more templates
1. In the **Twilio Console → Content Template Builder**, create a template (body with `{{1}}`, `{{2}}`…
   placeholders; add a media/image header if you want one). Submit it for **WhatsApp (Meta) approval**.
2. When approved, copy its **Content SID** (`HX…`).
3. Add the SID to the environment as a new `TWILIO_WA_<NAME>_SID` (Secrets Manager → regenerated into
   `.env.local` locally; the deploy secret in prod).
4. Add an entry to `WHATSAPP_TEMPLATES` in `controller-service/src/lib/templates/whatsapp-registry.ts`: a `key`, `label`,
   `sidEnv` (the new var), the campaign `kinds` it suits, its `slots` (matching the `{{n}}` order),
   and a `bodyPreview` mirroring the approved copy. **If the template has an image/media header**, set
   `imageSlot` to the `{{n}}` index that the template's media component uses for its URL — the admin's
   header-image URL is sent into `contentVariables[imageSlot]` at dispatch (Twilio fills the media
   component from that variable). Omit `imageSlot` for text-only templates. The real index comes from the
   template's definition in the Twilio Content Builder; a wrong/omitted index simply means the image is
   not attached (the text still sends), never a broken send.
5. It appears automatically in the campaign WhatsApp picker for the listed kinds — no other code change.

## Constraints
- Un-approved / free-form WhatsApp bodies are not deliverable to users outside the 24-hour customer
  service window, which is why the admin picks approved templates rather than authoring text.
- The `bodyPreview` is for the admin UI only; Twilio sends by `contentSid` + `contentVariables`.

## Standard templates (email, SMS, WhatsApp)
The Library templates every store sends from are owned by the controller (**Templates** at controller.jeffistores.in), not by each store.
- **The controller owns the standards.** It lists, drafts, edits and publishes them (rows under the platform tenant in messaging-service's `template_family`, space `store`).
- **Only marked templates reach the stores.** "Publish to stores" on a template (`template.stores`, one mark per channel) decides it:
  - `private`: the controller's own. No store lists it, sends it or loses its slug to it. A new controller template starts here.
  - `published`: every store lists and sends it.
  - `withdrawn`: taken back. Stores no longer list it; what already sends it by its slug goes on, so no order message breaks.
  - A store's own template that is older than the mark (`published_at`) keeps its slug in that store.
  - Catalogue entries for the platform's own mail are seeded `private` (`platformOwn` in `messaging-service/seed/catalog.ts`).
  - The controller's campaign and workflow pickers list all of them (`every=1`, internal calls of the platform only).
- **Publish is live everywhere.** Publishing changes the standard's current version; every store and the flagship read it at once (read-time merge, nothing is copied). A WhatsApp body edit goes to Meta first and stores keep sending the approved text until it clears; an SMS must match its DLT template.
- **Stores can't edit a standard.** The store admin shows it read-only ("Standard template · managed by Jeffi"); a write returns 409 `standard_template`. A store makes its own template with "Make my own copy" (new slug) or "New template". Its own templates stay its own.
- **`flagship_only = true` is the flagship's own.** A family under the platform tenant with this flag is the flagship store's own template: not a standard, never offered to another store or the API space. Existing rows are `false`, so they are the standards.
- **Old forks are ignored.** A store row that shares a standard's slug and channel is hidden and never used on reads or sends in the store space. The rows are kept, not deleted.
- The Messaging API space (governed by its own settings) is unchanged.
