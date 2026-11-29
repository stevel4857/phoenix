/*
 * Removes the Windows code-signing certificate from a phoenix-desktop
 * tauri.conf.json so a fork can build an unsigned installer.
 *
 * Usage: node scripts/unsign-desktop-config.js path/to/tauri.conf.json
 */
const fs = require("fs");

const file = process.argv[2];
if (!file) {
    console.error("Pass the path to tauri.conf.json");
    process.exit(1);
}

const config = JSON.parse(fs.readFileSync(file, "utf8"));
if (config.tauri && config.tauri.bundle && config.tauri.bundle.windows) {
    delete config.tauri.bundle.windows.certificateThumbprint;
}
if (config.tauri && config.tauri.updater) {
    config.tauri.updater.active = false;
}
fs.writeFileSync(file, JSON.stringify(config, null, 4) + "\n");
console.log("Removed Windows signing settings from " + file);
