"""Batch 3: B2B marketplace founders (Gulf Marketplaces rows 63-75) with a Verified (paid) email.

Same template/offer as batches 1-2, tuned for B2B buyers (restaurants, retailers, contractors).
    python outreach/gulf_batch3_drafts.py
Skips any address already in drafts, queue or sent log.
"""
from gulf_batch2_drafts import add_to_outbox

B2B = {"channel": "your WhatsApp"}

LEADS = [
    ("abdulaziz@shatib.sa", "shatib quotes", "Salam", "Abdulaziz", "SHATIB",
     "saw the Riyadh concrete price index you guys put out for October, smart move. Contractors comparing prices usually means a lot of \"can you quote me this by tomorrow\" messages on WhatsApp.",
     "call", {**B2B, "who": "the time it takes a contractor to get a quote and order",
              "what": "quote and pricing questions"}),
    ("gohar@suplyd.app", "suplyd orders", "Salam", "Gohar", "Suplyd",
     "congrats on making the Africa's Business Heroes top 10. With 5,000+ restaurants on Suplyd, i bet the \"where's my order / can i swap this item\" messages never really stop.",
     "video", {**B2B, "who": "the time it takes a restaurant to place an order",
               "what": "order and substitution questions"}),
    ("samer@z.systems", "z + whatsapp", "Hi", "Samer", "Z",
     "really liked your post on the patience of networks. With 15,000+ hanouts ordering through Z, i bet a lot of them would still rather just WhatsApp their order in.",
     "call", {**B2B, "who": "the time it takes a retailer to place an order",
              "what": "stock and delivery questions"}),
    ("shawkat.shegem@toolmart.me", "toolmart rfqs", "Salam", "Shawkat", "Toolmart",
     "+300% quotations issued in 2025 with zero inventory is impressive. That many RFQs usually means a lot of back and forth with buyers before anything actually gets ordered.",
     "video", {**B2B, "who": "the time it takes a buyer to get a quote and order",
               "what": "RFQ and pricing questions"}),
    ("ahmed.sharkawy@gahezmarket.com", "gahez merchants", "Salam", "Ahmed", "Gahez",
     "16K+ merchants on Gahez and the new website this year, congrats. Saw the support hotline and inbox on the site, so i'm guessing merchant questions about orders and stock come in all day.",
     "call", {**B2B, "who": "the time it takes a merchant to place an order",
              "what": "order and stock questions"}),
]

if __name__ == "__main__":
    add_to_outbox(LEADS)
