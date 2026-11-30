/*
 * Drives the built Windows desktop app through Visual Edit.
 * Phoenix is started with a remote debugging port so Playwright can click it.
 */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("@playwright/test");

const repoRoot = path.resolve(__dirname, "..");
const fixtureSource = path.join(repoRoot, "test", "fixtures", "visual-edit-desktop");
const shotDir = process.env.PHOENIX_E2E_SHOTS
    ? path.resolve(process.env.PHOENIX_E2E_SHOTS)
    : path.join(repoRoot, "test-results", "visual-edit-desktop");
const exePath = process.env.PHOENIX_E2E_EXE;
const summaryPath = process.env.GITHUB_STEP_SUMMARY || "";

const steps = [];

/**
 * @param {string} name
 * @param {boolean} ok
 * @param {string} detail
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
 * @return {Promise<void>}
 */
function logTail() {
    try {
        const text = fs.readFileSync(path.join(shotDir, "phoenix-out.txt"), "utf8");
        return text.slice(-4000);
    } catch (err) {
        return "";
    }
}

/**
 * @param {import('child_process').ChildProcess} child
 * @return {Promise<void>}
 */
async function waitForDebugger(child) {
    for (let i = 0; i < 90; i++) {
        if (child.exitCode !== null) {
            throw new Error("Phoenix exited early with " + child.exitCode + "\n" + logTail());
        }
        try {
            const response = await fetch("http://127.0.0.1:9222/json/version");
            if (response.ok) {
                return;
            }
        } catch (err) {
            // Phoenix is still starting.
        }
        await sleep(1000);
    }
    let ports = "";
    try {
        ports = require("child_process").execSync("netstat -ano | findstr 9222", { encoding: "utf8" });
    } catch (err) {
        ports = "port 9222 is not listening";
    }
    throw new Error("Phoenix did not open a debugging port\n" + ports + "\n" + logTail());
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
async function shot(page, name) {
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, name), fullPage: false });
}

/**
 * @param {import('@playwright/test').Page} page
 */
async function dismissNotices(page) {
    const skip = page.locator("button.visual-edit-setup-skip");
    if (await skip.count()) {
        await skip.first().click({ timeout: 2000 }).catch(function () {});
    }
    await page.evaluate(function () {
        const popup = document.querySelector("#healthdata-firstlaunch-popup");
        if (popup) {
            popup.remove();
        }
    }).catch(function () {});
}

/**
 * @param {string} filePath
 * @param {function(string): boolean} ready
 */
async function waitForFile(filePath, ready) {
    for (let i = 0; i < 40; i++) {
        if (fs.existsSync(filePath)) {
            const text = fs.readFileSync(filePath, "utf8");
            if (ready(text)) {
                return text;
            }
        }
        await sleep(500);
    }
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @return {Promise<import('@playwright/test').Page>}
 */
async function waitForEditor(context) {
    for (let i = 0; i < 60; i++) {
        const pages = context.pages();
        for (let p = 0; p < pages.length; p++) {
            const page = pages[p];
            const ready = await page.locator("#project-files-container").count().catch(function () {
                return 0;
            });
            if (ready) {
                return page;
            }
        }
        await sleep(1000);
    }
    throw new Error("The editor window did not appear");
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
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-visual-edit-"));
    fs.cpSync(fixtureSource, work, { recursive: true });
    const pageFile = path.join(work, "index.html");
    const imageFile = path.join(work, "incoming.png");
    console.log("Launching " + exePath);
    console.log("Project " + work);
    fs.writeFileSync(path.join(work, ".visual-edit-e2e"), imageFile + "\n");
    const logPath = path.join(shotDir, "phoenix-out.txt");
    const log = fs.openSync(logPath, "a");
    const child = spawn(exePath, [work], {
        env: Object.assign({}, process.env, {
            WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9222 --remote-allow-origins=*"
        }),
        stdio: ["ignore", log, log]
    });
    child.on("exit", function (code) {
        console.log("Phoenix exited with " + code);
    });
    let browser = null;
    let exitCode = 1;
    try {
        await waitForDebugger(child);
        browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
        const context = browser.contexts()[0];
        const page = await waitForEditor(context);
        await page.bringToFront();
        await dismissNotices(page);
        await page.waitForTimeout(1500);
        await dismissNotices(page);
        await shot(page, "01-opened.png");
        record("Phoenix opened the sample folder", true, "");

        const fileLink = page.locator("#project-files-container a.jstree-anchor", { hasText: "index.html" });
        await fileLink.first().click({ timeout: 30000 });
        await page.locator("#toolbar-go-live").click();
        const frame = page.frameLocator("#panel-live-preview-frame");
        await frame.locator("#sale").waitFor({ timeout: 90000 });
        await page.locator("#visualEditToggleButton").click();
        await frame.locator(".ph-visual-edit-mode").waitFor({ timeout: 20000 });
        await shot(page, "02-preview.png");
        record("Live Preview and Visual Edit are on", true, "");

        await frame.locator("#sale").click();
        await frame.getByRole("button", { name: "Edit text", exact: true }).waitFor({ timeout: 15000 });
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
                barHidden: bar.hidden,
                marginPointer: marginStyle ? marginStyle.pointerEvents : "",
                marginBackground: marginStyle ? marginStyle.backgroundColor : ""
            };
        });
        await shot(page, "03-selected.png");
        if (layout.covers || layout.barHidden) {
            throw new Error("The toolbar covers the heading or is hidden: " + JSON.stringify(layout));
        }
        if (layout.marginPointer !== "none") {
            throw new Error("The margin outline can block clicks");
        }
        record("The selection chrome does not cover the heading", true, "");

        await frame.getByRole("button", { name: "Edit text", exact: true }).click();
        const heading = frame.locator("#sale");
        await heading.click();
        await page.keyboard.press("Control+A");
        await page.keyboard.type("Land and homes");
        await page.keyboard.press("Enter");
        const edited = await waitForFile(pageFile, function (text) {
            return text.indexOf("Land and homes") !== -1;
        });
        await shot(page, "04-text-edited.png");
        if (edited.indexOf("Land and homes") === -1) {
            throw new Error("The heading text was not saved");
        }
        record("Typing changed the heading in the file", true, "");

        await frame.locator("#card-b").click();
        const handle = frame.getByRole("button", { name: "Drag", exact: true });
        await handle.waitFor({ timeout: 10000 });
        const handleBox = await handle.boundingBox();
        const cardBox = await frame.locator("#card-a").boundingBox();
        if (!handleBox || !cardBox) {
            throw new Error("The drag handle or the card has no box");
        }
        await page.mouse.move(handleBox.x + 8, handleBox.y + 8);
        await page.mouse.down();
        await page.mouse.move(cardBox.x + 24, cardBox.y + 6, { steps: 15 });
        await shot(page, "05-dragging.png");
        await page.mouse.up();
        const moved = await waitForFile(pageFile, function (text) {
            return text.indexOf("card-b") < text.indexOf("card-a");
        });
        await shot(page, "05-dragged.png");
        if (moved.indexOf("card-b") > moved.indexOf("card-a")) {
            throw new Error("The card order was not saved");
        }
        record("Drag saved the new card order", true, "");

        await frame.locator("#hero").click();
        await frame.getByRole("button", { name: "Replace image", exact: true }).click();
        const replaced = await waitForFile(pageFile, function (text) {
            return text.indexOf("incoming.png") !== -1;
        });
        await shot(page, "06-image.png");
        if (replaced.indexOf("incoming.png") === -1) {
            throw new Error("The image address was not saved");
        }
        record("Replace image saved the new picture", true, "");

        const alt = frame.locator("label", { hasText: "Alt text" }).locator("input");
        await alt.fill("Front porch");
        await alt.press("Enter");
        const described = await waitForFile(pageFile, function (text) {
            return text.indexOf("Front porch") !== -1;
        });
        await shot(page, "07-alt.png");
        if (described.indexOf("Front porch") === -1) {
            throw new Error("The alt text was not saved");
        }
        record("Alt text was saved", true, "");

        await page.route("**/api.github.com/repos/stevel4857/phoenix/releases**", function (route) {
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify([{
                    tag_name: "visual-edit-windows-9999",
                    draft: false,
                    assets: [{
                        name: "Phoenix-setup.exe",
                        browser_download_url: "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/Phoenix-setup.exe"
                    }]
                }])
            });
        });
        await page.locator("#help-menu > a").click();
        await page.locator("#help-menu a.menuAnchor", { hasText: "Check for Updates" }).click();
        await page.getByText("A new version of Phoenix is ready").waitFor({ timeout: 20000 });
        await shot(page, "08-update-notice.png");
        await page.getByRole("button", { name: "Later", exact: true }).click();
        record("A newer build shows the update notice", true, "");
        exitCode = 0;
    } finally {
        writeSummary(exitCode);
        if (browser) {
            await browser.close().catch(function () {});
        }
        if (child.pid) {
            spawn("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" });
        }
    }
    process.exit(exitCode);
}

main().catch(function (err) {
    console.error(err);
    record("Desktop test", false, err && err.message ? err.message : String(err));
    writeSummary(1);
    process.exit(1);
});
