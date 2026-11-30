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

    /**
     * @param {?{channel: string, build: number}} info
     * @return {boolean}
     */
    function isForkBuild(info) {
        return !!(info && info.channel === CHANNEL && info.build > 0);
    }

    /**
     * @param {string} tag
     * @return {number}
     */
    function buildFromTag(tag) {
        if (!tag || tag.indexOf(TAG_PREFIX) !== 0) {
            return 0;
        }
        const value = parseInt(tag.slice(TAG_PREFIX.length), 10);
        if (!isFinite(value) || value <= 0) {
            return 0;
        }
        return value;
    }

    /**
     * @param {string} url
     * @return {boolean}
     */
    function isTrustedDownload(url) {
        try {
            const parsed = new URL(url);
            const host = parsed.hostname;
            return parsed.protocol === "https:" &&
                (host === "github.com" || host.endsWith(".githubusercontent.com"));
        } catch (err) {
            return false;
        }
    }

    /**
     * @param {Array.<{name: string, browser_download_url: string}>} assets
     * @return {?{name: string, url: string}}
     */
    function setupAsset(assets) {
        const list = assets || [];
        for (let i = 0; i < list.length; i++) {
            const asset = list[i];
            const name = asset && asset.name ? asset.name : "";
            if (!/\.exe$/i.test(name) || name.toLowerCase().indexOf("setup") === -1) {
                continue;
            }
            if (!isTrustedDownload(asset.browser_download_url)) {
                continue;
            }
            return {
                name: name,
                url: asset.browser_download_url
            };
        }
        return null;
    }

    /**
     * The newest published Windows setup that is newer than this copy.
     * @param {number} localBuild
     * @param {Array.<object>} releases
     * @return {?{build: number, url: string, name: string}}
     */
    function pickNewerRelease(localBuild, releases) {
        let best = null;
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
            const asset = setupAsset(release.assets);
            if (!asset) {
                continue;
            }
            if (!best || build > best.build) {
                best = {
                    build: build,
                    url: asset.url,
                    name: asset.name
                };
            }
        }
        return best;
    }

    exports.CHANNEL = CHANNEL;
    exports.TAG_PREFIX = TAG_PREFIX;
    exports.isForkBuild = isForkBuild;
    exports.buildFromTag = buildFromTag;
    exports.isTrustedDownload = isTrustedDownload;
    exports.pickNewerRelease = pickNewerRelease;
});
