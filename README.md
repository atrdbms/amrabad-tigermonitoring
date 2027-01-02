# Amrabad Tiger Reserve – Tiger Monitoring Management System

A static website (no server, no database). It opens with the ATR-DBMS registration, without a password of its own;
the page then reads the Google Sheet live through a small Google Apps Script service, so new
rows in the sheet show up automatically. Without signing in, no data is sent to the browser.

## Files
- `index.html` – the page
- `config.js`  – **the only file you normally edit**: titles, logos, sheet link, map start point, column names
- Logos (ATR and Government of Telangana emblem) are built into `index.html`; no image files to upload.
- `app.js`     – filtering, map, report and export logic
- `shared.js`  – helpers used by both pages
- `upload/`    – the Tiger photo upload page (`upload/tiger-check/` = the tiger and blur check)
- `style.css`  – look and print layout

## Pages
- **Dashboard** – KPI cards, month-wise / range-wise / per-tiger charts, location overview map, latest records.
- **GIS Map** – full satellite map with legend, popups, photos and movement lines.
- **Tiger Profiles** – one card per tiger: latest photo, records, first/last seen, ranges, beats.
- **Reports** – printable report on letterhead with both logos and signature lines.
- **Records** – the full sheet as a sortable table.
- **ID Results** – results of the tiger identification link (Admin only).
- **Tiger photo upload** (`upload/`) – a separate page with its own icon on the ATR-DBMS main window: add camera trap photos without opening the database.

## Features
- Filter panel (M-STrIPES style): choose values, then press **Apply Filter**. Cascading filters: Year, Month, Tiger ID, Division, Range, Section, Beat, Block, Compt. No,
  With photo / Without photo, plus free-text search. Each dropdown shows record counts and
  only lists values that exist for the other filters chosen.
- Google Satellite (with labels) basemap, plus Google Satellite, Terrain, Esri imagery and OSM.
  Points are coloured per tiger; a yellow ring marks records with a photo. Click a point for
  all sheet details and photos (click a photo to enlarge). Optional movement lines per tiger.
- Detailed report: summary counts, tiger-wise, range-wise, beat-wise, month-wise tables,
  Tiger × Range matrix and record list. Print / Save as PDF (A4 landscape), Excel export
  (one sheet per table) and CSV export of the filtered records.
- Records tab: full sheet table, sortable; clicking a row zooms the map to it.

## Sheet requirements
- Keep the sheet **private** (not "Published to the web"). The site reads it through the sign-in service.
- Latitude/Longitude can be decimal (16.3512) or degrees-minutes-seconds (16°17'30.2"N).
- Photo column: Google Drive links (open?id=… or file/d/…/view) or any image URL. Several
  links in one cell can be separated by commas or spaces. Drive photos must be shared as
  "Anyone with the link – Viewer" to display. Blank / "No" / "NA" / "-" count as *without photo*.
- If Year or Month columns are blank, they are taken from a Date column (dd/mm/yyyy).
- If a header name differs from the ones listed in `config.js`, add it to the list there.
  The status bar at the top right reports any filter column it could not find.

## Publishing (free) on GitHub Pages
1. Create a GitHub repository (e.g. `atr-tiger-monitoring`) and upload these four files.
2. Settings → Pages → Source: *Deploy from a branch* → `main` / root → Save.
3. The site appears at `https://<your-username>.github.io/atr-tiger-monitoring/`.

Any static host works too (Netlify drop, Google Sites embed, a department web server).
To try it on your own computer, open a terminal in this folder and run
`python -m http.server 8000`, then visit http://localhost:8000.

Note: Google's satellite tiles are used directly, which is fine for internal use; for a
high-traffic public site, Google's terms expect the official Maps JavaScript API with a key.
The Esri World Imagery layer is a ready alternative in the layer switcher.

## Photos on the map
Records with a link in `photo_URL` show as a 📷 pin. Click the pin to see the photo
(click the photo to enlarge). Google Drive photos must be shared as
"Anyone with the link – Viewer", otherwise they cannot be displayed.

## Tiger profile photos
Each tiger card shows, in this order of priority:
1. A photo set with the **📷 Set photo** button on the card (saved only in that browser).
2. A photo from a **Tiger_Profiles** tab in the Google Sheet (shown to everyone):
   - Add a new tab named `Tiger_Profiles` with columns `Tiger_ID | Profile_Photo_URL | Name | Remarks`.
   - Put one row per tiger, e.g. `ATR M 19 | https://drive.google.com/file/d/…/view | | Resident male`.
   - Nothing else to do: the sign-in service reads this tab together with the records.
3. A photo listed in `config.js` → `profilePhotos`.
4. Otherwise the latest record photo of that tiger.

## Reports
The Abstract Reports page has four tabs, all following the current filters:
- **Abstract report** – fixed summary tables (tiger-, range-, beat-, month-wise, year × month, etc.).
- **Daily tiger report** – choose a date: one line for each tiger, place and kind of evidence of that day, with the dates of
  that tiger's last evidence and last image *before* that day. The image date is blue when the day's evidence is an image and
  red when it is not. Print / PDF, Excel and CSV. Year and Month filters are not used here. The time comes from the sheet
  column `Time` (added by `apps-script/Code.gs`; the Tiger photo upload page fills it from the photo).
- **Custom report** – tick the columns you want, choose sort order, then Excel / CSV / Print-PDF.
  Default ticked columns are set in `config.js` → `customDefaultColumns`.
- **Pivot abstract** – count records or individual tigers by any two columns (e.g. Range × Year).

## GIS Map tools
- **⛶ Full screen** (top-right): fills the whole screen with the map. Press **Esc** or click
  **✕ Exit full screen** to return.
- **Legend · Tiger ID** (bottom-right): tick or untick tigers to show or hide them on the map;
  *Select all* / *Clear all* buttons; ▼ collapses the legend.
- **Boundary layers (KML)** (top-left): *Upload KML / KMZ* adds reserve, range, beat or compartment
  boundaries over the satellite image. Each layer can be switched on/off, zoomed to (⌖) or removed (✕).
  Click a boundary to see its name and attributes. Uploaded layers are remembered in that browser.
- **Built-in ATR boundaries**: Range (red), Section (yellow), Beat (cyan) and Compartment (white dashed,
  off by default) are loaded from the `kml` folder and listed in `config.js` → `kmlLayers`. Tick/untick them
  in the Boundary layers box. **Click anywhere on the map** to see which Range, Section, Beat and Compartment
  that spot falls in (only ticked layers are checked). The files are simplified copies (~4 m accuracy) of the
  original department KMLs so the page stays fast.
- To show boundaries to **everyone**, upload the .kml files to the GitHub repository (e.g. a `kml`
  folder) and list them in `config.js` → `kmlLayers`, e.g. `{ name: "Beats", url: "kml/ATR_beats.kml" }`.

## Sign-in and data protection
Tiger Monitoring has **no password of its own**. It opens after the ATR-DBMS login, for staff registered in ATR-DBMS
(verified Gmail, name in the Employee Database) and for office logins. The Apps Script service (`apps-script/Code.gs`)
asks the ATR-DBMS login service who the person is before it sends anything, so the data cannot be opened by someone
who only has the website link. The Google Sheet is **not** published to the web.

- Everyone registered can **view**. Only the ATR-DBMS **Admin** can add, **edit** and **delete** records.
- Refused: a name that the office stopped ("No access" tab of the Login Log), and a person who added their own
  details at login, until the office has checked and saved that record in the Employee Database.
- Each officer sees only their own area on the page (ATR-DBMS rule).
- Tiger Monitoring needs internet: records are not kept on the phone for offline use.

**Who is kept out** are rows in the tab **Users** of the Google Sheet. Username is the Gmail registered in ATR-DBMS; a
change works at once. The Role column is not used any more.

| Username | Active |
|---|---|
| somebody@gmail.com | No |

Old rows with a username and password are not used any more and can be deleted, with the Password column.

**Setup after a change of the sign-in code (sheet owner):**
1. First publish `apps-script/LoginLog.gs` of the atr-dbms repository (action "access") in the login service.
2. On **https://script.google.com** open the *ATR Tiger Data and Sign-in Service* project, replace all of its code with
   `apps-script/Code.gs` and **Save**.
3. Choose the function **checkLoginService**, press **Run** and allow the permission. The log must say OK.
4. **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (*Execute as*: **Me**, *Who has access*: **Anyone**).
   The link in `config.js` → `apiUrl` stays the same.

What stays public: the page design and code (this repository is public), and the boundary KML files
in the `kml` folder. Photos uploaded through the site are shared as "anyone with the link"; their links
are only visible after sign-in.

## Editing records & adding photos
Only the ATR-DBMS Admin can edit any record, add a new record, or upload a photo to a record
(**✏ Edit** button in the Records table, **✏ Edit details / 📷 Add photo** in a map popup, **➕ Add new record**
on the Records page). Changes are written into the Google Sheet and photos are saved in the Drive
folder *Tiger monitoring database_Images*, with the link written into `photo_URL`.
Everyone else does not see these buttons, and the service refuses their edits.

**Delete** (Admin only): **🗑 Delete** in the Records table or a map popup shows the record, then asks to type its Sl_No.
The service moves the row to the tab **Deleted_Records** with the date and who deleted it; the photo stays in Drive. To
bring a record back, copy its cells from that tab to a new row of the records tab. A deleted Sl_No is not given again.

After **30 days** (`DELETED_KEEP_DAYS` in `Code.gs`) the daily trigger **removeOldDeleted** removes the row from
`Deleted_Records` and moves its photo to the Drive bin. A photo that a record or tiger profile still uses stays. The
trigger is set once: Apps Script → Triggers → Add trigger → removeOldDeleted, Time-driven, Day timer.

If you change `Code.gs` later: **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (the URL stays the same).

## Tiger photo upload

The **Tiger photo upload** icon on the ATR-DBMS main window opens `upload/`. It opens after the normal
ATR-DBMS login and has **no password of its own**. The service only takes in JPG photos from it (up to `UPLOAD_MAX_MB` each and
`UPLOAD_MAX_PER_DAY` a day for all staff together, set at the top of `apps-script/Code.gs`) and never sends it any tiger record.

**The same photo is saved only once**, whichever phone or computer it comes from. The script compares the picture itself (tab
`Photo_Index`), so a renamed copy is refused, while different shots from one camera are accepted. A copy that was shrunk or edited
(for example sent through WhatsApp) is a different file and is accepted. If a record is deleted, its photo can be uploaded again.
Photos saved before this check existed: choose **indexOldPhotos** in the Apps Script toolbar and press **Run** (again, if the log
says some are left). It also lists photos already saved more than once; it deletes nothing.

Without internet, the ATR-DBMS app keeps the photos and sends them later.

To remove a wrong photo, delete its row in the sheet and its file in the Drive folder.

1. Press **Choose a folder** and pick the folder of tiger photos (JPG). Sub-folders are included.
   On a computer you can also drag photos or a folder and drop them on Step 1.
   On a phone or tablet, **Take a photo** opens the camera. The photo joins the list, so several can be taken one after
   another. If the camera saved no GPS in it, the phone's current location is used. Tiger_evid is left empty for it.
2. The site reads the **date**, **time** and **GPS latitude/longitude** stored inside each photo, and finds
   **Division, Range, Section, Beat, Block and Compt_No** from the boundary maps in `kml/`
   (the Compartment map first, then Beat, Section and Range). Tiger_evid is filled as `CT_image`.
3. Check the table. Any box can be changed. Photos with no GPS (many camera traps do not save it)
   can be given the station's latitude/longitude with **Use for photos with no GPS**, or the place where you stand
   with **Use my current location**.
   Type Tiger_ID, Location or Remarks per photo, or for all ticked photos with **Fill**.
   Photos that are missing a date or location, or that were already uploaded from the same device,
   are left unticked.
   **✕** takes one photo off the list; **Cancel** clears them all without saving (photos already saved stay saved).
4. **Uploaded by** (optional): in the app the officer's name and designation fill in from the ATR-DBMS registration and can be
   changed or cleared. In a browser the name is chosen from the Employee Database and the designation follows it. They are typed details, not a checked sign-in. Saved in the columns `Uploaded_By` and `Designation`, which
   `apps-script/Code.gs` adds by itself; the boxes show only after that version is deployed.
5. Press **Save**. Each photo goes to the Drive folder *Tiger monitoring database_Images* and gets a
   new row in the sheet. Sl_No continues after the last number, oldest photo first.


## Review of uploaded photos
Every photo saved on **Tiger photo upload** starts as **Pending with biologist** in the sheet column `Review_Status`. The script
adds that column by itself the first time the records are opened after deploying. The **Review** filter and the first column
of the Records table show who each record is waiting for.

- **Photos sent for tiger identification** follow Tiger Stripes, including photos sent before this feature: its *Review* queue is
  *Pending with biologist*, its *2nd review* and *Disputes* are *Pending with admin*, and a final decision is *Reviewed*. Decide them
  in Tiger Stripes; here the status is read-only. Results arrive every few minutes; press **Sync** to see them.
- **Other records**: the Admin presses ✏ Edit and chooses the **Review status**.
- Photos uploaded directly in Tiger Stripes appear here only after they are identified, so they are not in the pending list.
- Records with an empty `Review_Status` (everything from before this feature) are not under review.

## Tiger photo check
Every photo chosen on **Tiger photo upload** is checked on the phone or computer itself (`upload/tiger-check/`). No photo is
sent to any outside service. The check (about 8 MB) is downloaded the first time.

| Photo | What happens |
|---|---|
| Clear tiger | Accepted |
| Tiger partly blurred, stripes still visible | Staff are asked: "This photo is blurred. Take it or not?" |
| Too blurred | Refused: "This photo is blurred, please upload a clear photo" |
| No tiger seen (other animals, people, empty forest, pugmarks, scat) | Refused: "It is not a correct / Tiger photo, please upload correct photo" |

If the check cannot start (for example no internet the first time), nothing can be saved until **Try again** works.
The limits are in `config.js` → `photoCheck`. The check guides staff on this page; it is not a security control.

**How it was made.** EfficientNetV2-B0 (Keras weights, Apache 2.0) with a small tiger layer trained on camera trap photos from the
WCS Camera Traps dataset (LILA BC, CDLA-Permissive) and photos from Open Images (CC BY). No reserve photo was used for training.
It runs with TensorFlow.js 4.22.0 (Apache 2.0).

**How well it works**, on photos kept out of training (5-fold test, limit 50 %):
- 312 camera trap photos labelled tiger: 251 recognised, 61 refused. Many of the refused ones show no visible tiger, only a small part, or a washed-out picture.
- 899 ordinary tiger photos: 21 refused.
- 6,617 photos without a tiger (other animals, people, empty forest): 13 accepted by mistake, most often zebras.

## Automatic tiger identification
Photos saved on **Tiger photo upload** with the box *"Also send these photos for tiger identification"* ticked are:
1. saved in the Google Drive folder **Tiger_photos** (`PHOTO_FOLDER_ID` in `apps-script/Code.gs`) and added as a new sheet row, as before;
2. listed in a new sheet tab **ID_Queue** with the status *Waiting to send*;
3. fetched every few minutes by the Tiger Stripes ID server (repo `atrdbms/atr-tiger-monitor`, which only works over Tailscale,
   so it fetches the photos itself; nothing on the internet can push to it);
4. matched there against the verified tigers. A very strong stripe match with a known tiger can be accepted automatically
   (*Auto-identified*, only if an ID-system administrator has switched auto-accept on; a biologist still spot-checks it).
   Everything else goes to the biologists' review queue (*Waiting for biologist*);
5. the result is written back to ID_Queue and shown on the **ID Results** page of Tiger Monitoring.
   When a tiger is decided, its ID is written into the record's Tiger_ID cell **only if staff left it empty or "Unknown"**.

Photos uploaded **directly in the Tiger Stripes system** (not from this website) also get a new record here once
biologists have identified them: date, month, year, Tiger_ID, Range, Beat, Compt_No, GPS, the photo (saved to Tiger_photos,
linked in photo_URL) and a remark with the ID-system photo number. Division / Section / Block are copied from an existing
record in the same compartment. Only photos decided after the link was switched on are added.

The match score is the number of matching stripe points, not a percentage. See the ID system's
`docs/MATCHING_AND_VALIDATION.md` before relying on automatic results.

One-time setup (Google account that owns the Apps Script):
1. Share the Tiger_photos Drive folder with that Google account as **Editor**.
2. Paste the new `apps-script/Code.gs` into the Apps Script project and Save.
3. Choose **setupIdentification** in the toolbar and press **Run**. The log shows "OK" for the folder and a **sync key**.
4. Deploy → Manage deployments → ✏ → Version: **New version** → Deploy (the link stays the same).
5. On the ID server, add `ATR_SHEET_SYNC_URL` (the web-app link in `config.js → apiUrl`) and `ATR_SHEET_SYNC_KEY` (the sync key) to `deploy/.env`, then restart it.
