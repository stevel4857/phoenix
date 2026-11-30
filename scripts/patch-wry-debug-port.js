/*
 * Teaches the desktop shell's WebView library to honor one extra argument
 * list when a test asks for it. The list is passed through the WebView API,
 * which an elevated Windows runner still honors. Nothing is added unless
 * PHOENIX_E2E_WEBVIEW_ARGS is set, so a normal launch does not open a port.
 *
 * Usage: node scripts/patch-wry-debug-port.js path/to/wry/src/webview/webview2/mod.rs
 */
const fs = require("fs");

const file = process.argv[2];
const marker = "encode_wide(pl_attrs.additional_browser_args.unwrap_or_else(|| {";
if (!file) {
    console.error("Pass the wry webview2 mod.rs path");
    process.exit(1);
}
let source = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
if (source.indexOf(marker) === -1) {
    console.error("The WebView library no longer builds browser arguments where this step expects");
    process.exit(1);
}
if (source.indexOf("PHOENIX_E2E_WEBVIEW_ARGS") !== -1) {
    console.log("WebView library already accepts the test argument list");
    process.exit(0);
}
const replacement = [
    "encode_wide({",
    "          let mut browser_arguments = pl_attrs.additional_browser_args.clone().unwrap_or_else(|| {"
].join("\n");
source = source.replace(marker, replacement);
const closeMarker = "\"--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection\".to_string()\n          }))";
const closeReplacement = [
    "\"--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection\".to_string()",
    "          });",
    "          if let Ok(extra) = std::env::var(\"PHOENIX_E2E_WEBVIEW_ARGS\") {",
    "            let extra = extra.trim();",
    "            if !extra.is_empty() {",
    "              browser_arguments.push(' ');",
    "              browser_arguments.push_str(extra);",
    "            }",
    "          }",
    "          browser_arguments",
    "        })"
].join("\n");
if (source.indexOf(closeMarker) === -1) {
    console.error("The WebView library default arguments were not found");
    process.exit(1);
}
source = source.replace(closeMarker, closeReplacement);
fs.writeFileSync(file, source);
console.log("WebView library will pass PHOENIX_E2E_WEBVIEW_ARGS through the API");
