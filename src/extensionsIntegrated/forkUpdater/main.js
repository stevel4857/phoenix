/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * Looks for a newer Windows setup of this fork on GitHub Releases.
 * The official Phoenix update feed is not used while this is active.
 */
/*global brackets */

define(function (require, exports, module) {


    const CommandManager = require("command/CommandManager");
    const Commands = require("command/Commands");
    const DefaultDialogs = require("widgets/DefaultDialogs");
    const Dialogs = require("widgets/Dialogs");
    const ForkUpdateCheck = require("utils/ForkUpdateCheck");
    const Menus = require("command/Menus");
    const ProjectManager = require("project/ProjectManager");
    const StringUtils = require("utils/StringUtils");
    const Strings = require("strings");

    const RELEASES_URL = "https://api.github.com/repos/stevel4857/phoenix/releases?per_page=20";
    const RELEASE_PAGE = "https://github.com/stevel4857/phoenix/releases";
    const DISMISS_KEY = "forkUpdateLater";
    const DAY_MS = 24 * 60 * 60 * 1000;

    let localBuild = 0;
    let checking = false;
    let started = false;

    /**
     * @return {Promise<?{channel: string, build: number}>}
     */
    function readLocalBuild() {
        const urls = ["fork-build.json", "src/fork-build.json"];
        let index = 0;
        function next() {
            if (index >= urls.length) {
                return Promise.resolve(null);
            }
            const url = urls[index];
            index++;
            return fetch(url).then(function (response) {
                if (!response.ok) {
                    return next();
                }
                return response.json();
            }).catch(function () {
                return next();
            });
        }
        return next();
    }

    /**
     * True when this installed copy must not use the official Phoenix update feed.
     * @return {Promise<boolean>}
     */
    function shouldReplaceOfficialUpdater() {
        return readLocalBuild().then(function (info) {
            if (ForkUpdateCheck.isForkBuild(info)) {
                localBuild = info.build;
                return true;
            }
            return false;
        });
    }

    /**
     * @return {boolean}
     */
    function dismissedUntilNextLaunch() {
        try {
            return sessionStorage.getItem(DISMISS_KEY) === "1";
        } catch (err) {
            return false;
        }
    }

    function dismissUntilNextLaunch() {
        try {
            sessionStorage.setItem(DISMISS_KEY, "1");
        } catch (err) {
            // The notice can still be closed. The next launch will ask again.
        }
    }

    /**
     * @return {Promise<{release: ?object, problem: string}>}
     */
    function findNewerRelease() {
        return fetch(RELEASES_URL, {
            headers: { Accept: "application/vnd.github+json" },
            cache: "no-store"
        }).then(function (response) {
            const finalUrl = response.url || RELEASES_URL;
            let host = "";
            try {
                host = new URL(finalUrl).hostname;
            } catch (err) {
                host = "";
            }
            if (!response.ok || host !== "api.github.com") {
                return null;
            }
            return response.json();
        }).then(function (releases) {
            if (!Array.isArray(releases)) {
                return { release: null, problem: "" };
            }
            return ForkUpdateCheck.reviewReleases(localBuild, releases);
        });
    }

    /**
     * The release file is served from GitHub's file host. A page request cannot
     * read that host, so the desktop shell downloads it and starts the installer.
     * @param {string} command
     * @param {object} args
     * @return {Promise<*>}
     */
    function tauriInvoke(command, args) {
        if (!window.__TAURI__ || !window.__TAURI__.invoke) {
            return Promise.reject(new Error("download"));
        }
        return window.__TAURI__.invoke(command, args);
    }

    /**
     * @param {*} err
     * @return {string}
     */
    function kindFrom(err) {
        const message = typeof err === "string" ? err : (err && err.message ? String(err.message) : "");
        if (message === "host" || message === "checksum" || message === "launch") {
            return message;
        }
        if (message.indexOf("launch ") === 0) {
            return "launch";
        }
        return "download";
    }

    /**
     * @param {string} kind
     * @return {string}
     */
    function failureMessage(kind) {
        if (kind === "host") {
            return Strings.FORK_UPDATE_UNTRUSTED;
        }
        if (kind === "checksum") {
            return Strings.FORK_UPDATE_CHECKSUM;
        }
        if (kind === "launch") {
            return Strings.FORK_UPDATE_LAUNCH;
        }
        return Strings.FORK_UPDATE_FAILED;
    }

    /**
     * @param {string} kind
     * @return {string}
     */
    function problemHtml(kind) {
        return "<p>" + failureMessage(kind) + "</p><p>" + Strings.FORK_UPDATE_RELEASE_HELP +
            " <a class=\"ph-fork-release-link\" href=\"" + RELEASE_PAGE + "\">" + RELEASE_PAGE + "</a></p>";
    }

    /**
     * @param {jQuery} root
     */
    function bindReleaseLink(root) {
        root.find("a.ph-fork-release-link").on("click", function (event) {
            event.preventDefault();
            if (!window.__TAURI__ || !window.__TAURI__.shell || !window.__TAURI__.shell.open) {
                return;
            }
            window.__TAURI__.shell.open(RELEASE_PAGE).catch(function (err) {
                console.error("Could not open the release page", err);
            });
        });
    }

    /**
     * @param {Dialog} dialog
     * @param {string} html
     */
    function setDialogHtml(dialog, html) {
        dialog.getElement().find(".dialog-message").html(html);
    }

    /**
     * @param {number} received
     * @param {number} total
     * @return {string}
     */
    function progressHtml(received, total) {
        const got = Number(received) || 0;
        const all = Number(total) || 0;
        if (all <= 0) {
            return "<p>" + Strings.FORK_UPDATE_DOWNLOADING + "</p>";
        }
        let receivedMb = Math.floor(got / 1048576);
        const totalMb = Math.max(1, Math.round(all / 1048576));
        if (got > 0 && receivedMb < 1) {
            receivedMb = 1;
        }
        if (got >= all) {
            receivedMb = totalMb;
        }
        return "<p>" + StringUtils.format(Strings.FORK_UPDATE_PROGRESS, receivedMb, totalMb) + "</p>";
    }

    /**
     * @param {Dialog} dialog
     * @return {Promise<?function()>}
     */
    function watchProgress(dialog) {
        const events = window.__TAURI__ && window.__TAURI__.event;
        if (!events || !events.listen) {
            return Promise.resolve(null);
        }
        return events.listen("fork-update-progress", function (event) {
            const payload = event && event.payload ? event.payload : {};
            setDialogHtml(dialog, progressHtml(payload.received, payload.total));
        }).catch(function () {
            return null;
        });
    }

    /**
     * @return {Promise<string>}
     */
    function desktopTempDir() {
        const pathApi = window.__TAURI__ && window.__TAURI__.path;
        const readers = pathApi ? [pathApi.tempDir, pathApi.cacheDir, pathApi.appLocalDataDir] : [];
        function next(index) {
            if (index >= readers.length || !readers[index]) {
                return Promise.reject(new Error("download"));
            }
            return Promise.resolve().then(function () {
                return readers[index].call(pathApi);
            }).then(function (dir) {
                if (!dir) {
                    return next(index + 1);
                }
                return dir;
            }, function () {
                return next(index + 1);
            });
        }
        return next(0);
    }

    /**
     * @param {string} tempDir
     * @param {number} build
     * @return {string}
     */
    function installerPath(tempDir, build) {
        let folder = String(tempDir || "");
        if (folder.indexOf("\\\\?\\") === 0) {
            folder = folder.slice(4);
        }
        folder = folder.replace(/[\\/]+$/, "");
        const sep = folder.indexOf("\\") !== -1 ? "\\" : "/";
        return folder + sep + "PhoenixForkSetup-" + build + ".exe";
    }

    /**
     * Keep the notice on screen and explain what failed. The release page is the way out.
     * @param {Dialog} dialog
     * @param {string} kind
     */
    function showFailure(dialog, kind) {
        const root = dialog.getElement();
        root.find(".dialog-message").html(problemHtml(kind));
        const footer = root.find(".modal-footer");
        footer.empty();
        footer.append(
            "<button class=\"dialog-button btn " + Dialogs.DIALOG_BTN_CLASS_PRIMARY +
            "\" data-button-id=\"ok\">" + Strings.OK + "</button>"
        );
        footer.show();
        bindReleaseLink(root);
        root.one("click", ".dialog-button", function () {
            dialog.close();
        });
    }

    /**
     * @param {string} kind
     * @return {Dialog}
     */
    function showProblem(kind) {
        const dialog = Dialogs.showModalDialog(
            DefaultDialogs.DIALOG_ID_INFO,
            Strings.FORK_UPDATE_TITLE,
            problemHtml(kind),
            [{
                className: Dialogs.DIALOG_BTN_CLASS_PRIMARY,
                id: Dialogs.DIALOG_BTN_OK,
                text: Strings.OK
            }]
        );
        bindReleaseLink(dialog.getElement());
        return dialog;
    }

    /**
     * Download the setup, check it, start it, then close Phoenix.
     * The same notice stays open so a failure cannot disappear.
     * @param {{url: string, build: number, name: string, checksumUrl: string}} release
     * @param {Dialog} dialog
     * @return {Promise<void>}
     */
    function downloadAndInstall(release, dialog) {
        let setupPath = "";
        let stopProgress = null;
        setDialogHtml(dialog, "<p>" + Strings.FORK_UPDATE_DOWNLOADING + "</p>");
        return watchProgress(dialog).then(function (stop) {
            stopProgress = stop;
            if (!release.checksumUrl || !ForkUpdateCheck.isRepoAssetUrl(release.checksumUrl)) {
                throw new Error("checksum");
            }
            if (!ForkUpdateCheck.isRepoAssetUrl(release.url)) {
                throw new Error("host");
            }
            return tauriInvoke("download_fork_text", { url: release.checksumUrl });
        }).then(function (text) {
            const expected = ForkUpdateCheck.parseChecksumFile(String(text || ""), release.name);
            if (!expected) {
                throw new Error("checksum");
            }
            return desktopTempDir().then(function (tempDir) {
                setupPath = installerPath(tempDir, release.build);
                return tauriInvoke("download_fork_setup", {
                    url: release.url,
                    dest: setupPath
                }).then(function (actual) {
                    if (!ForkUpdateCheck.hashesEqual(expected, String(actual || "").trim())) {
                        throw new Error("checksum");
                    }
                });
            });
        }).then(function () {
            return tauriInvoke("launch_fork_setup", { path: setupPath }).catch(function (err) {
                console.error("Fork installer did not start", err);
                throw new Error("launch");
            });
        }).then(function () {
            return new Promise(function (resolve) {
                window.setTimeout(resolve, 500);
            });
        }).then(function () {
            if (typeof stopProgress === "function") {
                stopProgress();
            }
            dialog.close();
            CommandManager.execute(Commands.FILE_QUIT);
        }).catch(function (err) {
            if (typeof stopProgress === "function") {
                stopProgress();
            }
            console.error("Fork update could not install", err);
            try {
                window.__phoenixLastUpdateError = typeof err === "string" ? err :
                    (err && (err.stack || err.message)) || String(err);
            } catch (ignore) {
                window.__phoenixLastUpdateError = "unknown";
            }
            if (setupPath && window.__TAURI__ && window.__TAURI__.fs && window.__TAURI__.fs.removeFile) {
                window.__TAURI__.fs.removeFile(setupPath).catch(function () {
                    // The notice still has to explain the failure when the file cannot be removed.
                });
            }
            showFailure(dialog, kindFrom(err));
        });
    }

    /**
     * @param {{build: number, url: string, name: string, checksumUrl: string}} release
     */
    function offer(release) {
        const buttons = [
            {
                className: Dialogs.DIALOG_BTN_CLASS_NORMAL,
                id: Dialogs.DIALOG_BTN_CANCEL,
                text: Strings.FORK_UPDATE_LATER
            },
            {
                className: Dialogs.DIALOG_BTN_CLASS_PRIMARY,
                id: Dialogs.DIALOG_BTN_OK,
                text: Strings.FORK_UPDATE_INSTALL
            }
        ];
        const dialog = Dialogs.showModalDialog(
            DefaultDialogs.DIALOG_ID_INFO,
            Strings.FORK_UPDATE_TITLE,
            "<p>" + Strings.FORK_UPDATE_MESSAGE + "</p>",
            buttons,
            false
        );
        dialog.getElement().one("buttonClick", function (event, buttonId) {
            if (buttonId !== Dialogs.DIALOG_BTN_OK) {
                dialog.close();
                dismissUntilNextLaunch();
                return;
            }
            dialog.getElement().find(".modal-footer").hide();
            downloadAndInstall(release, dialog);
        });
    }

    /**
     * @param {boolean} manual
     * @return {Promise<void>}
     */
    function check(manual) {
        if (checking) {
            return Promise.resolve();
        }
        if (!manual && dismissedUntilNextLaunch()) {
            return Promise.resolve();
        }
        checking = true;
        return findNewerRelease().then(function (review) {
            checking = false;
            if (review && review.release) {
                if (!manual && dismissedUntilNextLaunch()) {
                    return;
                }
                offer(review.release);
                return;
            }
            if (!manual) {
                return;
            }
            if (review && review.problem === "host") {
                showProblem("host");
                return;
            }
            if (review && review.problem === "checksum") {
                showProblem("checksum");
                return;
            }
            Dialogs.showInfoDialog(
                Strings.FORK_CHECK_FOR_UPDATES,
                "<p>" + StringUtils.format(Strings.FORK_UPDATE_CURRENT, localBuild) + "</p>"
            );
        }).catch(function (err) {
            checking = false;
            console.error("Fork update check failed", err);
            if (manual) {
                showProblem("download");
            }
        });
    }

    /**
     * @param {string} filePath
     * @return {string}
     */
    function virtualPathFor(filePath) {
        const value = String(filePath || "");
        if (!value || value.charAt(0) === "/") {
            return value;
        }
        if (window.Phoenix && Phoenix.VFS && Phoenix.VFS.getTauriVirtualPath) {
            try {
                return Phoenix.VFS.getTauriVirtualPath(value);
            } catch (err) {
                return value;
            }
        }
        return value;
    }

    /**
     * @param {Array.<string>} args
     * @return {Array.<string>}
     */
    function markerPaths(args) {
        const paths = [];
        const list = args || [];
        for (let i = 0; i < list.length; i++) {
            const folder = String(list[i] || "").replace(/[\\/]+$/, "");
            if (!folder || /\.exe$/i.test(folder)) {
                continue;
            }
            paths.push(folder + "/.visual-edit-e2e");
        }
        const root = ProjectManager.getProjectRoot();
        if (root && root.fullPath) {
            paths.push(String(root.fullPath).replace(/[\\/]+$/, "") + "/.visual-edit-e2e");
        }
        return paths;
    }

    /**
     * @param {Array.<string>} paths
     * @param {number} index
     * @return {Promise<boolean>}
     */
    function markerExists(paths, index) {
        if (!window.Phoenix || !Phoenix.VFS || index >= paths.length) {
            return Promise.resolve(false);
        }
        return new Promise(function (resolve) {
            Phoenix.VFS.fs.stat(virtualPathFor(paths[index]), function (err) {
                resolve(!err);
            });
        }).then(function (found) {
            return found || markerExists(paths, index + 1);
        });
    }

    /**
     * @return {Promise<boolean>}
     */
    function launchedForDesktopTest() {
        if (!window.Phoenix || !Phoenix.app || !Phoenix.app.getCommandLineArgs) {
            return Promise.resolve(false);
        }
        return Phoenix.app.getCommandLineArgs().then(function (cli) {
            const args = (cli && cli.args) || [];
            return markerExists(markerPaths(args), 0);
        }, function () {
            return markerExists(markerPaths([]), 0);
        });
    }

    /**
     * Start the fork update check. Official Phoenix updates must already be skipped.
     * A desktop test launch waits for Check for Updates so it can supply a fake release first.
     */
    function start() {
        if (started || brackets.platform !== "win" || !window.__TAURI__) {
            return;
        }
        started = true;
        CommandManager.register(Strings.FORK_CHECK_FOR_UPDATES, Commands.HELP_CHECK_UPDATES, function () {
            check(true);
        }, { supportsDesignMode: true });
        const helpMenu = Menus.getMenu(Menus.AppMenuBar.HELP_MENU);
        if (helpMenu) {
            helpMenu.addMenuItem(Commands.HELP_CHECK_UPDATES, "", Menus.AFTER, Commands.HELP_GET_INVOLVED);
        }
        launchedForDesktopTest().then(function (desktopTest) {
            if (desktopTest) {
                return;
            }
            check(false);
            window.setInterval(function () {
                check(false);
            }, DAY_MS);
        });
    }

    exports.shouldReplaceOfficialUpdater = shouldReplaceOfficialUpdater;
    exports.start = start;
});
