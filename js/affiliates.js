/* ============================================================
   Affiliate link configuration.

   TidyMapper can earn a commission when someone buys through a product
   link. To turn this on, join each retailer's program and paste your
   IDs below. Shoppers pay the same price either way.

   - Amazon:  Amazon Associates (affiliate-program.amazon.com).
              Set value to your tracking tag, e.g. 'tidymap-20'.
   - Target:  Target Partners, runs on impact.com. You get a deep-link
              template; paste it as wrap with {url} where the product
              URL goes, e.g. 'https://goto.target.com/c/123456/81938/2092?u={url}'
   - Walmart: Walmart Creator / impact.com. Same wrap pattern.
   - The Container Store: via CJ or impact. Same wrap pattern.
   - IKEA:    no US affiliate program today, so links stay plain.

   Once any entry is filled in, the site automatically shows the
   required FTC disclosure next to product links (with Amazon's own
   sentence when Amazon is on) and marks paid links sponsored.
   Launch order and programme rules: docs/affiliate-setup.md.
   ============================================================ */
export const AFFILIATES = {
  'Amazon':              { param: 'tag', value: '' },
  'Target':              { wrap: '' },
  'Walmart':             { wrap: '' },
  'The Container Store': { wrap: '' },
  'IKEA':                {},
};

export function withAffiliate(url, retailer){
  const cfg = AFFILIATES[retailer];
  if(!cfg || !url) return url;
  try{
    if(cfg.param && cfg.value){
      const u = new URL(url);
      u.searchParams.set(cfg.param, cfg.value);
      return u.toString();
    }
    // split/join, not replace(): a template using {url} twice (impact.com
    // subId patterns do) must not leak a literal "{url}" into the href.
    if(cfg.wrap) return cfg.wrap.split('{url}').join(encodeURIComponent(url));
  }catch(e){ /* malformed url: fall through to the plain link */ }
  return url;
}

export function affiliatesConfigured(){
  return Object.keys(AFFILIATES).some(affiliateLive);
}

/* rel for an outbound retailer link. Once any program is live the links are
   paid placements, which search engines require be marked sponsored — and
   several programs' terms ask for the same. Plain links until then. */
export function affiliateRel(retailer){
  return affiliateLive(retailer) ? 'noopener sponsored nofollow' : 'noopener';
}

/* Is this retailer's program switched on? */
export function affiliateLive(retailer){
  const cfg = AFFILIATES[retailer];
  return !!(cfg && ((cfg.param && cfg.value) || cfg.wrap));
}

/* Amazon's Operating Agreement requires this exact sentence wherever its
   links appear. Do not reword it. */
export const AMAZON_ASSOCIATE_STATEMENT = 'As an Amazon Associate I earn from qualifying purchases.';

/* The FTC disclosure shown beside product links. Empty while no program is
   live, so an unconfigured site claims nothing it does not do. */
export function affiliateDisclosure(){
  if(!affiliatesConfigured()) return '';
  const base = 'TidyMapper may earn a commission on qualifying purchases made through these links. Prices stay the same for you.';
  return affiliateLive('Amazon') ? `${base} ${AMAZON_ASSOCIATE_STATEMENT}` : base;
}
