# Reddit access & approval pack

Reddit's **Responsible Builder Policy** (effective 11 November 2025) closed self-service API app
creation. Unapproved accounts see **403** or **“Max clients have been reached”** on
`reddit.com/prefs/apps`. This is an approval gate, not a bug in this app.

Official policy:
https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy

Data Access request form:
https://support.reddithelp.com/hc/en-us/requests/new

## What this app supports

- Reddit **web app** using OAuth authorization-code flow
- Scopes: `read` and `identity`
- Read-only public posts/comments by **topic search** or **subreddit** (including `/r/all`)
- No posting, voting, messaging, private/restricted communities, HTML scraping, proxy rotation
  or anti-bot evasion
- Encrypted access/refresh tokens, automatic refresh, human approval before any external reply

## Values to put in the Reddit app

| Field | Value |
| --- | --- |
| App type | web app |
| Name | Community Intelligence |
| About URL | https://app-production-1b908d34.up.railway.app |
| Redirect URI | https://app-production-1b908d34.up.railway.app/api/auth/reddit/callback |
| Scopes | `read identity` |

The redirect URI must match exactly. For a local instance use
`http://localhost:3000/api/auth/reddit/callback` and set `APP_URL` accordingly.

## Request text

> **Request type:** Data Access Request / API access  
> **App type:** Web app using the OAuth authorization-code flow  
> **Use case:** Read-only community intelligence for a business. Monitor public posts and
> comments by topic search or subreddit to identify customer questions, recurring product
> problems, competitor mentions and purchase intent. Results are shown privately to the
> business; any reply is written and posted manually by a human.  
> **Data:** public posts and comments only. No private or restricted communities.  
> **We will not:** post, vote, message, scrape HTML, rotate proxies, bypass rate limits, train
> models on Reddit content, or resell/redistribute data.  
> **Controls:** descriptive User-Agent, rate-limit compliance, encrypted token storage, audit
> logs, configurable retention/deletion.  
> **Scopes requested:** `read identity`.  
> **Redirect URI:** https://app-production-1b908d34.up.railway.app/api/auth/reddit/callback  
> **Commercial status:** [commercial / non-commercial — choose one]

## After approval

1. Reddit creates/issues the web app credentials.
2. In this app: **Settings → API keys & platform approvals**.
3. Paste client ID and secret; **Save**.
4. Click **Connect Reddit** and authorize the Reddit account.
5. Tick **Reddit commercial approval granted** only when you have written approval.
6. **Communities → Add source → Reddit topic / subreddit (OAuth)**.
7. Enter a topic (source name follows the topic) or a subreddit such as `all`.
8. Click **Sync now**. Health should show `redditConfigured`, `redditAuthorized` and
   `redditApproved` as `true`.

## Do not

- Use cookies or a logged-in browser session to crawl Reddit
- Use unofficial JSON endpoints, mirrors, proxy rotation or anti-bot evasion
- Access private or restricted communities
- Present scraping as API access in the request

These breach Reddit's terms and can get the account, app and hosting IP blocked.
