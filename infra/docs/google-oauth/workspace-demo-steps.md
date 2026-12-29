# Google Workspace demo: what to record per scope

One video, unlisted on YouTube. Record it on the released site, signed in to a store admin who can write the Drive.

## Before recording

- Console: the Drive, Docs and Sheets APIs are enabled and the scopes match `scope-justifications.md`.
- Use a test Google account with sample data only: a folder "Demo" in My Drive holding one PDF, one Google Doc and one image; an empty folder "Store copies"; one product sheet; one shared drive if the account has one.
- At https://myaccount.google.com/permissions remove the app's access, so every consent screen appears again.
- On each consent screen, pause with the address bar visible so `client_id=...` and the app name can be read. Tick the permission shown, then Continue.

## 1. `drive.file`: Export to Google Sheets

1. Admin > Drive > **Google Workspace** (top right) > **Connect Google Workspace**. Consent screen: per-file Drive access only.
2. Back on Drive, the dialog shows the linked account with "Google Sheets export: On".
3. Catalog > Products > **Export** > **Export to Google Sheets**. A new tab opens the sheet.
4. In Google Drive (drive.google.com), show the new spreadsheet.
5. Change a product price, open Export again > **Refresh sheet**. Show the same spreadsheet with the new price.

## 2. `drive`: Google Drive inside the admin

1. Admin > Drive > **Google Drive** (left list) > **Connect Google Drive** / **Allow Google Drive**. Consent screen: "See, edit, create, and delete all of your Google Drive files".
2. After Google returns, open **Google Drive** again: show My Drive and Shared drives, search for a file, open a preview.
3. Open "Demo", tick the PDF and the Google Doc > **Import** > choose a folder > **Import**. Show both in our Drive (the Doc as a Word file) and press **Open in Google** on one.
4. In our Drive, select a store file > **Save to Google Drive** > open "Store copies" > **Save to**. In Google Drive, show the file in "Store copies".
5. Make a folder in our Drive, open it > **Link Google folder** > choose "Demo" > **Link**. Press **Sync now**; show the files arriving.
6. Upload a file into that folder, press **Sync now**, and show it appear in "Demo" in Google Drive.
7. Add a file to "Demo" from drive.google.com, press **Sync now**, and show it arrive (this is what `drive.file` cannot do).

## 3. `documents`: Edit in Google Docs

1. Catalog > Products > open a saved product > under Description, **Edit in Google Docs** > **Continue to Google** (new tab). Consent screen: "See, edit, create, and delete all your Google Docs documents". Finish, close that tab.
2. Press **Edit in Google Docs** again. The new document opens with the description text.
3. In Google Drive, show the new document. Edit a line in it.
4. Back on the product, **Pull from Google Docs** > **Replace**. Show the changed text, then save the product.
5. **Import a Google Doc**: paste the link of another doc > **Import**. Show its text in the box.
6. Optional: the same buttons on a site page text block (Site builder) and on quotation notes.

## 4. `spreadsheets.readonly`: product import

1. Catalog > Data source > **Google Sheet** tab > **Connect**. Consent screen: "See all your Google Sheets spreadsheets".
2. Paste the link of the existing product sheet > **Use this sheet and sync**.
3. Show the imported products, and that the sheet in Google is unchanged.

## 5. Disconnect (end of the video)

Admin > Drive > **Google Workspace** > **Disconnect** > confirm. Show https://myaccount.google.com/permissions without the app. This removes every connection made with that Google account.

Ads, Merchant Center, YouTube and Business Profile takes are recorded from their own pages (see the long version in `scope-justifications.md`).
