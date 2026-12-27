# AI Skin Advisor Platform

## Project Overview

The **AI Skin Advisor Platform** is an intelligent skincare consultation subsystem built for the **NIHPLOD** brand ecosystem. It provides users with AI-driven skin analysis and personalized skincare recommendations through a guided questionnaire and optional facial scan. The platform is integrated with **nihplod.cn**, allowing users with a NIHPLOD account to access the advisor experience seamlessly.

## Web performance assets

- Source Han Sans CN is split into hashed unicode-range slices under
  `public/fonts/han-sans/` (`src/app/fonts-han-sans.generated.css`); full source
  fonts stay in `public/fonts/` for the WeChat mini program. Regenerate with
  `npm run fonts:build`, verify with `npm run fonts:check`. See
  `scripts/fonts/README.md`.
- Result/report routes (`/result`, `/reports/[id]`) intentionally use the
  locally installed system CJK stack (`--font-system-sans`) for Chinese so
  AI-generated report text always has full system coverage and downloads no
  Han Sans web fonts there; Futura LT remains first for Latin/digits.
- WeChat mini program CDN icons live under `public/mp-assets/icons/` (served at
  `/mp-assets/icons/*` with 1-year immutable caching); web brand images remain
  in `public/images/`.
- Third-party analytics (GA / Baidu) are injected after idle or first
  interaction by `src/components/analytics/DeferredAnalytics.tsx` instead of
  emitting head preloads.

## Product purchase channels

- `Product.purchaseLinks` stores the four canonical channels: WeChat Shop, Tmall Global, Xiaohongshu, Douyin.
- Currently enabled admin fields: H5 `url` for the other three channels, and `miniProgramShortLink` for all four channels. WeChat Shop H5 is hidden.
- Mini program uses `miniProgramShortLink` when present, otherwise copies `url` for Tmall/Xiaohongshu/Douyin.
- `miniProgramPath` and `storeProductId` are reserved for the future store-product integration and are not written by the current admin form.
- Legacy `affiliateLinks` remains for old clients/cache; new writes derive it from `purchaseLinks`. Normalization merges missing legacy channels during migration.
- Before enabling WeChat Shop, verify the `#微信小店://` short link on a real device and confirm whether `app.json` allowlist changes are required.

---

© 2024-2026 NIHPLOD. All rights reserved.
