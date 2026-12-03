// Buffer polyfill for the Solana libs in the browser.
// This file MUST be imported before any Solana SDK import, and the App
// must be loaded dynamically afterwards (static ESM imports are hoisted
// above this file's body, so a plain import of App here would be too late).
import { Buffer } from "buffer";

(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
