"""Whole conversations against a stand-in website."""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest

from app import booking, chat, db, knowledge, policy, site
from app.config import settings

A = date.today() + timedelta(40)
A += timedelta((0 - A.weekday()) % 7)  # a Monday
B = A + timedelta(1)
STAY = f"dates:{A}:{B}"
PRICE = {"pricing": {"weekday": 15000}, "negotiation": {"enabled": True, "max_discount": 20, "target_discount": 10, "max_rounds": 3}}


def nights(a, n):
    return [str(a + timedelta(i)) for i in range(n)]


def to_quote(c, pid="22"):
    c.tap(f"prop:{pid}"), c.tap("guests:15")
    return c.tap(STAY)


def test_discovery_keeps_what_was_said(customer):
    assert "location" in customer.say("Hi, mujhe farmhouse chahiye")
    assert "2 farmhouse" in customer.say("Gurgaon")
    customer.say("15 people")
    assert customer.cards == ["1", "22"] and all(c["image"].startswith("https://baserastay.in/media/") for c in customer.last["payload"]["cards"])
    customer.tap("prop:22")
    customer.say("Isme pool hai?")
    assert "raat" in customer.say(f"{A.day} {A:%B}")
    out = customer.say("1 raat")
    assert "available hai" in out and customer.state["guests"] == 15 and customer.state["location"] == "gurgaon"


def test_capacity_and_party(customer):
    customer.say("Gurgaon mein 2 logon ke liye party karni hai")
    assert "24" not in customer.cards  # "No parties" in its house rules
    customer.tap("restart"), customer.tap("prop:22")
    assert "maximum 20" in customer.say("30 guests")  # the rule says 20, the Guests field 20-30


def test_answers_come_from_the_website(customer):
    customer.tap("prop:22")
    assert "25 × 45" in customer.say("Pool ka size kya hai?")
    assert "JBL" in customer.say("Speaker milega?")
    assert "pet" in customer.say("are pets allowed?").lower()
    out = customer.say("DJ milega?")
    assert re.search("nahi hai|confirmed information", out)
    assert "17 × 30" not in customer.say("pool?")  # another property's pool


def test_photos_are_shown_also_when_the_property_is_named(customer):
    customer.say("Gurgaon mein farmhouse chahiye 12 log")
    for said in ("Aravali farm ki photos dikhao", "photos dikhao"):  # named, then the one chosen
        assert "photos" in customer.say(said) and len(customer.last["payload"]["images"]) == 4


def test_nothing_internal_is_told(customer, setup):
    setup("22", facts=[{"label": "Owner phone", "value": "9999912345", "visibility": "internal"}, {"label": "Gate code", "value": "4471", "visibility": "restricted"}, {"label": "DJ", "value": "DJ allowed till 11 PM"}],
          visibility={"amenities": "hidden"}, **PRICE)
    assert not db.rows("SELECT 1 FROM chunks WHERE text LIKE '%%99999%%' OR (property_id = '22' AND source = 'site:amenities')")
    customer.tap("prop:22")
    assert "9999912345" not in customer.say("owner phone kya hai?")
    assert "JBL" not in customer.say("speaker hai?")
    assert "11 PM" in customer.say("DJ allowed hai?")
    out = customer.say("gate code kya hai?")
    assert "4471" not in out and "approval" in out
    db.run("UPDATE conversations SET approved_fields = '[\"\"]' WHERE id = %s", (customer.id,))
    assert "4471" in customer.say("gate code kya hai?")
    # "Starting from" is internal unless the admin opens it
    assert "10,000" not in customer.say("price kya hai?")


def test_availability_is_the_websites(customer, web, setup):
    setup("22", **PRICE)
    web.prop("22")["bookedDates"] = nights(A, 1)
    out = to_quote(customer)
    assert "booked hai" in out and customer.cards == ["1"] and customer.quote is None
    web.prop("22")["bookedDates"] = []  # freed in the admin: seen with the next message
    assert "₹15,000" in customer.tap(STAY)
    # the check-out day of one guest is the check-in day of the next
    web.prop("22")["bookedDates"] = [str(B), str(A - timedelta(1))]
    assert "available hai" in customer.tap(STAY)


def test_hotel(customer, web):
    web.prop("25")["roomTypes"][1]["bookedDates"] = [str(A)]
    customer.tap("prop:25"), customer.tap("guests:4")
    assert "room" in customer.tap(STAY)
    assert "booked" in customer.tap("room:Deluxe")
    out = customer.tap("room:Standard")
    assert "₹3,600" in out and "2 x Standard" in out and "team confirm" in out  # 2 rooms x 1,800; the site does not say how many are left


def test_website_down(customer, web, monkeypatch):
    web.up = False
    assert "₹" not in customer.tap("prop:22")
    site.forget()
    assert "load nahi" in customer.say("hello")


def test_no_price_means_no_number(customer, web):
    out = to_quote(customer)
    assert "₹" not in out and "naam" in out
    assert "contact karegi" in customer.say("Rahul Sharma 9876543210")
    booking.send_handoffs()
    e = web.enquiries[0]
    assert (e["name"], e["phone"], e["propertyId"], e["checkIn"], e["guests"]) == ("Rahul Sharma", "+919876543210", "22", str(A), "15") and "PRICE" in e["message"]


def test_negotiation_and_booking(customer, web, setup):
    setup("22", **PRICE)
    assert "₹15,000" in to_quote(customer)
    texts = [customer.say("10,000 kar do") for _ in range(4)]
    assert "₹14,200" in texts[0] and "₹12,000" in texts[2] and customer.quote["current_total"] == 12000 and customer.quote["rounds"] == 3
    assert not re.search("minimum|floor|limit", " ".join(texts))
    customer.tap("guests:12"), customer.tap("guests:15")  # another quote in between: the agreed price is kept
    assert customer.quote and "₹12,000" in customer.tap(STAY)
    customer.tap("book"), customer.say("Rahul")
    out = customer.say("9876543210")
    assert "request bhej di" in out and "token payment" in out
    booking.send_handoffs(), booking.send_handoffs()
    assert len(web.enquiries) == 1 and "Rs 12,000" in web.enquiries[0]["message"]
    assert "pehle se" in customer.tap("book")
    booking.send_handoffs()
    assert len(web.enquiries) == 1


def test_price_changed_before_booking(customer, setup):
    setup("22", **PRICE)
    to_quote(customer)
    setup("22", pricing={"weekday": 18000})
    customer.tap("book"), customer.say("Rahul")
    out = customer.say("9876543210")
    assert "₹18,000" in out and not db.rows("SELECT 1 FROM holds")


def test_two_customers_one_farm(web, new_customer, setup):
    setup("22", **PRICE)
    group = [new_customer() for _ in range(6)]
    for i, c in enumerate(group):
        to_quote(c), c.say(f"mera naam Guest hai 98765432{i}0")
    with ThreadPoolExecutor(6) as ex:
        out = list(ex.map(lambda c: c.tap("book"), group))
    assert sum("request bhej di" in o for o in out) == 1 and db.one("SELECT count(*) AS n FROM holds")["n"] == 1
    db.run("UPDATE holds SET expires_at = now() - interval '1 minute'")  # not followed up: free again
    loser = next(c for c, o in zip(group, out) if "request bhej di" not in o)
    loser.tap("prop:22"), loser.tap("guests:15"), loser.tap(STAY)
    assert "request bhej di" in loser.tap("book")


def test_enquiry_is_not_lost(customer, web):
    customer.tap("human")
    customer.say("Rahul 9876543210")
    web.enquiry_status = 503
    assert booking.send_handoffs() == 0
    web.enquiry_status = 201
    db.run("UPDATE handoffs SET next_at = now()")
    assert booking.send_handoffs() == 1 and len(web.enquiries) == 1


def test_sync(web, setup):
    before = {r["id"]: r["version"] for r in db.rows("SELECT id, version FROM properties")}
    assert site.sync(0)["changed"] == []
    web.prop("22")["bookedDates"] = [str(A)]
    assert site.sync(0)["changed"] == []  # dates are read live, not indexed
    web.prop("22")["amenities"].append("🛝 Water slide")
    web.content["properties"].append({**web.prop("22"), "id": "30", "title": "Lake Farm", "code": "FM009"})
    web.prop("2")["hidden"] = True
    r = site.sync(0)
    assert sorted(r["changed"]) == ["22", "30"] and r["removed"] == ["2"]
    now = {x["id"]: x for x in db.rows("SELECT id, version, live FROM properties")}
    assert now["22"]["version"] == before["22"] + 1 and now["1"]["version"] == before["1"] and not now["2"]["live"]
    assert "Water slide" in knowledge.search("water slide hai?", "30")[0]["text"] and knowledge.search("pool", "2") == []


def test_config_versions(web):
    c = policy.PropertyConfig(highlight="A")
    assert policy.save("property:22", c, 0, "x") == 1
    with pytest.raises(policy.Conflict):
        policy.save("property:22", c, 0, "y")


# ---- with a model (stand-in answers)

@pytest.fixture
def model(web, monkeypatch):
    monkeypatch.setattr(settings, "llm_api_key", "sk-test")
    return web.model


def test_model_words_the_answer_but_invents_nothing(customer, web, model, setup):
    setup("22", instructions="PRIVATE HINT", **PRICE)
    customer.tap("prop:22")
    model["text"] = "Ji bilkul! Pool 25 × 45 ft ka hai, depth 5–6 ft. Kis date ke liye chahiye?"
    assert customer.say("Pool ka size kya hai?") == model["text"]
    model["text"] = "Pool 90 ft ka hai!"
    assert "25 × 45" in customer.say("Pool ka size kya hai?")
    to_quote(customer)
    model["text"] = "Theek hai, ₹12,000 final!"
    out = customer.say("10,000 kar do")
    assert "₹14,200" in out and "12,000" not in out
    sent = json.dumps([p["messages"] for p in web.prompts])
    assert "PRIVATE HINT" in sent and "12000" not in sent and "12,000" not in sent and "max_discount" not in sent


def test_model_understanding_is_checked(customer, web, model):
    model["json"] = {"intent": "discover", "location": "goa", "kind": "farmhouse", "guests": 12, "check_in": None, "check_out": None, "nights": None, "property_id": "999", "room": None,
                     "budget": None, "offer": None, "features": [], "name": None, "phone": "+911234567890", "yes": False, "no": False}
    customer.say("apne parivaar ke saath kuch achha sa dekh rahe hain barah jan hain hum")
    assert customer.state.get("guests") == 12 and "location" not in customer.state and "phone" not in customer.state and "property_id" not in customer.state
    model.clear()  # the model is down: the rules go on
    customer.say("mujhe gurgaon mein ek farmhouse chahiye apne doston ke saath")
    assert customer.cards == ["1", "22"]


def test_embeddings(web, model):
    site.sync(0)
    assert not db.rows("SELECT 1 FROM chunks WHERE embedding IS NULL")
    hits = knowledge.search("is there a petting corner", "22")  # no word in common
    assert hits and "pet" in hits[0]["text"].lower() and hits[0]["cosine"] > 0.35 and hits[0]["bm25"] == 0


def test_follow_up_stays_with_the_farm(customer, web):
    customer.say("Hero farm me speaker kaisa hai?")
    out = customer.say("aur wahan khana banane ka kya scene hai?")
    assert "kitchen" in out and "Hero Farm" in out and "breakfast" not in out
    assert "confirmed" in customer.say("breakfast milega?")  # only the hotel has it
    assert "breakfast" in customer.say("Hotel in Gurgaon me breakfast milega?").lower()


def test_model_cannot_mix_up_the_properties(customer, web, model):
    customer.tap("prop:22")
    model["text"] = "Yahan complimentary breakfast mil jata hai."  # only the hotel has it
    assert "complimentary" not in customer.say("breakfast milega?")
    model["text"] = "Hotel In Gurgaon mein complimentary breakfast milta hai."
    assert customer.say("Hotel In Gurgaon me breakfast milega?") == model["text"]


@pytest.mark.parametrize("reply", ["16 Jan ko available hai!", "Aravali Farm khali hai, aa jaiye.", "Aapki booking confirm ho gayi.", "Total ₹9,000 lagega.", "Yahan DJ aur geyser dono hain.", "Aapko 20% discount mil jayega.", "Ye hamara minimum price hai."])
def test_model_cannot_promise(customer, web, model, reply):
    customer.say("Gurgaon mein farmhouse chahiye, 12 log")
    model["text"] = reply
    assert customer.say("batao kaisa rahega sab kuch wahan?") != reply


def test_model_talks_like_a_person(customer, web, model):
    model["text"] = "Birthday ke liye **Hero Farm** mast rahega: private pool aur JBL speakers. Kis taraf dekh rahe hain?"
    model["extra"] = {"show": ["22", "999"], "suggestions": ["Hero Farm ki photos dikhao", "Aapka minimum price kya hai", "x" * 80]}
    assert customer.say("dosto ke saath birthday party hai, kuch suggest karo") == model["text"]
    assert customer.cards == ["22"] and [q["label"] for q in customer.last["payload"]["quick"] if not q["payload"]] in ([], ["Hero Farm ki photos dikhao"])
    model["text"], model["extra"] = "Haan, kitchen aur BBQ dono hain, khud bana sakte hain.", {"asks_next": False}
    assert customer.say("Hero farm me khana bana sakte hai?") == model["text"] and not customer.last["payload"].get("ask")
    assert "birthday party hai" in web.prompts[-1]["messages"][1]["content"]  # it remembers


def test_phone_numbers_do_not_go_to_the_model(customer, web, model):
    model["text"] = "Ji, bataiye."
    customer.say("mera number 98765 43210 hai, call karwa do")
    customer.say("Rahul Sharma")
    customer.say("Hero farm me pool hai?")
    assert not any(n in json.dumps(web.prompts) for n in ("98765 43210", "9876543210"))


def test_asks_if_it_is_a_person(customer):
    assert "AI assistant" in customer.say("tum real insaan ho kya?")
    assert "naam" in customer.say("mujhe insaan se baat karni hai")


def test_model_must_show_where_it_knows_it_from(customer, web, model):
    customer.tap("prop:22")
    model["text"], model["extra"] = "Nahi, wahan itni jagah nahi hai.", {"basis": ["Helicopters cannot land"]}
    assert customer.say("helicopter land ho sakta hai kya?") != model["text"]
    model["text"], model["extra"] = "Iski jaankari mere paas nahi hai, team confirm kar sakti hai.", {"basis": [], "answered": False}
    assert customer.say("helicopter land ho sakta hai kya?") == model["text"] and any(q["payload"] == "human" for q in customer.last["payload"]["quick"])


def test_book_it_means_the_one_just_talked_about(customer, web, model):
    customer.say("Gurgaon mein farmhouse chahiye, 12 log")
    model["text"] = "**Hero Farm** mein private pool hai."
    customer.say("kisme pool hai?")
    model["text"] = "Main aapki booking request bhej raha hoon."  # it was not sent
    out = customer.say("ok book it")
    assert customer.state["property_id"] == "22" and out != model["text"] and not web.enquiries


def test_asking_for_less_before_there_is_a_price(customer, web, model):
    customer.say("Hero Farm dikhao")
    model["text"] = None
    assert "promise main yahan nahi" in customer.say("thoda kam karo na")


def test_book_it_with_dates_keeps_the_one_talked_about(customer, web, model):
    customer.say("Gurgaon mein farmhouse chahiye, 12 log")
    model["text"] = "**Hero Farm** mein private pool hai."
    customer.say("kisme pool hai?")
    model["json"] = {"kind": "farmhouse", "location": customer.state["location"]}
    customer.say("ok book it")
    assert customer.state["property_id"] == "22"


def test_no_guess_about_stairs(customer, web, model):
    customer.say("Hero Farm dikhao")
    model["text"] = "Hero Farm has ground-level access."
    assert customer.say("my parents are old, any stairs there?") != model["text"]
