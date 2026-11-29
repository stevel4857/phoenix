# Try Visual Edit on Windows

This is the click-by-click path for Windows 10 or Windows 11. There is no signed Phoenix installer in this fork. The steps below open the editor in Microsoft Edge or Google Chrome and load your existing site.

A GitHub Action on this branch also tries to build an unsigned Windows installer. That build is optional. Use the browser steps below while you wait, and see the last section if you want the installer later.

## What to install

1. Open https://nodejs.org and install the version marked **LTS** (the big green button). That is Node.js 24. Leave the default options and finish the installer.
2. Open https://git-scm.com/download/win and install **Git for Windows**. On the screen that asks about the default editor and PATH, keep the recommended choices and click Next until it finishes.
3. Close any PowerShell window that was already open, then open a new one: press the Windows key, type `PowerShell`, and click **Windows PowerShell**.

## Put the editor on this PC

Pick one folder, `D:\AI` or `D:\work`. The commands below use `D:\AI`. If you would rather use `D:\work`, type `D:\work` instead of `D:\AI` in the first two lines.

Paste this whole block into PowerShell and press Enter. The first time, `npm install` takes several minutes.

```powershell
cd D:\AI
git clone -b cursor/visual-edit-live-preview-77a3 https://github.com/stevel4857/phoenix.git
cd phoenix
npm install
npm run setup:dev
npm run serve
```

Leave that PowerShell window open. When it says the server is listening, the editor is running.

## Open the editor

1. Open **Microsoft Edge** or **Google Chrome**.
2. Click the address bar and go to:

   `http://localhost:8000/src/index.html`

3. If a privacy or health notice appears, click through it or close it. It is the normal first-run notice for Phoenix, not part of Visual Edit.
4. A window titled **Choose an AI** may appear. You can pick **None for now** and click **Skip for now**. Visual Edit still works. Set up the page assistant later with the steps further down.
5. If a message says a sample project could not be downloaded, close that message. You will open your own site next.

## Open your site

Your pages live in the `public` folder of this folder:

`D:\work\yourgenerationteam-old-2026-11-19`

1. In the editor, click **File**, then **Open Folder…**.
2. Go to `D:\work\yourgenerationteam-old-2026-11-19\public` and choose that `public` folder. Do not choose the folder above it, or the preview may not find the pages and pictures.
3. If Edge or Chrome asks to let the site view files in that folder, click **Allow**.
4. In the file tree on the left, click the page you want, such as `index.html`.

## Turn on the preview, then Visual Edit

1. Click **File**, then **Live Preview**. A preview of the page opens on the right. You can also click the lightning-bolt icon on the right-hand edge of the window.
2. On the preview toolbar, click the **mouse-pointer** button. Its tip says it is Visual Edit. The button turns blue when Visual Edit is on. Click it again to turn Visual Edit off and go back to a normal preview.
3. Click something on the page. A box outlines it, a small tag name appears, and the cursor in the code jumps to that element.
4. Double-click a piece of text. Type the new words. Press **Enter** to save them into the HTML file. Press **Esc** to cancel.
5. Drag an element to a new place. A line shows where it will land. Let go to move it.
6. With an element selected, press **Delete** to remove it. The small buttons on the edit bar duplicate it, change a picture address, change a link, or set a color, text size, margin, or padding.
7. To undo, click the code and press **Ctrl+Z**.

## Use the page assistant

1. On the same preview toolbar, click the **speech-bubble** button next to the pointer. A panel titled **Page assistant** opens.
2. The first time, **Choose an AI** asks which service to use:
   - **OpenAI**, **Claude**, **Grok**, or **Gemini**: paste the API key from that site, pick a model, and click **Test connection**, then **Save**.
   - **Ollama** or **LM Studio**: start that app on this PC first, then click **Test connection**. No key is required.
   - **Another OpenAI-compatible service**: paste its address, ending in `/v1`, and a key if that service asks for one.
   - **None for now**: the assistant stays off. Visual Edit still works.
3. Click an element on the page if you want the request to apply to that element. Leave **Use the selected element** checked.
4. Type a plain request, such as `make this heading bigger`, and press **Ctrl+Enter** (or click **Ask**).
5. When the page changes, press **Ctrl+Z** in the code to undo. An HTML change and a CSS change are two undos.
6. Click **Settings** in the panel any time to change the service or key. The key stays on this PC. It is not written into the project files.

## Stop the editor

Click the PowerShell window and press **Ctrl+C**. Next time, open PowerShell and run only:

```powershell
cd D:\AI\phoenix
npm run serve
```

Then open `http://localhost:8000/src/index.html` again.

## What does not work on Windows yet

- There is no signed double-click installer in this repository. The official Phoenix desktop app is built in a different project and needs private signing certificates. This fork cannot produce that signed installer.
- Git and “Publish to GitHub” are not in this browser version. Saving still writes the HTML and CSS files in the folder you opened. Publishing is written down for later in `ROADMAP.md` and is not built.
- Visual Edit changes elements that exist in the HTML file. Text or boxes created only by JavaScript show a red “Not in source” label and cannot be edited.
- A style change on one element is written on that element, or on a CSS rule that matches its exact id (a selector that starts with `#`). A shared class such as `.card` is left alone so the rest of the page does not change with it.
- Dragging into another element works for ordinary boxes. It will not drop a list item inside another list item, or break a table.
- The assistant only changes `.html`, `.htm`, and `.css` files, and only when the text it wants to replace appears once. If the model’s answer is not usable, nothing is saved.
- The assistant does nothing until you save a choice in **Choose an AI**. **None for now** leaves it off.
- The small local API that an outside agent can call exists only while `npm run serve` is running, and only on this PC.
- The first-run health notice can sit on top of the preview until you close it.

## Optional unsigned installer

This branch has a GitHub Action named **Windows try-it installer**. When that Action finishes with a green check, open the run and download the artifact named `phoenix-visual-edit-windows`. It is an unsigned setup program.

Windows SmartScreen will warn that it is unrecognized. That is expected for this fork build. Use the browser steps above if you would rather not install an unsigned program.
