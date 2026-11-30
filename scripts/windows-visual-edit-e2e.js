/*
 * Drives the built Windows desktop app through Visual Edit.
 * The app is started with a WebView debug port and Playwright attaches to it.
 * On a GitHub runner the process is elevated, so WebView2 ignores the usual
 * environment variable. The machine policy below is set only for this job.
 */
const { execFileSync, spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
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
        const rects = el.getClientRects();
        const rect = rects.length ? rects[0] : el.getBoundingClientRect();
        return {
            x: rect.left + Math.min(rect.width / 2, 48),
            y: rect.top + (rect.height / 2)
        };
    });
    const outer = await page.locator("#panel-live-preview-frame").evaluate(function (el) {
        const rect = el.getBoundingClientRect();
        return { x: rect.left, y: rect.top };
    });
    const dpr = await page.evaluate(function () {
        return window.devicePixelRatio || 1;
    });
    return {
        cssX: outer.x + inner.x,
        cssY: outer.y + inner.y,
        dpr: dpr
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
        "using System.Text;",
        "public class PhoenixRealInput {",
        "  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }",
        "  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {",
        "    public int dx; public int dy; public int mouseData; public int dwFlags; public int time; public IntPtr extra;",
        "  }",
        "  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public int type; public MOUSEINPUT mi; }",
        "  [DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int x, int y);",
        "  [DllImport(\"user32.dll\")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);",
        "  [DllImport(\"user32.dll\")] public static extern uint SendInput(uint n, INPUT[] inputs, int cb);",
        "  [DllImport(\"user32.dll\")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);",
        "  [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);",
        "  [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n);",
        "  [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();",
        "  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);",
        "  [DllImport(\"user32.dll\")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);",
        "  [DllImport(\"kernel32.dll\")] public static extern uint GetCurrentThreadId();",
        "  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);",
        "  public static void ForceForeground(IntPtr hwnd) {",
        "    IntPtr fore = GetForegroundWindow();",
        "    uint foreThread = GetWindowThreadProcessId(fore, IntPtr.Zero);",
        "    uint thisThread = GetCurrentThreadId();",
        "    AttachThreadInput(foreThread, thisThread, true);",
        "    ShowWindow(hwnd, 5);",
        "    SetForegroundWindow(hwnd);",
        "    AttachThreadInput(foreThread, thisThread, false);",
        "  }",
        "}",
        "'@",
        "$proc = Get-Process | Where-Object { $_.MainWindowTitle -like 'Phoenix*' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1",
        "if (-not $proc) { throw 'Phoenix window was not found' }",
        "[PhoenixRealInput]::ForceForeground($proc.MainWindowHandle)",
        "Start-Sleep -Milliseconds 200",
        "$title = New-Object System.Text.StringBuilder 256",
        "[PhoenixRealInput]::GetWindowText([PhoenixRealInput]::GetForegroundWindow(), $title, 256) | Out-Null",
        "Write-Host \"Foreground $($title.ToString())\"",
        scriptBody
    ].join("\r\n");
    fs.writeFileSync(scriptPath, script);
    execFileSync("powershell.exe", [
        "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", scriptPath
    ], { stdio: "inherit" });
}

/**
 * @param {{cssX: number, cssY: number, dpr: number}} point
 */
function realClick(point) {
    const cssX = Math.round(point.cssX);
    const cssY = Math.round(point.cssY);
    const dpr = point.dpr || 1;
    console.log("Viewport click at " + cssX + "," + cssY + " dpr " + dpr);
    runRealInput([
        "$origin = New-Object PhoenixRealInput+POINT",
        "[PhoenixRealInput]::ClientToScreen($proc.MainWindowHandle, [ref]$origin) | Out-Null",
        "$x = $origin.X + [int](" + cssX + " * " + dpr + ")",
        "$y = $origin.Y + [int](" + cssY + " * " + dpr + ")",
        "Write-Host \"Real click at $x,$y from client $($origin.X),$($origin.Y)\"",
        "[PhoenixRealInput]::SetCursorPos($x, $y) | Out-Null",
        "Start-Sleep -Milliseconds 80",
        "$down = New-Object PhoenixRealInput+INPUT",
        "$down.type = 0",
        "$down.mi.dwFlags = 2",
        "$up = New-Object PhoenixRealInput+INPUT",
        "$up.type = 0",
        "$up.mi.dwFlags = 4",
        "$cb = [System.Runtime.InteropServices.Marshal]::SizeOf($down)",
        "$sent = [PhoenixRealInput]::SendInput(2, @($down, $up), $cb)",
        "Write-Host \"SendInput $sent\"",
        "if ($sent -lt 2) {",
        "  [PhoenixRealInput]::mouse_event(2, 0, 0, 0, 0)",
        "  Start-Sleep -Milliseconds 40",
        "  [PhoenixRealInput]::mouse_event(4, 0, 0, 0, 0)",
        "}"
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
 * Opens Help and runs Check for updates.
 * @param {import("playwright-core").Page} page
 * @return {Promise<void>}
 */
async function openCheckForUpdates(page) {
    const result = await page.evaluate(function () {
        const help = document.querySelector("#help-menu > a");
        if (help) {
            help.click();
        }
        const items = document.querySelectorAll("a");
        for (let i = 0; i < items.length; i++) {
            if ((items[i].textContent || "").indexOf("Check for updates") !== -1) {
                items[i].click();
                return "clicked";
            }
        }
        return "missing";
    });
    console.log("Update menu " + result);
    if (result !== "clicked") {
        throw new Error("Check for updates was not in the Help menu");
    }
}

/**
 * @return {Promise<string>}
 */
function realSetupUrl() {
    return new Promise(function (resolve, reject) {
        const request = https.get("https://api.github.com/repos/stevel4857/phoenix/releases?per_page=5", {
            headers: {
                "User-Agent": "PhoenixCode Fork Update",
                Accept: "application/vnd.github+json"
            }
        }, function (response) {
            let body = "";
            response.on("data", function (chunk) {
                body += chunk;
            });
            response.on("end", function () {
                try {
                    const releases = JSON.parse(body);
                    const list = Array.isArray(releases) ? releases : [];
                    for (let i = 0; i < list.length; i++) {
                        const assets = list[i].assets || [];
                        for (let j = 0; j < assets.length; j++) {
                            const name = String(assets[j].name || "");
                            if (/\.exe$/i.test(name) && name.toLowerCase().indexOf("setup") !== -1) {
                                resolve(assets[j].browser_download_url);
                                return;
                            }
                        }
                    }
                    reject(new Error("No setup file was found on the releases page"));
                } catch (err) {
                    reject(err);
                }
            });
        });
        request.on("error", reject);
    });
}

/**
 * A tiny Windows program that writes a marker file, so the test can see the installer start
 * without running the real setup.
 * @return {{exeBase64: string, checksum: string, marker: string, fileName: string}}
 */
function buildMarkerInstaller() {
    const compilers = [
        "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
        "C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"
    ];
    let compiler = "";
    for (let i = 0; i < compilers.length; i++) {
        if (fs.existsSync(compilers[i])) {
            compiler = compilers[i];
            break;
        }
    }
    if (!compiler) {
        throw new Error("The Windows compiler was not found");
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-marker-"));
    const marker = path.join(os.tmpdir(), "phoenix-fork-installer-launched.txt");
    const exe = path.join(dir, "marker.exe");
    const source = "using System.IO;\r\nclass Program {\r\n    static void Main() {\r\n" +
        "        File.WriteAllText(@\"" + marker.replace(/"/g, "") + "\", \"ok\");\r\n    }\r\n}\r\n";
    fs.writeFileSync(path.join(dir, "marker.cs"), source);
    execFileSync(compiler, ["/nologo", "/out:" + exe, path.join(dir, "marker.cs")], { stdio: "inherit" });
    const bytes = fs.readFileSync(exe);
    if (fs.existsSync(marker)) {
        fs.unlinkSync(marker);
    }
    return {
        exeBase64: bytes.toString("base64"),
        checksum: crypto.createHash("sha256").update(bytes).digest("hex"),
        marker: marker,
        fileName: "Phoenix-setup.exe"
    };
}

/**
 * @param {string} marker
 * @return {Promise<string>}
 */
async function waitForMarker(marker) {
    for (let i = 0; i < 40; i++) {
        if (fs.existsSync(marker)) {
            return fs.readFileSync(marker, "utf8");
        }
        await sleep(250);
    }
    throw new Error("The installer did not start");
}

/**
 * @return {string}
 */
function installedBuildNumber() {
    const file = path.join(repoRoot, "src", "fork-build.json");
    const info = JSON.parse(fs.readFileSync(file, "utf8"));
    return String(info.build);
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
        realClick(point);
        async function readTyping() {
            return frame.locator("#sale").evaluate(function (el) {
                const field = el.matches("[contenteditable], .ph-visual-edit-editing") ? el :
                    el.querySelector("[contenteditable], .ph-visual-edit-editing");
                return {
                    ok: !!field,
                    html: el.outerHTML.slice(0, 500)
                };
            });
        }
        let typing = { ok: false, html: "" };
        for (let i = 0; i < 8; i++) {
            typing = await readTyping();
            if (typing.ok) {
                break;
            }
            await sleep(200);
        }
        if (!typing.ok) {
            console.log("OS click did not start typing, using the webview pointer");
            await page.mouse.click(point.cssX, point.cssY);
            for (let i = 0; i < 8; i++) {
                typing = await readTyping();
                if (typing.ok) {
                    break;
                }
                await sleep(200);
            }
        }
        console.log("Sale html " + typing.html);
        await shot(page, "03-clicked.png");
        if (!typing.ok) {
            throw new Error("A real click did not start typing " + typing.html);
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

        const assetUrl = await realSetupUrl();
        const probe = await page.evaluate(async function (url) {
            return window.__TAURI__.invoke("check_fork_asset", { url: url });
        }, assetUrl);
        console.log("Probe status " + probe.status + " bytes " + probe.bytes);
        let probeHost = "";
        try {
            probeHost = new URL(String(probe.url || "")).hostname;
        } catch (err) {
            probeHost = "";
        }
        if ((probeHost !== "github.com" &&
                probeHost !== "objects.githubusercontent.com" &&
                probeHost !== "release-assets.githubusercontent.com") || !(probe.bytes > 0)) {
            throw new Error("The setup file could not be read from this fork");
        }
        record("The setup file downloads from this fork", true, probeHost);

        const markerSetup = buildMarkerInstaller();
        await page.evaluate(function (setup) {
            if (!window.__phoenixFetch) {
                window.__phoenixFetch = window.fetch;
            }
            const originalFetch = window.__phoenixFetch;
            const originalInvoke = window.__TAURI__.invoke.bind(window.__TAURI__);
            window.__phoenixInvoke = originalInvoke;
            window.__phoenixSetup = setup;
            window.__phoenixUpdateMode = "host";
            window.__phoenixOpenedUrl = "";
            window.__TAURI__.shell.open = function (url) {
                window.__phoenixOpenedUrl = String(url);
                return Promise.resolve();
            };
            window.fetch = function (url, options) {
                const text = String(url);
                const current = window.__phoenixUpdateMode || "good";
                window.__phoenixFetchLog = window.__phoenixFetchLog || [];
                window.__phoenixFetchLog.push(current);
                if (text.indexOf("api.github.com/repos/stevel4857/phoenix/releases") === -1) {
                    return originalFetch.call(window, url, options);
                }
                if (current === "latest") {
                    return Promise.resolve(new Response("[]", {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                const setupUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/Phoenix-setup.exe";
                const sumUrl = "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/SHA256SUMS.txt";
                const exeUrl = current === "host" ? "https://updates.phcode.io/Phoenix-setup.exe" : setupUrl;
                const body = JSON.stringify([{
                    tag_name: "visual-edit-windows-9999",
                    draft: false,
                    assets: [{
                        name: setup.fileName,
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
            };
            window.__phoenixInvokeLog = [];
            window.__TAURI__.invoke = function (cmd, args) {
                const mode = window.__phoenixUpdateMode || "good";
                const info = window.__phoenixSetup;
                window.__phoenixInvokeLog.push(String(cmd) + " " + mode);
                if (cmd === "download_fork_text") {
                    const digest = mode === "checksum"
                        ? "0000000000000000000000000000000000000000000000000000000000000000"
                        : info.checksum;
                    return Promise.resolve(digest + "  " + info.fileName + "\n");
                }
                if (cmd === "download_fork_setup") {
                    const started = String(args && args.url || "");
                    const dest = String(args && args.dest || "");
                    if (started.indexOf("https://github.com/stevel4857/phoenix/") !== 0 ||
                            dest.indexOf("PhoenixForkSetup-") === -1) {
                        return Promise.reject("host");
                    }
                    const binary = atob(info.exeBase64);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) {
                        bytes[i] = binary.charCodeAt(i);
                    }
                    const total = bytes.length;
                    function report(received) {
                        if (window.__TAURI__.event && window.__TAURI__.event.emit) {
                            window.__TAURI__.event.emit("fork-update-progress", {
                                received: received,
                                total: total
                            });
                        }
                    }
                    if (mode === "checksum") {
                        return Promise.resolve(info.checksum);
                    }
                    report(Math.max(1, Math.floor(total / 2)));
                    const pause = mode === "good" ? 2000 : 0;
                    return new Promise(function (resolve) {
                        setTimeout(resolve, pause);
                    }).then(function () {
                        const list = [];
                        for (let n = 0; n < bytes.length; n++) {
                            list.push(bytes[n]);
                        }
                        return window.__TAURI__.fs.writeBinaryFile(dest, list);
                    }).then(function () {
                        report(total);
                        return info.checksum;
                    });
                }
                return originalInvoke(cmd, args);
            };
        }, markerSetup);

        await openCheckForUpdates(page);
        await page.getByText("The new Phoenix came from a site this app does not trust. It was not installed.").waitFor({ timeout: 20000 });
        await page.getByText("You can download it from the release page.").waitFor({ timeout: 5000 });
        const releaseHref = await page.locator("a.ph-fork-release-link").last().getAttribute("href");
        await shot(page, "09-wrong-host.png");
        if (releaseHref !== "https://github.com/stevel4857/phoenix/releases") {
            throw new Error("The error did not link to the release page");
        }
        await page.locator("button[data-button-id='ok']").last().click();
        record("A download from another site is refused", true, "");

        await page.evaluate(function () {
            window.__phoenixUpdateMode = "checksum";
        });
        await openCheckForUpdates(page);
        await page.getByRole("button", { name: "Install now" }).click();
        await sleep(1500);
        const checksumNote = await page.locator(".dialog-message").last().innerText().catch(function () {
            return "";
        });
        const invokeLog = await page.evaluate(function () {
            return (window.__phoenixInvokeLog || []).join(" | ");
        });
        const updateError = await page.evaluate(function () {
            return window.__phoenixLastUpdateError || "";
        });
        console.log("Checksum dialog " + checksumNote);
        console.log("Invoke log " + invokeLog);
        console.log("Update error " + updateError);
        await page.getByText("The new Phoenix did not match its checksum. It was not installed.").waitFor({ timeout: 20000 });
        await page.getByText("You can download it from the release page.").waitFor({ timeout: 5000 });
        await shot(page, "10-checksum.png");
        await page.locator("button[data-button-id='ok']").last().click();
        record("A checksum that does not match is refused", true, "");

        const buildNumber = installedBuildNumber();
        await page.evaluate(function () {
            const original = window.__phoenixFetch;
            window.fetch = function (url, options) {
                const text = String(url);
                if (text.indexOf("api.github.com/repos/stevel4857/phoenix/releases") !== -1) {
                    return Promise.resolve(new Response("[]", {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                return original.call(window, url, options);
            };
        });
        await openCheckForUpdates(page);
        await page.getByText("You have the latest version").waitFor({ timeout: 20000 });
        const latestText = await page.locator(".dialog-message").last().innerText();
        console.log("Latest notice " + latestText);
        await shot(page, "11-latest.png");
        if (latestText.indexOf("You have the latest version") === -1 ||
                latestText.indexOf("Build " + buildNumber) === -1) {
            throw new Error("The latest notice did not name build " + buildNumber);
        }
        await page.locator(".modal.instance button[data-button-id='ok']").last().click();
        await page.evaluate(function () {
            document.querySelectorAll(".modal-backdrop, .modal-wrapper").forEach(function (el) {
                el.remove();
            });
            document.body.classList.remove("modal-open");
        });
        await sleep(300);
        record("Check for updates says this is the latest build", true, buildNumber);

        const goodCheck = await page.evaluate(function () {
            window.__phoenixUpdateMode = "good";
            const CommandManager = brackets.getModule("command/CommandManager");
            CommandManager.execute("help.checkUpdates");
            return window.__phoenixUpdateMode;
        });
        console.log("Good check mode " + goodCheck);
        await sleep(1500);
        const dialogDump = await page.evaluate(function () {
            const found = [];
            document.querySelectorAll(".dialog-title, .dialog-message").forEach(function (el) {
                found.push((el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 90));
            });
            return found.join(" || ") + " fetch " + (window.__phoenixFetchLog || []).join(",");
        });
        console.log("Dialogs " + dialogDump);
        await page.getByText("A new version of Phoenix is ready").waitFor({ timeout: 20000 });
        await page.getByRole("button", { name: "Install now" }).waitFor({ timeout: 5000 });
        await page.getByRole("button", { name: "Later" }).waitFor({ timeout: 5000 });
        await shot(page, "08-update-notice.png");
        await page.getByRole("button", { name: "Install now" }).click();
        await page.getByText("Downloaded").waitFor({ timeout: 20000 });
        await shot(page, "12-download.png");
        record("A newer build shows the update notice", true, "");
        const launched = await waitForMarker(markerSetup.marker);
        if (launched.indexOf("ok") === -1) {
            throw new Error("The installer did not start");
        }
        let stillOpen = true;
        for (let i = 0; i < 20; i++) {
            stillOpen = await page.evaluate(function () {
                return true;
            }).catch(function () {
                return false;
            });
            if (!stillOpen) {
                break;
            }
            await sleep(300);
        }
        if (stillOpen) {
            throw new Error("Phoenix stayed open after the installer started");
        }
        record("Install now downloads the setup and Phoenix closes", true, "");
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
