"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.checkPostResult = checkPostResult;
exports.checkVoteResult = checkVoteResult;
exports.postHandlerProblems = postHandlerProblems;
var _convert = require("./convert");
var _fetch = require("./fetch");
// Checks shared by Siki and the SDK for plugins that write (siki.post).
// See docs/Site_Plugin_Post_API_Plan.md §5.

/**
 * Where siki.post and the plugin's post functions disagree: a declared kind of writing
 * without its function, or a function that is not declared.
 */
function postHandlerProblems(post, plugin) {
  const problems = [];
  const handlers = plugin?.post;
  const pairs = [[!!post?.reply, 'reply', 'siki.post.reply'], [!!post?.thread, 'createThread', 'siki.post.thread'], [!!post?.votes?.length, 'vote', 'siki.post.votes']];
  for (const [declared, fn, key] of pairs) {
    const present = typeof handlers?.[fn] === 'function';
    if (declared && !present) problems.push(`${key} is declared but post.${fn} is missing`);
    if (!declared && present) problems.push(`post.${fn} is exported but ${key} is not declared`);
  }
  return problems;
}
/**
 * Checks a post function's result. An unusable result becomes an error result; parts
 * that cannot be used (an unsafe postId, a browser URL off the plugin's domains) are
 * dropped with a warning.
 */
function checkPostResult(value, domains) {
  const warnings = [];
  const r = value;
  const text = v => typeof v === 'string' ? v : '';
  switch (r?.status) {
    case 'posted':
      {
        const result = {
          status: 'posted'
        };
        if (r.postId !== undefined) {
          if (typeof r.postId === 'string' && (0, _convert.isSafeKey)(r.postId)) result.postId = r.postId;else warnings.push(`invalid postId ${JSON.stringify(r.postId)}`);
        }
        if (r.num !== undefined) {
          if (Number.isInteger(r.num) && r.num >= 1) result.num = r.num;else warnings.push(`invalid num ${JSON.stringify(r.num)}`);
        }
        if (r.thread !== undefined) {
          const t = r.thread;
          if (t?.type === 'thread' && typeof t.host === 'string' && (0, _fetch.onDomains)(t.host, domains) && (0, _convert.isSafeKey)(String(t.board)) && (0, _convert.isSafeKey)(String(t.threadkey))) {
            result.thread = {
              type: 'thread',
              host: t.host,
              board: String(t.board),
              threadkey: String(t.threadkey)
            };
          } else warnings.push('invalid thread reference');
        }
        return {
          result,
          warnings
        };
      }
    case 'confirm':
      return {
        result: {
          status: 'confirm',
          message: text(r.message) || '書き込みの確認を求められました'
        },
        warnings
      };
    case 'error':
      return {
        result: {
          status: 'error',
          message: text(r.message) || '書き込めませんでした'
        },
        warnings
      };
    case 'login':
      return {
        result: r.message === undefined ? {
          status: 'login'
        } : {
          status: 'login',
          message: text(r.message)
        },
        warnings
      };
    case 'browser':
      {
        const onSite = v => {
          try {
            const u = new URL(v);
            return u.protocol === 'https:' && (0, _fetch.onDomains)(u.hostname, domains);
          } catch {
            return false;
          }
        };
        if (!onSite(r.url)) {
          return {
            result: {
              status: 'error',
              message: '書き込みを続けるページの URL が正しくありません'
            },
            warnings: [`browser URL must be https on the plugin's domains: ${JSON.stringify(r.url)}`]
          };
        }
        const result = {
          status: 'browser',
          url: r.url
        };
        if (r.form !== undefined) {
          const form = r.form;
          if (form && typeof form === 'object' && !Array.isArray(form) && Object.values(form).every(v => typeof v === 'string')) {
            result.form = {
              ...form
            };
          } else warnings.push('browser form must be an object of strings');
        }
        if (r.done !== undefined) {
          if (typeof r.done === 'string' && onSite(r.done)) result.done = r.done;else warnings.push(`browser done must be an https URL on the plugin's domains: ${JSON.stringify(r.done)}`);
        }
        return {
          result,
          warnings
        };
      }
    default:
      return {
        result: {
          status: 'error',
          message: '書き込みの結果が正しくありません'
        },
        warnings: [`unknown post result: ${JSON.stringify(value)?.slice(0, 200)}`]
      };
  }
}

/**
 * The count Siki shows after a vote: the plugin's, or one more than `shown` when the
 * plugin gives none. undefined, with a warning, for an unusable result.
 */
function checkVoteResult(value, shown, warnings) {
  const r = value;
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    if (r.count === undefined) return (Number.isInteger(shown) && shown >= 0 ? shown : 0) + 1;
    if (typeof r.count === 'number' && Number.isInteger(r.count) && r.count >= 0) return r.count;
  }
  warnings.push(`invalid vote result: ${JSON.stringify(value)?.slice(0, 200)}`);
  return undefined;
}