---
sidebar_position: 5
---

# Manage sessions

A session captures the genome, region, tracks and their settings, highlights and region sets in one browser view. The Browser saves the current session automatically, in your web browser's local storage, as you work. You can come back to your sessions later and switch between them.

Local sessions stay in this web browser on this computer. To move your work, [back up several sessions in a ZIP](#back-up-and-restore-local-sessions) or [download one session as JSON](#download-a-session-file). To share the current view, copy a [full link](share-settings-help.md#share). Depending on your site, **Save/Load Session** may also offer [private account sessions](#my-sessions), [guest sessions](#save-online) or [legacy Firebase bundles](#save-a-session-remotely-and-share-it).

## Save a pangenome comparison

In the **Full** browser, try **hg38 → Apps → Pangenome → Open at MICB**. Choose **Tube**, change a haplotype and turn on **5mC + genes**. Reload the tab or switch to another session and return. The comparison reopens alongside your regular tracks. **Collapse** keeps the comparison in your session. **Close pangenome** or **Change graph** removes it from the local view. Save again to update an online copy.

The session remembers the built-in graph release, haplotypes in display order, mode, built-in signals and the [selection for that mode](apps.md#share-a-pangenome-view). A pin stays tied to its original interval and path. The browser fetches fresh data when it reopens a graph. Run **Count walks** again for walk results.

- **To move the whole view**, download the session JSON or use **Share → URL**. Guest and account saves include the comparison on sites with the updated session service. Basic mirrors display the ordinary tracks and region. Use Full to see the graph.
- **To share selected graph sources**, use [Pangenome → Share view](./apps.md#share-a-pangenome-view). Choose the public graph and index or individual HPRC signal URLs. Select **Include browser tracks** to send the current regular tracks too. Share this separate link with trusted colleagues. Custom pangenome sources stay out of automatic saves, session JSON and online sessions.
- **In Region Set View**, the graph waits for a single chromosome interval. Return to the genome before exporting or sharing to include the comparison. Go Live and Collaboration share the main browser tracks separately.

## How sessions are created

You can start a new session in several ways.

- [Pick a genome](pick-genome.md).
- Open a link that names a genome, such as `?genome=hg38&position=chr7:27100000-27250000` (see [URL parameters](../url-params.md)).
- Open a [guest session link](#save-online) or [load a session](#load-a-session) from a file or legacy bundle on the genome picker.
- Duplicate a session in the session list.

Reloading the page in the same tab restores your local session. Opening the same link in a new tab makes a new local copy.

To start over with another genome, click the Browser logo at the far left of the top bar. This returns to the genome picker; the session you left stays in your list.

## Work in several tabs

To compare two views, pick a genome in each tab or open the same link in two new tabs. Each copy saves its own tracks, position and pangenome comparison. Refresh either tab to return to its view. The local session list is shared across tabs on the same site. Reload to see entries added or renamed elsewhere.

If you open the **same saved session** twice, simply looking at it leaves one entry. When you edit it in the second tab while the first is still open, the Browser saves your changes in a local **(copy)**. It also makes a copy if the saved view changed since you opened it and your edits differ. Each view keeps its own region, tracks and pangenome comparison.

When **Both views saved** appears, choose **Keep both** to continue or **Review sessions** to compare the entries, rename one or delete a version you no longer need. Refreshing before you choose reopens your copy. The copy has no connection to the original online session. Save it online separately if you want to share it. If you use a local FASTA, check the DNA source and reconnect the file in the copy. File permissions stay with the original session. Other local tracks may also need reconnecting after a reload.

For simultaneous edits, use a browser with Web Locks on HTTPS or localhost. On older browsers or HTTP mirrors, the Browser can detect an earlier save but two writes at the same instant can still collide. Choose **Duplicate** before editing there.

If another tab deletes the session you’re viewing, the view stays open with a warning. Expand its row in **Switch Session** or **My sessions → On this device** and choose **Download** or **Duplicate** before leaving the view. Reloading won't restore the deleted copy.

## The session button

When you are signed in, use [**My sessions**](#my-sessions) for both online and local sessions. It replaces the folder button, **Previous sessions** and the Session entry under Apps.

When you are signed out, the session button sits at the right end of the top bar. A green cloud marks a session linked to an online session or a legacy Firebase bundle. Changes to a guest session stay local until you click **Update online**. Once a session has a name, the name is shown next to the icon.

![The session button in the top bar, for a session that is not saved remotely](./img/manage-sessions-button.png)

![The session button of a named session that is saved remotely](./img/manage-sessions-saved-icon.png)

Click it to open the session panel. The panel has two tabs, **Save/Load Session** and **Switch Session**. Close it with the **×** at its top right, or with **Esc**.

## Switch, rename and duplicate sessions

Open the session panel and click **Switch Session**. If you’re signed in, open **My sessions → On this device**. Each local session shows its name ("Untitled Session" until you name it), when it was last updated or created, the number of tracks and the genome. Sites using Firebase also show a bundle ID or "Not saved remotely". The session you are in is marked **Current**.

Choose **Rename** beside a session and type a new name in the row. Click **Save** or press **Enter** to rename the local copy without opening it. Click **Cancel** or press **Esc** to keep the old name.

![Editing a session name in the list with Save and Cancel controls](./img/manage-sessions-rename.png)

To preview the region and number of highlights, hover over a session, press **Tab** to move to it or tap the arrow beside **Rename**. In the expanded row, **Download** saves a JSON file and **Duplicate** makes a local copy.

![The session list with Rename visible on every row and the second row expanded](./img/manage-sessions-list.png)

Click another session’s name to switch to it.

After you rename the current session, its name appears on the session button.

![A named session in the top bar](./img/manage-sessions-title.png)

## Delete sessions

These steps remove sessions from this device. Online sessions stay available, and a [guest session link](#save-online) still works until it expires.

1. Open the session panel or **My sessions → On this device** and click **Edit**. The button appears when there is at least one session you can delete.
2. Check the sessions to delete or click **Select All**. The current session cannot be selected.
3. Click **Delete (n)**, then click **Confirm delete (n)** within 3 seconds.
4. Click **Done** to leave selection mode. The selected rows disappear from the list immediately.

![Selecting a session to delete](./img/manage-sessions-delete.png)

### Undo a local deletion

Choose **Undo** within **15 seconds** to bring back the selected sessions, including remembered files and pangenome comparisons. If you close the session panel, the countdown moves to the bottom of the page. Confirming another deletion during the countdown restarts the timer and lets you undo both selections together.

![The Sessions panel shows a countdown for Human reference, with Undo and Delete now available](./img/undo-local-delete.png)

Choose **Delete now** to free space immediately. Letting the timer finish, refreshing, or leaving the page also completes deletion. Switching browser tabs keeps the countdown running. If another tab saves an edit during that time, the Browser keeps the updated session and removes it from the selection.

Undo applies to sessions you delete on this device, including from [Storage](#review-session-storage). [Online deletions](#sign-out-or-delete) are permanent.

## Sessions on the genome picker

When no session is open, the genome picker shows a **Previous sessions** button with the number of stored sessions. Click it to see the same list. Click a session to open it.

![The Previous sessions button on the genome picker](./img/manage-sessions-picker-button.png)

Here the **Filter** button sorts the list by **Date updated** or **Date created**, **Newest first** or **Oldest first**. The **Edit** button works as described in [Delete sessions](#delete-sessions).

![The session list on the genome picker, with the Filter menu open](./img/manage-sessions-picker-list.png)

## Review session storage

Open **Sessions → Switch Session → Storage**. From the genome picker, choose **Previous sessions → Storage**. If signed in, use **My sessions → On this device → Storage**. You can also reach the same tab from **Backup & restore**.

![Storage shows the estimated sizes of two local sessions. Only the inactive mouse session is selected.](./img/session-storage.png)

- **Session records** shows the estimated size of the views and settings in this tab, including pending edits. The site shares a few megabytes of browser storage with preferences and other data. The total here excludes that other data and storage overhead.
- **File copies** counts local files the Browser remembered separately, up to 256 MiB per session if space permits. Linked files stay on disk. Checking sizes does not open them. If the Browser cannot read its file store, it shows **Unavailable**.
- Choose **Largest records** when session saves are failing. Choose **Largest copies** to find large remembered files or **Oldest edits first** to review sessions you haven’t updated recently.

Select inactive sessions and click **Download ZIP**. Check the downloaded backup and keep the original data files and custom genomes separately. Downloading leaves every session in place. To include your current view, use the [**Back up** tab](#download-a-backup).

To remove the selected sessions and their remembered copies, choose **Delete** and **Confirm delete**. You have [15 seconds to undo](#undo-a-local-deletion). The Browser checks for edits from other tabs before scheduling and completing a deletion. It keeps sessions that changed or could not be verified. Your original files and online copies remain available.

## When storage is nearly full

The Browser warns you when a check finds less than about 10% of the site's local storage free. Choose **Storage** to review sessions or **×** to dismiss this early warning.

![A low storage warning with a Storage link and a dismiss button](./img/manage-sessions-storage-notice.png)

**If a save fails, back up before leaving or refreshing.** Choose **Storage → Back up** and include your current view. Then free space by confirming which inactive sessions to delete. The warning stays until saving succeeds. Dismissing a warning, opening a new session or switching sessions never automatically deletes old sessions.

## Session limits and expiration

| Where the view is saved | Size limit | When it expires |
| --- | --- | --- |
| On this device | Shared browser storage for this site | No age limit. Clearing site data or losing the browser profile can remove local work. |
| [Guest online](#save-online) | 2 MiB per save request | 90 days from creation. Edits keep the original deadline. |
| [Signed in online](#my-sessions) | 2 MiB per save request | 365 days after the owner's last online save. Opening, changing sharing or a collaborator's edit does not renew it. |

The online size limit includes the session data and request fields. Remote track files stay on their original servers. The hosted service limits daily write attempts. It does not set a total storage cap per account. An expired link stops working even while server cleanup is pending. The hosted service schedules cleanup of guest snapshots after 91 days and account snapshots after 366 days. Expiration leaves local copies alone.

## My sessions

If your site offers **Sign in**, you can keep private sessions across computers. Browsing, guest sessions and opening a sharing link still work without signing in.

### Sign in

Click **Sign in** on the top bar. Enter your email address, click **Send sign-in code**, then enter the code from your email and click **Verify code**. The first code creates your account. Sites that offer **Continue with Google** open a separate window for sign-in.

![Sign in with an email code](./img/account-signin.png)

Use the same method each time. Google and email sign-in can create separate accounts even when they use the same email address. If **My sessions** looks empty, check how you signed in.

### Save and reopen a private session

1. Choose **My sessions** on the top bar. Under **Current view**, enter an optional name and click **Save privately**. When working from a guest or shared link, choose **Save a private copy** instead. The original link stays unchanged.
2. Choose **Online** to list your saved sessions. Click **Open** to load the latest version in a separate local session.
3. Changes stay local until you click **Update online**. Each owner save renews the session for 365 days. Changes to sharing settings and updates by collaborators keep the previous expiry.

If another person saved first, **Open latest version** loads their changes separately. Your earlier local copy remains in **On this device**. Use **Save a private copy** to keep your own version online.

Choose **On this device** to switch between local copies. **Import JSON** opens a session file. The download buttons for the current view let you save a session JSON file or a datahub.

### Share or revoke access

In **My sessions**, click **Sharing** beside a session in **Online**. For the current view, you can also use **Manage sharing**.

![Account session with sharing controls](./img/account-sharing.png)

- **Create view link** lets recipients read the saved view and explore a local copy.
- **Create edit link** also lets them update the online session.
- **Make private** disables the link. Only the owner can change sharing or delete the online session.

Use **Copy link** before leaving the page. Each session has one active link. Creating another disables the previous one, even if the permissions stay the same. Reopen the original link to see the latest saved version. Anyone with the link can read track URLs and make copies. Revoking access or deleting the session leaves those copies intact.

On sites with the latest session service, you can disable an active link even after reaching the daily save limit. Sign in as the owner, choose **My sessions → Online → Refresh list**, then select **Sharing → Make private** beside the session.

Before uploading, check the view for sensitive data and private access tokens. Tracks that depend on local files are omitted. Recipients must have access to the remaining tracks and install any custom genome first. The **Share** menu creates a separate snapshot and does not grant access to your online session.

### Sign out or delete

In **My sessions**, click **Delete** and **Confirm delete** to remove an online session and disable its link. Click **Sign out** to end your sign-in.

If the sign-in window mentions **24 hours**, you can refresh or open a new tab without another code during that time. Signing out also signs you out of other tabs on this site. Refreshing the same tab preserves the local view and its last saved version. Use **Update online** to save your edits or **Open latest version** to see a collaborator’s changes separately. On sites that only offer sign-in for the current page, reloading or closing the page ends that sign-in.

:::warning
Signing out leaves local copies and history in this browser. On a shared computer, use a private window and close it when finished.
:::

## Save online

If **Save online** appears, you can share a guest session without an account. **Anyone with the link can see the track URLs and change the shared view.** To share an independent copy, use [Share → Full link](share-settings-help.md#share).

:::warning
Guest sessions expire **90 days after creation**. Updates keep the original expiry. You cannot delete the online session or revoke its link. At expiry the link stops working, although storage cleanup can take longer. Check for private data, restricted URLs and access tokens before saving. Share the link only with people you trust.
:::

1. Open **Sessions → Save/Load Session**. Give the session a name if you like, then click **Save online**.

   ![Guest session with an optional name and a 90-day expiry warning](./img/manage-sessions-guest-save.png)

2. Click **Copy session link**. Keep the link so you can reopen the shared view after closing or reloading the page.
3. Send the link to your collaborators. The Browser omits tracks that depend on local files. Recipients need access to the remaining tracks and must install any custom genome first.

![Guest session panel showing the session link, expiry and update controls](./img/manage-sessions-online.png)

Opening the link loads the latest saved version into a local copy. You can explore freely. Click **Update online** to replace the shared view. Collaborators can reopen the link or click **Open latest version** to see the change.

If someone saved first, the Browser prevents you from overwriting their changes. Click **Open latest version** to open another local copy and reapply your changes there. Your previous copy stays in **Switch Session**.

Use **Save a new copy online** to create an independent guest session with its own link and 90-day lifetime. Your local copies remain available after the link expires. For long-term storage or views over the 2 MiB request limit, [download a session file](#download-a-session-file).

## Open an old bundle on an upgraded site

Some sites keep old Firebase links available for a limited time after switching to the new session service.

1. Open the original `?bundle=` or `?bundleId=` link on the same site. If you have only an ID, choose **Load a session → Open legacy bundle** on the genome picker, paste the ID and click **Open**.
2. The Browser opens a local copy of the last active view. If it cannot load that entry, it tries the other views and tells you when it opens a different one. For a bundle with several views, use **Legacy bundle** in **Save/Load Session** or **My sessions** to switch between them. Each view you open gets its own local copy.
3. Choose **Save online** for an editable [guest link](#save-online) or **My sessions → Save privately** for a [private copy](#my-sessions). Repeat for each view you need. Share the new link with collaborators. The original link still points to the old bundle.

![A guest chooses a view from an old bundle and can save it as a new online session](./img/legacy-bundle-import.png)

Refreshing keeps your current local view. To open other entries again after refreshing, use the original link or ID. Custom genomes must already be installed. Review tracks before sharing. Some protected URLs and credentials are removed during import, so you may need to add those tracks again.

The notice shows when the site will stop opening old links. Download a [session JSON file](#download-a-session-file) for long-term use. Guest links expire after 90 days and private copies expire 365 days after the last owner save. Neither extends the old link's lifetime.

## Save a session remotely and share it

This section applies to sites using **legacy Firebase bundles**. Saving a session remotely gives you a **session bundle ID**. A bundle can hold several saved sessions. Anyone with the bundle ID can load these sessions, on any computer.

1. Open the session panel. It opens on the **Save/Load Session** tab, which shows the current session name and its bundle ID ("Not saved remotely" for now). The same tools are in **Apps** > **Session**.

   ![The Save/Load Session tab](./img/manage-sessions-save-load.png)

2. Under **Save this session**, click **Create remote bundle and save session**.
3. Type a name for the saved session (optional; without one, the Browser makes up a name), then click **Save** or press **Enter**. **Cancel** goes back.

   ![Naming the session to save](./img/manage-sessions-save-name.png)

4. The bundle ID now appears next to **Session Bundle ID**, under **Add New Session To Bundle**, and in the session list. Click the ID under **Add New Session To Bundle** to copy it. The session button shows a green cloud.

To add more states of your work to the same bundle, change the view, type a name in the **Add New Session To Bundle** box and click **Save session** (or press **Enter**). The orange arrows button fills in a random name. **Sessions In Bundle** lists everything saved in the bundle, sorted by **Date** or **Name**:

![A bundle with two saved sessions](./img/manage-sessions-bundle.png)

- **Restore** loads that saved session into the current session, replacing what it shows. The session that is loaded is marked **Restored**.
- **Delete** removes that saved session from the bundle.

To share your work, send the bundle ID. The other person can load it as described in [Load a session](#load-a-session), or you can send a link that opens it directly: the Browser's web address followed by `?bundle=` and the ID. The link opens the session of the bundle that was saved or restored last.

If saving fails, the panel shows "Failed to save session. Please check your connection and try again."

:::warning
A bundle ID lets anyone who has it see and change the sessions in the bundle. Share it only with people you trust. To publish a view, for example in a paper, use a session file with the `sessionFile` URL parameter or a datahub with the `hub` URL parameter instead (see [URL parameters](../url-params.md)).
:::

## Back up and restore local sessions

Use a session backup when moving to another computer or before clearing browser storage. You can do this as a guest. The ZIP stays on your computer and includes track URLs, session names and metadata. Keep it private.

### Download a backup

1. Open **Sessions** in the browser or **Previous sessions** on the genome picker. If signed in, open **My sessions → On this device**.
2. Choose **Backup & restore** (**Backup** in a narrow panel). The list includes your current view. If you already selected rows in **Edit**, those rows start checked.
3. Check the sessions you want and choose **Download ZIP**. Keep the original ZIP for restoring. You can also extract a numbered JSON file and [open it individually](#load-a-session).

![Back up two sessions, including the current human view](./img/session-backup.png)

The backup contains the views in this tab, including track settings, active highlights, region sets and eligible [pangenome comparisons](#save-a-pangenome-comparison). After editing in another tab, back up from that tab or open a fresh tab to see the latest saved changes. Save any unsaved work here before refreshing. The limit is 300 sessions and 16 MiB per ZIP.

**Keep the original data files.** Local tracks retain their positions and settings. Reconnect the files and indexes when you open the restored session. File permissions and remembered copies stay on the original device. For a custom assembly, also save its [genome project](./pick-genome.md#genome-project) and install the matching genome on the destination first.

### Restore on this or another device

1. From the genome picker, choose **Load a session → Restore ZIP**. If a session is open, choose **Backup & restore → Restore** in the local session list.
2. Choose or drop the original ZIP. Review the assemblies, coordinates and track counts. Uncheck any sessions you want to skip.
3. Choose **Restore** with the selected count. Open the new copies from your session list when ready. Your current view stays open.

![Restore just the human view from a two-session ZIP](./img/session-restore.png)

Existing sessions keep their names. If a name is already in use, the copy gets a suffix such as `(restored)`. Restored copies have no link to an online session. You can [save them online](#save-online) separately.

If an assembly is unavailable, install it or uncheck that session and try again. If there is too little browser storage, select fewer sessions or [make space](#when-storage-is-nearly-full). A failed storage write rolls back the new copies. For a genome project ZIP, use **Add custom genome → Open project** instead.

## Download a session file

On a mirror with local sessions, the **Save/Load Session** tab looks like this.

![Local session panel with session and datahub downloads and a JSON file drop area](./img/manage-sessions-local.png)

The following downloads are available.

- **Download current session**: the current session, as a session file (`eg-session-....json`).
- **Download as datahub**: only the tracks of the current session, as a datahub file (`eg-hub-....json`) that can be loaded like any other [datahub](../datahub/datahub.md).
- **Download whole bundle** (Firebase only) saves a ZIP file named after the bundle ID with one JSON file per saved session.

The **Download** button of a session in the session list also saves that session as a JSON file.

## Load a session

**From the genome picker.** Click the **Load a session** tab.

- On sites using Firebase, paste a bundle ID under **Import by Session Bundle ID** and click **Import**. Click **Restore** to open a session or **Delete** to remove it from the bundle.
- Under **Import by file**, drag a session JSON file onto the box or click it to choose the file. The session opens as a new session. If the site uses Firebase and the file belongs to an existing bundle, the Browser lists the sessions in that bundle instead. The link **download an example JSON file** gives an example of the format.

![Importing a bundle on the genome picker](./img/manage-sessions-load-bundle.png)

**From an open session.** Use the **Save/Load Session** tab to choose or drop a session JSON file. On a site without Firebase bundles, the file opens as a new local session even if it contains an old bundle ID.

On sites using Firebase, you can also paste a **Session Bundle ID**, click **Retrieve**, and select **Restore** under **Sessions In Bundle**. Loading a file or restoring a session here can replace your current view. To keep it, [duplicate the session](#switch-rename-and-duplicate-sessions) first or load from the genome picker.

**From a link.** Open the entire [guest session link](../url-params.md#guest-session-links) on the site that created it. `?sessionFile=<URL of a session file>` opens a session file hosted on a web server. Use `?bundle=<bundle ID>` or `?bundleId=` on the site where you saved the bundle. Sites that have switched providers may [open older bundles as local copies](#open-an-old-bundle-on-an-upgraded-site). Otherwise a site without legacy access shows a notice and skips the lookup. See [URL parameters](../url-params.md).
