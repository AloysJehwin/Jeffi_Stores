# Google OAuth scope justifications (updated 14 Dec 2026)

Project `ageless-impulse-495206-d3` (658812117189). Google's 3 Dec review failed **Request minimum scopes**: the sensitive box only talked about Sheets, and the restricted box never mentioned `drive`. The code now requests `drive` and `documents` for the features below.

Google's 7 Dec email (same Trust & Safety thread) rejected the justification for all nine sensitive and restricted scopes, asked for the console to match the code exactly, a new per-scope video and a test login without phone verification. Both boxes below are ready to paste but not saved. Saving Data access while the request is under review shows "Saving will update your verification request… may require previously verified information to be reviewed again", so do it in one save together with the new video link, then reply on the thread. In the same save: untick `.../auth/docs`, tick `.../auth/documents` (Google Docs API), `.../auth/calendar.events` and `.../auth/gmail.send` in Add or remove scopes, and set the Drive feature picker to Drive productivity only.

## Before pasting

1. **Check the Docs scope in the console.** The code requests `https://www.googleapis.com/auth/documents`. If the console entry shown as "docs" is `https://www.googleapis.com/auth/docs` (the old, Drive-wide scope), remove it and add `.../auth/documents`.
2. **Enable the APIs** in the project: Google Drive API, Google Docs API, Google Sheets API.
3. **`drive` is restricted.** Approval needs a yearly third-party security assessment (CASA), which is paid.
4. Release the code and record the demo (`workspace-demo-steps.md`) before replying to Google.

## Scopes

| Group | Scopes |
|---|---|
| Non-sensitive (no justification needed) | `business.manage`, `drive.file` |
| Sensitive (one box, 1000 characters) | `spreadsheets.readonly`, `documents`, `datamanager`, `adwords`, `content`, `youtube.readonly`, `youtube.force-ssl`, `youtube.upload`, `calendar.events`, `gmail.send` |
| Restricted (own box + feature picker) | `drive` |

## Box 1: sensitive scopes (paste as is)

```
Store admin panel; the owner links their own Google account; each feature asks for its scope on first use.
spreadsheets.readonly: reads the owner's product sheet to create/update products; never writes. drive.file can't open their sheet.
documents: "Edit in Google Docs" turns product or page text into a doc and reads edits back; "Import" reads a doc the owner links.
adwords: campaign, ad and keyword reports; creates, edits, pauses on save. No narrower scope.
datamanager: uploads ad-click purchases and Customer Match lists (hashed, opted-in customers only). Only scope.
content: sends store products to Merchant Center, reads their status. Only scope.
youtube.upload: publishes the owner's product videos.
youtube.readonly: channel and video stats.
youtube.force-ssl: lists comments on those videos, posts the owner's replies.
calendar.events: Team hub meeting with a Meet link on the staff member's own calendar.
gmail.send: emails that meeting's details from their Gmail; never reads mail.
```

## Box 2: restricted scope `drive` (paste as is)

Feature picker: choose **Drive productivity** only. Untick "Drive backup" and "Drive sync client": nothing runs on a schedule or on a device.

```
Jeffi Stores is a store admin panel with its own file library (Admin > Drive). The owner links their Google account and, from that page:
- browses and searches My Drive and shared drives and previews files;
- imports the files and folders they tick (Docs, Sheets and Slides become Office or PDF files, linked to the original);
- saves chosen store files or folders into a Google Drive folder they pick;
- links a Google folder to a store folder and presses "Sync now": new files copy both ways and the newer version updates the older. Nothing is deleted.
drive.file is not enough: it covers only files our app made or the user hands over one by one, so we could not search an existing Drive, import a folder's contents, see files colleagues add to a linked folder later, or update them. drive.readonly cannot write.
Everything starts with a click; there is no background mirroring. File contents are never sent to AI models, used for ads or sold.
```

## Longer version for the reply email to Google

- **drive** (restricted): Admin > Drive > Google Drive. Browse and search My Drive and shared drives; preview (streamed, not stored); import ticked files and folders into the store's library; save chosen store files to a chosen Google folder; link one folder and press "Sync now" to copy new and changed files both ways. Sync updates files that already existed in Google, which `drive.file` cannot do and `drive.readonly` cannot write. Nothing is deleted and nothing runs in the background.
- **documents**: "Edit in Google Docs" on a product description, a site page's text block and quotation notes creates a document with that text; "Pull from Google Docs" reads it back; "Import a Google Doc" reads the one document whose link the owner pastes. `drive.file` would not let the app read a doc the owner already has.
- **drive.file** (non-sensitive): list export dialogs have "Export to Google Sheets" (a new spreadsheet the app owns) and "Refresh sheet" (rewrites that same spreadsheet); Data source > "Create sheet" makes a sheet from our import template. Only files our app created.
- **spreadsheets.readonly**: Catalog > Data source > Google Sheet. The owner pastes the link of an existing product sheet; "Sync now" reads every row (SKU, name, price, stock, images) and creates or updates products. We never write to the owner's sheets. `drive.file` only covers files our app created, so it cannot open a sheet the owner already has.
- **adwords**: Google Ads page. Campaigns, ad groups, ads, keywords, search terms, products, recommendations and change history are read for reporting. The owner creates, edits, pauses and enables campaigns, budgets, keywords and audiences from the admin; each change is sent only when they save. The Google Ads API has no narrower scope.
- **datamanager**: Google Ads > Conversions uploads a paid order that came from a Google Ads click (order id, value, click id) as an offline conversion. Google Ads > Audiences sends Customer Match lists (hashed email and phone) of customers whose latest order accepted advertising cookies; guests and customers who opted out are never sent. Both go through the Data Manager API, which has no narrower scope.
- **content**: Merchant Center page. Pushes the store's products (insert, update, delete) and reads product status, issues and performance. No narrower scope.
- **youtube.upload**: Social posts > Compose publishes the owner's product videos to their channel.
- **youtube.readonly**: Social posts > Insights reads channel and video statistics; Accounts shows which channel is linked.
- **youtube.force-ssl**: Social posts > Inbox lists comment threads on the store's videos and posts the owner's replies. `youtube.readonly` cannot post a reply.
- **calendar.events**: Team hub > Meetings > **Connect Google**, then **New meeting**. Each staff member links their own Google account; the meeting is created on their calendar with a Google Meet link, and edits or cancellations update that event, and their upcoming events are listed beside the hub's meetings. `calendar.events` is the narrowest scope that can create events; we don't touch their calendars or settings.
- **gmail.send**: on that meeting, **Email details** sends its time, Meet link and notes to the guests from the staff member's own Gmail (Team hub's Email form uses the same send). Send only; the app never reads, lists or deletes mail.
- **business.manage** (non-sensitive): Social posts publishes updates and offers to the store's Business Profile, lists its locations, and reads and replies to reviews. It is the only scope for the Business Profile APIs.

## Reply to Google (draft, send after the video is on YouTube)

Reply on the "[Action Needed] OAuth Verification Request Acknowledgement" thread from admin@jeffistores.in.

> Hello,
>
> Thank you for the review. We have made these changes:
>
> 1. **Scope alignment.** The console listed `https://www.googleapis.com/auth/docs`; our app requests `https://www.googleapis.com/auth/documents`. We replaced it, so the console now lists exactly what our OAuth client requests: `spreadsheets.readonly`, `drive.file`, `drive`, `documents`, `adwords`, `datamanager`, `content`, `youtube.upload`, `youtube.readonly`, `youtube.force-ssl`, `calendar.events`, `gmail.send` and `business.manage`.
> 2. **Least privilege.** Jeffi Stores is an e-commerce platform where each store owner connects only the Google products they use. Every feature uses incremental authorization and asks only for its own scope the first time it is used, so nobody is asked for all of these at once. The per-scope detail is below.
> 3. **Demo video:** <YouTube link>. For each scope it shows the consent screen with every permission expanded, the action in our admin panel, and the change in the owner's Google Sheets, Drive, Docs, Google Ads, Merchant Center and YouTube.
> 4. **Test account.** Sign in at <admin sign-in URL> with <review email>; the sign-in code is <code> (no phone or email step). <Certificate and password if the admin host still needs them.>
>
> Per-scope detail:
>
> (paste the bullets of "Longer version for the reply email to Google" above)

Before sending:

- The review account reaches the pages in `REVIEW_PAGES` (`infra/shared/store-core/src/lib/auth/admin-review.ts`): social posts, Meta and Google Ads, Merchant Center, data source, WhatsApp, Drive and the product editor. On the Team page, tick Drive (view and edit) for review@ too, or a review session gets no Drive access.
- In Drive, a review session sees only the folders and files it made. Its Google sign-in is kept in its own slot (`google_workspace_review`), so it never uses or replaces the store's linked account, and its Docs links carry a `review:` prefix. Product saves stay refused, so "Pull" fills the form but the reviewer can't save it.
- Fill the placeholders yourself; the code and any certificate password never go in this file.
