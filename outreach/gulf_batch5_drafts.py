"""Batch 5: Gulf Marketplaces sheet rows 108-127 (Verified (paid) or Published on site), 20 drafts.

Template = the Platter email that got a positive reply. Only the first paragraph (personalisation) changes.
Subjects rotate: "<First>, have a minute" / "<First>, this may be important" / "<First>, you might be interested?"

    python outreach/gulf_batch5_drafts.py
Skips any address already in drafts, queue or sent log.
GENERIC = published business inbox (no verified founder email); labelled in the outbox.
"""
import json

from gulf_batch2_drafts import APP, _load

SUBJECTS = ["{f}, have a minute", "{f}, this may be important", "{f}, you might be interested?"]

BODY = """Hi {first},

{hook}

I'm Maaz. I built a multimodal WhatsApp ordering bot that's live on a real number for a B2B marketplace startup. A customer can place a full order in under 2 minutes, max. While the retailer does their sales operation in under 30 secs.

I'll set up the same thing on your WhatsApp and website chat and cut your response time by 70% and the time a buyer takes to place an order by 40% in 7 days. Until then its free, so nothing to lose on your side.

Mind if i send over a quick custom video showing how it would work for {org}? Just reply "yes" and ill send it today.

Maaz"""

# (sheet row, to, org, first name, personalised first paragraph)
LEADS = [
    (108, "amira@thefolklore.com", "The Folklore", "Amira",
     "saw you're hiring a bilingual customer success specialist for The Folklore's brand community, and that Maison Lyvv is now on Nordstrom through you. With that many small brands onboarding and asking about orders, i bet support is the next thing to scale."),
    (109, "jimmy@spiritrade.com", "Spiritrade", "Jimmy",
     "saw you're hiring Trade Sales in London, and that you were at SIAL Paris last month. With buyers and sellers trading wine and spirits across London and Dubai, i bet the enquiries and deal follow-ups never stop."),
    (110, "camille@highstock.com", "Highstock", "Camille",
     "congrats on the $30M Series A. With brands and wholesale buyers both flooding in after a raise like that, i bet buyer vetting and \"where's my order\" messages are piling up."),
    (111, "ricky.ashenfelter@spoileralert.com", "Spoiler Alert", "Ricky",
     "congrats on ranking no. 310 on the Deloitte 2026 Technology Fast 500, saw your post today. Off-price buyers chasing short-dated CPG deals usually means a lot of time sensitive messages."),
    (112, "cheryl.durzy@libdib.com", "LibDib", "Cheryl",
     "saw your post on the beverage industry layoffs and how you offered intros, that says a lot. You started LibDib with 5 people fielding calls and emails, so i bet maker onboarding and retailer order questions still take up a lot of time."),
    (113, "may@globechain.com", "Globechain", "May",
     "saw your post about how reuse 'gets done badly' when it's left to the end of construction projects. Coordinating donors, charities and SMEs on collections and listings with a small team must be a lot."),
    (114, "contact@agridex.com", "Agridex", "Henry",
     "saw Agridex was a Gold Sponsor at Solana Breakpoint in London this week. With trades across 34 markets and 22 currencies, i bet onboarding, trade status and payment questions never stop."),
    (115, "hello@cureate.co", "Cureate", "Kim",
     "saw applications are open for the 11th Cureate Courses cohort with FORGE in Arkansas, congrats on 100+ entrepreneurs served. Matching local food makers with institutional buyers means lots of onboarding and ordering questions for a small team."),
    (116, "hello@snacfresh.food", "Snac Fresh", "Tilesh",
     "saw Snac Fresh goes live on 1 December and supplier registration is already open. A launch usually means a lot of onboarding and first-order questions landing at once."),
    (117, "chris.edwards@i-curate.co.uk", "i-curate", "Chris",
     "saw your post on how i-curate saves hundreds of hours by putting all purchasing in one place, with clients like The Gleneagles Hotel. Multi-site hotels and care groups usually have a lot of order and invoice queries."),
    (118, "mina@goddiva.co.uk", "TradeGala", "Mina",
     "congrats on Goddiva winning Retailer Tech Innovator of the Year at the Drapers awards. With TradeGala's vendors and retail buyers spread across time zones, i bet order and shipping questions never stop."),
    (119, "jgillie@trucktractortrailer.com", "TruckTractorTrailer", "John",
     "saw the trucking community around TruckTractorTrailer is 32k strong on LinkedIn alone. Buyer and seller enquiries about listings, financing and logistics must pile up."),
    (120, "david@bpiaa.com", "BPI Auctions", "David",
     "saw the '7 tips for your first online auction' post you shared. First-time bidders and sellers asking about registration, fees and collection probably keep your team busy."),
    (121, "john@wastetrade.com", "WasteTrade", "John",
     "saw WasteTrade runs four support desks (customer, logistics, accounts and sales), which says a lot about the enquiry volume across buyers, sellers and hauliers. I bet a lot of those messages are the same few questions."),
    (122, "aaron@airgoods.com", "Airgoods", "Aaron",
     "saw Airgoods now serves 15k+ retailers, and that your AI assistant Olive already handles reorders and order tracking. Since you've built that yourself you'll get this one fast, so i'll keep it short."),
    (123, "arik@meetmable.com", "Mable", "Arik",
     "saw your post about independent stores ordering from 'a dozen different systems', portals, EDI, email threads and reps. That's exactly the kind of chaos that turns into a lot of \"where's my order\" messages."),
    (124, "stephanie@queenofraw.com", "Aloqia", "Stephanie",
     "saw Queen of Raw has rebranded as Aloqia and two new strategic investors just joined, congrats. A bigger scope usually means more brands and suppliers asking about deals and onboarding."),
    (125, "rishabh@thediamondport.com", "The Diamond Port", "Rishabh",
     "saw The Diamond Port is at 1.6M+ diamonds now. With offices across six regions, jewellers asking about stone availability, pricing and certificates at all hours must be constant."),
    (126, "stephen@sourcify.com", "Sourcify", "Stephen",
     "saw 'Manufacturing Runs on Relationships' on your site, love that. Brands asking for quotes, samples and production status across lots of factories must keep the team busy."),
    (127, "hello@enviromate.co.uk", "Enviromate", "Nigel",
     "saw Enviromate gives leftover building materials a second life for free. Contractors listing and collecting surplus must mean a lot of back and forth over messages."),
]

GENERIC = {"contact@agridex.com", "hello@cureate.co", "hello@snacfresh.food", "hello@enviromate.co.uk"}


def main():
    drafts, queue, sent = _load("drafts.json"), _load("queue.json"), _load("sent_log.json")
    taken = {x["to"].lower() for x in drafts + queue + sent}
    next_id = 1 + max([int(x["id"][1:]) for x in drafts + queue if str(x.get("id", "")).startswith("d")] + [100])
    added = []
    for i, (row, to, org, first, hook) in enumerate(LEADS):
        if to.lower() in taken:
            continue
        drafts.append({"id": f"d{next_id}", "org": org + (" (generic inbox)" if to in GENERIC else ""), "to": to,
                       "subject": SUBJECTS[i % 3].format(f=first),
                       "body": BODY.format(first=first, hook=hook, org=org)})
        next_id += 1
        added.append(row)
    (APP / "drafts.json").write_text(json.dumps(drafts, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Added {len(added)} drafts (sheet rows {added})")


if __name__ == "__main__":
    main()
