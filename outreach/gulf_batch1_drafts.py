"""Save the Gulf Marketplaces batch-1 cold emails as DRAFTS in maaz@synconnekt.com.

Nothing is sent: messages are appended to the IMAP Drafts folder with the \\Draft flag.

Usage (PowerShell):
    $env:HOSTINGER_MAIL_PASSWORD = "<mailbox password>"
    python outreach/gulf_batch1_drafts.py            # save drafts to Hostinger
    python outreach/gulf_batch1_drafts.py --dry-run  # only write .eml files to outreach/eml/

The password is read from the environment and never stored in this file.
"""
import imaplib
import os
import sys
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path

FROM = "Maaz Ahmad <maaz@synconnekt.com>"
IMAP_HOST = "imap.hostinger.com"
IMAP_USER = "maaz@synconnekt.com"

OFFER = (
    "I'll set up the same thing on {channel} and cut your response time by 70% "
    "and {who} by 40% in 7 days. "
    "Until then its free, so nothing to lose on your side."
)
PROOF = (
    "I'm Maaz. I built an end-to-end WhatsApp ordering and inquiry bot that runs on a "
    "real number for a food marketplace startup. It takes the order, answers the "
    "{what} and only pulls in a human when it needs one."
)
CTA_VIDEO = (
    'Want me to record a quick custom video showing exactly how it would work for {org}? '
    'Just reply "video" and ill send it over today.'
)
CTA_CALL = (
    "Free for a 15 min call tomorrow? Reply 11am or 4pm (your time) and i'll send the invite."
)

# (to, subject, greeting, first name, org, hook, cta, overrides)
LEADS = [
    ("hatem@resal.me", "resal + whatsapp", "Salam", "Hatem", "Resal",
     "saw Resal delivers gifts to 40+ cities now, congrats. Gift orders are so time sensitive that i bet the \"has it shipped yet?\" messages never stop around peak season.",
     "video", {}),
    ("b.almubarak@soum.sa", "soum's whatsapp inbox", "Salam", "Bader", "Soum",
     "SAR 300M in sales at 100% growth is wild. Saw the WhatsApp number on the Soum site, so I'm guessing buyer and seller questions land there all day.",
     "call", {}),
    ("oalawwam@roastinghouse.sa", "roasting house question", "Salam", "Osamah", "your branches",
     "congrats on the 3 Great Taste Awards this year. With branches in Riyadh, Jeddah and Khamis Mushait i bet each one gets its own pile of \"is this in stock / when do you open\" messages on WhatsApp and Instagram.",
     "video", {"org_site": "Roasting House"}),
    ("rami@washmen.com", "washmen's whatsapp", "Salam", "Rami", "Washmen",
     "saw Washmen got ranked #1 dry cleaner at the CINET awards, congrats. 25,000 items a day means pickup time and \"where's my order\" messages on WhatsApp must never stop.",
     "call", {"what": "status questions"}),
    ("athbi@justclean.com", "justclean + whatsapp", "Salam", "Athbi", "justclean",
     "saw you're now Entrepreneur in Residence at the Kuwait Digital Startup Campus, nice one. Running justclean across 7 countries must mean customer messages coming in across a lot of timezones and languages.",
     "video", {}),
    ("tarek@enhancefitness.com", "enhance bookings", "Hi", "Tarek", "Enhance",
     "enjoyed your post on what actually works in personal training. With Enhance running across 6 cities, i bet booking and rescheduling messages take up a big chunk of the day.",
     "call", {"who": "the time it takes a client to book", "what": "repeat questions", "proof_extra": "It handles the order/booking flow, "}),
    ("emad@getdoobi.app", "doobi + whatsapp", "Salam", "Emad", "doobi",
     "congrats on meAI getting ISO 27001 certified. Since you're already building AI agents you'll get this one fast, so i'll keep it short.",
     "video", {"proof_tail": " Figured it might be useful for doobi's pickup/laundry chats."}),
    ("shubham@aiza.co", "aiza dms", "Hi", "Shubham", "AIZA",
     "saw AIZA made the BeautyMatter NEXT50, first Middle Eastern brand on it, congrats. With the Ulta launch in Jeddah and Riyadh and such an Instagram-led brand, i bet DMs about shades, orders and delivery are exploding.",
     "call", {"channel": "AIZA's WhatsApp and Instagram"}),
    ("pravin.rai@quickart.ae", "diwali rush at quickart", "Hi", "Pravin", "QuicKart",
     "loved your post on the Diwali rush, orders pouring in, last minute requests and packed dispatch. Thats exactly when WhatsApp order changes pile up too.",
     "video", {"what": "slot/change questions"}),
    ("elli@ellijunior.com", "elli junior inbox", "Hi", "Elli", "Elli Junior",
     "saw your Seamless Middle East panel and what you said about customer experience. With 4,000+ SKUs i bet parents ask a ton of \"does this fit / is it in stock\" questions on WhatsApp and Instagram.",
     "call", {}),
    ("khalid@mealplanet.com", "mealplanet + whatsapp", "Salam", "Khalid", "MealPlanet",
     "congrats on the Jahez partnership for Saudi. Saw MealPlanet links WhatsApp for support on the site, and with 100+ brands i bet subscription changes and meal questions multiply fast.",
     "video", {}),
    ("sabine@idiet.ae", "idiet question", "Hi", "Sabine", "iDiet",
     "saw the Entrepreneur Middle East feature, 3,500+ customers and 1M+ meals a year is awesome. With personalised plans i bet there are lots of \"can i swap this meal\" type messages coming in daily.",
     "call", {}),
    ("lea.mehaweg@maisonsafqa.com", "maison safqa drops", "Hi", "Lea", "a Safqa drop",
     "saw you pitched at the Women Shaping Wealth Demo Day in Riyadh, congrats. With flash-sale drops everyone messages at the exact same moment, so i bet your inbox spikes hard on launch days.",
     "video", {"org_site": "Maison Safqa"}),
    ("karam@baytonia.com", "baytonia whatsapp", "Hi", "Karam", "Baytonia",
     "25,000+ products and 500+ sellers on Baytonia is huge. Saw you list a WhatsApp number on the site, so i bet the \"is this available / when does it arrive\" messages are nonstop.",
     "call", {}),
    ("malik.shehab@goldenscent.com", "golden scent dms", "Salam", "Malik", "Golden Scent",
     "2M customers and 7M app downloads for Golden Scent is crazy, congrats. Fragrance is a lot of \"which one suits me\" questions, so i bet WhatsApp and Instagram never go quiet.",
     "video", {}),
    ("mjaffar@klgtc.com", "klc brands inbox", "Salam", "Mubarak", "KLC",
     "100+ virtual brands across Kuwait, Qatar and UAE is a serious operation. Saw the KLC site only has a contact form, so i bet a lot of order questions and complaints end up on WhatsApp and Instagram instead.",
     "call", {}),
    ("amr@thepetshop.com", "the petshop app", "Salam", "Amr", "The Petshop",
     "saw the new Aura Veterinary Center and the app launch this year, congrats. With 11 stores plus express delivery i bet order status and \"is this in stock\" messages come in all day.",
     "video", {}),
    ("hamza@revibe.me", "revibe + whatsapp", "Salam", "Hamza", "Revibe",
     "congrats on the Series A, saw it in Gulf News. With refurbished devices i bet people ask about condition, warranty and delivery before every purchase, and a lot of that lands on WhatsApp.",
     "call", {}),
    ("jee@kaykroo.com", "people keep ordering", "Hi", "Jihad", "kaykroo",
     "loved your \"people keep ordering\" post, 43% revenue growth in Q4 is great. With 330+ virtual restaurants i bet the WhatsApp and Instagram order questions grow just as fast.",
     "video", {}),
    ("zalabany@dailymealz.com", "dailymealz inbox", "Salam", "Mohamed", "Dailymealz",
     "60+ partner restaurants and 3,000+ corporate clients across Riyadh, Jeddah, Dammam and Kuwait is impressive. With that many subscribers i bet meal-change and delivery messages come in all day.",
     "call", {}),
]


def build_body(lead):
    to, subject, greet, first, org, hook, cta, o = lead
    channel = o.get("channel", "your WhatsApp and Instagram")
    who = o.get("who", "the time customers take to place an order")
    what = o.get("what", "repeat questions")
    proof = PROOF.format(what=what)
    if "proof_extra" in o:
        proof = proof.replace("It takes the order, answers the", o["proof_extra"] + "answers the")
    proof += o.get("proof_tail", "")
    offer = OFFER.format(channel=channel, who=who)
    cta_text = (CTA_VIDEO if cta == "video" else CTA_CALL).format(org=org)
    return (
        f"{greet} {first},\n\n"
        f"{hook}\n\n"
        f"{proof}\n\n"
        f"{offer}\n\n"
        f"{cta_text}\n\n"
        f"Maaz"
    )


def build_message(lead):
    msg = EmailMessage()
    msg["From"] = FROM
    msg["To"] = lead[0]
    msg["Subject"] = lead[1]
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="synconnekt.com")
    msg["X-Unsent"] = "1"
    msg.set_content(build_body(lead))
    return msg


def find_drafts_folder(imap):
    status, folders = imap.list()
    names = []
    for raw in folders or []:
        line = raw.decode("utf-8", "replace")
        name = line.rsplit(' "', 1)[-1].strip('"') if ' "' in line else line.split()[-1]
        names.append((line, name))
        if "\\Drafts" in line:
            return name
    for _, name in names:
        if name.lower().endswith("drafts"):
            return name
    raise SystemExit("Could not find a Drafts folder. Folders: " + ", ".join(n for _, n in names))


def main():
    dry = "--dry-run" in sys.argv
    messages = [build_message(lead) for lead in LEADS]
    if dry:
        out = Path(__file__).parent / "eml"
        out.mkdir(exist_ok=True)
        for lead, msg in zip(LEADS, messages):
            (out / f"{lead[4].replace(' ', '_')}.eml").write_bytes(bytes(msg))
        print(f"Wrote {len(messages)} .eml files to {out} (nothing saved to the mailbox).")
        return
    password = os.environ.get("HOSTINGER_MAIL_PASSWORD")
    if not password:
        raise SystemExit("Set HOSTINGER_MAIL_PASSWORD first.")
    imap = imaplib.IMAP4_SSL(IMAP_HOST, 993)
    imap.login(IMAP_USER, password)
    folder = find_drafts_folder(imap)
    print("Drafts folder:", folder)
    for lead, msg in zip(LEADS, messages):
        typ, _ = imap.append(f'"{folder}"', "\\Draft", imaplib.Time2Internaldate(time.time()), bytes(msg))
        print(("saved " if typ == "OK" else "FAILED ") + lead[0])
    imap.logout()


if __name__ == "__main__":
    main()
