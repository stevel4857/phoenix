/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 */

/*global describe, it, expect */
/*unittests: Fork Update*/

define(function (require, exports, module) {


    const ForkUpdateCheck = require("utils/ForkUpdateCheck");

    const setup = {
        name: "Phoenix Code Experimental Build_5.5.11_x64-setup.exe",
        browser_download_url: "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-12/setup.exe"
    };

    describe("unit:Fork Update", function () {
        it("treats a stamped fork copy as the one that skips official updates", function () {
            expect(ForkUpdateCheck.isForkBuild({ channel: "stevel4857-phoenix", build: 4 })).toBe(true);
            expect(ForkUpdateCheck.isForkBuild({ channel: "stevel4857-phoenix", build: 0 })).toBe(false);
            expect(ForkUpdateCheck.isForkBuild({ channel: "other", build: 4 })).toBe(false);
            expect(ForkUpdateCheck.isForkBuild(null)).toBe(false);
        });

        it("reads the build number from the release tag", function () {
            expect(ForkUpdateCheck.buildFromTag("visual-edit-windows-12")).toBe(12);
            expect(ForkUpdateCheck.buildFromTag("v5.5.11")).toBe(0);
            expect(ForkUpdateCheck.buildFromTag("visual-edit-windows-")).toBe(0);
        });

        it("chooses a newer Windows setup and ignores the installed build", function () {
            const releases = [
                {
                    tag_name: "visual-edit-windows-3",
                    draft: false,
                    assets: [setup]
                },
                {
                    tag_name: "visual-edit-windows-9",
                    draft: false,
                    assets: [setup]
                },
                {
                    tag_name: "visual-edit-windows-11",
                    draft: true,
                    assets: [setup]
                }
            ];
            const newer = ForkUpdateCheck.pickNewerRelease(4, releases);
            expect(newer.build).toBe(9);
            expect(newer.url).toBe(setup.browser_download_url);
            expect(ForkUpdateCheck.pickNewerRelease(9, releases)).toBeNull();
        });

        it("ignores a release that does not include a setup program", function () {
            const releases = [{
                tag_name: "visual-edit-windows-20",
                draft: false,
                assets: [{
                    name: "notes.txt",
                    browser_download_url: "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-20/notes.txt"
                }]
            }];
            expect(ForkUpdateCheck.pickNewerRelease(1, releases)).toBeNull();
        });

        it("does not accept a download that is not on GitHub", function () {
            const releases = [{
                tag_name: "visual-edit-windows-20",
                draft: false,
                assets: [{
                    name: "Phoenix-setup.exe",
                    browser_download_url: "https://updates.phcode.io/Phoenix-setup.exe"
                }]
            }];
            expect(ForkUpdateCheck.pickNewerRelease(1, releases)).toBeNull();
        });
    });
});
