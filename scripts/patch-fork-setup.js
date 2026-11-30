/*
 * Teaches the cloned desktop shell how to download and start this fork's installer.
 * A page request cannot read GitHub's file host, and opening an exe through the
 * shell breaks when the path has a space. These commands do both inside the app.
 *
 * Usage: node scripts/patch-fork-setup.js path/to/main.rs path/to/Cargo.toml
 */
const fs = require("fs");
const path = require("path");

const mainPath = process.argv[2];
const cargoPath = process.argv[3];
if (!mainPath || !cargoPath) {
    console.error("Pass main.rs and Cargo.toml");
    process.exit(1);
}

const rustPath = path.join(__dirname, "fork-setup-command.rs");
const rust = fs.readFileSync(rustPath, "utf8");
let main = fs.readFileSync(mainPath, "utf8");
if (main.indexOf("fn download_fork_setup") === -1) {
    const marker = "fn main() {";
    const at = main.indexOf(marker);
    if (at === -1) {
        console.error("Could not find fn main in " + mainPath);
        process.exit(1);
    }
    main = main.slice(0, at) + rust + "\n" + main.slice(at);
}
const handler = "tauri::generate_handler![";
if (main.indexOf("download_fork_setup,") === -1) {
    const at = main.indexOf(handler);
    if (at === -1) {
        console.error("Could not find the command list in " + mainPath);
        process.exit(1);
    }
    const insertAt = at + handler.length;
    main = main.slice(0, insertAt) +
        "\n            download_fork_text, download_fork_setup, launch_fork_setup, check_fork_asset, fork_temp_dir," +
        main.slice(insertAt);
}
fs.writeFileSync(mainPath, main);

let cargo = fs.readFileSync(cargoPath, "utf8");
if (cargo.indexOf("\nsha2 ") === -1 && cargo.indexOf("\nsha2=") === -1) {
    const hexLine = cargo.match(/^hex\s*=.*$/m);
    if (!hexLine) {
        console.error("Could not find the hex dependency in " + cargoPath);
        process.exit(1);
    }
    cargo = cargo.replace(hexLine[0], hexLine[0] + "\nsha2 = \"=0.10.8\"");
    fs.writeFileSync(cargoPath, cargo);
}
console.log("The desktop shell can download and start this fork's installer");
