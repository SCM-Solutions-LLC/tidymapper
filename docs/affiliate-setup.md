# Turning on the affiliate program

## Launch checklist (do these in order)

Nothing here is joined yet, on purpose. Every program reviews the site you
apply with, and Amazon starts a clock the day it approves you.

1. **Own domain live.** Point the new domain at GitHub Pages, then update
   everything that still says `scmsolutions.org/tidymaps`: every
   `rel="canonical"`, `sitemap.xml`, `robots.txt`, share/OG URLs, and the
   Supabase auth Site URL and redirect list (the magic-code email and the
   confirm-signup link both read it). Check one sign-in end to end.
2. **Pages a reviewer looks for.** Privacy, Terms and
   `affiliate-disclosure.html` are linked from every footer already. Re-read
   them for the new domain and name, and make sure a contact address works.
3. **Real content and some traffic first.** Amazon needs a live, public site
   with original content, and it closes the account if it does not see
   **3 qualifying sales within 180 days of approval**. Apply when visitors are
   actually arriving, not the day the domain resolves.
4. **Apply.** Amazon Associates (list the new domain as your site), then
   Impact for Target and Walmart. Container Store via CJ or Impact.
5. **Switch on.** Paste each ID into `js/affiliates.js` (step 2 below) and
   deploy. That one edit tags the links, marks them `rel="sponsored nofollow"`,
   shows the disclosure beside product links on the Products page, in the
   plan's shopping list and on the homepage, and turns the Affiliate links page
   from "not in any program" to naming the live ones. Amazon's required
   sentence, "As an Amazon Associate I earn from qualifying purchases.", is
   added automatically whenever the Amazon tag is set.
6. **Verify.** Click one product per retailer and confirm the tag or network ID
   is in the destination URL, then look for the disclosure above the links.

There is one switch per retailer, not one per product. A product's own URL is
tagged (Amazon) or wrapped in the network's deep link (Impact, CJ) at render
time, so a new product needs no affiliate data of its own.

TidyMapper already routes every outbound retailer link through
`js/affiliates.js`. Nothing else in the app needs to change — filling in the
IDs below is what switches the program on.

## What happens when it's on

- Product links in a plan's shopping list and the "search these retailers"
  fallback links get your tracking ID appended (Amazon) or get wrapped in the
  network's deep-link URL (Target, Walmart, The Container Store).
- The FTC disclosure appears automatically: next to the shopping list on every
  plan, on the Products page, and in the "Optional purchases" block on the
  homepage. With Amazon on, it ends with Amazon's required sentence.
- `affiliate-disclosure.html` (footer: "Affiliate links") names the live
  programs instead of saying none are on.
- The links are marked `rel="sponsored nofollow"`, which search engines require
  for paid placements and several programs ask for in their terms.

All three behaviors are driven off `affiliatesConfigured()`, so an unconfigured
site shows plain links and no disclosure — which is the correct state until a
program actually accepts you.

## Step by step

1. **Apply to the programs.** Each is free and takes a day or two to a few
   weeks to approve.

   | Retailer | Program | Where |
   | --- | --- | --- |
   | Amazon | Amazon Associates | affiliate-program.amazon.com |
   | Target | Target Partners (runs on Impact) | partners.target.com |
   | Walmart | Walmart Creator / Impact | one of walmart.com/creators or impact.com |
   | The Container Store | via CJ or Impact | check their affiliate page for the current network |
   | IKEA | no US program today | links stay plain; nothing to do |

   Amazon needs a live site with real content before it will approve you, and
   it requires 3 qualifying sales within 180 days of approval or the account is
   closed. See the launch checklist above for when to apply.

2. **Paste the IDs into `js/affiliates.js`.**

   ```js
   export const AFFILIATES = {
     'Amazon':              { param: 'tag', value: 'tidymap-20' },
     'Target':              { wrap: 'https://goto.target.com/c/123456/81938/2092?u={url}' },
     'Walmart':             { wrap: '' },
     'The Container Store': { wrap: '' },
     'IKEA':                {},
   };
   ```

   - Amazon gives you a **tracking tag** (`something-20`). It goes in `value`.
   - Impact and CJ give you a **deep link template**. Paste it whole into
     `wrap`, with `{url}` marking where the destination URL goes. The code
     URL-encodes the destination for you.
   - Leave an entry empty and that retailer keeps plain, unpaid links.

3. **Deploy and check one link.** Open a plan with purchases turned on, click a
   product, and confirm the destination URL carries your tag or network ID. The
   disclosure text should now be visible above the shopping list.

## Rules worth not breaking

- **Disclose before the click.** Handled automatically, but if you add product
  links anywhere new — an email, a social post, a blog page — the disclosure has
  to be there too, and near the link rather than buried in a footer.
- **Don't let commissions pick the products.** The catalog is hand-checked and
  the plan chooses by fit. Keeping that true is both the honest position and
  the one the homepage now states out loud under "Product links".
- **Prices go stale, and so do products.** Amazon in particular forbids
  displaying a scraped price as current. Every entry in `data/catalog.json`
  carries `checked` (when a person last looked at the listing) and `available`
  (whether it could still be bought); the plan shows the checked date beside
  each product and never offers one marked unavailable. A weekly workflow
  (`.github/workflows/product-availability.yml`, running
  `scripts/check-product-links.mjs`) reads each retailer page and fails, which
  emails the owner, when a product still marked available has gone. Its verdict
  is a prompt to look: a person confirms and edits the two fields.
- **Email is special.** Amazon prohibits affiliate links in email entirely. If
  the newsletter ever recommends products, link to a page on the site instead.

## Product photos

Product cards show a drawing of the category (`js/product-art.js`), not a photo
of the SKU. That is a deliberate fallback, not a placeholder nobody got round
to: showing a retailer's photography means either their image API or a
hotlink, and both have a cost.

- **Amazon** photos require the Product Advertising API, which requires an
  approved Associates account with qualifying sales. The owner applies at
  go-live on the new domain (decided 2026-12-08). Until approval, displaying their images is outside the
  licence; once it lands, a scheduled job can fill `img`, `price_usd`,
  `available` and `checked` from the API, and nothing on the cards changes.
- **Impact-based programs** (Target, Walmart, The Container Store) generally
  provide an approved product feed with image URLs once you're accepted.
- **Hotlinking a URL scraped off a product page** works until the retailer
  rotates it, which they do without notice.

When you have a licensed image URL, add it to the product's entry in
`data/catalog.json`:

```json
{
  "id": "home-edit-large-bin-10x10",
  "img": "https://i5.walmartimages.com/...jpeg",
  ...
}
```

Nothing else changes. The product library and the plan's shopping list both
prefer `img` when it's there, fall back to the category drawing when it isn't,
and fall back again if the image fails to load.
