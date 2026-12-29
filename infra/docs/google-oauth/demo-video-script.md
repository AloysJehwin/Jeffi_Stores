# Google OAuth demo video: full run (14 Dec 2026)

Answers Google's 7 Dec mail on the "[Action Needed] OAuth Verification Request Acknowledgement" thread. One take per scope on the live admin (admin.jeffistores.in) as admin@jeffistores.in, screen capture so the address bar shows `client_id=658812117189-omldsp…`. Upload unlisted to YouTube, then one console save (texts in `scope-justifications.md`) and the reply.

## Before recording

- The release with PR #682 is live. Before it, every Google connect sent `include_granted_scopes`, and Google refused the request once the account had granted YouTube.
- Console scopes: `docs` swapped for `documents`; `calendar.events` and `gmail.send` added (saved together with the video link, not before).
- At myaccount.google.com/permissions remove Jeffi Stores' access for admin@, so each consent screen lists its scopes in full. This disconnects the store's Google links until each take reconnects them: Merchant, Ads, YouTube, Business Profile and the data-source sheet.
- Test data, all deleted afterwards: a sheet "Jeffi demo products" with one inactive product; a Drive folder "Demo" (one PDF, one Doc, one image) and an empty "Store copies".
- Nothing else on screen. No customer names, orders or revenue in frame. Check every frame before upload.

## Takes (consent → in-app action → the result in Google)

On every consent screen: pause on the address bar, then "Show all"/expand each scope, then Continue.

1. **spreadsheets.readonly + drive.file**: Catalog > Data source > Google Sheet > Connect. Paste the demo sheet link > Use this sheet and sync. Show the imported product, then the sheet unchanged in Google Sheets. Then Products > Export > Export to Google Sheets, and show the new sheet in Drive.
2. **drive**: Drive > Google Drive > Connect. Browse My Drive, search, preview. Import from "Demo"; Save a store file to "Store copies"; link a folder and Sync now. Show each file in drive.google.com.
3. **documents**: a product > Edit in Google Docs. Show the doc in Docs, edit a line, then Pull from Google Docs (don't save the product). Import a Google Doc by link.
4. **adwords + datamanager**: Google Ads > Connect, then pick 516-622-9990. Show reports, create a paused test campaign, and show it in ads.google.com. Conversions/Audiences: show an upload and the list in Google Ads > Audiences. Delete the campaign.
5. **content**: Merchant Center > Connect. Sync one product and show it in merchants.google.com with its status.
6. **calendar.events + gmail.send**: Team hub > Meetings > Connect Google > New meeting with a Meet link and one typed guest (admin@ only). Show the event with its Meet link in Google Calendar. Back on the meeting, **Email details** > Send, then show it in Gmail > Sent. Cancel the meeting.
7. **business.manage**: Social posts > connect Business Profile. Post an update, show it on the profile, reply to a review if one exists. Delete the post.
8. **youtube.upload + readonly + force-ssl**: Social posts > connect YouTube. Upload a private test video; show it in YouTube Studio; Insights; reply to a comment. Delete the video.
9. **Disconnect**: Drive > Google Workspace > Disconnect, then show myaccount permissions.

## Reviewer access

review@jeffistores.in + fixed code (`ADMIN_REVIEW_LOGIN_EMAIL/CODE`, live in prod secrets) reaches the pages in `REVIEW_PAGES` (`infra/shared/store-core/src/lib/auth/admin-review.ts`), Team hub included since this release (Meetings only: no staff chats or directory).

- Every Google sign-in the reviewer makes lands in the session's own review slot (Workspace, Sheets, Merchant, Ads, YouTube, Business Profile), so it never replaces the store's live connection and no cron ever runs on it. Meta flows are unchanged while Meta's review is open.
- On live, the review account (Staff, stored as `moderator`) must hold the scopes it uses on Settings > Team: social, Google Ads, Merchant sync, products, Drive and **Team hub read/write**. A review session only gets the granted ones.
