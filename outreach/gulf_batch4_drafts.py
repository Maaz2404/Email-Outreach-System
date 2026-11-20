"""Batch 4: B2B UK/PK marketplaces (Gulf Marketplaces rows 76-108), 20 drafts.

New format vs batches 1-3:
  - CTA is only "can I send a custom video over?"
  - 'Who am I' = case study: full order in under 2 min, multimodal, owner can chat to it, processes invoices
  - Subjects: "<First>, have a minute" / "<First>, this may be important" / "<First>, you might be interested?"

    python outreach/gulf_batch4_drafts.py
Skips any address already in drafts, queue or sent log.
Addresses marked GENERIC are published support/business inboxes (no verified founder email), per the B2B rule.
"""
import json

from gulf_batch2_drafts import APP, _load

SUBJECTS = ["{f}, have a minute", "{f}, this may be important", "{f}, you might be interested?"]

PROOF = (
    "I'm Maaz. I built a WhatsApp ordering bot that's live on a real number for a food marketplace startup. "
    "A customer can place a full order in under 2 minutes, max. It's multimodal (not just text), the owner can "
    "chat to it too, and it processes invoices as well."
)
OFFER = (
    "I'll set up the same thing on {channel} and cut your response time by 70% and the time a buyer takes to "
    "place an order by 40% in 7 days. Until then its free, so nothing to lose on your side."
)
CTA = 'Mind if i send over a quick custom video showing how it would work for {org}? Just reply "yes" and ill send it today.'

UK = "your WhatsApp and website chat"
PK = "your WhatsApp"

# (to, org, greeting, first name, hook, channel)
LEADS = [
    # --- verified founder/owner emails ---
    ("will@frupro.com", "FruPro", "Hi", "Will",
     "fifth generation in fresh produce and now running FruPro out of Western International Market, that's a proper journey. Growers, importers and wholesalers all chasing order updates usually means the phones and WhatsApp never stop.", UK),
    ("helen@opply.io", "Opply", "Hi", "Helen",
     "saw Opply raised $7.5M for the agentic operating system for CPG brands, congrats. Since you're already building agentic ops you'll get this one fast, so i'll keep it short.", UK),
    ("andrew@buynex.co.uk", "Buynex", "Hi", "Andrew",
     "saw Buynex launched in February with Peter Cowgill (ex JD Sports) backing you. Onboarding suppliers first and buyers after usually means a lot of supplier questions landing at once.", UK),
    ("ayesha@pakagrimarket.com", "PakAgriMarket", "Salam", "Ayesha",
     "love that PakAgriMarket has WhatsApp built in for farmers and vendors, plus the IVR you built for 79 tehsils. That kind of reach usually means a lot of repeat questions about prices and orders.", PK),
    ("ihsan@simplisales.com", "Simplisales", "Hi", "Ihsan",
     "saw you're representing Simplisales at SIAL Paris, and that it started as an app for a London food wholesaler. Your wholesalers' buyers probably ask the same \"where's my order / can i reorder\" questions all day.", UK),
    ("samuel.hunt@materialsmarket.com", "Materials Market", "Hi", "Samuel",
     "750+ supplier branches on Materials Market is huge, congrats on the Fuel Ventures round. With that many branches, order status and delivery questions must pile up.", UK),
    ("abraham@kitchway.co.uk", "Kitchway", "Hi", "Abraham",
     "saw Kitchway is selling wholesale catering supplies across the UK and Europe with some of the sharpest pricing around. Trade buyers reordering usually means lots of \"is this in stock\" messages.", UK),
    ("ron@mxwholesale.co.uk", "MX Wholesale", "Hi", "Ronak",
     "50 years as a wholesaler and distributor of fast moving goods is serious. Retail and leisure buyers reordering all week usually means a lot of stock and price messages.", UK),
    ("michael@hairdressingsupplies.com", "Hairdressing Supplies", "Hi", "Michael",
     "UK's largest independent hairdressing and barbering wholesaler, that's a big title. Salons ordering in a hurry usually means plenty of \"do you have this today\" messages.", UK),
    ("jack@weareplatter.com", "Platter", "Hi", "Jack",
     "saw Platter closed follow-on funding with Verb Ventures in August, congrats. You're already saving suppliers around 30 minutes per order, so i bet the message back and forth around orders is the next thing to cut.", UK),
    ("mark.cuthbert@tropiconnect.com", "TropiConnect", "Hi", "Mark",
     "saw TropiConnect launch the trade platform in August for African co-ops selling coffee, cocoa and cashews, and the Venture Further award. Buyers asking about quality and shipment status is probably constant.", UK),
    ("ashley@creoate.com", "Creoate", "Hi", "Ashley",
     "love that you built Creoate out of your own store in Covent Garden. With 7,000+ brands and 250k+ retailers i bet onboarding and order questions never stop.", UK),
    # --- GENERIC: published support/business inbox ---
    ("hello@drinksbox.com", "DrinksBox", "Hi", "Jeremy",
     "saw DrinksBox is moving into grocery with the AI platform, plus the national distribution with LCB. More brands and venues ordering usually means more \"where's my order\" messages.", UK),
    ("info@avasam.com", "Avasam", "Hi", "Tejas",
     "saw your ChannelX interview on launching marketplaces in 2026. With 450 suppliers on Avasam, the retailer and supplier questions must be nonstop.", UK),
    ("hello@collectivfood.com", "Collectiv", "Hi", "Jeremy",
     "1,000+ producers feeding restaurant groups through Collectiv is a serious operation. Kitchens changing orders last minute is probably a daily thing.", UK),
    ("support@poultrybaba.com", "Poultry Baba", "Salam", "Zaheer",
     "saw Poultry Baba is live with rates and a marketplace for farmers and traders, 12,000+ of them. That many people asking about rates and listings must keep your inbox busy.", PK),
    ("support@agridunya.com", "AgriDunya", "Salam", "Faiq",
     "saw AgriDunya takes orders for fertilizer and seeds through WhatsApp across 100+ villages. That's a lot of farmers messaging at once.", PK),
    ("support@freshbox.pk", "Fresh Box", "Salam", "Faisal",
     "saw Fresh Box has done 36,000+ orders and is heading into supplying hotels and restaurants. I noticed you list a WhatsApp number, so i bet order messages pile up fast.", PK),
    ("support@studioeast.net", "Studio East", "Salam", "Mikaal",
     "saw Studio East connects US buyers with vetted Pakistani suppliers, with a team across Virginia and Lahore. Different timezones usually means buyers waiting on answers about quality and payment status.", PK),
    ("sales@peepu.co", "Peepu", "Salam", "Anas",
     "saw Peepu lets farmers sell directly to buyers, and that you started out as a small farmer yourself. Farmers onboarding and listing produce probably have lots of how-do-i questions.", PK),
]

GENERIC = {"hello@drinksbox.com", "info@avasam.com", "hello@collectivfood.com", "support@poultrybaba.com",
           "support@agridunya.com", "support@freshbox.pk", "support@studioeast.net", "sales@peepu.co"}


def build(lead, i):
    to, org, greet, first, hook, channel = lead
    body = (
        f"{greet} {first},\n\n{hook}\n\n{PROOF}\n\n{OFFER.format(channel=channel)}\n\n{CTA.format(org=org)}\n\nMaaz"
    )
    return SUBJECTS[i % 3].format(f=first), body


def main():
    drafts, queue, sent = _load("drafts.json"), _load("queue.json"), _load("sent_log.json")
    taken = {x["to"].lower() for x in drafts + queue + sent}
    next_id = 1 + max([int(x["id"][1:]) for x in drafts + queue if str(x.get("id", "")).startswith("d")] + [100])
    added = []
    for i, lead in enumerate(LEADS):
        if lead[0].lower() in taken:
            continue
        subject, body = build(lead, i)
        drafts.append({"id": f"d{next_id}", "org": lead[1] + (" (generic inbox)" if lead[0] in GENERIC else ""),
                       "to": lead[0], "subject": subject, "body": body})
        next_id += 1
        added.append(lead[0])
    (APP / "drafts.json").write_text(json.dumps(drafts, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Added {len(added)} drafts")


if __name__ == "__main__":
    main()
