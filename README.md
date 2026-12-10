# TidyMapper

**TidyMapper AI** — an AI home organization planner. Upload photos or a short video of a messy space (pantry, closet, garage shelf) and get a practical organization plan: what goes where, a move-by-move checklist with time estimates, and optional storage upgrades.

Built by SCM Solutions LLC.

**Live site:** https://scmsolutions.org/tidymaps/

## Deployment

Deploys automatically to GitHub Pages from the `main` branch via GitHub Actions (`.github/workflows/pages.yml`).

## Local development

No build step — a static app using ES modules. Serve the folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Legal pages

Five standalone documents at the repo root, linked from every footer and from
each other: `privacy.html`, `terms.html`, `security.html`, `cookies.html`,
`accessibility.html`. They share `css/legal.css` and the site's header and
footer, so a change to one page's chrome should go in the stylesheet, not the
page.

`tests/legal-pages.test.mjs` holds the set together — it fails if a document
loses its canonical URL, drops a sibling from its nav, links to a file that
does not exist, goes undated, or grows its own `<style>` block. The axe suite
scans all five for WCAG 2 A/AA.

`terms.html` is governed by Virginia law, with venue in Virginia's state and
federal courts and an explicit carve-out for consumers whose own state law lets
them sue closer to home.

Still worth a lawyer's read before launch. These are written to be accurate
about what the code actually does, which is the hard part, but they have not
been reviewed by counsel. The liability cap, the warranty disclaimer, the venue
clause, and the age limit are the ones worth a professional eye.

Keep them honest: every factual claim in them is checkable against this repo,
and the privacy policy already had to be corrected once (it credited Google
Fonts long after the fonts moved into `vendor/fonts/`). If you change what the
app collects or where it sends it, these pages are part of the change.

## Affiliate links

Product links can earn a commission once you join each retailer's program
(shoppers pay the same price). Paste your IDs into `js/affiliates.js`:

- **Amazon Associates** (affiliate-program.amazon.com): set the `value` of the
  Amazon entry to your tracking tag, e.g. `tidymap-20`.
- **Target Partners** and **Walmart Creator** (both run on impact.com): after
  approval you get a deep-link template. Paste it as `wrap`, keeping `{url}`
  where the product URL goes.
- **The Container Store** (via CJ / impact): same `wrap` pattern.
- **IKEA** has no US affiliate program, so those links stay plain.

Once any ID is filled in, every product and search link on the site routes
through it automatically, and the required FTC disclosure appears next to
product links.

## Sign-in emails (custom SMTP)

Sign-in codes are delivered through Resend using the verified
`scmsolutions.org` domain (DNS records live at Porkbun). Current setup,
configured in the Supabase Dashboard -> Authentication:

- Sender: `tidymap@scmsolutions.org` via `smtp.resend.com`
- Subject: "Your TidyMapper Sign-In Code" with an 8-digit code, 1-hour expiry
- The email template is managed in the dashboard (Email Templates -> Magic
  Link). A branded alternative that matches the site's design is kept at
  `supabase/templates/otp-email.html` if you ever want to swap it in.

Operational notes:
- Rate limit: Dashboard -> Authentication -> Rate Limits caps auth emails
  at 30/hour by default even with custom SMTP. Raise it before any launch.
- If you shorten "Email OTP Expiration" (Authentication -> Providers ->
  Email), update the expiry wording in the email template to match.
- Resend's dashboard (resend.com) shows delivery status per email if a
  code ever seems to go missing.

## Backend (Supabase)

Analysis runs server-side through Supabase Edge Functions so API keys never
reach the browser. Everything the backend needs lives in `supabase/`:

- `migrations/` — schema: profiles, spaces, media, rate-limit ledger, feedback (RLS on everything)
- `functions/analyze-space` — Claude vision analysis proxy (rate-limited, guest-friendly)
- `functions/render-after` — Gemini image-edit proxy that renders the user's space organized

Provisioning: create a Supabase project, apply the migrations in order, set the
`ANTHROPIC_API_KEY`, `GOOGLE_AI_API_KEY`, and `IP_HASH_SALT` secrets, deploy both
functions with `verify_jwt` disabled (they check JWTs themselves so guests can call
them), then fill `js/config.js` with the project URL and publishable anon key.
With `js/config.js` empty the app runs fully in demo mode.
