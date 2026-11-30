/*
 * Drives the built Windows desktop app through Visual Edit.
 * tauri-driver launches Phoenix and exposes it to WebDriver.
 */
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Builder, By, Key, until } = require("selenium-webdriver");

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
 * @param {string=} detail
 */
function record(name, ok, detail) {
    steps.push({ name: name, ok: ok, detail: detail || "" });
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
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
 * Edge writes DevToolsActivePort inside EBWebView, then looks beside that folder.
 * @param {string} folder
 */
function hoistDevToolsPort(folder) {
    if (!folder || !fs.existsSync(folder)) {
        return;
    }
    const stack = [folder];
    while (stack.length) {
        const current = stack.pop();
        let entries = [];
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        } catch (err) {
            continue;
        }
        entries.forEach(function (entry) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(full);
                return;
            }
            if (entry.name !== "DevToolsActivePort") {
                return;
            }
            const parentName = path.basename(current).toLowerCase();
            if (parentName !== "ebwebview") {
                return;
            }
            const dest = path.join(path.dirname(current), "DevToolsActivePort");
            if (!fs.existsSync(dest)) {
                fs.copyFileSync(full, dest);
                console.log("Copied DevToolsActivePort to " + dest);
            }
        });
    }
}

/**
 * @param {string} userData
 */
function hoistKnownPorts(userData) {
    hoistDevToolsPort(userData);
    let entries = [];
    try {
        entries = fs.readdirSync(os.tmpdir(), { withFileTypes: true });
    } catch (err) {
        return;
    }
    entries.forEach(function (entry) {
        if (!entry.isDirectory()) {
            return;
        }
        const name = entry.name.toLowerCase();
        if (name.indexOf("scoped_dir") === 0 || name.indexOf("edge") !== -1 ||
                name.indexOf("webview") !== -1) {
            hoistDevToolsPort(path.join(os.tmpdir(), entry.name));
        }
    });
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
 * @param {import('selenium-webdriver').WebDriver} driver
 * @param {string} name
 */
async function shot(driver, name) {
    fs.mkdirSync(shotDir, { recursive: true });
    const image = await driver.takeScreenshot();
    fs.writeFileSync(path.join(shotDir, name), Buffer.from(image, "base64"));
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
 * @param {import('selenium-webdriver').WebDriver} driver
 */
async function dismissNotices(driver) {
    const skips = await driver.findElements(By.css("button.visual-edit-setup-skip"));
    if (skips.length) {
        await skips[0].click();
        await sleep(400);
    }
    await driver.executeScript(function () {
        const popup = document.querySelector("#healthdata-firstlaunch-popup");
        if (popup) {
            popup.remove();
        }
    });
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
    const launchExe = path.join(path.dirname(exePath), "PhoenixCode.exe");
    fs.copyFileSync(exePath, launchExe);
    const userData = path.join(work, "webview-data");
    fs.mkdirSync(userData, { recursive: true });
    console.log("Launching " + launchExe);
    console.log("Project " + work);

    const tauriDriver = spawn("tauri-driver", [], { stdio: "inherit" });
    await sleep(1500);
    let driver = null;
    let exitCode = 1;
    const portCopy = setInterval(function () {
        hoistKnownPorts(userData);
    }, 200);
    try {
        driver = await new Builder()
            .usingServer("http://127.0.0.1:4444/")
            .withCapabilities({
                browserName: "wry",
                "tauri:options": {
                    application: launchExe,
                    args: [work],
                    // tauri-driver 0.1.5 turns a missing value into null, and Edge
                    // rejects that. An empty object is a valid WebView2 option.
                    // userDataFolder lets this test move the debug port file.
                    webviewOptions: {
                        userDataFolder: userData
                    }
                }
            })
            .build();
        clearInterval(portCopy);
        try {
            await driver.manage().window().setRect({ x: 0, y: 0, width: 1440, height: 900 });
        } catch (err) {
            console.log("Window size was left at the default");
        }
        await driver.wait(until.elementLocated(By.css("#project-files-container")), 90000);
        await dismissNotices(driver);
        await sleep(1000);
        await dismissNotices(driver);
        await shot(driver, "01-opened.png");
        record("Phoenix opened the sample folder", true, "");

        const fileLink = await driver.wait(
            until.elementLocated(By.xpath("//div[@id='project-files-container']//a[contains(.,'index.html')]")),
            30000
        );
        await fileLink.click();
        await driver.findElement(By.css("#toolbar-go-live")).click();
        const preview = await driver.wait(until.elementLocated(By.css("#panel-live-preview-frame")), 30000);
        await driver.switchTo().frame(preview);
        await driver.wait(until.elementLocated(By.css("#sale")), 90000);
        await driver.switchTo().defaultContent();
        await driver.findElement(By.css("#visualEditToggleButton")).click();
        await driver.switchTo().frame(preview);
        await driver.wait(until.elementLocated(By.css(".ph-visual-edit-mode")), 20000);
        await driver.switchTo().defaultContent();
        await shot(driver, "02-preview.png");
        record("Live Preview and Visual Edit are on", true, "");

        await driver.switchTo().frame(preview);
        await driver.findElement(By.css("#sale")).click();
        await driver.wait(until.elementLocated(By.xpath("//button[normalize-space()='Edit text']")), 15000);
        const layout = await driver.executeScript(function () {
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
        await driver.switchTo().defaultContent();
        await shot(driver, "03-selected.png");
        if (layout.covers || layout.barHidden) {
            throw new Error("The toolbar covers the heading or is hidden: " + JSON.stringify(layout));
        }
        if (layout.marginPointer !== "none") {
            throw new Error("The margin outline can block clicks");
        }
        record("The selection chrome does not cover the heading", true, "");

        await driver.switchTo().frame(preview);
        const heading = await driver.findElement(By.css("#sale"));
        await driver.findElement(By.xpath("//button[normalize-space()='Edit text']")).click();
        await heading.click();
        await heading.sendKeys(Key.CONTROL, "a");
        await heading.sendKeys("Land and homes");
        await heading.sendKeys(Key.ENTER);
        const edited = await waitForFile(pageFile, function (text) {
            return text.indexOf("Land and homes") !== -1;
        });
        await driver.switchTo().defaultContent();
        await shot(driver, "04-text-edited.png");
        if (edited.indexOf("Land and homes") === -1) {
            throw new Error("The heading text was not saved");
        }
        record("Typing changed the heading in the file", true, "");

        await driver.switchTo().frame(preview);
        await driver.findElement(By.css("#card-b")).click();
        const handle = await driver.findElement(By.xpath("//button[normalize-space()='Drag']"));
        const card = await driver.findElement(By.css("#card-a"));
        await driver.actions({ async: true })
            .move({ origin: handle })
            .press()
            .move({ origin: card, x: 20, y: 6 })
            .release()
            .perform();
        const moved = await waitForFile(pageFile, function (text) {
            return text.indexOf('id="card-b"') !== -1 &&
                text.indexOf('id="card-b"') < text.indexOf('id="card-a"');
        });
        await driver.switchTo().defaultContent();
        await shot(driver, "05-dragged.png");
        if (moved.indexOf('id="card-b"') > moved.indexOf('id="card-a"')) {
            throw new Error("The card order was not saved");
        }
        record("Drag saved the new card order", true, "");

        await driver.switchTo().frame(preview);
        await driver.findElement(By.css("#hero")).click();
        await driver.findElement(By.xpath("//button[normalize-space()='Replace image']")).click();
        const replaced = await waitForFile(pageFile, function (text) {
            return text.indexOf("incoming.png") !== -1;
        });
        await driver.switchTo().defaultContent();
        await shot(driver, "06-image.png");
        if (replaced.indexOf("incoming.png") === -1) {
            throw new Error("The image address was not saved");
        }
        record("Replace image saved the new picture", true, "");

        await driver.switchTo().frame(preview);
        const alt = await driver.findElement(By.xpath("//label[contains(.,'Alt text')]//input"));
        await alt.clear();
        await alt.sendKeys("Front porch", Key.ENTER);
        const described = await waitForFile(pageFile, function (text) {
            return text.indexOf("Front porch") !== -1;
        });
        await driver.switchTo().defaultContent();
        await shot(driver, "07-alt.png");
        if (described.indexOf("Front porch") === -1) {
            throw new Error("The alt text was not saved");
        }
        record("Alt text was saved", true, "");

        const helpShown = await driver.executeScript(function () {
            const item = document.querySelector("#help-menu");
            if (!item) {
                return false;
            }
            return getComputedStyle(item).display !== "none";
        });
        if (!helpShown) {
            await driver.findElement(By.css("#hamburger-menu .hamburger-toggle")).click();
            await sleep(300);
        }
        await driver.executeScript(function () {
            const original = window.fetch;
            window.fetch = function (url, options) {
                if (String(url).indexOf("api.github.com/repos/stevel4857/phoenix/releases") !== -1) {
                    const body = JSON.stringify([{
                        tag_name: "visual-edit-windows-9999",
                        draft: false,
                        assets: [{
                            name: "Phoenix-setup.exe",
                            browser_download_url: "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-9999/Phoenix-setup.exe"
                        }]
                    }]);
                    return Promise.resolve(new Response(body, {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }));
                }
                return original.call(window, url, options);
            };
        });
        await driver.findElement(By.css("#help-menu > a")).click();
        await driver.findElement(By.xpath("//li[@id='help-menu']//a[contains(.,'Check for Updates')]")).click();
        await driver.wait(until.elementLocated(By.xpath("//*[contains(.,'A new version of Phoenix is ready')]")), 20000);
        await shot(driver, "08-update-notice.png");
        await driver.findElement(By.xpath("//button[normalize-space()='Later']")).click();
        record("A newer build shows the update notice", true, "");
        exitCode = 0;
    } catch (err) {
        clearInterval(portCopy);
        console.error(err);
        hoistKnownPorts(userData);
        record("Desktop test", false, err && err.message ? err.message : String(err));
        if (driver) {
            await shot(driver, "99-failed.png").catch(function () {});
        }
    } finally {
        clearInterval(portCopy);
        writeSummary(exitCode);
        if (driver) {
            await driver.quit().catch(function () {});
        }
        spawn("taskkill", ["/F", "/IM", "tauri-driver.exe"], { stdio: "ignore" });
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
