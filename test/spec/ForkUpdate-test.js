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
    const sums = {
        name: "SHA256SUMS.txt",
        browser_download_url: "https://github.com/stevel4857/phoenix/releases/download/visual-edit-windows-12/SHA256SUMS.txt"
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
                    assets: [setup, sums]
                },
                {
                    tag_name: "visual-edit-windows-9",
                    draft: false,
                    assets: [setup, sums]
                },
                {
                    tag_name: "visual-edit-windows-11",
                    draft: true,
                    assets: [setup, sums]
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

        it("does not offer an older build or a tag that is not only digits", function () {
            const releases = [{
                tag_name: "visual-edit-windows-8",
                draft: false,
                assets: [setup, sums]
            }, {
                tag_name: "visual-edit-windows-12-extra",
                draft: false,
                assets: [setup, sums]
            }];
            expect(ForkUpdateCheck.pickNewerRelease(8, releases)).toBeNull();
            expect(ForkUpdateCheck.buildFromTag("visual-edit-windows-12-extra")).toBe(0);
            expect(ForkUpdateCheck.pickNewerRelease(4, releases).build).toBe(8);
        });

        it("refuses a setup that is not on this fork", function () {
            const releases = [{
                tag_name: "visual-edit-windows-30",
                draft: false,
                assets: [{
                    name: "Phoenix-setup.exe",
                    browser_download_url: "https://objects.githubusercontent.com/Phoenix-setup.exe"
                }, sums]
            }, {
                tag_name: "visual-edit-windows-31",
                draft: false,
                assets: [{
                    name: "Phoenix-setup.exe",
                    browser_download_url: "https://user@github.com/stevel4857/phoenix/releases/download/visual-edit-windows-31/Phoenix-setup.exe"
                }, sums]
            }];
            const review = ForkUpdateCheck.reviewReleases(1, releases);
            expect(review.release).toBeNull();
            expect(review.problem).toBe("host");
            expect(ForkUpdateCheck.isAllowedFinalUrl(
                setup.browser_download_url,
                "https://release-assets.githubusercontent.com/github-production-release-asset/file"
            )).toBe(true);
            expect(ForkUpdateCheck.isAllowedFinalUrl(
                setup.browser_download_url,
                "https://evil.example/Phoenix-setup.exe"
            )).toBe(false);
        });

        it("refuses a setup that has no checksum on this fork", function () {
            const releases = [{
                tag_name: "visual-edit-windows-40",
                draft: false,
                assets: [setup]
            }];
            const review = ForkUpdateCheck.reviewReleases(1, releases);
            expect(review.release).toBeNull();
            expect(review.problem).toBe("checksum");
        });

        it("matches a checksum only when the digest is the same", function () {
            const text = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Phoenix-setup.exe\n";
            const expected = ForkUpdateCheck.parseChecksumFile(text, "Phoenix-setup.exe");
            const other = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
            expect(ForkUpdateCheck.hashesEqual(expected, expected)).toBe(true);
            expect(ForkUpdateCheck.hashesEqual(expected, other)).toBe(false);
            expect(ForkUpdateCheck.hashesEqual(expected, "short")).toBe(false);
            expect(ForkUpdateCheck.parseChecksumFile(text, "other.exe")).toBe("");
        });
    });
});
