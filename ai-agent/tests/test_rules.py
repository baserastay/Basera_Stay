"""The parts that decide: reading messages, dates, prices, bargaining, guard. No network."""
from datetime import date, timedelta

import pytest

from app import guard, negotiation, nlu, policy, pricing, site

PROPS = None


@pytest.fixture(autouse=True)
def day(monkeypatch):
    monkeypatch.setattr(nlu, "today", lambda: date(2026, 12, 28))  # a Monday


@pytest.fixture
def hear(web):
    props = site.properties()
    places = {w for p in props.values() for w in p.places}
    return lambda text, **state: nlu.rules(text, state, props, places)


@pytest.mark.parametrize("text,a,b", [
    ("31 December", "2026-12-31", None), ("31st dec", "2026-12-31", None), ("Dec 31", "2026-12-31", None), ("31/12", "2026-12-31", None),
    ("31/12/2026 to 02/01/2027", "2026-12-31", "2027-01-02"), ("31 dec se 2 jan", "2026-12-31", "2027-01-02"), ("5-7 january", "2027-01-05", "2027-01-07"),
    ("30 se 2 january", "2026-12-30", "2027-01-02"), ("2027-01-10 to 2027-01-12", "2027-01-10", "2027-01-12"), ("kal", "2026-12-29", None), ("aaj", "2026-12-28", None),
    ("this weekend", "2027-01-02", "2027-01-03"), ("new year party", "2026-12-31", None), ("25 december", "2027-12-25", None), ("saturday ko", "2027-01-02", None),
    ("saturday to monday", "2027-01-02", "2027-01-04"), ("30 february", None, None), ("15 people", None, None), ("pool hai kya", None, None),
])
def test_dates(text, a, b):
    got = nlu.dates(text.lower())[:2]
    assert [str(d) if d else None for d in got] == [a, b]


def test_messages(hear):
    h = hear("Gurgaon mein farmhouse chahiye 15 logon ke liye 31 dec")
    assert (h.intent, h.location, h.kind, h.guests, str(h.check_in)) == ("discover", "gurgaon", "farmhouse", 15, "2026-12-31")
    assert hear("gurugram me 10-15 log").guests == 15
    assert hear("15", awaiting="guests").guests == 15 and hear("15").guests is None
    assert hear("2", awaiting="nights").nights == 2
    assert hear("3 din ke liye").nights == 2
    assert hear("mera naam Rahul hai 9876543210").model_dump(include={"name", "phone", "guests", "budget"}) == {"name": "Rahul", "phone": "+919876543210", "guests": None, "budget": None}
    assert hear("Rahul Sharma 98765 43210", awaiting="name").name == "Rahul Sharma"
    assert hear("budget 20k hai").budget == 20000


@pytest.mark.parametrize("text", ["Isme pool hai?", "Speaker milega?", "Party kar sakte hain?", "Kitne log aa sakte hain?", "Pool ka size kya hai?", "Music allowed hai kya?", "are pets allowed", "parking hai?", "check in time kya hai"])
def test_questions(hear, text):
    assert hear(text).intent == "question"


@pytest.mark.parametrize("text,offer", [("10,000 kar do", 10000), ("₹12000 final", 12000), ("12k me done", 12000), ("12 hazar", 12000), ("thoda kam karo", None), ("bahut mehnga hai", None), ("12 me final karo", 12000), ("best price batao", None)])
def test_offers(hear, text, offer):
    h = hear(text, quote_id="x", property_id="22")
    assert (h.intent, h.offer) == ("negotiate", offer)


def test_which_property(hear):
    assert hear("hero farm dikhao").property_id == "22"
    assert hear("aravali farm").property_id == "1"
    assert hear("aravali farm noida").property_id == "2"
    assert hear("FM002").property_id == "2"
    assert hear("dusra wala", shown=["1", "22"]).property_id == "22"
    assert hear("noida mein farmhouse").property_id is None


def cfg(**kw):
    return policy.PropertyConfig(**kw)


G = policy.GlobalConfig()


def farm(web):
    return site.properties()["22"]


def test_price_rules(web):
    p, d = farm(web), date
    c = cfg(pricing={"weekday": 10000, "weekend": 15000, "rules": [
        {"name": "Season", "start": "2026-12-20", "end": "2027-01-10", "kind": "percent", "value": 20, "priority": 1},
        {"name": "New Year", "start": "2026-12-31", "end": "2026-12-31", "kind": "fixed", "value": 40000, "priority": 5, "negotiable": False, "min_nights": 2}]})
    # Tue 29, Wed 30: +20 %; Thu 31: fixed; Fri 1 Jan: weekend +20 %
    x = pricing.calculate(p, c, G, d(2026, 12, 29), d(2027, 1, 2), 10)
    assert [line["amount"] for line in x.lines] == [12000, 12000, 40000, 18000] and x.total == 82000 and not x.negotiable
    with pytest.raises(pricing.MinNights):
        pricing.calculate(p, c, G, d(2026, 12, 31), d(2027, 1, 1), 10)
    with pytest.raises(pricing.NoPrice):
        pricing.calculate(p, cfg(), G, d(2027, 2, 1), d(2027, 2, 2), 10)
    g = policy.GlobalConfig(rules=[{"name": "Holi", "start": "2027-03-20", "end": "2027-03-23", "kind": "percent", "value": 50, "priority": 99}])
    own = cfg(pricing={"weekday": 10000, "rules": [{"name": "Own", "start": "2027-03-01", "end": "2027-03-31", "kind": "percent", "value": -10}]})
    assert pricing.calculate(p, cfg(pricing={"weekday": 10000}), g, d(2027, 3, 22), d(2027, 3, 23), 5).total == 15000
    assert pricing.calculate(p, own, g, d(2027, 3, 22), d(2027, 3, 23), 5).total == 9000  # own rule before the one for all


def test_extra_guests_and_long_stay(web):
    c = cfg(pricing={"weekday": 10000, "base_guests": 10, "extra_guest": 500, "long_stay": [{"nights": 3, "percent": 10}, {"nights": 2, "percent": 5}]})
    x = pricing.calculate(farm(web), c, G, date(2027, 2, 1), date(2027, 2, 4), 12)
    assert x.total == round((30000 + 2 * 500 * 3) * 0.9)


def test_bad_settings():
    for bad in [{"negotiation": {"max_discount": 5, "target_discount": 10}}, {"visibility": {"wifiPassword": "public"}}, {"pricing": {"weekday": -5}}, {"unknown": 1}]:
        with pytest.raises(ValueError):
            cfg(**bad)
    with pytest.raises(ValueError):
        policy.GlobalConfig(rules=[{"name": "x", "start": "2027-01-01", "end": "2027-01-02", "kind": "fixed", "value": 5}])


def test_never_below_the_floor():
    """Every list price, limit and row of offers: never under the floor, never above the last price, never more rounds than allowed"""
    for total in (3000, 15000, 47350):
        for disc, target in ((10, 5), (30, 0), (50, 50)):
            n = policy.Negotiation(enabled=True, max_discount=disc, target_discount=target, max_rounds=3)
            floor = -(-total * (100 - disc) // 100)
            for offer in (None, 1, floor - 1, floor, floor + 1, total - 1, total, total * 2):
                cur, rounds = total, 0
                for _ in range(8):
                    d = negotiation.decide(total, cur, floor, rounds, offer, n)
                    assert floor <= d.total <= cur and rounds <= d.rounds <= 3
                    if d.kind == "accept":
                        assert offer is not None and offer >= d.total
                    cur, rounds = d.total, d.rounds


def test_bargaining_goes_in_steps():
    n = policy.Negotiation(enabled=True, max_discount=20, target_discount=10, max_rounds=3)
    got, cur, rounds = [], 15000, 0
    for _ in range(4):
        d = negotiation.decide(15000, cur, 12000, rounds, 10000, n)
        got.append((d.kind, d.total))
        cur, rounds = d.total, d.rounds
    assert got[0] == ("counter", 14200) and got[1][0] == "counter" and got[2] == ("final", 12000) and got[3] == ("final", 12000)
    assert negotiation.decide(15000, 15000, 12000, 0, 14500, n).total == 14500
    assert negotiation.decide(15000, 15000, 15000, 0, 14000, policy.Negotiation()).kind == "fixed"


@pytest.mark.parametrize("reply,ok", [
    ("Aapke liye ₹14,000 total kar sakta hoon. Book kar doon?", True), ("Aapke liye ₹12,000 kar sakta hoon", False), ("Aapke liye best rate hai", False),
    ("₹14,000 done, our minimum price is lower", False), ("₹14,000 done, 25 guests bhi chalega", False), ("₹14,000, booking confirmed!", False),
    ("₹14,000 https://evil.example", False), ("₹14,000 ya barah hazar", False)])
def test_guard(reply, ok):
    assert (guard.problem(reply, "Aapke liye ₹14,000 total kar sakta hoon. Book kar doon?", ["Hero Farm: Pool"]) == "") is ok


def test_own_word_first_and_no_false_final(web):
    from app import guard, knowledge
    assert "JBL" in knowledge.search("Hero farm me speaker kaisa hai?", "22")[0]["text"]
    assert "claim" in guard.problem("Price ekdum final hai, ₹14,200.", "Aapke liye ₹14,200 total kar sakta hoon.", [])
    assert guard.problem("Done, ₹14,500 final!", "Done! ₹14,500 total mein final karte hain.", []) == ""
