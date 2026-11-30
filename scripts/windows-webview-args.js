/*
 * Prepares the cloned desktop shell so a test can attach to the window.
 *
 * The shell normally puts WebView flags in an environment variable. An
 * elevated process, which GitHub runners are, ignores that variable and
 * also skips the registry while the variable is set. The same flags are
 * passed through the WebView API instead, and the variable is left unset
 * so the test machine policy can add a debug port. The port is not put
 * in the app.
 *
 * Usage: node scripts/windows-webview-args.js tauri.conf.json main.rs
 */
const fs = require("fs");

const configPath = process.argv[2];
const mainPath = process.argv[3];
const flags = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,IsolateSandboxedIframes";

if (!configPath || !mainPath) {
    console.error("Pass tauri.conf.json and src/main.rs");
    process.exit(1);
}

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const windows = config.tauri && config.tauri.windows;
if (!windows || !windows.length) {
    console.error("No desktop windows were found in " + configPath);
    process.exit(1);
}
windows.forEach(function (win) {
    const current = win.additionalBrowserArgs ? String(win.additionalBrowserArgs) : "";
    if (current.indexOf("IsolateSandboxedIframes") === -1) {
        win.additionalBrowserArgs = (current + " " + flags).trim();
    }
});
fs.writeFileSync(configPath, JSON.stringify(config, null, 4) + "\n");

const marker = "env::set_var(WEBVIEW2_ARGS_ENV, browser_args);";
let main = fs.readFileSync(mainPath, "utf8");
if (main.indexOf(marker) === -1) {
    console.error("The desktop shell no longer sets WebView arguments where this step expects");
    process.exit(1);
}
main = main.replace(marker, "let _keep_webview_args = browser_args;");
fs.writeFileSync(mainPath, main);
console.log("WebView flags now go through the API, and the environment variable is left unset");
