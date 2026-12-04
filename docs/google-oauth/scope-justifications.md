# Google OAuth scope justifications (draft, 4 Dec 2026)

Project `ageless-impulse-495206-d3` (658812117189). Google's 3 Dec review failed **Request minimum scopes**: the sensitive box only talked about Sheets, and the restricted box never mentioned `drive`. The code now requests `drive` and `documents` for the features below.

Not pasted into the console yet. Pasting it is your call.

## Before pasting

1. **Check the Docs scope in the console.** The code requests `https://www.googleapis.com/auth/documents`. If the console entry shown as "docs" is `https://www.googleapis.com/auth/docs` (the old, Drive-wide scope), remove it and add `.../auth/documents`.
2. **Enable the APIs** in the project: Google Drive API, Google Docs API, Google Sheets API.
3. **`drive` is restricted.** Approval needs a yearly third-party security assessment (CASA), which is paid.
4. Release the code and record the demo (`workspace-demo-steps.md`) before replying to Google.

## Scopes

| Group | Scopes |
|---|---|
| Non-sensitive (no justification needed) | `business.manage`, `drive.file` |
| Sensitive (one box, 1000 characters) | `spreadsheets.readonly`, `documents`, `datamanager`, `adwords`, `content`, `youtube.readonly`, `youtube.force-ssl`, `youtube.upload` |
| Restricted (own box + feature picker) | `drive` |

## Box 1: sensitive scopes (paste as is)

```
Jeffi Stores is a store admin panel. The owner links their own Google account; the token serves only that store.
spreadsheets.readonly: reads the product sheet the owner picks to import products; drive.file cannot open a sheet made elsewhere.
documents: "Edit in Google Docs" makes a doc from a product description, page text or quotation notes and reads the edits back; also imports a doc the owner links.
adwords: Google Ads page lists campaigns, ads, keywords and reports, and creates, edits, pauses or enables them on save. No narrower scope.
datamanager: uploads ad-click purchases (order id, value, click id) and Customer Match lists (hashed email/phone of customers who allowed ads). Only scope.
content: Merchant Center receives the store's products; we read approval status.
youtube.upload: publishes the owner's product videos.
youtube.readonly: reads channel and video stats.
youtube.force-ssl: lists comments on those videos and posts the owner's replies; readonly cannot post.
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
- **business.manage** (non-sensitive): Social posts publishes updates and offers to the store's Business Profile, lists its locations, and reads and replies to reviews. It is the only scope for the Business Profile APIs.
