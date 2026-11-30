/*
 * Drives the built Windows desktop app through Visual Edit.
 * The app is started with a WebView debug port and Playwright attaches to it.
 * On a GitHub runner the process is elevated, so WebView2 ignores the usual
 * environment variable. The machine policy below is set only for this job.
 */
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright-core");

const repoRoot = path.resolve(__dirname, "..");
const fixtureSource = path.join(repoRoot, "test", "fixtures", "visual-edit-desktop");
const shotDir = process.env.PHOENIX_E2E_SHOTS
    ? path.resolve(process.env.PHOENIX_E2E_SHOTS)
    : path.join(repoRoot, "test-results", "visual-edit-desktop");
const exePath = process.env.PHOENIX_E2E_EXE;
const summaryPath = process.env.GITHUB_STEP_SUMMARY || "";
const debugPort = 9222;
const steps = [];

/**
 * @param {string} name
 * @param {boolean} ok
 * @param {string=} detail
 */
function record(name, ok, detail) {
    steps.push({ name: name, ok: ok, detail: detail || "" });
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
}

/**
 * @param {number} ms
 * @return {Promise<void>}
 */
function sleep(ms) {
    return new Promise(function (resolve) {
        setTimeout(resolve, ms);
    });
}

/**
 * Windows temp paths can stay in short 8.3 form. Phoenix opens the long path.
 * @param {string} folder
 * @return {string}
 */
function longPath(folder) {
    try {
        const listed = execFileSync("powershell.exe", [
            "-NoProfile",
            "-Command",
            "(Get-Item -LiteralPath $env:PHOENIX_E2E_WORK).FullName"
        ], {
            encoding: "utf8",
            env: Object.assign({}, process.env, { PHOENIX_E2E_WORK: folder })
        }).trim();
        if (listed && fs.existsSync(listed)) {
            return listed;
        }
    } catch (err) {
        console.log("Long path lookup failed");
    }
    return folder;
}

/**
 * Elevated WebView2 ignores WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS.
 * This policy is the channel it still honors. It is set on the test machine only.
 */
function allowDebugPort() {
    const args = "--remote-debugging-port=" + debugPort +
        " --remote-allow-origins=* --edge-webview-disable-mojo-ipcz " +
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,IsolateSandboxedIframes";
    const scriptPath = path.join(os.tmpdir(), "phoenix-webview-policy.ps1");
    const script = [
        "$value = $env:PHOENIX_E2E_WEBVIEW_ARGS",
        "$base = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'",
        "reg delete 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2' /v AdditionalBrowserArguments /f",
        "reg add $base /f",
        "if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
        "reg add $base /v '*' /t REG_SZ /d \"$value\" /f",
        "if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
        "reg add $base /v PhoenixCode.exe /t REG_SZ /d \"$value\" /f",
        "reg add $base /v 'Phoenix Code Experimental Build.exe' /t REG_SZ /d \"$value\" /f",
        "reg add $base /v io.phcode.dev /t REG_SZ /d \"$value\" /f",
        "reg add 'HKLM\\Software\\Policies\\Microsoft\\Edge' /v RemoteDebuggingAllowed /t REG_DWORD /d 1 /f",
        "if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
        "reg query $base"
    ].join("\r\n");
    fs.writeFileSync(scriptPath, script);
    const listed = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath], {
        encoding: "utf8",
        env: Object.assign({}, process.env, { PHOENIX_E2E_WEBVIEW_ARGS: args })
    });
    console.log(listed);
    console.log("WebView debug policy set");
}

/**
 * Prints whether Phoenix and its WebView are running. Used when the port stays closed.
 */
function logDesktopState() {
    try {
        const report = execFileSync("powershell.exe", [
            "-NoProfile",
            "-Command",
            "Write-Output '--- processes ---'; " +
            "Get-Process | Where-Object { $_.ProcessName -match 'Phoenix|msedgewebview' } | " +
            "Select-Object ProcessName, Id | Format-Table | Out-String; " +
            "Write-Output '--- port 9222 ---'; " +
            "(netstat -ano | Select-String ':9222' | Out-String); " +
            "Write-Output '--- webview command ---'; " +
            "Get-CimInstance Win32_Process -Filter \"Name = 'msedgewebview2.exe'\" | " +
            "ForEach-Object { $_.CommandLine }"
        ], { encoding: "utf8" });
        console.log(report);
    } catch (err) {
        console.log(err && err.stdout ? err.stdout : String(err));
    }
}

/**
 * @return {Promise<boolean>}
 */
function portOpen() {
    return new Promise(function (resolve) {
        const req = http.get("http://127.0.0.1:" + debugPort + "/json/version", function (res) {
            res.resume();
            resolve(res.statusCode === 200);
        });
        req.on("error", function () {
            resolve(false);
        });
        req.setTimeout(1000, function () {
            req.destroy();
            resolve(false);
        });
    });
}

/**
 * @param {import('playwright-core').Browser} browser
 * @return {Promise<import('playwright-core').Page>}
 */
async function pickPage(browser) {
    for (let i = 0; i < 90; i++) {
        const contexts = browser.contexts();
        for (let c = 0; c < contexts.length; c++) {
            const pages = contexts[c].pages();
            for (let p = 0; p < pages.length; p++) {
                const count = await pages[p].locator("#project-files-container").count().catch(function () {
                    return 0;
                });
                if (count) {
                    return pages[p];
                }
            }
        }
        await sleep(1000);
    }
    throw new Error("Phoenix window did not show the project");
}

/**
 * @param {import('playwright-core').Page} page
 * @param {string} name
 */
async function shot(page, name) {
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, name) });
}

/**
 * Visual Edit changes the open document. Write that document to disk.
 * @param {import('playwright-core').Page} page
 */
async function saveEditor(page) {
    await page.evaluate(function () {
        const CommandManager = brackets.getModule("command/CommandManager");
        const Commands = brackets.getModule("command/Commands");
        CommandManager.execute(Commands.FILE_SAVE);
    });
}

/**
 * @param {string} filePath
 * @param {function(string): boolean} ready
 * @return {Promise<string>}
 */
async function waitForFile(filePath, ready) {
    let text = "";
    for (let i = 0; i < 40; i++) {
        if (fs.existsSync(filePath)) {
            text = fs.readFileSync(filePath, "utf8");
            if (ready(text)) {
                return text;
            }
        }
        await sleep(500);
    }
    return text;
}

/**
 * The first launch tour shows the preview for a moment, then puts the
 * code editor back. Wait that out, close the tip, and show the preview again.
 * @param {import('playwright-core').Page} page
 */
async function settleTour(page) {
    await sleep(3500);
    await page.evaluate(function () {
        const tour = document.querySelector(".phoenix-tour-overlay");
        if (tour) {
            tour.remove();
        }
    });
    const editor = page.locator("#editor-holder .CodeMirror");
    const editorVisible = (await editor.count()) && await editor.first().isVisible();
    if (!editorVisible) {
        const toggle = page.locator("#ccbCollapseEditorBtn");
        if (await toggle.count()) {
            await toggle.click();
            await sleep(600);
        }
    }
}

/**
 * Screen point of an element in the docked preview, in physical pixels.
 * @param {import('playwright-core').Page} page
 * @param {import('playwright-core').FrameLocator} frame
 * @param {string} selector
 * @return {Promise<{x: number, y: number}>}
 */
async function previewScreenPoint(page, frame, selector) {
    const inner = await frame.locator(selector).evaluate(function (el) {
        const rect = el.getBoundingClientRect();
        return {
            x: rect.left + (rect.width / 2),
            y: rect.top + (rect.height / 2)
        };
    });
    const outer = await page.locator("#panel-live-preview-frame").evaluate(function (el) {
        const rect = el.getBoundingClientRect();
        return { x: rect.left, y: rect.top };
    });
    const screen = await page.evaluate(function () {
        return {
            x: window.screenX,
            y: window.screenY,
            dpr: window.devicePixelRatio || 1
        };
    });
    return {
        x: Math.round((screen.x + outer.x + inner.x) * screen.dpr),
        y: Math.round((screen.y + outer.y + inner.y) * screen.dpr)
    };
}

/**
 * @param {string} scriptBody
 */
function runRealInput(scriptBody) {
    const scriptPath = path.join(os.tmpdir(), "phoenix-real-input.ps1");
    const script = [
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -TypeDefinition @'",
        "using System;",
        "using System.Runtime.InteropServices;",
        "public class PhoenixRealInput {",
        "  [DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int x, int y);",
        "  [DllImport(\"user32.dll\")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);",
        "  [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);",
        "  [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n);",
        "}",
        "'@",
        "$proc = Get-Process | Where-Object { $_.MainWindowTitle -like 'Phoenix*' } | Select-Object -First 1",
        "if ($proc) {",
        "  [PhoenixRealInput]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null",
        "  [PhoenixRealInput]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null",
        "}",
        "Start-Sleep -Milliseconds 300",
        scriptBody
    ].join("\r\n");
    fs.writeFileSync(scriptPath, script);
    execFileSync("powershell.exe", [
        "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", scriptPath
    ], { stdio: "inherit" });
}

/**
 * @param {number} x
 * @param {number} y
 */
function realClick(x, y) {
    console.log("Real click at " + x + "," + y);
    runRealInput([
        "[PhoenixRealInput]::SetCursorPos(" + x + ", " + y + ")",
        "Start-Sleep -Milliseconds 120",
        "[PhoenixRealInput]::mouse_event(2, 0, 0, 0, 0)",
        "Start-Sleep -Milliseconds 50",
        "[PhoenixRealInput]::mouse_event(4, 0, 0, 0, 0)"
    ].join("\r\n"));
}

/**
 * @param {string} keys
 */
function realType(keys) {
    console.log("Real type " + keys);
    runRealInput("[System.Windows.Forms.SendKeys]::SendWait('" + keys + "')");
}

/**
 * @param {import('playwright-core').Page} page
 */
async function dismissNotices(page) {
    for (let i = 0; i < 8; i++) {
        const next = page.locator(".phoenix-tour-btn");
        if (await next.count()) {
            await next.first().click({ force: true, timeout: 1000 }).catch(function () {});
        }
        await page.evaluate(function () {
            const popup = document.querySelector("#healthdata-firstlaunch-popup");
            if (popup) {
                popup.remove();
            }
            const tour = document.querySelector(".phoenix-tour-overlay");
            if (tour) {
                tour.remove();
            }
        });
        const skip = page.locator("button.visual-edit-setup-skip");
        if (await skip.count()) {
            await skip.first().click({ force: true, timeout: 2000 }).catch(function () {});
            await sleep(300);
        }
        if (!(await skip.count()) && !(await page.locator(".phoenix-tour-overlay").count())) {
            return;
        }
        await sleep(300);
    }
}

/**
 * @param {number} code
 */
function writeSummary(code) {
    const lines = ["## Visual Edit on Windows", ""];
    steps.forEach(function (step) {
        lines.push("- " + (step.ok ? "Pass" : "Fail") + ": " + step.name +
            (step.detail ? " (" + step.detail + ")" : ""));
    });
    lines.push("");
    lines.push(code === 0 ? "The desktop test passed." : "The desktop test failed.");
    const text = lines.join("\n") + "\n";
    console.log(text);
    if (summaryPath) {
        fs.appendFileSync(summaryPath, text);
    }
}

async function main() {
    if (!exePath || !fs.existsSync(exePath)) {
        throw new Error("Set PHOENIX_E2E_EXE to the built Phoenix program");
    }
    fs.mkdirSync(shotDir, { recursive: true });
    let work = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-visual-edit-"));
    work = longPath(work);
    fs.cpSync(fixtureSource, work, { recursive: true });
    const pageFile = path.join(work, "index.html");
    const imageFile = path.join(work, "incoming.png");
    fs.writeFileSync(path.join(work, ".visual-edit-e2e"), imageFile + "\n");
    const launchExe = exePath;
    console.log("Launching " + launchExe);
    console.log("Project " + work);
    allowDebugPort();

    const launchEnv = Object.assign({}, process.env);
    delete launchEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
    launchEnv.PHOENIX_E2E_WEBVIEW_ARGS = "--remote-debugging-port=" + debugPort +
        " --remote-allow-origins=* --edge-webview-disable-mojo-ipcz";
    const app = spawn(launchExe, [work], {
        stdio: "ignore",
        env: launchEnv
    });
    app.on("error", function (err) {
        console.log("Phoenix failed to start " + err.message);
    });
    app.on("exit", function (code) {
        console.log("Phoenix process exited " + code);
    });
    let browser = null;
    let page = null;
    let exitCode = 1;
    try {
        let opened = false;
        for (let i = 0; i < 60; i++) {
            if (await portOpen()) {
                opened = true;
                break;
            }
            if (i === 15 || i === 40) {
                logDesktopState();
            }
            await sleep(1000);
        }
        if (!opened) {
            logDesktopState();
            throw new Error("Phoenix did not open a debug port");
        }
        browser = await chromium.connectOverCDP("http://127.0.0.1:" + debugPort);
        page = await pickPage(browser);
        const fileLink = page.locator("#project-files-container a", { hasText: "index.html" }).first();
        await fileLink.waitFor({ state: "visible", timeout: 90000 });
        await dismissNotices(page);
        await shot(page, "01-opened.png");
        record("Phoenix opened the sample folder", true, "");

        await dismissNotices(page);
        const frame = page.frameLocator("#panel-live-preview-frame");
        await frame.locator("#sale").waitFor({ timeout: 90000 });
        await frame.locator(".ph-visual-edit-mode").waitFor({ timeout: 20000 });
        await frame.locator(".ph-visual-edit-hint").waitFor({ timeout: 20000 });
        const hintText = await frame.locator(".ph-visual-edit-hint").innerText();
        if (hintText.indexOf("Click any text or picture to change it") === -1) {
            throw new Error("The preview did not explain how to edit");
        }
        const startScreen = page.locator("#ph-open-site");
        if (await startScreen.count() && await startScreen.isVisible()) {
            throw new Error("The start screen is covering an open website");
        }
        await shot(page, "02-preview.png");
        record("The page opens in Edit with a hint and no account", true, "");
        await settleTour(page);
        await frame.locator("#sale").waitFor({ timeout: 20000 });
        if (!(await frame.locator(".ph-visual-edit-mode").count())) {
            await page.locator("#visualEditToggleButton").click();
            await sleep(400);
            if (!(await frame.locator(".ph-visual-edit-mode").count())) {
                await page.locator("#visualEditToggleButton").click();
            }
            await frame.locator(".ph-visual-edit-mode").waitFor({ timeout: 20000 });
        }

        await page.locator("#livePreviewModeBtn").click();
        const modeMenu = await page.locator("ul.mode-context-menu").innerText();
        console.log("Mode menu " + modeMenu);
        await shot(page, "02b-mode-menu.png");
        await page.keyboard.press("Escape");
        if (modeMenu.indexOf("Highlight") !== -1) {
            throw new Error("Highlight is still in the mode menu");
        }
        if (modeMenu.indexOf("Pro") !== -1) {
            throw new Error("The mode menu still shows a Pro badge");
        }
        if (modeMenu.indexOf("Edit Mode") !== -1) {
            throw new Error("The mode menu still says Edit Mode");
        }
        if (modeMenu.indexOf("Preview") === -1 || modeMenu.indexOf("Edit") === -1) {
            throw new Error("The mode menu should offer Preview and Edit");
        }
        record("The mode menu offers Preview and Edit", true, "");

        const point = await previewScreenPoint(page, frame, "#sale");
        realClick(point.x, point.y);
        await sleep(500);
        const typing = await frame.locator("#sale").evaluate(function (el) {
            return el.getAttribute("contenteditable") || "";
        });
        await shot(page, "03-clicked.png");
        if (!typing) {
            throw new Error("A real click did not start typing");
        }
        record("A real click on the heading starts typing", true, "");
        realType(" Hello{ENTER}");
        await sleep(800);
        const previewText = await frame.locator("#sale").innerText();
        let codeText = "";
        for (let i = 0; i < 20; i++) {
            codeText = await page.locator("#editor-holder").innerText();
            if (codeText.indexOf("Hello") !== -1) {
                break;
            }
            await sleep(300);
        }
        console.log("Preview text " + previewText);
        console.log("Code has Hello " + (codeText.indexOf("Hello") !== -1));
        await shot(page, "04-text-edited.png");
        if (previewText.indexOf("Hello") === -1) {
            throw new Error("The preview did not show the typed text");
        }
        if (codeText.indexOf("Hello") === -1) {
            throw new Error("The code editor did not show the typed text");
        }
        await saveEditor(page);
        const edited = await waitForFile(pageFile, function (text) {
            return text.indexOf("Hello") !== -1;
        });
        if (edited.indexOf("Hello") === -1) {
            throw new Error("The heading text was not saved");
        }
        record("Typing shows in the preview and in the code", true, "");
        await frame.getByRole("button", { name: "Edit text" }).waitFor({ timeout: 15000 });
        const layout = await frame.locator("body").evaluate(function () {
            const heading = document.querySelector("#sale").getBoundingClientRect();
            const bar = document.querySelector(".ph-visual-edit-bar");
            const margin = document.querySelector(".ph-visual-edit-margin");
            const barBox = bar.getBoundingClientRect();
            const covers = !bar.hidden &&
                barBox.bottom > heading.top && barBox.top < heading.bottom &&
                barBox.right > heading.left && barBox.left < heading.right;
            const marginStyle = margin ? getComputedStyle(margin) : null;
            return {
                covers: covers,
                barHidden: !!bar.hidden,
                marginPointer: marginStyle ? marginStyle.pointerEvents : ""
            };
        });
        if (layout.covers) {
            throw new Error("The toolbar covers the heading: " + JSON.stringify(layout));
        }
        if (layout.marginPointer && layout.marginPointer !== "none") {
            throw new Error("The margin outline can block clicks");
        }
        record("The selection chrome does not cover the heading", true, "");

        await frame.locator("#card-b").evaluate(function (el) {
            el.click();
        });
        const dragged = await frame.locator("body").evaluate(function () {
            const buttons = document.querySelectorAll("button");
            let handle = null;
            for (let i = 0; i < buttons.length; i++) {
                if (buttons[i].textContent.replace(/\s+/g, " ").trim() === "Drag" && !buttons[i].hidden) {
                    handle = buttons[i];
                    break;
                }
            }
            const target = document.querySelector("#card-a");
            if (!handle || !target) {
                return false;
            }
            const from = handle.getBoundingClientRect();
            const to = target.getBoundingClientRect();
            const startX = from.left + (from.width / 2);
            const startY = from.top + (from.height / 2);
            const endX = to.left + 24;
            const endY = to.top + 8;
            function point(type, x, y, buttonsDown) {
                return new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    pointerType: "mouse",
                    button: 0,
                    buttons: buttonsDown,
                    clientX: x,
                    clientY: y,
                    view: window
                });
            }
            handle.dispatchEvent(point("pointerdown", startX, startY, 1));
            document.dispatchEvent(point("pointermove", endX, endY, 1));
            document.dispatchEvent(point("pointerup", endX, endY, 0));
            return true;
        });
        if (!dragged) {
            throw new Error("The Drag handle was not on the card");
        }
        await saveEditor(page);
        const moved = await waitForFile(pageFile, function (text) {
            return text.indexOf('id="card-b"') !== -1 &&
                text.indexOf('id="card-b"') < text.indexOf('id="card-a"');
        });
        await shot(page, "05-dragged.png");
        if (moved.indexOf('id="card-b"') > moved.indexOf('id="card-a"')) {
            throw new Error("The card order was not saved");
        }
        record("Drag saved the new card order", true, "");

        await sleep(1000);
        if (!(await frame.locator(".ph-visual-edit-mode").count())) {
            await page.locator("#visualEditToggleButton").click();
            await sleep(400);
            if (!(await frame.locator(".ph-visual-edit-mode").count())) {
                await page.locator("#visualEditToggleButton").click();
            }
            await frame.locator(".ph-visual-edit-mode").waitFor({ timeout: 20000 });
        }
        await frame.locator("#hero[data-brackets-id]").waitFor({ timeout: 20000 });
        await frame.locator("#hero").evaluate(function (el) {
            // The drag consumes the next click so the drop is not a new selection.
            el.click();
            el.click();
        });
        const chip = await frame.locator(".ph-visual-edit-tag").innerText().catch(function () {
            return "";
        });
        console.log("Chip " + chip);
        const replacedClick = await frame.locator("body").evaluate(function () {
            const buttons = document.querySelectorAll("button");
            for (let i = 0; i < buttons.length; i++) {
                if (buttons[i].textContent.indexOf("Replace image") !== -1) {
                    buttons[i].click();
                    return "clicked";
                }
            }
            const bar = document.querySelector(".ph-visual-edit-bar");
            return bar ? bar.innerText.slice(0, 160) : "no bar";
        });
        console.log("Replace " + replacedClick);
        if (replacedClick !== "clicked") {
            throw new Error("Replace image was not offered: " + replacedClick);
        }
        await sleep(2000);
        const imageResult = await page.evaluate(function () {
            return window.__veImage || null;
        });
        const heroSrc = await frame.locator("#hero").getAttribute("src").catch(function () {
            return "";
        });
        console.log("Image result " + JSON.stringify(imageResult));
        console.log("Hero src " + heroSrc);
        await saveEditor(page);
        const replaced = await waitForFile(pageFile, function (text) {
            return text.indexOf("incoming.png") !== -1;
        });
        await shot(page, "06-image.png");
        if (replaced.indexOf("incoming.png") === -1) {
            throw new Error("The image address was not saved");
        }
        record("Replace image saved the new picture", true, "");

        const altSet = await frame.locator("body").evaluate(function () {
            const labels = document.querySelectorAll("label");
            for (let i = 0; i < labels.length; i++) {
                if (labels[i].textContent.indexOf("Alt text") === -1 || labels[i].hidden) {
                    continue;
                }
                const input = labels[i].querySelector("input");
                if (!input) {
                    return false;
                }
                input.focus();
                input.value = "Front porch";
                input.dispatchEvent(new Event("input", { bubbles: true }));
                input.dispatchEvent(new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Enter"
                }));
                return true;
            }
            return false;
        });
        if (!altSet) {
            throw new Error("Alt text was not offered");
        }
        await saveEditor(page);
        const described = await waitForFile(pageFile, function (text) {
            return text.indexOf("Front porch") !== -1;
        });
        await shot(page, "07-alt.png");
        if (described.indexOf("Front porch") === -1) {
            throw new Error("The alt text was not saved");
        }
        record("Alt text was saved", true, "");

        await page.evaluate(function (mode) {
            if (!window.__phoenixFetch) {
                window.__phoenixFetch = window.fetch;
            }
            const original = window.__phoenixFetch;
            const setupUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/Phoenix-setup.exe";
            const sumUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/SHA256SUMS.txt";
            const setupName = "Phoenix-setup.exe";
            window.__phoenixUpdateMode = mode;
            window.fetch = function (url, options) {
                const text = String(url);
                const current = window.__phoenixUpdateMode || "good";
                let exeUrl = setupUrl;
                if (current === "host") {
                    exeUrl = "https://updates.phcode.io/Phoenix-setup.exe";
                }
                if (text.indexOf("api.github.com/repos/stevel4857/phoenix/releases") !== -1) {
                    const body = JSON.stringify([{
                        tag_name: "visual-edit-windows-9999",
                        draft: false,
                        assets: [{
                            name: setupName,
                            browser_download_url: exeUrl
                        }, {
                            name: "SHA256SUMS.txt",
                            browser_download_url: sumUrl
                        }]
                    }]);
                    return Promise.resolve(new Response(body, {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                if (current === "checksum" && text.indexOf("SHA256SUMS.txt") !== -1) {
                    const wrong = "0000000000000000000000000000000000000000000000000000000000000000  " + setupName + "\n";
                    return Promise.resolve(new Response(wrong, { status: 200 }));
                }
                if (current === "checksum" && text.indexOf("Phoenix-setup.exe") !== -1) {
                    return Promise.resolve(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
                }
                return original.call(window, url, options);
            };
        }, "good");
        const updateClick = await page.evaluate(function () {
            const help = document.querySelector("#help-menu > a");
            if (help) {
                help.click();
            }
            const items = document.querySelectorAll("a");
            for (let i = 0; i < items.length; i++) {
                if (items[i].textContent.indexOf("Check for Updates") !== -1) {
                    items[i].click();
                    return "clicked";
                }
            }
            return "missing";
        });
        console.log("Update menu " + updateClick);
        if (updateClick !== "clicked") {
            throw new Error("Check for Updates was not in the Help menu");
        }
        await page.getByText("A new version of Phoenix is ready").waitFor({ timeout: 20000 });
        await shot(page, "08-update-notice.png");
        await page.getByRole("button", { name: "Later" }).click();
        record("A newer build shows the update notice", true, "");

        await page.evaluate(function (mode) {
            window.__phoenixUpdateMode = mode;
        }, "host");
        await page.evaluate(function () {
            const items = document.querySelectorAll("a");
            for (let i = 0; i < items.length; i++) {
                if (items[i].textContent.indexOf("Check for Updates") !== -1) {
                    items[i].click();
                    return;
                }
            }
        });
        await page.getByText("The new Phoenix came from a site this app does not trust. It was not installed.").waitFor({ timeout: 20000 });
        await shot(page, "09-wrong-host.png");
        await page.locator("button[data-button-id='ok']").last().click();
        record("A download from another site is refused", true, "");

        await page.evaluate(function () {
            const original = window.__phoenixFetch;
            const setupUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9998/Phoenix-setup.exe";
            const sumUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9998/SHA256SUMS.txt";
            window.fetch = function (url, options) {
                const text = String(url);
                if (text.indexOf("api.github.com/repos/stevel4857/phoenix/releases") !== -1) {
                    const body = JSON.stringify([{
                        tag_name: "visual-edit-windows-9998",
                        draft: false,
                        assets: [{
                            name: "Phoenix-setup.exe",
                            browser_download_url: setupUrl
                        }, {
                            name: "SHA256SUMS.txt",
                            browser_download_url: sumUrl
                        }]
                    }]);
                    return Promise.resolve(new Response(body, {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                if (text.indexOf("SHA256SUMS.txt") !== -1) {
                    const wrong = "0000000000000000000000000000000000000000000000000000000000000000  Phoenix-setup.exe\n";
                    return Promise.resolve(new Response(wrong, { status: 200 }));
                }
                if (text.indexOf("Phoenix-setup.exe") !== -1) {
                    return Promise.resolve(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
                }
                return original.call(window, url, options);
            };
        });
        await page.evaluate(function () {
            const items = document.querySelectorAll("a");
            for (let i = 0; i < items.length; i++) {
                if (items[i].textContent.indexOf("Check for Updates") !== -1) {
                    items[i].click();
                    return;
                }
            }
        });
        await page.getByRole("button", { name: "Install now" }).click();
        await page.getByText("The new Phoenix did not match its checksum. It was not installed.").waitFor({ timeout: 20000 });
        await shot(page, "10-checksum.png");
        await page.locator("button[data-button-id='ok']").last().click();
        record("A checksum that does not match is refused", true, "");
        exitCode = 0;
    } catch (err) {
        console.error(err);
        record("Desktop test", false, err && err.message ? err.message : String(err));
        if (page) {
            await shot(page, "99-failed.png").catch(function () {});
        }
    } finally {
        writeSummary(exitCode);
        if (browser) {
            await browser.close().catch(function () {});
        }
        if (app && !app.killed) {
            app.kill();
        }
        spawn("taskkill", ["/F", "/IM", "PhoenixCode.exe"], { stdio: "ignore" });
        spawn("taskkill", ["/F", "/IM", "Phoenix Code Experimental Build.exe"], { stdio: "ignore" });
    }
    process.exit(exitCode);
}

main().catch(function (err) {
    console.error(err);
    record("Desktop test", false, err && err.message ? err.message : String(err));
    writeSummary(1);
    process.exit(1);
});
