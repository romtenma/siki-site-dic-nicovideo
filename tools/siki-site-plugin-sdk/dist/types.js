"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.SITE_PLUGIN_API_VERSION = void 0;
// Contract between Siki and an external read-only site plugin (apiVersion 1).
// See docs/Site_Plugin_V1_Plan.md §5.

const SITE_PLUGIN_API_VERSION = exports.SITE_PLUGIN_API_VERSION = 1;

/**
 * `res` is the 1-based post number the URL points at. `postId` is the site's own id of
 * that post (Post.postId), for URLs that name a post by id rather than by number.
 */

/** Post numbers from..to, 1-based and inclusive. */

/** What a plugin can write, declared in package.json as siki.post. */

/** What the user wrote in the post form. */

/**
 * count is the post's new count for that kind, when the site returns it; without it
 * Siki adds one to the count it shows.
 */

/** The context the post functions receive. */

/**
 * A sign-in page for a site that serves readers only when signed in. Siki lists it in the
 * thread's login menu and opens it in its browser; the signed-in cookies then go with
 * ctx.fetch, as for built-in sites.
 */

/** siki.thread: how the plugin reads threads. */