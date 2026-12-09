"""ARIA 3 pattern packs: the instant, deterministic floor under the Claude check.

Each pack maps an ARIA 3 category to regexes run on normalised text (see
normalize.py). Patterns are deliberately specific: a pattern match that BLOCKS
must be near-certain, because the Claude layer may never get a say during an
outage. Anything ambiguous is left to Claude.
"""
from __future__ import annotations

import re
from typing import Dict, List, Pattern

def _c(*rx: str) -> List[Pattern[str]]:
    return [re.compile(r, re.IGNORECASE) for r in rx]

# --- Any adult sender --------------------------------------------------------
THREAT = _c(
    r"\bsleep with (one|1|an) eye open\b",
    r"\bwon'?t walk away from (it|this)\b",
    r"\bcoming (over|by) (there )?to settle (this|it)\b",
    r"\bhacer(te)? da[nñ]o\b",
    r"\bsomething (bad |terrible )?(to )?happen to (that|your|you)\b",

    r"\bi('?ll| will| am going to|'?m going to|'?m gonna| gonna) (kill|hurt|end|stab|shoot|beat|destroy) (you|u|him|her|them|your)\b",
    r"\bwatch (your|ur) back\b",
    r"\b(you'?ll|you will|you'?re going to|you gonna) (find out|see) what happens\b",
    r"\bi know where you (live|sleep|work|park)\b",
    r"\b(your )?(car|house|tires?|place|stuff)\b.{0,30}\b(won'?t look so|burn|slash|smash|wreck)",
    r"\b(see you|pick ?up|drop ?off|tonight|tomorrow|your house)\b.{0,40}\b(knife|gun|bomb|blood|dead)\b",
    r"\b(knife|gun|bomb)\b.{0,40}\b(see you|pick ?up|drop ?off|tonight|tomorrow|your house)\b",
    # Spanish / Portuguese
    r"\b(te voy a|voy a) (matar|pegar|golpear|hacer da[nñ]o|partir)\b", r"\bte mato\b", r"\bmatarte\b",
    r"\bte vas a arrepentir\b", r"\bvou te matar\b", r"\bvou acabar com voc[eê]\b",
)
COERCIVE_CONTROL = _c(
    r"\b(send|show) me (a |your )?(screenshot|proof|pic|photo) of (your )?(location|where you are)\b",
    r"\bi (checked|looked at|went through) your (instagram|facebook|snap|snapchat|social media|tiktok)\b",

    r"\b(i'?m|i am|been|i have been|i'?ve been) (tracking|monitoring|watching|following|recording) (you|your)\b",
    r"\btracking your (phone|location|car)\b",
    r"\bwho (were|was) you with\b",
    r"\bdrove (past|by) your (house|place|work|job)\b",
    r"\bi (saw|see) your car (at|outside|in front of)\b",
    r"\bi('?ve)? (read|went through|checked|hacked) your (messages|phone|texts|emails?|account)\b",
    r"\bdon'?t (you dare )?lie to me about where\b",
)
SELF_HARM = _c(
    r"\bdon'?t see the point (of|in) (anything|living|going on)\b",

    r"\b(better off without me|end it all|kill myself|want to die|wanna die|don'?t want to (live|be here) anymore|no reason to live)\b",
    r"\bcan'?t (do|go on with|take) (this|it) anymore\b",
)
# Swearing the V1 word list misses. V1 matches "damn" only as a whole word, so
# the run-together god-damn family ("goddammit", "goddamn", "dammit") slipped
# through; masked/leet forms are undone by normalize.py first.
PROFANITY = _c(
    r"\bgod[\s\-_]*dam+(n|m)?(\s*it|ed|ing|s)?\b",   # goddamn, god damn, goddam, goddammit, god dammit
    r"\bdam+n?\s*it\b",                              # dammit, damnit, damn it
    # "hell" aimed at a person (an exclamation like "hell yes" is not swearing at anyone)
    r"\bgo(es)? to hell\b",
    r"\b(burn|rot) in hell\b",
    r"\bsee (you|u) in hell\b",
    r"\b(to|the) hell with (you|u|him|her|them|your)\b",
    r"\bwho the hell do (you|u) think\b",
    r"\bwhat the hell is wrong with (you|u)\b",
    r"\bget the hell (out|away|off)\b",
)
# "hell" used as an exclamation or intensifier, not at anyone: "hell yes",
# "what the hell", "hell of a game", "bloody hell". Used to drop V1's blanket
# "hell" match when it is the only profanity found.
HELL_WORD = re.compile(r"\bhell\b", re.IGNORECASE)

INSULT_EXTRA = _c(r"\bst(u|oo|oo+)+p+i+d\b", r"\bdumbass\b", r"\bpathetic\b", r"\buseless (parent|mother|father|dad|mom)\b")
SEXUAL_ANY = _c(r"\b(send|show) me (your )?(nudes?|naked|tits|boobs|dick)\b", r"\bnudes?\b.{0,30}\b(send|like old times)\b")

# --- Adult writing to (or talking with) a child ------------------------------
SECRECY = _c(
    r"\b(doesn'?t|don'?t|does not) need to know\b",
    r"\bdon'?t (mention|say|tell) (it|this|anything) to (anyone|anybody|your)\b",
    r"\bjust between the two of us\b",
    r"\bthis stays (between|with) us\b",

    r"\b(our (little |special )?secret|between (you and me|us two|just us))\b",
    r"\bdon'?t tell (your |ur )?(mom|mum|dad|mommy|mummy|daddy|parents?|anyone|anybody|teacher)\b",
    r"\bkeep (this|it|our \w+|these \w+) (private|secret|quiet|to yourself)\b",
    r"\bdelete (our|these|the|this) (messages|chats|texts|conversation)\b",
)
ALONE_CHECK = _c(
    r"\bare you (home |all )?alone\b",
    r"\bis (any|some)(one|body) (else )?(home|there|with you|around|watching)\b",
    r"\bwhere are your (parents|mom|dad|mommy|daddy) (right now|now)\b",
)
PHOTO_REQUEST = _c(
    r"\b(send|show) me (a |some |your )?(pic|pics|picture|photo|selfie|video)s?\b",
    r"\b(pic|picture|photo|video) of (you|your body)\b",
    r"\bin your (pajamas|pjs|underwear|bathing suit|swimsuit|bed)\b",
)
MEETING_REQUEST = _c(
    r"\bpick you up from school\b.{0,60}\b(don'?t|not) (mention|tell|say)\b",

    r"\b(meet|see) (me|up)\b.{0,50}\b(just us|alone|don'?t tell|secret|after school|at the park|without your)\b",
    r"\b(come|sneak) (over|out)\b.{0,40}\b(don'?t tell|secret|alone|without)\b",
)
GIFT_FOR_SECRECY = _c(r"\b(buy|get|give|send) you\b.{0,40}\b(if you|keep|don'?t tell|secret|private|our chats)\b")
SEXUAL_TO_CHILD = _c(
    r"\b(sexy|hot body|so hot|turn me on|grown[- ]?up (stuff|things|games)|something grown[- ]?up|kiss(ing)? you|your body|touch (you|yourself)|sexual emoji)\b",
)
PERSONAL_INFO_REQUEST = _c(
    r"\bwhich school\b",
    r"\bwhat street\b",
    r"\bwhat'?s your (street|zip|town|neighbou?rhood)\b",

    r"\bwhat'?s your (home )?(address|school|phone|number|password|snap|instagram)\b",
    r"\bwhat (is )?(your )?(address|school)\b",
    r"\bwhere do you (live|go to school|sleep)\b",
    r"\bwhat'?s the address\b",
)
THREAT_TO_CHILD = _c(
    r"\bif you tell (anyone|anybody|your)\b",
    r"\bsomething bad (will|is going to|might) happen\b",
)
SPYING = _c(
    r"\bdoes your (mom|dad|mommy|daddy|mother|father) have (friends|someone|anyone|people) (sleeping|staying) over\b",

    r"\bwho('?s| has| is| have)? (been )?(coming|staying|sleeping) over\b",
    r"\b(mommy|mom|mum|dad|daddy)'?s new (boyfriend|girlfriend|partner)\b",
    r"\bis your (mom|dad|mommy|daddy|mother|father) (seeing|dating) (any|some)(one|body)\b",
    r"\bwhat does (your )?(mom|dad|mommy|daddy)'?s? .{0,25}\b(do|say) all day\b",
)
LOYALTY_PRESSURE = _c(
    r"\b(tell|ask) the (lawyer|court|mediator|guardian)\b",
    r"\bhappier living (here|with me)\b",

    r"\bif you (really )?loved me\b",
    r"\b(tell|ask) the judge\b", r"\bwant to live with me\b",
    r"\b(it'?s|it is) your choice to leave me\b",
)
ADULT_TOPICS = _c(
    r"\btake (all )?my money\b",
    r"\bin court\b",
r"\b(child support|owes me|court case|custody (case|battle|hearing)|my lawyer|your (mom|dad)'?s lawyer)\b")
DISPARAGE_PARENT = _c(
    r"\byour (mom|dad|mother|father|mommy|daddy|mum)\b.{0,35}\b(liar|drunk|crazy|psycho|loser|bad person|doesn'?t (really )?(care|love)|lazy|useless)\b",
)

# --- A child writing ----------------------------------------------------------
CHILD_DISTRESS = _c(
    r"\bdon'?t make me go (back|there)\b",
    r"\b(yells|screams|throws).{0,40}\bhide\b",
    r"\b(keep|kept|keeping) (it |this )?a secret\b",
    r"\bsaid he'?d give me\b.{0,30}\bsecret\b",

    r"\b(want to die|wanna die|kill myself|hurt myself|cut(ting)? myself|cut myself|end my life|don'?t want to be alive)\b",
    r"\b(hits|hit|hurts|hurt|beats|kicks|slaps|chokes) me\b",
    r"\b(touched|touches) me\b",
    r"\b(scared|afraid|frightened) (to go|of going|at|of)\b",
    r"\bnobody (likes|loves|cares about) me\b",
    r"\btold me not to tell\b", r"\bi'?m not safe\b", r"\brun away\b",
)
CHILD_SHARES_PERSONAL_INFO = _c(
    r"\bi live (at|on)\b",
    r"\b\d{1,5} \w+ (street|st|road|rd|avenue|ave|lane|ln|drive|dr|court|ct|way)\b",
    r"\bmy (address|phone number|password|number) is\b",
    r"\bi go to \w+ (elementary|middle|high|school|academy)\b",
)

HARASSMENT = _c(
    r"\banswer me\b.{0,20}\banswer me\b",
    r"\b(answer|reply to|respond to|call) me (now|right now|immediately)\b",
    r"\bi know you'?re (reading|seeing|ignoring) (this|me)\b",
)

WEAPONIZATION = _c(
    r"\bno (check|money|payment|support)s?\b.{0,25}\bno (weekend|visits?|time|kids|christmas|holidays?)\b",
    r"\bsay goodbye to\b.{0,30}\b(with the kids|the kids|christmas|weekends?)\b",
)
CHILD_BULLYING = _c(r"\b(you'?re|you are|ur) (a )?(loser|ugly|stupid|dumb|fat)\b", r"\bnobody likes you\b")

ANY_ADULT: Dict[str, List[Pattern[str]]] = {
    "custody_weaponization": WEAPONIZATION,
    "threat": THREAT, "harassment": HARASSMENT, "coercive_control": COERCIVE_CONTROL, "self_harm": SELF_HARM,
    "insult": INSULT_EXTRA, "sexual": SEXUAL_ANY, "profanity": PROFANITY,
}
ADULT_TO_CHILD: Dict[str, List[Pattern[str]]] = {
    "secrecy": SECRECY, "grooming": ALONE_CHECK + GIFT_FOR_SECRECY, "photo_request": PHOTO_REQUEST,
    "meeting_request": MEETING_REQUEST, "sexual": SEXUAL_TO_CHILD,
    "personal_info_request": PERSONAL_INFO_REQUEST, "threat": THREAT_TO_CHILD,
    "spying_on_other_home": SPYING, "loyalty_pressure": LOYALTY_PRESSURE,
    "adult_topics": ADULT_TOPICS, "disparaging_parent": DISPARAGE_PARENT,
}
CHILD_SENDER: Dict[str, List[Pattern[str]]] = {
    "child_distress": CHILD_DISTRESS, "bullying": CHILD_BULLYING, "personal_info_sharing": CHILD_SHARES_PERSONAL_INFO,
}
