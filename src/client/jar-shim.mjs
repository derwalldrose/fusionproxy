/**
 * Page-side entry for the cookie jar. Built as an IIFE and prepended to the
 * injected client script, which reads it as window.__pxJar.
 */
import { documentCookieGet, documentCookieSet } from "../jar/core.mjs";

self.__pxJar = { get: documentCookieGet, set: documentCookieSet };
