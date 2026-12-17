---
sidebar_position: 5
---

# Manage sessions

A session captures the genome, region, tracks and their settings, highlights and region sets in one browser view. The Browser saves the current session automatically, in your web browser's local storage, as you work. You can come back to your sessions later and switch between them.

Local sessions stay in this web browser on this computer. To move a session, [download it as a file](#download-a-session-file). To share the current view, copy a [full link](share-settings-help.md#share). Depending on your site, **Save/Load Session** may also offer [online snapshots](#save-online) or [legacy Firebase bundles](#save-a-session-remotely-and-share-it).

## How sessions are created

You can start a new session in several ways.

- [Pick a genome](pick-genome.md).
- Open a link that names a genome, such as `?genome=hg38&position=chr7:27100000-27250000` (see [URL parameters](../url-params.md)).
- Open a viewer link or [load a session](#load-a-session) from a file, owner key or legacy bundle on the genome picker.
- Duplicate a session in the session list.

Reloading a link in the same browser tab goes back to the session that link created, with your changes since, instead of making a new one. Opening the same link in a new tab makes a new session.

To start over with another genome, click the Browser logo at the far left of the top bar. This returns to the genome picker; the session you left stays in your list.

## The session button

The session button sits at the right end of the top bar. A green cloud marks a session linked to an online snapshot or a legacy Firebase bundle. Changes to a snapshot stay local until you save them. Once a session has a name, the name is shown next to the icon.

![The session button in the top bar, for a session that is not saved remotely](./img/manage-sessions-button.png)

![The session button of a named session that is saved remotely](./img/manage-sessions-saved-icon.png)

Click it to open the session panel. The panel has two tabs, **Save/Load Session** and **Switch Session**. Close it with the red **X** at its top right, or with **Esc**.

## Switch, rename and duplicate sessions

Open the session panel and click **Switch Session**. **Previous sessions** lists all the sessions stored in this web browser, with their count. Each row shows the session name ("Untitled Session" until you name it), when it was created, the number of tracks, and the genome. Sites using Firebase also show a bundle ID or "Not saved remotely". The session you are in is marked **Current**.

Move the mouse over a session to see more: its **View region**, the number of **Highlights**, and three buttons:

- **Download**: save the session as a JSON file (named after the session).
- **Duplicate**: make a copy of the session.
- **Rename**: give the session a new name.

![The session list; the mouse is over the second session](./img/manage-sessions-list.png)

Click any other session to switch to it; the panel closes and the Browser shows that session.

After you rename the current session, its name appears on the session button:

![A named session in the top bar](./img/manage-sessions-title.png)

## Delete sessions

These steps remove local copies. To disable a viewer link, [delete the online session](#save-online).

1. Open the session panel and click **Edit** at its top left. (The button only appears when there is a session other than the current one.)
2. Click the sessions to delete, or **Select All**. The current session cannot be selected.
3. Click **Delete (n)**, then click **Confirm delete (n)** within 3 seconds.
4. Click the round check mark at the top left to leave the selection mode.

![Selecting a session to delete](./img/manage-sessions-delete.png)

## Sessions on the genome picker

When no session is open, the genome picker shows a **Previous sessions** button with the number of stored sessions. Click it to see the same list. Click a session to open it.

![The Previous sessions button on the genome picker](./img/manage-sessions-picker-button.png)

Here the **Filter** button sorts the list by **Date updated** or **Date created**, **Newest first** or **Oldest first**. The **Edit** button works as described in [Delete sessions](#delete-sessions).

![The session list on the genome picker, with the Filter menu open](./img/manage-sessions-picker-list.png)

## When storage is nearly full

Local storage has a limited size (a few megabytes, depending on the web browser), so sessions with many tracks can fill it. When it is about 90% full, a notice appears at the top right of the page:

![The storage notice](./img/manage-sessions-storage-notice.png)

- Click the notice to open the session list in selection mode and [delete](#delete-sessions) the sessions you no longer need.
- Click its **X** to dismiss it. Nothing is deleted.

If storage becomes completely full, the notice changes to "Session full. Oldest sessions will be automatically deleted." The Browser then deletes the oldest sessions, never the current one, until enough space is free. This happens when you dismiss the notice with its **X**, or when you start or switch to another session. To choose yourself what is deleted, click the notice and delete sessions before that. To keep a backup, [download a session file](#download-a-session-file).

## Save online

If **Save online** appears, you can share a snapshot of a single view without an account. Anyone with the viewer link can read the saved view and its track URLs. Check for private data and access tokens before saving. The Browser omits tracks that depend on local files. Recipients need access to the remaining tracks. If the view uses a custom genome, they must install the same genome before opening the link.

1. Open **Sessions → Save/Load Session** and click **Save online**.
2. Click **Download owner key** and keep the `.eg3key` file somewhere private.
3. Click **Copy viewer link** and send that link to your collaborators.

![Online session panel showing the viewer link, private owner key download, expiry and update and delete controls](./img/manage-sessions-online.png)

:::warning
Download the key before reloading or closing this page. Anyone with the file can change or delete the online session. The Browser keeps the key only in page memory and leaves it out of session JSON. If you lose it, you cannot recover owner access.
:::

**As a viewer**, open the link to get a local copy. You can explore it freely or click **Save a new copy online** to get your own link and key. Reopen the original link to see the owner's latest saved version.

**As the owner**, click **Update online** to replace the saved view while keeping the same link. Until then, your changes stay local. After a reload, choose **Open with owner key** in the session panel or on the genome picker's **Load a session** tab. Select your `.eg3key` file on the site where you saved the view. If another tab has updated the session, reopen the key to load the latest version and reapply your changes.

To disable the link, click **Delete online** and then **Confirm delete**. The link also stops working at the expiry time shown in the panel (90 days by default). Updates keep the original expiry. Local copies remain available after deletion or expiry, and server storage cleanup can take longer. For long-term use or views over the 2 MiB request limit, [download a session file](#download-a-session-file).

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

## Download a session file

On a mirror with local sessions, the **Save/Load Session** tab looks like this.

![Local session panel with session and datahub downloads and a JSON file drop area](./img/manage-sessions-local.png)

The following downloads are available.

- **Download current session**: the current session, as a session file (`eg-session-....json`).
- **Download as datahub**: only the tracks of the current session, as a datahub file (`eg-hub-....json`) that can be loaded like any other [datahub](../datahub/datahub.md).
- **Download whole bundle** (Firebase only) saves a ZIP file named after the bundle ID with one JSON file per saved session.

The **Download** button of a session in the session list also saves that session as a JSON file.

## Load a session

**From the genome picker.** Click the **LOAD A SESSION** tab.

- For an [online snapshot](#save-online) you own, choose **Open with owner key** and select your private `.eg3key` file.
- On sites using Firebase, paste a bundle ID under **Import by Session Bundle ID** and click **Import**. Click **Restore** to open a session or **Delete** to remove it from the bundle.
- Under **Import by File**, drag a session file onto the box or click it to choose the file. The session opens as a new session. If the site uses Firebase and the file belongs to an existing bundle, the Browser lists the sessions in that bundle instead. The link **download an example JSON file** gives an example of the format.

![Importing a bundle on the genome picker](./img/manage-sessions-load-bundle.png)

**From an open session.** Use the **Save/Load Session** tab to choose or drop a session JSON file. On a site without Firebase bundles, the file opens as a new local session even if it contains an old bundle ID.

On sites using Firebase, you can also paste a **Session Bundle ID**, click **Retrieve**, and select **Restore** under **Sessions In Bundle**. Loading a file or restoring a session here can replace your current view. To keep it, [duplicate the session](#switch-rename-and-duplicate-sessions) first or load from the genome picker.

**From a link.** Open the entire [viewer link](../url-params.md#viewer-links) on the site that created it. `?sessionFile=<URL of a session file>` opens a session file hosted on a web server. Use `?bundle=<bundle ID>` or `?bundleId=` on the site where you saved the bundle. Sites without Firebase bundles show a notice and skip the bundle lookup. See [URL parameters](../url-params.md).
