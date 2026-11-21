"""Batch 6: 20 B2B leads from the Gulf Marketplaces sheet (rows 101-156 not yet emailed; Verified (paid) or Published on site).

New format (2026-11-20):
  background = WhatsApp ordering bot (text, voice, photos) + embedded "here" link
  offer      = free 7-day pilot measured on order time / first-response time / repeat orders (US leads: "socials" not "WhatsApp")
  CTA        = "Worth a 15-min call to scope it? Reply if this interests you."
Only the first paragraph (personalisation) changes per lead. Subjects rotate: have a minute / this may be important / you might be interested?

    python outreach/gulf_batch6_drafts.py
The body holds [here](url); the outbox turns it into a real hyperlink when sending (see render_parts in app/server.py).
Skips any address already in drafts, queue or sent log.
"""
import json

from gulf_batch2_drafts import APP, _load

DEMO_URL = "https://www.linkedin.com/feed/update/urn:li:activity:7523807302156443648/"
SUBJECTS = ["{f}, have a minute", "{f}, this may be important", "{f}, you might be interested?"]

BODY = """Hi {first},

{hook}

I'm Maaz. I built a WhatsApp ordering bot (text, voice, photos) for a B2B marketplace startup: a buyer places a full order in under 2 minutes, improving conversion rate and engagement.

See it in action [here](""" + DEMO_URL + """).

I'd set up the same on {poss} {channel} and web portal as a free 7-day pilot, measured against your current order time, first-response time and repeat orders. If it doesn't move them, you've lost nothing.

Worth a 15-min call to scope it? Reply if this interests you.

Maaz"""

# (sheet row, to, org, first name, region 'UK'|'US', first paragraph)
LEADS = [
    # --- Verified (paid) ---
    (132, "rob@material-index.co.uk", "Material Index", "Rob", "UK",
     "congrats on the FOOTPRINT+ Changemaker Award, and love your post on why you started Material Index: contractors paying to throw away good materials. Matching sellers and buyers of reclaimed materials is probably a lot of back and forth."),
    (133, "melodie@maxretail.com", "Max Retail", "Melodie", "US",
     "saw you're exhibiting at The Running Event in December and leading a workshop on the 1st. With thousands of independent retailers listing and buying stale inventory, i bet onboarding and order questions never stop."),
    (136, "margaret@mobiusmaterials.com", "Mobius Materials", "Margaret", "US",
     "love that you invited the DRAM shortage \"victims\" to meet at Embedded World. Buyers hunting rare parts usually need quotes and lead times fast."),
    (140, "matej@wasteless.bio", "Wasteless Bio", "Matej", "UK",
     "love the line \"where lab supplies get a second life\". Labs listing surplus reagents and equipment must keep asking about pricing and shipping."),
    (141, "mac@instockrx.com", "InStockRx", "Mac", "US",
     "saw InStockRx sponsored the Washington State Pharmacy Association reception at NCPA 2026. Pharmacies trading stock and sorting out DSCSA compliance must send a lot of support questions."),
    (142, "kmcgee@componentsense.com", "Component Sense", "Kenny", "UK",
     "saw you were at electronica Munich with the team to meet manufacturers on excess inventory. Part numbers, traceability and pricing questions from buyers across three continents must never stop."),
    (144, "luke@gearflow.com", "Gearflow", "Luke", "US",
     "saw Gearflow was rebuilt AI-native from scratch to go beyond parts into field procurement. Parts and rental requests from the job site arrive constantly and need fast replies, i bet."),
    (145, "jtouma@dismantld.com", "Dismantld", "Joseph", "US",
     "loved your post about the mechanic's coffee tin of spare hardware. Dealers asking about availability, compatibility and shipping on used heavy machinery parts must be nonstop."),
    (148, "murat.askin@staalx.com", "StaalX", "Murat", "US",
     "saw your weekly StaalX newsletter on what the midterms could mean for Section 232 steel tariffs. With prices moving, contractors asking for real-time quotes and delivery updates must be constant."),
    (150, "solomon@agrodity.com", "Agrodity", "Solomon", "US",
     "saw Agrodity is onboarding verified US farmers and grain buyers right now. Verifying and matching lots with a small team must mean a lot of questions."),
    (155, "daniil@lgdeal.com", "LGDeal", "Daniel", "US",
     "saw you flew to SEMICON Europa in Munich last minute to meet the FTDiam partners. Jewellers and traders asking about stone specs, pricing and certificates across time zones must be constant."),
    (156, "pregalado@twinfarms.market", "Twin Farms", "Pablo", "US",
     "saw Twin Farms was picked for the HudsonAlpha x gener8tor AgTech accelerator, congrats. US buyers ordering from Latin American farms means lots of logistics and traceability questions."),
    # --- Published on site ---
    (139, "Alex@REVO.tech", "REVO.tech", "Alex", "US",
     "saw you're listing used AMD MI250 and MI300X servers and asking buyers to email quantity and destination. Quote requests for specific GPU configs through one inbox must pile up."),
    (151, "sk@stokkex.com", "Stokkex", "Samuel", "UK",
     "saw Stokkex is onboarding a limited number of verified companies in energy and infrastructure. Access requests and buyer and supplier verification landing in a founder-run inbox must take a lot of time."),
    (153, "andrew@borrowpit.com", "Eiffel Trading", "Andrew", "US",
     "loved your post about the contractor about to buy brand new sheet pile at full price while a perfectly good stack sits 80 miles away. Matching contractor requests to surplus stock is probably all enquiries."),
    # --- Published, generic inbox ---
    (152, "hello@reneematerials.co.uk", "Renée Materials", "Frieda", "UK",
     "saw you shared the Circular Munich open call for a repair and refurbishment centre operator. Coordinating corporate donors, buyers and creatives on collections must be a lot for a small team."),
    (154, "sales@borrowpit.com", "BorrowPit", "Jordan", "US",
     "saw you shared Eiffel Trading's Houston hiring post. With brokers sourcing dirt and aggregates for contractors, quote and matching requests must pile up."),
    (101, "hello@thefinefoodangel.co.uk", "The Fine Food Angel", "David", "UK",
     "saw The Fine Food Angel is now at 1,000 products with the new Local Producers feature. Independent delis and farm shops juggling lots of small producer orders probably message a lot."),
    (103, "hello@curate-beauty.com", "Curate Beauty", "Samantha", "UK",
     "love that Curate Beauty is only for indie beauty and wellness brands. You said the admin grows with every new brand and client, so i bet orders and retailer questions still eat your time."),
    (128, "help@rootedfarmers.com", "Rooted Farmers", "Amelia", "US",
     "saw the Rooted Marketplace gives farms access to 7,500+ wholesale buyers. With ordering, invoicing and buyer messaging across so many farms, i bet support questions never stop."),
]

GENERIC = {"hello@reneematerials.co.uk", "sales@borrowpit.com", "hello@thefinefoodangel.co.uk",
           "hello@curate-beauty.com", "help@rootedfarmers.com"}


def build(i, lead):
    row, to, org, first, region, hook = lead
    poss = org + ("'" if org.endswith("s") else "'s")
    channel = "WhatsApp" if region == "UK" else "socials"
    return (SUBJECTS[i % 3].format(f=first),
            BODY.format(first=first, hook=hook, poss=poss, channel=channel))


def main():
    drafts, queue, sent = _load("drafts.json"), _load("queue.json"), _load("sent_log.json")
    taken = {x["to"].lower() for x in drafts + queue + sent}
    next_id = 1 + max([int(x["id"][1:]) for x in drafts + queue if str(x.get("id", "")).startswith("d")] + [100])
    added = []
    for i, lead in enumerate(LEADS):
        if lead[1].lower() in taken:
            continue
        subject, body = build(i, lead)
        drafts.append({"id": f"d{next_id}", "org": lead[2] + (" (generic inbox)" if lead[1] in GENERIC else ""),
                       "to": lead[1], "subject": subject, "body": body})
        next_id += 1
        added.append(lead[0])
    (APP / "drafts.json").write_text(json.dumps(drafts, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Added {len(added)} drafts (sheet rows {sorted(added)})")


if __name__ == "__main__":
    main()
