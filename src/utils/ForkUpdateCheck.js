/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * Decides whether this copy of Phoenix should look for a newer Windows
 * setup on the stevel4857/phoenix GitHub releases, and which setup file
 * is newer than the one that is installed.
 */
define(function (require, exports, module) {


    const CHANNEL = "stevel4857-phoenix";
    const TAG_PREFIX = "visual-edit-windows-";
    const REPO_PATH = "/stevel4857/phoenix/";
    const CHECKSUM_NAME = "SHA256SUMS.txt";
    const CDN_HOSTS = [
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    ];

    /**
     * @param {string} url
     * @return {?URL}
     */
    function httpsUrl(url) {
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== "https:") {
                return null;
            }
            if (parsed.username || parsed.password) {
                return null;
            }
            if (parsed.port && parsed.port !== "443") {
                return null;
            }
            return parsed;
        } catch (err) {
            return null;
        }
    }

    /**
     * The setup file itself must be published on this fork.
     * @param {string} url
     * @return {boolean}
     */
    function isRepoAssetUrl(url) {
        const parsed = httpsUrl(url);
        if (!parsed || parsed.hostname !== "github.com") {
            return false;
        }
        return parsed.pathname.indexOf(REPO_PATH) === 0;
    }

    /**
     * GitHub's own file servers. Allowed only after a redirect from this fork.
     * @param {string} url
     * @return {boolean}
     */
    function isCdnUrl(url) {
        const parsed = httpsUrl(url);
        if (!parsed) {
            return false;
        }
        return CDN_HOSTS.indexOf(parsed.hostname) !== -1;
    }

    /**
     * @param {string} startUrl
     * @param {string} finalUrl
     * @return {boolean}
     */
    function isAllowedFinalUrl(startUrl, finalUrl) {
        if (!isRepoAssetUrl(startUrl)) {
            return false;
        }
        if (isRepoAssetUrl(finalUrl)) {
            return true;
        }
        return isCdnUrl(finalUrl);
    }

    /**
     * @param {?{channel: string, build: number}} info
     * @return {boolean}
     */
    function isForkBuild(info) {
        return !!(info && info.channel === CHANNEL && info.build > 0);
    }

    /**
     * @param {string} url
     * @return {boolean}
     */
    function isTrustedDownload(url) {
        return isRepoAssetUrl(url);
    }

    /**
     * The whole tag ending after the prefix must be digits, so an older
     * number cannot hide inside a longer tag.
     * @param {string} tag
     * @return {number}
     */
    function buildFromTag(tag) {
        if (!tag || tag.indexOf(TAG_PREFIX) !== 0) {
            return 0;
        }
        const rest = tag.slice(TAG_PREFIX.length);
        if (!/^[0-9]+$/.test(rest)) {
            return 0;
        }
        const value = parseInt(rest, 10);
        if (!isFinite(value) || value <= 0) {
            return 0;
        }
        return value;
    }

    /**
     * @param {string} name
     * @return {boolean}
     */
    function isSetupName(name) {
        const value = String(name || "");
        return /\.exe$/i.test(value) && value.toLowerCase().indexOf("setup") !== -1;
    }

    /**
     * @param {Array.<{name: string, browser_download_url: string}>} assets
     * @param {function({name: string, browser_download_url: string}): boolean} match
     * @return {?{name: string, url: string}}
     */
    function findAsset(assets, match) {
        const list = assets || [];
        for (let i = 0; i < list.length; i++) {
            const asset = list[i];
            if (!asset || !match(asset)) {
                continue;
            }
            return {
                name: asset.name,
                url: asset.browser_download_url
            };
        }
        return null;
    }

    /**
     * @param {object} release
     * @return {string} ok, host, checksum, or empty when this is not a setup release
     */
    function releaseProblem(release) {
        const setup = findAsset(release.assets, function (asset) {
            return isSetupName(asset.name);
        });
        if (!setup) {
            return "";
        }
        if (!isRepoAssetUrl(setup.url)) {
            return "host";
        }
        const checksum = findAsset(release.assets, function (asset) {
            return asset.name === CHECKSUM_NAME;
        });
        if (!checksum || !isRepoAssetUrl(checksum.url)) {
            return "checksum";
        }
        return "ok";
    }

    /**
     * The newest published Windows setup that is strictly newer than this copy.
     * A setup is usable only when both the program and its checksum are on this fork.
     * @param {number} localBuild
     * @param {Array.<object>} releases
     * @return {{release: ?{build: number, url: string, name: string, checksumUrl: string}, problem: string}}
     */
    function reviewReleases(localBuild, releases) {
        let best = null;
        let blockedBuild = 0;
        let blockedProblem = "";
        const list = releases || [];
        for (let i = 0; i < list.length; i++) {
            const release = list[i];
            if (!release || release.draft) {
                continue;
            }
            const build = buildFromTag(release.tag_name);
            if (!build || build <= localBuild) {
                continue;
            }
            const problem = releaseProblem(release);
            if (!problem) {
                continue;
            }
            if (problem !== "ok") {
                if (build > blockedBuild) {
                    blockedBuild = build;
                    blockedProblem = problem;
                }
                continue;
            }
            const setup = findAsset(release.assets, function (asset) {
                return isSetupName(asset.name);
            });
            const checksum = findAsset(release.assets, function (asset) {
                return asset.name === CHECKSUM_NAME;
            });
            if (!best || build > best.build) {
                best = {
                    build: build,
                    url: setup.url,
                    name: setup.name,
                    checksumUrl: checksum.url
                };
            }
        }
        if (blockedBuild > (best ? best.build : localBuild)) {
            return { release: null, problem: blockedProblem };
        }
        return { release: best, problem: "" };
    }

    /**
     * @param {number} localBuild
     * @param {Array.<object>} releases
     * @return {?{build: number, url: string, name: string, checksumUrl: string}}
     */
    function pickNewerRelease(localBuild, releases) {
        return reviewReleases(localBuild, releases).release;
    }

    /**
     * Read the hex digest for one file from a checksum list.
     * @param {string} text
     * @param {string} fileName
     * @return {string}
     */
    function parseChecksumFile(text, fileName) {
        const wanted = String(fileName || "").trim().toLowerCase();
        if (!wanted) {
            return "";
        }
        const lines = String(text || "").split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line || line.charAt(0) === "#") {
                continue;
            }
            const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
            if (!match) {
                continue;
            }
            if (match[2].trim().toLowerCase() === wanted) {
                return match[1].toLowerCase();
            }
        }
        return "";
    }

    /**
     * @param {string} left
     * @param {string} right
     * @return {boolean}
     */
    function hashesEqual(left, right) {
        const a = String(left || "").toLowerCase();
        const b = String(right || "").toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(a) || a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (a.charAt(i) !== b.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    exports.CHANNEL = CHANNEL;
    exports.TAG_PREFIX = TAG_PREFIX;
    exports.CHECKSUM_NAME = CHECKSUM_NAME;
    exports.isForkBuild = isForkBuild;
    exports.buildFromTag = buildFromTag;
    exports.isTrustedDownload = isTrustedDownload;
    exports.isRepoAssetUrl = isRepoAssetUrl;
    exports.isCdnUrl = isCdnUrl;
    exports.isAllowedFinalUrl = isAllowedFinalUrl;
    exports.reviewReleases = reviewReleases;
    exports.pickNewerRelease = pickNewerRelease;
    exports.parseChecksumFile = parseChecksumFile;
    exports.hashesEqual = hashesEqual;
});
