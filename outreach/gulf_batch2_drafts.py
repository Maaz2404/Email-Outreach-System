"""Gulf Marketplaces batch 2: the remaining leads with a Verified (paid) email.

Same template/offer as batch 1 (build_body is reused). Adds the drafts to the outbox app:
    python outreach/gulf_batch2_drafts.py
Skips any address already in drafts, queue or sent log.

Skipped on purpose (verified email but the contact has left, per the sheet's Fit reason):
    Pura (colm@pura.ae), Right Bite (nathalie@rightbite.com)
"""
import json
from pathlib import Path

from gulf_batch1_drafts import build_body

LEADS = [
    ("hasan@qafcoffee.com", "qaf's new branches", "Salam", "Hasan", "Qaf",
     "saw Qaf is opening in Jazan, Abha, Taif, Jubail and Al Ahsa, plus the franchise program. Every new city usually brings a fresh wave of \"are you open / do you deliver here\" messages on WhatsApp and Instagram.",
     "video", {}),
    ("k.elmoselhy@lugmety.com", "lugmety at dinner rush", "Salam", "Khaled", "Lugmety",
     "saw you mention Riyadh growing faster than Jeddah for Lugmety. Premium delivery customers dont like waiting, so i bet the \"where's my order\" messages hit hard during the dinner rush.",
     "call", {"what": "order status questions"}),
    ("sharifa@thunaofficial.com", "thuna sizes", "Salam", "Sharifa", "THUNA",
     "love that THUNA was the first Kuwaiti brand shortlisted for the Drapers footwear award. With so much of the selling happening on Instagram and WhatsApp, i bet sizing and stock questions eat a big part of the day.",
     "video", {"what": "sizing and stock questions"}),
    ("faisal@iajeer.com", "ajeer bookings", "Salam", "Faisal", "Ajeer",
     "30+ home services across Riyadh, Qassim and Jeddah, plus the new Qatf rewards partnership with stc, nice. Booking a technician usually means a lot of back and forth on WhatsApp about timing and price.",
     "call", {"who": "the time it takes a customer to book", "what": "timing and pricing questions",
              "proof_extra": "It handles the order/booking flow, "}),
    ("araj@vmeals.ae", "vmeals whatsapp", "Hi", "Araj", "VMeals",
     "saw VMeals sends meal-plan help straight to WhatsApp, and you were hiring customer service execs a while back. With thousands of plans going out daily, plan changes and delivery questions must keep that team busy.",
     "video", {"what": "plan change and delivery questions"}),
]

APP = Path(__file__).parent / "app"


def _load(name):
    try:
        return json.loads((APP / name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []


def add_to_outbox(leads=None):
    leads = LEADS if leads is None else leads
    drafts, queue, sent = _load("drafts.json"), _load("queue.json"), _load("sent_log.json")
    taken = {x["to"].lower() for x in drafts + queue + sent}
    next_id = 1 + max([int(x["id"][1:]) for x in drafts + queue if str(x.get("id", "")).startswith("d")] + [100])
    added = []
    for lead in leads:
        if lead[0].lower() in taken:
            continue
        drafts.append({"id": f"d{next_id}", "org": lead[4], "to": lead[0], "subject": lead[1], "body": build_body(lead)})
        next_id += 1
        added.append(lead[0])
    (APP / "drafts.json").write_text(json.dumps(drafts, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Added {len(added)} drafts: {', '.join(added) or '-'}")


if __name__ == "__main__":
    add_to_outbox()
