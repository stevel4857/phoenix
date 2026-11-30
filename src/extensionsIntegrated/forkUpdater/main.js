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
    const Strings = require("strings");

    const RELEASES_URL = "https://api.github.com/repos/stevel4857/phoenix/releases?per_page=20";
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
     * @return {Promise<?{build: number, url: string, name: string}>}
     */
    function findNewerRelease() {
        return fetch(RELEASES_URL, {
            headers: { Accept: "application/vnd.github+json" }
        }).then(function (response) {
            if (!response.ok) {
                return null;
            }
            return response.json();
        }).then(function (releases) {
            if (!releases) {
                return null;
            }
            return ForkUpdateCheck.pickNewerRelease(localBuild, releases);
        });
    }

    /**
     * @param {string} platformPath
     * @param {ArrayBuffer} bytes
     * @return {Promise<void>}
     */
    function writeInstaller(platformPath, bytes) {
        const data = new Uint8Array(bytes);
        return window.__TAURI__.fs.writeBinaryFile(platformPath, data);
    }

    /**
     * @param {{url: string, build: number}} release
     * @return {Promise<void>}
     */
    function downloadAndInstall(release) {
        const dialog = Dialogs.showModalDialog(
            DefaultDialogs.DIALOG_ID_INFO,
            Strings.FORK_UPDATE_TITLE,
            "<p>" + Strings.FORK_UPDATE_DOWNLOADING + "</p>",
            [],
            false
        );
        return fetch(release.url).then(function (response) {
            if (!response.ok) {
                throw new Error("download");
            }
            return response.arrayBuffer();
        }).then(function (bytes) {
            return window.__TAURI__.path.tempDir().then(function (tempDir) {
                const folder = String(tempDir).replace(/[\\/]+$/, "");
                const sep = folder.indexOf("\\") !== -1 ? "\\" : "/";
                const platformPath = folder + sep + "PhoenixForkSetup-" + release.build + ".exe";
                return writeInstaller(platformPath, bytes).then(function () {
                    return window.__TAURI__.shell.open(platformPath);
                });
            });
        }).then(function () {
            dialog.close();
            CommandManager.execute(Commands.FILE_QUIT);
        }).catch(function (err) {
            console.error("Fork update could not install", err);
            dialog.close();
            Dialogs.showInfoDialog(Strings.FORK_UPDATE_TITLE, Strings.FORK_UPDATE_FAILED);
        });
    }

    /**
     * @param {{build: number, url: string, name: string}} release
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
        Dialogs.showModalDialog(
            DefaultDialogs.DIALOG_ID_INFO,
            Strings.FORK_UPDATE_TITLE,
            "<p>" + Strings.FORK_UPDATE_MESSAGE + "</p>",
            buttons
        ).done(function (choice) {
            if (choice !== Dialogs.DIALOG_BTN_OK) {
                dismissUntilNextLaunch();
                return;
            }
            downloadAndInstall(release);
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
        return findNewerRelease().then(function (release) {
            checking = false;
            if (!release) {
                if (manual) {
                    Dialogs.showInfoDialog(Strings.FORK_UPDATE_TITLE, Strings.FORK_UPDATE_CURRENT);
                }
                return;
            }
            if (!manual && dismissedUntilNextLaunch()) {
                return;
            }
            offer(release);
        }).catch(function (err) {
            checking = false;
            console.error("Fork update check failed", err);
            if (manual) {
                Dialogs.showInfoDialog(Strings.FORK_UPDATE_TITLE, Strings.FORK_UPDATE_FAILED);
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
        CommandManager.register(Strings.CMD_CHECK_FOR_UPDATE, Commands.HELP_CHECK_UPDATES, function () {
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
