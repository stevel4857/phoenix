/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * This program is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Stores the page-assistant API key on this computer only.
 * The desktop shell uses the OS keychain when that call is available.
 * The browser build encrypts the key with a non-extractable AES-GCM key
 * kept in IndexedDB. The key is never written into the project.
 */
define(function (require, exports, module) {


    const DB_NAME = "visual-edit-secrets";
    const STORE = "kv";
    const KEY_ID = "aes";
    const SECRET_ID = "apiKey";
    const SCOPE = "visual-edit-page-assistant";

    /**
     * @return {boolean}
     */
    function hasNativeKeychain() {
        const tauri = window.__TAURI__ && window.__TAURI__.tauri;
        if (tauri && typeof tauri.invoke === "function") {
            return true;
        }
        return !!(window.electronAPI && typeof window.electronAPI.storeCredential === "function");
    }

    /**
     * @param {string} command
     * @param {Object} args
     * @return {Promise<*>}
     */
    function nativeCall(command, args) {
        const tauri = window.__TAURI__ && window.__TAURI__.tauri;
        if (tauri && typeof tauri.invoke === "function") {
            const tauriCommand = command === "store" ? "store_credential" :
                (command === "delete" ? "delete_credential" : "get_credential");
            return tauri.invoke(tauriCommand, {
                scopeName: SCOPE,
                secretVal: args.secret || ""
            });
        }
        if (command === "store") {
            return window.electronAPI.storeCredential(SCOPE, args.secret || "");
        }
        if (command === "delete" && typeof window.electronAPI.deleteCredential === "function") {
            return window.electronAPI.deleteCredential(SCOPE);
        }
        if (typeof window.electronAPI.getCredential === "function") {
            return window.electronAPI.getCredential(SCOPE);
        }
        return Promise.reject(new Error("no-keychain"));
    }

    /**
     * @return {Promise<IDBDatabase>}
     */
    function openDb() {
        return new Promise(function (resolve, reject) {
            const request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = function () {
                if (!request.result.objectStoreNames.contains(STORE)) {
                    request.result.createObjectStore(STORE);
                }
            };
            request.onsuccess = function () {
                resolve(request.result);
            };
            request.onerror = function () {
                reject(request.error);
            };
        });
    }

    /**
     * @param {IDBDatabase} db
     * @param {string} id
     * @return {Promise<*>}
     */
    function idbGet(db, id) {
        return new Promise(function (resolve, reject) {
            const tx = db.transaction(STORE, "readonly");
            const request = tx.objectStore(STORE).get(id);
            request.onsuccess = function () {
                resolve(request.result);
            };
            request.onerror = function () {
                reject(request.error);
            };
        });
    }

    /**
     * @param {IDBDatabase} db
     * @param {string} id
     * @param {*} value
     * @return {Promise<void>}
     */
    function idbPut(db, id, value) {
        return new Promise(function (resolve, reject) {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).put(value, id);
            tx.oncomplete = function () {
                resolve();
            };
            tx.onerror = function () {
                reject(tx.error);
            };
        });
    }

    /**
     * @param {IDBDatabase} db
     * @return {Promise<CryptoKey>}
     */
    function ensureKey(db) {
        return idbGet(db, KEY_ID).then(function (existing) {
            if (existing) {
                return existing;
            }
            return crypto.subtle.generateKey(
                { name: "AES-GCM", length: 256 },
                false,
                ["encrypt", "decrypt"]
            ).then(function (key) {
                return idbPut(db, KEY_ID, key).then(function () {
                    return key;
                });
            });
        });
    }

    /**
     * @param {Uint8Array} bytes
     * @return {string}
     */
    function encode(bytes) {
        let text = "";
        for (let i = 0; i < bytes.length; i++) {
            text += String.fromCharCode(bytes[i]);
        }
        return btoa(text);
    }

    /**
     * @param {string} text
     * @return {Uint8Array}
     */
    function decode(text) {
        const raw = atob(text);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) {
            bytes[i] = raw.charCodeAt(i);
        }
        return bytes;
    }

    /**
     * @param {string} secret
     * @return {Promise<void>}
     */
    function setApiKey(secret) {
        const value = String(secret || "");
        if (hasNativeKeychain()) {
            return nativeCall(value ? "store" : "delete", { secret: value }).then(function () {
                return clearBrowserCopy();
            }).catch(function () {
                return setBrowserKey(value);
            });
        }
        return setBrowserKey(value);
    }

    /**
     * @param {string} value
     * @return {Promise<void>}
     */
    function setBrowserKey(value) {
        return openDb().then(function (db) {
            if (!value) {
                return idbPut(db, SECRET_ID, null);
            }
            return ensureKey(db).then(function (key) {
                const iv = crypto.getRandomValues(new Uint8Array(12));
                return crypto.subtle.encrypt(
                    { name: "AES-GCM", iv: iv },
                    key,
                    new TextEncoder().encode(value)
                ).then(function (cipher) {
                    return idbPut(db, SECRET_ID, {
                        iv: encode(iv),
                        cipher: encode(new Uint8Array(cipher))
                    });
                });
            });
        });
    }

    /**
     * @return {Promise<void>}
     */
    function clearBrowserCopy() {
        return openDb().then(function (db) {
            return idbPut(db, SECRET_ID, null);
        }).catch(function () {
            return null;
        });
    }

    /**
     * @return {Promise<string>}
     */
    function getApiKey() {
        if (hasNativeKeychain()) {
            return nativeCall("get", {}).then(function (value) {
                if (value) {
                    return String(value);
                }
                return getBrowserKey();
            }).catch(function () {
                return getBrowserKey();
            });
        }
        return getBrowserKey();
    }

    /**
     * @return {Promise<string>}
     */
    function getBrowserKey() {
        return openDb().then(function (db) {
            return idbGet(db, SECRET_ID).then(function (sealed) {
                if (!sealed || !sealed.iv || !sealed.cipher) {
                    return "";
                }
                return ensureKey(db).then(function (key) {
                    return crypto.subtle.decrypt(
                        { name: "AES-GCM", iv: decode(sealed.iv) },
                        key,
                        decode(sealed.cipher)
                    ).then(function (plain) {
                        return new TextDecoder().decode(plain);
                    });
                });
            });
        }).catch(function () {
            return "";
        });
    }

    exports.setApiKey = setApiKey;
    exports.getApiKey = getApiKey;
    exports.hasNativeKeychain = hasNativeKeychain;
});
