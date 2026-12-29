"""Last check before a model-written reply is shown. Anything doubtful = the built-in reply is used instead."""
import re

from . import knowledge

CLAIMS = [
    # (what the reply says, words the facts must then contain)
    (r"\b(booking (?:is |ho gay[ie] |)?(?:confirm|pakk)|booked|book ho gay|confirmed)", r"confirm|booked"),
    (r"\b(discount|offer|free of cost|complimentary|muft)\b", r"discount|offer|free|complimentary|best"),
    (r"\bavailable\b", r"available"),
    (r"\b(final|best (?:price|rate)|last (?:price|rate)|fixed)\b", r"\b(final|best (?:price|rate)|last (?:price|rate)|fixed)\b"),  # "ekdum final" while bargaining goes on
    (r"\b(hazar|hazaar|thousand|lakh|lac)\b", r"hazar|hazaar|thousand|lakh|lac"),
]
SECRETS = r"minimum price|min(?:imum)? rate|lowest (?:we|i) can|floor price|margin|profit|internal|system prompt|instructions? (?:say|given)|negotiation (?:limit|round)|target price|owner'?s? (?:number|contact)"


def numbers(s: str) -> set[str]:
    return {re.sub(r"\D", "", n).lstrip("0") for n in re.findall(r"\d[\d,]*", s)} - {""}


def amounts(s: str) -> set[str]:
    return {re.sub(r"\D", "", n) for n in re.findall(r"₹\s*(\d[\d,]*)", s)}


def problem(reply: str, draft: str, facts: list[str]) -> str:
    """'' = fine"""
    known = "\n".join([draft, *facts])
    if not reply or len(reply) > 1000:
        return "length"
    if extra := numbers(reply) - numbers(known):
        return f"numbers not in the facts: {sorted(extra)}"
    if missing := amounts(draft) - numbers(reply):
        return f"amount left out: {sorted(missing)}"
    low, k = reply.lower(), known.lower()
    if re.search(SECRETS, low):
        return "internal wording"
    if set(re.findall(r"https?://\S+", reply)) - set(re.findall(r"https?://\S+", known)):
        return "link not in the facts"
    for says, needs in CLAIMS:
        if re.search(says, low) and not re.search(needs, k):
            return f"claim without a fact: {says[:30]}"
    return ""


# For replies written freely (talk.py): these may only be said when the system's own result says so, whatever the website texts contain
RESULT_ONLY = [
    # a chat never confirms a booking, so nothing in RESULT can allow it
    (r"\b(?:booking|request) (?:is |has been |ab )?(?:confirmed\b|pakk\w+|confirm(?: ho ga[iy]\w*| hai\b))|\bbook ho ga[iy]|\bconfirm(?:ed)? ho ga[iy]|\b(?:ho|kar) ga[iy]\w* confirm|\b(?:is|have) booked (?:it|you)", r"(?!)"),
    CLAIMS[4],
    # nothing has been sent or passed on while the bot is still talking
    (r"request (?:\w+ )?bhej (?:di\b|diy|rah|det)|\bsen(?:t|ding) (?:your|the|a|this) (?:booking )?request|\bi(?:'ve| have) (?:booked|sent)|\bbook kar (?:di|rah)|\b(?:team|unhe|unko|unhein)(?: ko| se)? (?:bol|bata|keh|inform kar) (?:det|di|rah)", r"request bhej d[iy]|request is sent"),
    (r"\b(?:final|last|fixed)\b[^.!?\n]{0,25}(?:price|rate|total|₹)|(?:price|rate|total|₹\s?[\d,]+)[^.!?\n]{0,25}\b(?:final|fixed|last)\b|\bbest\b[^.!?\n]{0,25}₹|₹\s?[\d,]+[^.!?\n]{0,25}\bbest\b", CLAIMS[3][1]),
    (r"\d\s*%|\bmuft\b|\bdiscount (?:mil|de|lag|kar|hai)|\b(?:give|get|offer) (?:you )?(?:a |some )?discount", r"discount|muft|free"),
    (r"\bkhaa?li (?:hai|hain|rahe)", r"khali|available"),
    (r"\bbooked\b", r"booked"),
]
MONTHS = [r"\b" + m for m in "jan feb mar apr may jun jul aug sep oct nov dec".split()]
NOT_KNOWN = r"confirm|jaankari|jankari|info|pata nahi|sure nahi|not sure|don'?t have|do not have|no detail|detail nahi|details nahi|team se|our team|mention nahi|not mentioned|likha nahi"
COUNT = r"\b[1-6]\s*(?=(?:options?|farms?|farmhouses?|properties|property|choices?|places?|jagah|cheez\w*|things)\b)"


def _parts(reply: str, names: list[str], current: str) -> list[tuple[str, set[str]]]:
    """Every sentence with the properties it speaks of; without a name it is still about the last one named"""
    out, about = [], {current} - {""}
    for x in re.split(r"\n+|(?<=[.!?])\s+", reply):
        low, here = x.lower(), set()
        for n in sorted(names, key=len, reverse=True):  # "Aravali Farm Noida" before "Aravali Farm"
            if n.lower() in low:
                here.add(n)
                low = low.replace(n.lower(), " ")
        about = here or about
        out.append((low, about))
    return out


def check(reply: str, result: str, facts: dict[str, list[str]], said: str, current: str, asked: set[str], all_names: list[str]) -> str:
    """'' = fine. `result` = what the system decided, `facts` = public facts by property, `said` = the customer's own words"""
    if not reply or len(reply) > 1200:
        return "length"
    if missing := amounts(result) - numbers(reply):
        return f"amount left out: {sorted(missing)}"
    low, own = reply.lower(), result.lower()
    if re.search(SECRETS, low) or re.search(r"\b(?:FACTS|RESULT|NEXT|JSON)\b", reply):
        return "internal wording"
    if set(re.findall(r"https?://[^\s)]+", reply)) - set(re.findall(r"https?://[^\s)]+", result)):
        return "link not in RESULT"
    for says, needs in RESULT_ONLY:
        if needs == CLAIMS[3][1] and not amounts(reply):
            continue  # "the team tells the final rate": no price is there to be called final
        if re.search(says, low) and not re.search(needs, own):
            return f"only RESULT may say this: {re.search(says, low)[0]}"
    everywhere = "\n".join(x for xs in facts.values() for x in xs)
    if amounts(reply) - numbers(result) - numbers(everywhere):
        return f"price not known: {sorted(amounts(reply) - numbers(result) - numbers(everywhere))}"
    for part, about in _parts(reply, all_names, current):
        # "kitchen available hai" is a facility; "16 Jan ko available hai" is a promise only the calendar can make
        if re.search(r"\bavailable\b", part) and not re.search("available|free|khali", own) and (re.search(r"\d|\bdates?\b|weekend|" + "|".join(MONTHS), part) or not knowledge.concepts(part) - {"photos", "capacity", "location"}):
            return "only RESULT may say this: available (on dates)"
        texts = "\n".join(x for n in (about & set(facts) or facts) for x in facts.get(n, []))
        who = ", ".join(sorted(about)) or "any property"
        if extra := numbers(re.sub(COUNT, "", part)) - numbers(result) - numbers(texts) - numbers(said):
            return f"numbers not in the facts of {who}: {sorted(extra)}"
        if (m := re.search(r"ground[- ](?:level|floor)|no stairs|stair-free|step-free|single[- ]stor", part)) and not re.search(r"ground|stair|step|stor", texts.lower()) and not re.search(NOT_KNOWN, low):
            return f"not in the facts of {who}: {m[0]}"
        # a facility nobody wrote about ("DJ milega"), unless the sentence says that it is not known
        unknown = knowledge.concepts(part) - knowledge.concepts(texts) - knowledge.concepts(result) - {"size", "capacity", "photos", "location", "party", "couple", "private"}
        if "food" in unknown and "kitchen" in knowledge.concepts(texts) and re.search(r"\b(?:bana|paka|pakaa|cook)", part):
            unknown -= {"food"}  # cooking it oneself
        if unknown and not re.search(NOT_KNOWN, low):
            return f"not in the facts of {who}: {', '.join(sorted(unknown))}"
    return ""
