# Try Visual Edit on Windows

Two ways to open this on Windows 10 or Windows 11. The installer is the shorter path. The browser steps are there if Windows warns about the installer and you would rather not continue.

Your pages are in:

`D:\work\yourgenerationteam-old-2026-11-19\public`

## 1. Install the desktop app

This fork built an unsigned Windows setup program. It is not the signed Phoenix download from the Phoenix website.

1. Open this page in Edge or Chrome (you need to be signed in to GitHub):

   https://github.com/stevel4857/phoenix/actions/runs/46323265712

2. At the bottom of that page, under **Artifacts**, click **phoenix-visual-edit-windows**. That downloads a zip file (about 150 MB).
3. Open the zip. Inside is:

   `Phoenix Code Experimental Build_5.5.11_x64-setup.exe`

4. Double-click that setup program.
5. Windows SmartScreen may say it prevented an unrecognized app from starting. Click **More info**, then **Run anyway**. That warning is expected because this copy is not signed with a paid certificate.
6. Step through the installer and open **Phoenix Code Experimental Build**.
7. If a privacy or health notice appears, close it. It is the normal first-run notice, not part of Visual Edit.
8. A window titled **Choose an AI** may appear. Click **None for now**, then **Skip for now**, if you only want to edit the page by hand. You can set up the page assistant later.

You do not need Node.js for this path.

## 2. Open your site

1. In the editor, click **File**, then **Open Folder…**.
2. Go to `D:\work\yourgenerationteam-old-2026-11-19\public` and choose that `public` folder. Choosing the folder above it can hide the pages from the preview.
3. In the file tree on the left, click the page you want, such as `index.html`.

## 3. Turn on the preview, then Visual Edit

1. Click **File**, then **Live Preview**. A preview of the page opens on the right. You can also click the lightning-bolt icon on the right-hand edge of the window.
2. On the preview toolbar, click the **mouse-pointer** button. Its tip says it is Visual Edit. The button turns blue when Visual Edit is on. Click it again to go back to a normal preview.
3. Click something on the page. A thin outline appears around it, and the cursor in the code jumps to that element. The toolbar sits above the element (or just below it when there is no room above). It does not cover the words you selected.
4. Click **Edit text** on that toolbar, or double-click the words. A caret appears in the text. Type, then press **Enter** to save into the HTML file. Press **Esc** to cancel. The toolbar hides while you are typing.
5. Click **Drag** on the toolbar and move the pointer. A blue line shows where the element will land. Let go to save the new order. You can also drag the element itself.
6. With a picture selected, click **Replace image** and choose a file. It is copied into the site (next to the current picture, or into an `images` or `assets` folder) and the page points at that copy. You can also drop an image file onto the selected picture. **Alt text** on the same toolbar changes the description.
7. **Delete** removes the selection. **Duplicate** copies it. Color, font size, margin, and padding are on the same toolbar.
8. To undo, click the code and press **Ctrl+Z**.

## 4. Use the page assistant

1. On the same preview toolbar, click the **speech-bubble** button next to the pointer. A panel titled **Page assistant** opens.
2. The first time, **Choose an AI** asks which service to use:
   - **OpenAI**, **Anthropic Claude**, **xAI Grok**, or **Google Gemini**: paste the API key from that site, pick a model, and click **Test connection**, then **Save**.
   - **Ollama** or **LM Studio**: start that app on this PC first, then click **Test connection**. No key is required. The address is already filled in (`http://localhost:11434/v1` for Ollama, `http://localhost:1234/v1` for LM Studio).
   - **Custom endpoint**: paste its address, ending in `/v1`, and a key if that service asks for one.
   - **None for now**: the assistant stays off. Visual Edit still works.
3. Click an element on the page if you want the request to apply to that element. Leave **Selected element only** checked.
4. Type a plain request, such as `make this heading bigger`, and press **Ctrl+Enter** (or click **Ask**).
5. When the page changes, press **Ctrl+Z** in the code to undo. An HTML change and a CSS change are two undos.
6. Click **Settings** in the panel any time to change the service or key. The key stays on this PC. It is not written into the project files.

## If you would rather not install the setup program

This opens the same editor in Edge or Chrome. It does not install anything.

1. Open https://nodejs.org and install the version marked **LTS** (the big green button). That is Node.js 24. Leave the default options.
2. Open https://git-scm.com/download/win and install **Git for Windows**. Keep the recommended choices.
3. Close any PowerShell window that was already open. Press the Windows key, type `PowerShell`, and click **Windows PowerShell**.
4. Paste this whole block and press Enter. Use `D:\work` instead of `D:\AI` if you want the editor there. `npm install` takes several minutes the first time.

```powershell
cd D:\AI
git clone -b cursor/visual-edit-live-preview-77a3 https://github.com/stevel4857/phoenix.git
cd phoenix
npm install
npm run setup:dev
npm run serve
```

5. Leave that PowerShell window open. Open Edge or Chrome and go to:

   `http://localhost:8000/src/index.html`

6. Follow sections 2, 3, and 4 above. When the browser asks to let the site view the folder, click **Allow**.
7. To stop the editor, click the PowerShell window and press **Ctrl+C**. Next time, only this is needed:

```powershell
cd D:\AI\phoenix
npm run serve
```

## Updates

The setup you install by hand this time is the last one you need to fetch yourself. That copy looks for a newer build of this fork when Phoenix opens, and again about once a day if you leave Phoenix open.

When a newer build is on GitHub, Phoenix shows **A new version of Phoenix is ready**.

1. Choose **Install now**. Phoenix downloads the setup program and then closes so the installer can replace it.
2. If Windows SmartScreen warns, choose **More info**, then **Run anyway**.
3. Choose **Later** if you want to keep working. Phoenix asks again the next time you open it.

These updates come from this fork's GitHub Releases. The official Phoenix update check is turned off in these builds, so Phoenix does not replace this copy with the public Phoenix app. A new setup is published only after the automatic Windows test passes.

The list of builds is here:

https://github.com/stevel4857/phoenix/releases

Install this setup once if Phoenix is not already checking for updates:

https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-37/Phoenix.Code.Experimental.Build_5.5.11_x64-setup.exe

That page for the release is https://github.com/stevel4857/phoenix/releases/tag/visual-edit-windows-37. This build was published only after the automatic Windows test passed. If you already installed build 5, open Phoenix and it can offer this newer one.

## What does not work on Windows yet

- The setup program is unsigned. SmartScreen will warn until you choose **More info**, then **Run anyway**. There is no signed installer in this fork. The official signed Phoenix app is built in a different project and would not include this Visual Edit work.
- A simple **Publish to GitHub** button is not built. Saving still writes the HTML and CSS in the folder you opened. That later plan is in `ROADMAP.md`.
- Visual Edit changes elements that exist in the HTML file. Text or boxes created only by JavaScript show a red “Not in source” label and cannot be edited.
- A style change on one element is written on that element, or on a CSS rule that matches its exact id (a selector that starts with `#`). A shared class such as `.card` is left alone so the rest of the page does not change with it.
- Dragging into another element works for ordinary boxes. It will not drop a list item inside another list item, or break a table.
- The assistant only changes `.html`, `.htm`, and `.css` files, and only when the text it wants to replace appears once. If the model’s answer is not usable, nothing is saved.
- The assistant does nothing until you save a choice in **Choose an AI**. **None for now** leaves it off.
- In the browser path, the small local API that an outside agent can call exists only while `npm run serve` is running, and only on this PC. That API is not part of the installed desktop app.
- The first-run health notice can sit on top of the preview until you close it.
