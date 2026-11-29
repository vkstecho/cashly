# Cashly brand site + app

Deploy this folder to **cashly.vkstech.com** (or your Cashly domain).

| Path | What |
|------|------|
| `/` | Premium landing |
| `/blog.html` + `/blog/` | Auto blog list from `blog/manifest.json` |
| `/videos.html` | Auto YouTube list from @cashlybyVks |
| `/app/` | Cashly web app (PWA) |
| `/admin.html` | Blog admin — OTP to **8929397949** |

## Blog
Numbered folders + `manifest.json`. See `blog/PUBLISH.md`.

## YouTube
The official YouTube channel is @cashlybyVKS. The website and Learn read the same verified catalog at `content/videos.json`.

## Admin
Firebase phone OTP (project `moneyflow-vkstech`). Only `+918929397949`.

## Deploy
The production domain uses Vercel connected to [vkstecho/cashly](https://github.com/vkstecho/cashly). The mobile web app lives at `/app/`. Follow the [V8.2 release checklist](CASHLY_V8_2_RELEASE_NOTES.md) before publishing.

## YouTube catalog release

The website and Cashly Learn use the same API-generated catalog. See the [YouTube acceptance and rollout guide](CASHLY_YOUTUBE_RELEASE.md).
