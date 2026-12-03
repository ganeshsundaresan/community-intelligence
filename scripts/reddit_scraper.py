#!/usr/bin/env python3
"""Scrape public Reddit posts and comments into Community Intelligence import JSON.

This follows the approach from "A Complete Guide to Web Scraping Reddit with
Python": fetch Reddit's public ``.json`` listings, walk the listing, and read
comments from the per-post JSON. Reddit now returns HTTP 403 to many
unauthenticated clients, so the default ``auto`` mode falls back to the
keyless Arctic Shift public archive, which still returns current public data.

Only public, read-only data is collected. Reddit's terms still apply; commercial
monitoring may require Reddit's written permission.

Usage:
  python scripts/reddit_scraper.py --subreddit solar --limit 25 --out reddit.json
  python scripts/reddit_scraper.py --subreddit solarUK --query battery --mode archive
  python scripts/reddit_scraper.py --subreddit solar --mode direct   # where Reddit allows it

The output is compatible with Settings/Communities -> CSV / JSON import:
  {"items": [{externalId, url, title, body, author, community, publishedAt, comments: [...]}]}
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any

USER_AGENT = (
    "windows:community-intelligence-scraper:v0.1.0 "
    "(read-only public monitoring; contact: admin@example.com)"
)
REDDIT = "https://www.reddit.com"
ARCHIVE = "https://arctic-shift.photon-reddit.com"


class RedditBlocked(RuntimeError):
    """Reddit refused an unauthenticated request (login wall / 403 / 429)."""


def _request_json(
    url: str,
    *,
    timeout: int = 30,
    retries: int = 3,
    headers: dict[str, str] | None = None,
) -> Any:
    """GET a JSON document with polite retries and rate-limit handling."""
    request_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
        **(headers or {}),
    }
    last_error: Exception | None = None
    for attempt in range(retries):
        request = urllib.request.Request(url, headers=request_headers)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read().decode("utf-8", errors="replace")
                return json.loads(body)
        except urllib.error.HTTPError as error:
            last_error = error
            if error.code in (401, 403):
                raise RedditBlocked(f"HTTP {error.code} from {url}") from error
            if error.code == 429:
                retry_after = error.headers.get("Retry-After")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else 5 * (attempt + 1)
                if attempt + 1 >= retries:
                    raise RedditBlocked(f"HTTP 429 (rate limited) from {url}") from error
                time.sleep(delay)
                continue
            if error.code == 422:
                # Arctic Shift uses 422 for "Timeout. Maybe slow down a bit".
                detail = _error_body(error)
                if "timeout" in detail.lower() and attempt + 1 < retries:
                    time.sleep(3 * (attempt + 1))
                    continue
                raise RuntimeError(f"Archive said: {detail}") from error
            if attempt + 1 >= retries:
                raise
            time.sleep(2 * (attempt + 1))
        except (TimeoutError, urllib.error.URLError) as error:
            last_error = error
            if attempt + 1 >= retries:
                raise
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Request failed: {last_error}")


def _error_body(error: urllib.error.HTTPError) -> str:
    try:
        payload = json.loads(error.read().decode("utf-8", errors="replace"))
        return str(payload.get("error") or payload)[:300]
    except Exception:
        return str(error)


def _iso(epoch: Any) -> str | None:
    try:
        value = float(epoch)
    except (TypeError, ValueError):
        return None
    if value <= 0:
        return None
    return datetime.fromtimestamp(value, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def _clean_body(value: Any) -> str:
    text = str(value or "").strip()
    return "" if text in ("[removed]", "[deleted]") else text


def _map_post(post: dict[str, Any]) -> dict[str, Any]:
    subreddit = str(post.get("subreddit") or "")
    permalink = str(post.get("permalink") or "")
    post_id = str(post.get("id") or post.get("name", "")).removeprefix("t3_")
    url = (
        f"{REDDIT}{permalink}"
        if permalink
        else str(post.get("url") or f"{REDDIT}/r/{subreddit}/comments/{post_id}/")
    )
    return {
        "externalId": f"t3_{post_id}",
        "url": url,
        "title": str(post.get("title") or "").strip()[:500],
        "body": _clean_body(post.get("selftext"))[:20000],
        "author": post.get("author"),
        "community": f"r/{subreddit}" if subreddit else None,
        "publishedAt": _iso(post.get("created_utc") or post.get("created")),
        "comments": [],
        "raw": {
            "source": "reddit-direct",
            "score": post.get("score"),
            "numComments": post.get("num_comments"),
            "flair": post.get("link_flair_text"),
        },
    }


def _map_comment(comment: dict[str, Any]) -> dict[str, Any] | None:
    body = _clean_body(comment.get("body"))
    if not body:
        return None
    comment_id = str(comment.get("id") or comment.get("name", "")).removeprefix("t1_")
    return {
        "externalId": f"t1_{comment_id}",
        "body": body[:5000],
        "author": comment.get("author"),
        "publishedAt": _iso(comment.get("created_utc") or comment.get("created")),
    }


def _direct_comments(subreddit: str, post_id: str, wanted: int) -> list[dict[str, Any]]:
    if wanted <= 0:
        return []
    url = (
        f"{REDDIT}/r/{urllib.parse.quote(subreddit)}/comments/{urllib.parse.quote(post_id)}"
        f".json?limit={min(wanted, 100)}&sort=top&raw_json=1"
    )
    payload = _request_json(url)
    if not isinstance(payload, list) or len(payload) < 2:
        return []
    children = payload[1].get("data", {}).get("children", [])
    comments: list[dict[str, Any]] = []
    for child in children:
        if child.get("kind") != "t1":
            continue
        mapped = _map_comment(child.get("data", {}))
        if mapped:
            comments.append(mapped)
        if len(comments) >= wanted:
            break
    return comments


def _direct_posts(subreddit: str, limit: int, wanted_comments: int) -> list[dict[str, Any]]:
    """Fetch newest posts from Reddit's public .json listing, paging with `after`."""
    items: list[dict[str, Any]] = []
    after: str | None = None
    while len(items) < limit:
        params = {
            "limit": str(min(100, limit - len(items))),
            "raw_json": "1",
        }
        if after:
            params["after"] = after
        url = f"{REDDIT}/r/{urllib.parse.quote(subreddit)}/new.json?{urllib.parse.urlencode(params)}"
        payload = _request_json(url)
        data = payload.get("data", {}) if isinstance(payload, dict) else {}
        children = data.get("children") or []
        if not children:
            break
        for child in children:
            if child.get("kind") != "t3":
                continue
            item = _map_post(child.get("data", {}))
            item["raw"]["source"] = "reddit-direct"
            items.append(item)
            if len(items) >= limit:
                break
        after = data.get("after")
        if not after:
            break
        time.sleep(1.0)
    for item in items:
        post_id = item["externalId"].removeprefix("t3_")
        try:
            item["comments"] = _direct_comments(subreddit, post_id, wanted_comments)
        except RedditBlocked:
            # Posts are still useful; stop hammering comments.
            break
        except Exception:
            pass
        time.sleep(1.0)
    return items


def _topic_terms(query: str | None) -> list[str]:
    if not query:
        return []
    words = query.lower().replace("-", " ").split()
    return list(dict.fromkeys(term.strip(".,!?") for term in words if len(term.strip(".,!?")) > 1))


def _filter_by_topic(posts: list[dict[str, Any]], terms: list[str]) -> list[dict[str, Any]]:
    if not terms:
        return posts

    def haystack(post: dict[str, Any]) -> str:
        return f"{post.get('title', '')}\n{post.get('selftext', '')}".lower()

    if len(terms) == 1:
        return [post for post in posts if terms[0] in haystack(post)]
    strict = [post for post in posts if all(term in haystack(post) for term in terms)]
    return strict or [post for post in posts if any(term in haystack(post) for term in terms)]


def _discover_subreddits(query: str, spacing: float) -> list[str]:
    """Find public subreddits whose names start with the topic's strongest words."""
    words = sorted(_topic_terms(query), key=len, reverse=True)[:2]
    found: dict[str, int] = {}
    for word in words:
        if len(word) < 3:
            continue
        url = (
            f"{ARCHIVE}/api/subreddits/search?"
            + urllib.parse.urlencode(
                {"subreddit_prefix": word, "limit": "25", "sort_type": "subscribers", "sort": "desc"}
            )
        )
        try:
            payload = _request_json(url)
        except Exception as error:
            print(f"  ! subreddit discovery for '{word}': {error}", file=sys.stderr)
            continue
        for subreddit in payload.get("data") or []:
            name = subreddit.get("display_name") or ""
            subscribers = int(subreddit.get("subscribers") or 0)
            if not name or subreddit.get("over18") or subscribers < 500:
                continue
            found[name] = max(found.get(name, 0), subscribers)
        if len(words) > 1:
            time.sleep(spacing)
    return [name for name, _ in sorted(found.items(), key=lambda row: row[1], reverse=True)[:4]]


def _archive_posts(
    subreddit: str | None,
    limit: int,
    query: str | None,
    wanted_comments: int,
    spacing: float,
) -> list[dict[str, Any]]:
    """Fetch newest posts from the Arctic Shift public archive."""
    subreddits = [subreddit] if subreddit else _discover_subreddits(query or "", spacing)
    if not subreddits:
        return []
    terms = _topic_terms(query)
    per_subreddit = (
        min(max(10, (limit * 2 + len(subreddits) - 1) // len(subreddits)), 100)
        if not subreddit
        else min(max(limit * 3, 25), 100)
        if terms
        else min(limit, 100)
    )

    posts: list[dict[str, Any]] = []
    for name in subreddits:
        params = {"subreddit": name, "limit": str(per_subreddit), "sort": "desc"}
        try:
            payload = _request_json(f"{ARCHIVE}/api/posts/search?{urllib.parse.urlencode(params)}")
        except Exception as error:
            print(f"  ! posts for r/{name}: {error}", file=sys.stderr)
            continue
        posts.extend(post for post in (payload.get("data") or []) if post.get("id"))
        if len(subreddits) > 1:
            time.sleep(spacing)

    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for post in posts:
        if post["id"] in seen:
            continue
        seen.add(post["id"])
        unique.append(post)
    unique = _filter_by_topic(unique, terms)
    unique.sort(key=lambda post: post.get("created_utc") or 0, reverse=True)
    items = [_map_post(post) for post in unique[:limit]]
    for item in items:
        item["raw"]["source"] = "arctic-shift"
    if wanted_comments <= 0:
        return items
    for item in items[:5]:
        post_id = item["externalId"].removeprefix("t3_")
        try:
            comments_url = (
                f"{ARCHIVE}/api/comments/search?"
                + urllib.parse.urlencode(
                    {"link_id": post_id, "limit": str(min(wanted_comments, 100)), "sort": "desc"}
                )
            )
            comments_payload = _request_json(comments_url)
            comments: list[dict[str, Any]] = []
            for comment in comments_payload.get("data") or []:
                mapped = _map_comment(comment)
                if mapped:
                    comments.append(mapped)
                if len(comments) >= wanted_comments:
                    break
            item["comments"] = comments
        except Exception as error:  # comments are best-effort
            print(f"  ! comments for {item['externalId']}: {error}", file=sys.stderr)
        time.sleep(spacing)
    return items


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Scrape public Reddit posts and comments.")
    parser.add_argument(
        "--subreddit",
        default="",
        help="Subreddit name without r/ (e.g. solar). Optional when --query is set.",
    )
    parser.add_argument(
        "--query",
        default="",
        help="Topic to search. Without --subreddit, relevant public subreddits are discovered automatically.",
    )
    parser.add_argument("--limit", type=int, default=25, help="Number of posts (1-100)")
    parser.add_argument("--comments", type=int, default=10, help="Comments per post (0 to skip)")
    parser.add_argument(
        "--mode",
        choices=["auto", "direct", "archive"],
        default="auto",
        help="auto tries Reddit's public JSON, then the archive",
    )
    parser.add_argument("--out", default="reddit-export.json", help="Output JSON file")
    parser.add_argument("--spacing", type=float, default=1.5, help="Seconds between archive calls")
    args = parser.parse_args(argv)

    subreddit = args.subreddit.replace("r/", "", 1).strip()
    limit = max(1, min(args.limit, 100))
    comments = max(0, min(args.comments, 100))
    query = args.query.strip() or None

    if not subreddit and len(query or "") < 2:
        parser.error("provide --subreddit or a --query of at least two characters")
    if args.mode == "direct" and not subreddit:
        parser.error("--mode direct needs --subreddit; use --mode auto or archive for topic search")

    items: list[dict[str, Any]] = []
    used = args.mode
    if args.mode in ("auto", "direct") and subreddit:
        try:
            print(f"Fetching r/{subreddit} from Reddit's public JSON…", file=sys.stderr)
            items = _direct_posts(subreddit, limit, comments)
            used = "direct"
        except RedditBlocked as error:
            if args.mode == "direct":
                print(
                    f"Reddit refused the request ({error}). Reddit now blocks most "
                    "unauthenticated clients; rerun with --mode archive or --mode auto.",
                    file=sys.stderr,
                )
                return 2
            print(f"Reddit blocked direct JSON ({error}); falling back to the public archive.", file=sys.stderr)
        except Exception as error:
            if args.mode == "direct":
                print(f"Direct fetch failed: {error}", file=sys.stderr)
                return 2
            print(f"Direct fetch failed ({error}); falling back to the public archive.", file=sys.stderr)

    if not items and args.mode in ("auto", "archive"):
        scope = f"r/{subreddit}" if subreddit else f"topic “{query}”"
        print(f"Fetching {scope} from the public archive…", file=sys.stderr)
        items = _archive_posts(subreddit or None, limit, query, comments, args.spacing)
        used = "archive"

    if not items:
        print("No posts returned. Check the subreddit name and try again.", file=sys.stderr)
        return 1

    output = {
        "items": items,
        "meta": {"subreddit": subreddit or None, "query": query, "source": used, "count": len(items)},
    }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(output, handle, ensure_ascii=False, indent=2)

    comment_count = sum(len(item.get("comments") or []) for item in items)
    scope = f"r/{subreddit}" if subreddit else f"topic “{query}”"
    print(
        f"Wrote {len(items)} posts and {comment_count} comments from {scope} "
        f"({used}) to {args.out}",
        file=sys.stderr,
    )
    print(
        "Import it in Community Intelligence: Communities → CSV / JSON import → JSON.",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
