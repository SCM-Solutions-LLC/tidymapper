"""Source of the organizing guides (guides.html and the six <space>-organization.html
pages). Edit the copy here, then run: python3 scripts/guides/build-guides.py .
The pages are committed; nothing runs this at deploy time."""
import sys, json, html, os

ROOT = sys.argv[1]
SITE = "https://tidymapper.com/"

BRAND_SVG = ('<svg viewBox="2.5 2.5 19 19" stroke-linecap="round" stroke-linejoin="round">'
  '<rect x="7" y="6.5" width="5.5" height="2.6" rx="0.8" fill="#8EC5F5"/>'
  '<rect x="11" y="10.8" width="6" height="2.6" rx="0.8" fill="#FFDB67"/>'
  '<rect x="7" y="15.1" width="7.5" height="2.6" rx="0.8" fill="#7FD6B0"/>'
  '<path d="M5 4.6v15M19 4.6v15M5 9.9h14M5 14.2h14M5 18.5h14" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>')

GUIDES = []

def guide(**g):
    GUIDES.append(g)

# ---------------------------------------------------------------- pantry
guide(
  slug="pantry-organization", space="pantry", nav="Pantry",
  title="Pantry organization plan: zone every shelf",
  desc="A shelf-by-shelf pantry organization plan: which zones to make, what goes at eye level, what to measure before buying bins, and the mistakes that undo it.",
  h1="How to plan a pantry, shelf by shelf",
  lede="Most pantries fail for the same reason: food goes wherever there is a gap. A plan fixes that by giving every kind of food one home, at a height that matches how often you reach for it.",
  cta="Plan my pantry",
  cta_line="Answer a few questions about your pantry, add photos if you like, and get a shelf-by-shelf plan with a 3D view you can rearrange. Free while TidyMapper is in early access.",
  zones=[
    ("Breakfast", "Cereal, oatmeal, bread, nut butters", "Eye level or just below, near the door"),
    ("Snacks", "Bars, crackers, chips, kids' snacks", "A low shelf if kids help themselves, eye level if not"),
    ("Dinner staples", "Pasta, rice, grains, canned goods, sauces", "Eye level, cans one row deep"),
    ("Baking", "Flour, sugar, baking soda, chocolate chips", "Higher shelf; you use it weekly at most"),
    ("Oils and spices", "Cooking oils, vinegar, spice jars", "Near the stove side, on a turntable or riser"),
    ("Drinks", "Bottled water, juice boxes, coffee, tea", "Floor or bottom shelf; heavy"),
    ("Backstock", "Second jar of peanut butter, bulk packs", "Top shelf or floor, behind the zone it refills"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Empty one shelf at a time.</strong> Pulling everything out at once turns a one-hour job into a whole afternoon. Work top to bottom so crumbs fall onto shelves you have not cleaned yet.</li>
<li><strong>Toss what is expired and group the rest.</strong> Put like with like on the counter: all the pasta together, all the snacks together. The groups you end up with are your zones.</li>
<li><strong>Give each zone a height.</strong> What you reach for every day goes between your shoulders and your hips. Rarely used and bulk items go up high or down low. Heavy things (drinks, bulk bags) go low so nobody lifts them overhead.</li>
<li><strong>Measure before you buy anything.</strong> Write down the shelf depth, the clear height between shelves, and the door opening. Bins that are too deep block the shelf behind them, and a bin taller than the gap is useless.</li>
<li><strong>Contain the small and the floppy.</strong> Snack packets, seasoning packets and half-used bags slide around on an open shelf. A bin per category keeps them together and lets you pull the whole group out to see what is in the back.</li>
<li><strong>Label the shelf edge, not just the bin.</strong> A label on the shelf says where the bin goes back, which matters once other people in the house start using it.</li>
</ol>

<h2>Small pantry or cabinet pantry</h2>
<p>In a pantry cabinet or a reach-in with shelves 12 to 16 inches deep, depth is the problem, not width. Cans and jars get lost behind each other. Three fixes help most:</p>
<ul>
<li><strong>Risers for cans and jars</strong>, so the back row sits higher than the front one.</li>
<li><strong>Turntables in the corners</strong> of an L-shaped pantry, where reaching to the back is hardest.</li>
<li><strong>The back of the door</strong> for spices, foil and wraps, if the door has the clearance. Measure the gap between the shelf fronts and the closed door first.</li>
</ul>

<h2>Common mistakes</h2>
<ul>
<li><strong>Buying containers first.</strong> Matching canisters look great in photos and often do not fit the shelf height. Decide the zones, measure, then buy.</li>
<li><strong>Decanting everything.</strong> Decanting works for things you buy in the same size every time, like flour, sugar and cereal. For everything else, a bin that holds the original package is less work to keep up.</li>
<li><strong>Snacks up high in a house with kids.</strong> If kids cannot reach their snacks, they climb or ask. A low snack bin they can reach is less mess, not more.</li>
<li><strong>No home for backstock.</strong> Without one, the second jar lands wherever there is a gap and the zones blur within a week.</li>
</ul>
""",
  faq=[
    ("What is the best way to organize a pantry?", "Group food into zones by how you use it (breakfast, snacks, dinner staples, baking, drinks), then give each zone a shelf height that matches how often you reach for it. Daily things go at eye level, heavy and bulk things go low, and rarely used things go high."),
    ("How deep should pantry bins be?", "About an inch less than the shelf depth, so the bin does not stick out past the shelf edge or hit the door. Measure the shelf from front edge to back wall before you buy."),
    ("Should I decant everything into clear containers?", "No. Decant what you buy in the same size every time and use often. Everything else is easier to keep tidy in a bin that holds the original package."),
  ],
)

# ---------------------------------------------------------------- closet
guide(
  slug="closet-organization", space="closet", nav="Closet",
  title="Closet organization plan for a small closet",
  desc="Plan a reach-in or walk-in closet: where hanging, folded and shoe zones go, double-hang height, shelf depth, and the measurements to take before buying anything.",
  h1="How to plan a closet layout that stays tidy",
  lede="A closet stays organized when every type of clothing has a fixed place and the things you wear most sit where you can see them without moving anything else. Here is how to lay one out.",
  cta="Plan my closet",
  cta_line="Tell TidyMapper what is in your closet and who uses it, and it builds a zone-by-zone plan with a 3D view of the rods and shelves. Free while it is in early access.",
  zones=[
    ("Everyday hanging", "Shirts, blouses, work pants you wear weekly", "The center of the rod, straight in front of the door"),
    ("Long hanging", "Dresses, coats, long pants hung full length", "One end of the rod, single-hang height"),
    ("Folded", "Sweaters, jeans, t-shirts", "Shelves or drawers at waist to shoulder height"),
    ("Shoes", "Everyday pairs", "Floor rack or a low shelf; one pair deep"),
    ("Bags and accessories", "Bags, belts, scarves, hats", "Hooks on a side wall or bins on a shelf"),
    ("Off-season", "Winter coats in summer, swimwear in winter", "Top shelf in labeled bins"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Take everything out and sort it into the zones above.</strong> Anything you have not worn in a year goes in a donate bag before it goes back in.</li>
<li><strong>Count the hanging space you need.</strong> Line up what you are keeping on the rod and measure how many inches it fills. That number decides whether you need a second rod.</li>
<li><strong>Double-hang where you can.</strong> Shirts and folded-over pants need about 40 inches of drop, so a closet with an 80-inch-plus clear height can take two rods stacked, roughly doubling the hanging space for short items.</li>
<li><strong>Keep shelf stacks short.</strong> A stack of more than about 10 to 12 inches of sweaters falls over the moment you pull one from the middle. Shelf dividers or open bins keep stacks standing.</li>
<li><strong>Put what you wear most in front of the door.</strong> In a reach-in closet with a narrow door, the ends of the rod are hard to see. Put off-season and rarely worn pieces there.</li>
<li><strong>Use one kind of hanger.</strong> Matching slim hangers take less rod space and make the rod easier to scan.</li>
</ol>

<h2>Measurements to take</h2>
<ul>
<li><strong>Width</strong> of the back wall and of the door opening.</li>
<li><strong>Depth</strong> from the back wall to the door frame. A hanging garment needs about 24 inches; less than that and hangers sit at an angle.</li>
<li><strong>Height</strong> to the ceiling and to any existing shelf, so you know if double-hang fits.</li>
</ul>

<h2>Closets shared by kids</h2>
<p>A child can use a closet on their own only if the things they get every day are at their height. A lower rod or a second rod set at about 40 inches, plus open bins for pajamas and socks, does more than any amount of labeling above their reach.</p>

<h2>Common mistakes</h2>
<ul>
<li><strong>Buying a closet system before counting.</strong> Kits come with a fixed mix of rods and shelves. Count your hanging and folded items first.</li>
<li><strong>Deep shelves with no bins.</strong> On a 16-inch shelf, the back half becomes a place things go to be forgotten.</li>
<li><strong>Shoes piled on the floor.</strong> A simple two-tier rack keeps every pair visible and stops the floor from becoming a drop zone.</li>
</ul>
""",
  faq=[
    ("How do you organize a small closet with no space?", "Double-hang the rod where your clothes are short enough, move off-season clothes to labeled bins on the top shelf, use slim matching hangers, and add hooks on the side walls for bags and belts."),
    ("How high should closet rods be?", "A single rod for long hanging is usually set around 66 to 72 inches from the floor. For double-hang, the upper rod sits near 80 to 84 inches and the lower one near 40 inches."),
    ("How deep does a closet need to be for hanging clothes?", "About 24 inches from the back wall gives a hanger room to hang straight. Shallower closets work with hangers set at an angle or with shelves instead of a rod."),
  ],
)

# ---------------------------------------------------------------- garage
guide(
  slug="garage-organization", space="garage", nav="Garage",
  title="Garage organization plan: zones, shelves and walls",
  desc="Plan garage storage by zone: what goes on utility shelving, on the wall and overhead, how to keep the floor clear for the car, and what to measure first.",
  h1="How to plan garage storage so the floor stays clear",
  lede="A garage gets cluttered from the floor up. The fix is to decide where each kind of thing lives on shelves, walls and overhead, so nothing has a reason to land on the floor.",
  cta="Plan my garage",
  cta_line="Describe your shelving and what you store, add photos if you like, and TidyMapper lays out each shelf and wall zone, with a 3D view you can rearrange. Free while it is in early access.",
  zones=[
    ("Car and walkway", "Nothing", "The floor where the car parks and a path to the house door"),
    ("Everyday out-the-door", "Sports bags, scooters, dog leashes", "Hooks or a low shelf closest to the house door"),
    ("Tools and projects", "Hand tools, drills, hardware", "Workbench wall or one shelving unit"),
    ("Garden and outdoor", "Rakes, hoses, soil, pots", "Wall racks nearest the big door"),
    ("Paint and chemicals", "Paint, cleaners, car fluids", "A high or closed shelf, away from kids and heat"),
    ("Seasonal and holiday", "Decorations, camping gear", "Top shelf or an overhead rack, in labeled totes"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Mark the car and the walkway first.</strong> Park, open the doors, and note the space you need to get in and out. That space is off limits for storage.</li>
<li><strong>Sort everything into the zones above.</strong> Do it on the driveway on a dry day. Anything broken, outgrown or duplicated leaves now.</li>
<li><strong>Use the walls before the floor.</strong> Long-handled tools, bikes and ladders go on wall hooks and racks. Every item on a hook is one less thing to step around.</li>
<li><strong>Put bins on shelves, not in stacks.</strong> Stacked totes mean lifting three to reach the bottom one. On utility shelving, one tote per shelf slot is slower to set up and much faster to use.</li>
<li><strong>Use clear, latching totes and big labels.</strong> You should be able to read what is in a bin from the doorway.</li>
<li><strong>Go overhead only for what you need once or twice a year.</strong> Ceiling racks are hard to reach, which makes them right for holiday decorations and wrong for anything else.</li>
</ol>

<h2>What to measure</h2>
<ul>
<li>The <strong>wall length</strong> free of doors, windows and outlets you need to reach.</li>
<li>The <strong>depth you can give up</strong> on each side without blocking car doors. Most freestanding utility shelving is 18 to 24 inches deep.</li>
<li>The <strong>ceiling height and the garage door's path</strong> before buying an overhead rack. The rack must clear the door and the opener rail.</li>
</ul>

<h2>Common mistakes</h2>
<ul>
<li><strong>Buying totes before shelves.</strong> Totes that do not fit the shelf height end up stacked on the floor again.</li>
<li><strong>Chemicals on low shelves.</strong> Paint, pool chemicals and automotive fluids belong up high or in a closed cabinet, especially with kids or pets around.</li>
<li><strong>One giant "misc" bin.</strong> It fills first and is the last place anyone looks. Smaller labeled bins by category are easier to keep up.</li>
</ul>
""",
  faq=[
    ("What should go on garage shelves?", "Things in bins you use a few times a month or less: sports gear by season, camping gear, bulk household supplies and garden supplies. Everyday items go nearest the house door, and long tools go on the wall."),
    ("How deep should garage shelves be?", "Most freestanding garage shelving is 18 to 24 inches deep. Pick the depth that fits your totes without blocking car doors on that side."),
    ("Where should paint and chemicals be stored in a garage?", "On a high or closed shelf, out of reach of children and pets, away from heat sources and the car's exhaust, with lids closed tight."),
  ],
)

# ---------------------------------------------------------------- fridge
guide(
  slug="fridge-organization", space="fridge", nav="Fridge",
  title="Fridge organization: what goes on each shelf",
  desc="A shelf-by-shelf fridge organization plan: where leftovers, produce, dairy and raw meat go, which bins help, and how to stop food getting lost in the back.",
  h1="How to organize a fridge, shelf by shelf",
  lede="A fridge works best when every shelf has a job. Leftovers you can see get eaten, produce in the right drawer lasts longer, and raw meat on the bottom cannot drip onto anything else.",
  cta="Plan my fridge",
  cta_line="Pick your fridge style, tell TidyMapper what you keep and what goes wrong, and get a shelf-by-shelf plan with a 3D view. Free while it is in early access.",
  zones=[
    ("Leftovers and ready-to-eat", "Leftovers, cooked food, yogurt, snacks", "Top or middle shelf at eye level"),
    ("Dairy and eggs", "Milk, cheese, eggs, butter", "A middle shelf, not the door; it stays colder"),
    ("Raw meat and fish", "Anything raw, in a tray or bin", "The bottom shelf, so nothing drips onto other food"),
    ("Produce", "Vegetables in one drawer, fruit in the other", "The crisper drawers"),
    ("Condiments and drinks", "Sauces, dressings, juice", "The door, where it is warmest"),
    ("Kids' snacks", "Cheese sticks, fruit cups, yogurt tubes", "One open bin on a shelf they can reach"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Empty and wipe one shelf at a time</strong>, putting food in a cooler if it will be out more than a few minutes.</li>
<li><strong>Toss what is past its date</strong> and anything you cannot identify.</li>
<li><strong>Assign the zones above.</strong> The door is the warmest part of the fridge, so it suits condiments rather than milk.</li>
<li><strong>Use bins that pull out like drawers.</strong> On a deep shelf, a clear bin lets you slide the whole group forward instead of reaching over the front row.</li>
<li><strong>Give leftovers a front row.</strong> Food at the front gets eaten. Label leftovers with the date they were cooked.</li>
<li><strong>Set up the freezer the same way.</strong> Store flat bags upright like files in a bin, by type, so you can read every label without digging.</li>
</ol>

<h2>Measure the inside, not the outside</h2>
<p>Bins are sized against the inside depth from the shelf front to the back wall, which is usually 15 to 20 inches even though the fridge itself is about 30 inches deep with the doors. Measure the clear height between shelves too; tall bins on a short shelf block the shelf above.</p>

<h2>Common mistakes</h2>
<ul>
<li><strong>Milk in the door.</strong> It is the warmest spot. Keep milk and eggs on a shelf.</li>
<li><strong>Raw meat above produce.</strong> Keep it on the lowest shelf in a tray or bin.</li>
<li><strong>Bins on every shelf.</strong> Too many bins take space and hide food. Use them where small items scatter or where food gets lost at the back.</li>
<li><strong>Packing it tight.</strong> Cold air needs to move. An overstuffed fridge cools unevenly.</li>
</ul>
""",
  faq=[
    ("What is the correct order to store food in a fridge?", "Ready-to-eat food and leftovers on the top shelves, dairy and eggs in the middle, raw meat and fish on the bottom shelf, produce in the crisper drawers, and condiments in the door."),
    ("Where should eggs go in the fridge?", "On a shelf inside the main compartment, in their carton. The door is warmer and changes temperature every time it opens."),
    ("How do I stop food from getting lost in the back of the fridge?", "Use pull-out bins on deep shelves, keep leftovers in a front row, and label them with the date. A weekly check before shopping catches anything that slipped back."),
  ],
)

# ---------------------------------------------------------------- under sink
guide(
  slug="under-sink-organization", space="bathroom", nav="Under-sink",
  title="Under-sink organization: bathroom vanity plan",
  desc="Organize the cabinet under a bathroom sink: working around the pipes, which bins fit, where daily items, backstock, medicines and cleaners go, and what to measure.",
  h1="How to organize under a bathroom sink",
  lede="The cabinet under a sink is awkward: the drain pipe cuts it in half and the door opening is smaller than the space behind it. A plan works around the pipe instead of fighting it.",
  cta="Plan my vanity",
  cta_line="Choose under-sink cabinet, vanity with drawers or wall shelves, tell TidyMapper what you keep there, and get a plan with a 3D view. Free while it is in early access.",
  zones=[
    ("Daily routine", "Toothpaste, skincare, hair products you use daily", "A caddy or drawer at the front, easiest to reach"),
    ("Backstock", "Spare toothpaste, soap, shampoo refills", "Labeled bin at the back or on one side of the pipe"),
    ("Hair tools", "Dryer, straightener, brushes", "A bin or door-mounted holder, away from water"),
    ("Cleaning supplies", "Bathroom cleaner, sponges, gloves", "One caddy you can carry out; with kids, a child lock"),
    ("Medicines and first aid", "Pain relievers, bandages", "Ideally not under the sink; see below"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Empty it and check for leaks</strong> before you put anything back. A plastic liner or tray on the cabinet floor protects it if one starts later.</li>
<li><strong>Measure around the pipe.</strong> Note the width on each side of the drain, the height under the trap, and the door opening. Those three numbers decide which bins fit.</li>
<li><strong>Use the sides of the pipe for tall, narrow bins</strong> and the space under the trap for low bins or a U-shaped under-sink shelf.</li>
<li><strong>Make it pull-out.</strong> Bins with handles or a sliding drawer mean you pull a whole group into the light instead of kneeling and reaching.</li>
<li><strong>Use the inside of the door</strong> for flat items like a hair-dryer holder or a small rack, if it clears the pipe when closed.</li>
</ol>

<h2>Medicines and humidity</h2>
<p>A bathroom gets warm and humid every time someone showers, and many medicine labels say to store them somewhere cool and dry. A closet or kitchen cabinet out of children's reach is often a better home for most medicines than the space under a bathroom sink. Keep only a small first aid kit in the bathroom.</p>

<h2>Common mistakes</h2>
<ul>
<li><strong>Bins too wide for the door.</strong> The door opening is often a few inches narrower than the cabinet. Measure the opening, not the inside.</li>
<li><strong>Everything stacked.</strong> Stacked products topple whenever you pull one out. Use a two-tier rack or stackable drawers instead.</li>
<li><strong>Cleaners within a child's reach.</strong> If small children use the bathroom, put cleaners up high or add a cabinet lock.</li>
</ul>
""",
  faq=[
    ("How do you organize under a bathroom sink with pipes?", "Measure the space on each side of the drain pipe and under the trap. Use tall narrow bins beside the pipe, low bins or a U-shaped shelf under it, and pull-out bins so you can reach the back."),
    ("What should not be stored under a bathroom sink?", "Most medicines, since many labels ask for a cool, dry place; anything that could be damaged by a leak; and cleaners, if small children can reach them without a lock."),
    ("What is the best organizer for under a sink?", "One that fits your measurements: pull-out bins or a sliding drawer for the sides of the pipe, and an expandable U-shaped shelf if the space under the trap is wide enough."),
  ],
)

# ---------------------------------------------------------------- linen
guide(
  slug="linen-closet-organization", space="linen", nav="Linen closet",
  title="Linen closet organization plan by shelf",
  desc="Organize a linen closet by shelf: where sheets, towels, blankets and backstock go, how to keep sheet sets together, and how to stop towel stacks toppling.",
  h1="How to organize a linen closet by shelf",
  lede="A linen closet gets messy because everything in it is soft and stacks badly. Giving each shelf one job and keeping stacks short is most of the fix.",
  cta="Plan my linen closet",
  cta_line="Tell TidyMapper your closet's shape and what you store, and get a shelf-by-shelf plan with a 3D view. Free while it is in early access.",
  zones=[
    ("Bath towels", "Bath towels, hand towels, washcloths", "Eye level; used most"),
    ("Sheet sets", "One set per bed, folded together", "Middle shelf, labeled by bed or room"),
    ("Toiletry backstock", "Spare soap, toothpaste, toilet paper", "Bins on a lower shelf"),
    ("Blankets and duvets", "Spare comforters, throws", "Top shelf, in bags or bins"),
    ("Guest and beach", "Guest sets, beach towels", "Top shelf or the back of a shelf"),
    ("Cleaning", "Cleaning supplies if the closet is the only spot", "Floor or bottom shelf, in a caddy"),
  ],
  body="""
<h2>Step by step</h2>
<ol>
<li><strong>Count what you actually use.</strong> Two sheet sets per bed and two or three towels per person covers most households. Extras beyond that can be donated or moved to an off-season bin.</li>
<li><strong>Keep sheet sets together.</strong> Fold the flat sheet, fitted sheet and all but one pillowcase, then tuck them inside the last pillowcase. One bundle per set, no searching for the matching piece.</li>
<li><strong>Limit stack height.</strong> Towel stacks taller than about 12 inches fall when you pull one from the middle. Shelf dividers keep stacks upright; bins work for hand towels and washcloths.</li>
<li><strong>Label each shelf by bed or room</strong>, so anyone putting laundry away knows where it goes.</li>
<li><strong>Put bulky, rarely used things high.</strong> Spare duvets and guest bedding are light enough to lift down.</li>
</ol>

<h2>Deep shelves</h2>
<p>Linen closets are often 16 to 24 inches deep, which is too deep to see the back. Store towels with the folded edge facing out, put rarely used sets in the back half, and use bins with handles for small items so you can pull the whole bin forward.</p>

<h2>Common mistakes</h2>
<ul>
<li><strong>Folding everything a different way.</strong> Pick one fold for towels so stacks come out the same size and stay stable.</li>
<li><strong>Mixing backstock with linens.</strong> Toilet paper and soap in among towels makes both harder to find. Give backstock its own bin.</li>
<li><strong>No room left for clean laundry.</strong> Leave each shelf a little room so freshly folded towels fit without restacking.</li>
</ul>
""",
  faq=[
    ("How do you organize a linen closet?", "Give each shelf one job: towels at eye level, sheet sets in the middle labeled by bed, toiletry backstock in bins lower down, and bulky blankets on the top shelf. Keep stacks short so they do not topple."),
    ("How do you keep sheet sets together?", "Fold the flat sheet, fitted sheet and spare pillowcases and tuck them inside one pillowcase, so each set is one bundle."),
    ("How many sheet sets and towels should you keep?", "Two sheet sets per bed and two or three bath towels per person covers most households, plus one set for guests."),
  ],
)

ORDER = [g["slug"] for g in GUIDES]

def esc(s):
    return html.escape(s, quote=True)

def head(title, desc, path, extra_ld):
    url = SITE + path
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}" />
<link rel="canonical" href="{url}" />
<meta name="theme-color" content="#23201c" />
<meta name="color-scheme" content="light dark" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="TidyMapper" />
<meta property="og:title" content="{esc(title)}" />
<meta property="og:description" content="{esc(desc)}" />
<meta property="og:url" content="{url}" />
<meta property="og:image" content="https://tidymapper.com/assets/og.png" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="assets/favicon-48.png" sizes="48x48" type="image/png" />
<link rel="icon" href="assets/favicon.svg" />
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png" />
<script type="application/ld+json">
{json.dumps(extra_ld, indent=1, ensure_ascii=False)}
</script>
<!-- critical-css:start -->
<link rel="stylesheet" href="css/tokens.css" />
<link rel="stylesheet" href="css/base.css" />
<link rel="stylesheet" href="css/guides.css" />
<!-- critical-css:end -->
</head>
<body data-site="1">
<a class="skip-link" href="#main">Skip to content</a>

<header class="appbar">
  <div class="appbar-inner">
    <a class="brand" href="index.html" aria-label="TidyMapper home"><span class="brand-icon" aria-hidden="true">{BRAND_SVG}</span><span class="brand-word">TidyMapper</span></a>
  </div>
</header>
"""

FOOT = """
<footer class="guide-footer">
  <nav aria-label="Site">
    <a href="index.html">TidyMapper</a> <a href="guides.html">Organizing guides</a> <a href="privacy.html">Privacy</a> <a href="terms.html">Terms</a> <a href="accessibility.html">Accessibility</a>
  </nav>
  <p>&copy; <span data-year>2026</span> SCM Solutions LLC</p>
</footer>

<script src="js/year.js" defer></script>
</body>
</html>
"""

def cta_box(g):
    href = f"./?plan={g['space']}&amp;ref=guide-{g['space']}"
    return f"""<div class="guide-cta">
    <p>{esc(g['cta_line'])}</p>
    <a class="btn btn-primary" href="{href}">{esc(g['cta'])}</a>
  </div>"""

def more(current):
    items = []
    for o in GUIDES:
        cur = ' aria-current="page"' if o["slug"] == current else ""
        items.append(f'<li><a href="{o["slug"]}.html"{cur}>{esc(o["nav"])}</a></li>')
    return f"""<nav class="guide-more" aria-label="Organizing guides">
    <h2>More organizing guides</h2>
    <ul>{''.join(items)}</ul>
  </nav>"""

def write(name, text):
    with open(os.path.join(ROOT, name), "w") as f:
        f.write(text)

for g in GUIDES:
    path = g["slug"] + ".html"
    ld = {
      "@context": "https://schema.org",
      "@graph": [
        {"@type": "Article", "headline": g["h1"], "description": g["desc"],
         "url": SITE + path, "image": "https://tidymapper.com/assets/og.png",
         "author": {"@type": "Organization", "name": "TidyMapper", "url": SITE},
         "publisher": {"@type": "Organization", "name": "SCM Solutions LLC", "url": "https://scmsolutions.org/"}},
        {"@type": "BreadcrumbList", "itemListElement": [
          {"@type": "ListItem", "position": 1, "name": "Guides", "item": SITE + "guides.html"},
          {"@type": "ListItem", "position": 2, "name": g["nav"], "item": SITE + path}]},
      ]}
    rows = "\n".join(f"      <tr><td>{esc(z)}</td><td>{esc(w)}</td><td>{esc(p)}</td></tr>" for z, w, p in g["zones"])
    faq = "\n".join(f"  <h3>{esc(q)}</h3>\n  <p>{esc(a)}</p>" for q, a in g["faq"])
    page = head(g["title"], g["desc"], path, ld) + f"""
<main class="guide" id="main" tabindex="-1">
  <p class="crumbs"><a href="guides.html">Organizing guides</a> / {esc(g['nav'])}</p>
  <h1>{esc(g['h1'])}</h1>
  <p class="lede">{esc(g['lede'])}</p>
  {cta_box(g)}

  <h2>The zones</h2>
  <table class="zones">
    <thead><tr><th scope="col">Zone</th><th scope="col">What goes there</th><th scope="col">Where it sits</th></tr></thead>
    <tbody>
{rows}
    </tbody>
  </table>
{g['body']}
  <h2>Questions</h2>
{faq}

  {cta_box(g)}
  {more(g['slug'])}
</main>
""" + FOOT
    write(path, page)

# ---------------------------------------------------------------- hub
hub_ld = {"@context": "https://schema.org", "@type": "CollectionPage",
          "name": "Organizing guides", "url": SITE + "guides.html",
          "hasPart": [{"@type": "Article", "headline": g["h1"], "url": SITE + g["slug"] + ".html"} for g in GUIDES]}
cards = "\n".join(f'    <li><a href="{g["slug"]}.html"><strong>{esc(g["h1"])}</strong><span>{esc(g["desc"])}</span></a></li>' for g in GUIDES)
hub = head("Home organizing guides, space by space · TidyMapper",
           "Shelf-by-shelf organizing guides for the pantry, closet, garage, fridge, under the sink and the linen closet: zones, measurements and common mistakes.",
           "guides.html", hub_ld) + f"""
<main class="guide" id="main" tabindex="-1">
  <h1>Organizing guides</h1>
  <p class="lede">How to plan one space at a time: which zones to make, what goes where, what to measure before you buy anything, and the mistakes that undo it.</p>
  <ul class="guide-list">
{cards}
  </ul>
  <div class="guide-cta">
    <p>Want a plan for your own space? Answer a few questions, add photos if you like, and TidyMapper builds a shelf-by-shelf plan with a 3D view. Free while it is in early access.</p>
    <a class="btn btn-primary" href="./?ref=guides">Plan my space</a>
  </div>
</main>
""" + FOOT
write("guides.html", hub)
print("wrote", ORDER + ["guides"])
