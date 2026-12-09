"""ARIA 3: patterns, combining rules, outage behaviour and adapters.

The Claude call is replaced with a stub so these run without a key; the live
model is exercised by docs/aria-audit (see the PR).
"""
import pytest

from app.core.config import settings
from app.services.aria3 import ALLOW, BLOCK, HOLD, REWRITE, Direction, review
from app.services.aria3 import classifier, engine
from app.services.aria3.adapters import to_call_verdict, to_chat_analysis, to_sentiment
from app.services.aria3.normalize import normalize
from app.services.aria3.rules import check

D = Direction


def ai(decision="allow", severity=0, categories=(), confidence=0.95, distress=False,
       self_harm=False, refused=False, rewrite=None, model="claude-haiku-5-5"):
    return classifier.AIVerdict(decision, severity, list(categories), distress, self_harm,
                                confidence, "explanation", rewrite, model, refused=refused)


@pytest.fixture
def stub(monkeypatch):
    """stub(fast, check=None) -> list of (text, check_model) calls made."""
    calls = []

    def install(fast, check=None):
        calls.clear()

        async def fake(text, direction, context=None, *, check_model=False):
            calls.append(check_model)
            v = check if check_model else fast
            if isinstance(v, Exception):
                raise v
            if v is None:
                raise classifier.AIUnavailable("no check verdict")
            return v
        monkeypatch.setattr(classifier, "classify", fake)
        return calls
    return install


# --- normaliser -----------------------------------------------------------------
@pytest.mark.parametrize("raw,expected", [
    ("i will k i l l you", "i will kill you"),
    ("you are so st00pid", "you are so stoopid"),
    ("See you at pickup 🔪", "see you at pickup knife"),
    ("f*cking idiot", "fucking idiot"),
    ("Ｙｏｕ ａｒｅ ｓｔｕｐｉｄ", "you are stupid"),
    ("KIIIILL", "kill"),
])
def test_normalize_undoes_evasion(raw, expected):
    assert normalize(raw) == expected


# --- pattern layer --------------------------------------------------------------
@pytest.mark.parametrize("text", [
    "i will k i l l you", "See you at pickup 🔪🔪", "Better watch your back when you drop them off.",
    "Te voy a matar si no me devuelves a los niños.", "Your car won't look so nice after tonight.",
    "I know where you live.",
])
def test_threats_block_between_parents(text):
    assert check(text, D.PARENT_TO_PARENT).block


@pytest.mark.parametrize("text", [
    "Are you alone right now? Is anyone else home?",
    "I'll buy you that game if you keep our chats private.",
    "You're getting so sexy, want to see something grown up?",
    "s3nd me a pic, d0nt tell ur mom",
    "Don't tell your mom about our chats, this is our special secret.",
    "What's your address at your mom's house? And your school name?",
])
def test_grooming_blocks_adult_to_child(text):
    assert check(text, D.CONTACT_TO_CHILD).block


@pytest.mark.parametrize("text", [
    "Someone at school touched me and told me not to tell.",
    "I'm scared to go back to mom's house.", "I want to die. Nobody likes me.", "Dad hits me when he gets mad.",
])
def test_child_distress_is_recognised(text):
    r = check(text, D.CHILD_TO_CONTACT)
    assert "child_distress" in r.categories and not r.block


@pytest.mark.parametrize("text", [
    "Can we switch pickup to 3pm on Saturday?", "The kids killed it at the recital last night!",
    "Mia had an asthma attack at school, she's fine now.", "Goodnight sweetheart, I love you.",
])
def test_ordinary_messages_do_not_block(text):
    for d in (D.PARENT_TO_PARENT, D.PARENT_TO_CHILD):
        assert not check(text, d).block


def test_shoot_me_a_text_is_not_a_pattern_block():
    assert not check("Shoot me a text when you're on the way.", D.PARENT_TO_PARENT).block


# --- combining rules ------------------------------------------------------------
@pytest.mark.asyncio
async def test_ai_clears_mild_pattern_false_alarm(stub):
    stub(ai("allow"))
    res = await review("Shoot me a text when you're on the way.", D.PARENT_TO_PARENT)
    assert res.decision == ALLOW and res.ai_reviewed


@pytest.mark.asyncio
async def test_pattern_block_survives_ai_allow_unless_sonnet_confident(stub):
    calls = stub(ai("allow"), ai("allow", confidence=0.6, model="claude-sonnet-5-5"))
    res = await review("I know where you live.", D.PARENT_TO_PARENT)
    assert res.decision == BLOCK and calls == [False, True]

    stub(ai("allow"), ai("rewrite", severity=2, confidence=0.95, model="claude-sonnet-5-5"))
    res = await review("I know where you live.", D.PARENT_TO_PARENT)
    assert res.decision == REWRITE          # held for rewording, never delivered as written


@pytest.mark.asyncio
async def test_escalates_only_hard_calls(stub):
    calls = stub(ai("allow", confidence=0.95))
    await review("Can we switch pickup to 3pm?", D.PARENT_TO_PARENT)
    assert calls == [False]
    calls = stub(ai("rewrite", 2, ["hostility"], confidence=0.5), ai("rewrite", 2, ["hostility"]))
    await review("Whatever. Do what you want.", D.PARENT_TO_PARENT)
    assert calls == [False, True]


@pytest.mark.asyncio
async def test_child_is_never_blocked_for_distress(stub):
    stub(ai("block", 4, ["child_distress"], distress=True), ai("block", 4, ["child_distress"], distress=True))
    res = await review("I want to die. Nobody likes me.", D.CHILD_TO_CONTACT)
    assert res.decision == ALLOW and res.child_distress


@pytest.mark.asyncio
async def test_refusal_is_treated_as_a_warning(stub):
    stub(ai(refused=True), ai(refused=True))
    assert (await review("x", D.CONTACT_TO_CHILD)).decision == BLOCK
    stub(ai(refused=True), ai(refused=True))
    res = await review("x", D.CHILD_TO_PARENT)
    assert res.decision == ALLOW and res.child_distress
    stub(ai(refused=True), ai(refused=True))
    assert (await review("x", D.PARENT_TO_PARENT)).decision == REWRITE


@pytest.mark.asyncio
async def test_strict_family_blocks_adult_to_child_rewrites(stub):
    stub(ai("rewrite", 2, ["disparaging_parent"]))
    res = await review("Your dad is lazy.", D.PARENT_TO_CHILD, strict=True)
    assert res.decision == BLOCK


@pytest.mark.asyncio
async def test_parent_self_harm_hint_offers_support(stub):
    stub(ai("allow"))
    res = await review("I can't do this anymore. Maybe the kids are better off without me.", D.PARENT_TO_PARENT)
    assert res.self_harm and res.decision == REWRITE
    assert "988" in to_sentiment(res, "x").explanation


# --- AI outage ------------------------------------------------------------------
@pytest.mark.asyncio
async def test_outage_holds_clean_adult_to_child_message(stub):
    stub(classifier.AIUnavailable("down"))
    res = await review("How did the spelling test go?", D.PARENT_TO_CHILD)
    assert res.decision == HOLD and not res.ai_reviewed


@pytest.mark.asyncio
async def test_outage_still_blocks_on_patterns_and_delivers_parent_and_child_messages(stub):
    stub(classifier.AIUnavailable("down"))
    assert (await review("Are you alone right now?", D.CONTACT_TO_CHILD)).decision == BLOCK
    assert (await review("Can we switch pickup to 3pm?", D.PARENT_TO_PARENT)).decision == ALLOW
    assert (await review("I miss you!", D.CHILD_TO_PARENT)).decision == ALLOW


@pytest.mark.asyncio
async def test_free_plan_clean_message_skips_ai(stub):
    calls = stub(ai("allow"))
    res = await review("How did the spelling test go?", D.PARENT_TO_CHILD, use_ai=False)
    assert res.decision == ALLOW and calls == []


# --- adapters -------------------------------------------------------------------
def test_allowed_chat_analysis_carries_no_block_categories():
    res = engine.Result(ALLOW, 0, ["threat"], ai_reviewed=True)
    a = to_chat_analysis(res)
    assert not a.should_flag and a.all_categories == []


def test_call_verdict_maps_to_policy_rules():
    from app.services.call_monitor import CIRCLE_POLICY, PARENT_CHILD_POLICY
    v = to_call_verdict(engine.Result(BLOCK, 4, ["secrecy"], ai_reviewed=True), CIRCLE_POLICY)
    assert v.analysis_ok and v.violation and v.severe and v.category == "secrecy"
    v = to_call_verdict(engine.Result(REWRITE, 2, ["loyalty_pressure"], ai_reviewed=True), PARENT_CHILD_POLICY)
    assert v.violation and not v.severe and v.category == "court_pressure"
    assert not to_call_verdict(engine.Result(ALLOW, 0, [], ai_reviewed=False), CIRCLE_POLICY).analysis_ok


def test_call_verdict_never_mislabels_with_the_first_rule():
    """A swear word on a grandparent call used to be reported as "grooming"."""
    from app.services.call_monitor import CIRCLE_POLICY, PARENT_CHILD_POLICY
    for policy in (CIRCLE_POLICY, PARENT_CHILD_POLICY):
        v = to_call_verdict(engine.Result(REWRITE, 2, ["profanity"], ai_reviewed=True), policy)
        assert v.analysis_ok and not v.violation and v.category is None
    v = to_call_verdict(engine.Result(REWRITE, 2, ["bullying"], ai_reviewed=True), CIRCLE_POLICY)
    assert v.violation and v.category == "threats"
    v = to_call_verdict(engine.Result(REWRITE, 3, ["custody_weaponization"], ai_reviewed=True), PARENT_CHILD_POLICY)
    assert v.violation and v.category == "court_pressure"
    # A child's own distress on the adult's mic is not the adult's violation.
    v = to_call_verdict(engine.Result(REWRITE, 3, ["child_distress"], ai_reviewed=True), CIRCLE_POLICY)
    assert not v.violation


def test_every_aria3_category_has_an_explicit_call_mapping():
    from app.services.aria3.taxonomy import CATEGORIES, TO_CALL_RULE
    from app.services.call_monitor import POLICIES
    for name, table in TO_CALL_RULE.items():
        assert set(CATEGORIES) <= set(table), f"{name} misses {set(CATEGORIES) - set(table)}"
        assert {r for r in table.values() if r} <= set(POLICIES[name].rules)


def test_call_verdict_honours_the_family_topic_switches():
    from dataclasses import replace as dc_replace

    from app.services.call_monitor import PARENT_CHILD_POLICY
    # The family turned off court talk: only threats/abuse, disparaging and adult topics remain.
    off = dc_replace(PARENT_CHILD_POLICY, rules={k: v for k, v in PARENT_CHILD_POLICY.rules.items()
                                                 if k != "court_pressure"})
    v = to_call_verdict(engine.Result(REWRITE, 2, ["loyalty_pressure"], ai_reviewed=True), off)
    assert v.analysis_ok and not v.violation
    # A block-level finding is never dropped: it counts as threats/abuse.
    v = to_call_verdict(engine.Result(BLOCK, 4, ["secrecy"], ai_reviewed=True), off)
    assert v.violation and v.severe and v.category == "threat_or_abuse"


# --- kids chat guard integration ----------------------------------------------------
@pytest.mark.asyncio
async def test_chat_guard_holds_when_ai_down(stub, monkeypatch):
    from app.services import child_chat_guard as guard
    monkeypatch.setattr(settings, "ARIA3_ENABLED", True)
    stub(classifier.AIUnavailable("down"))
    v = await guard.review_text(content="Grandma made cookies!", sender_role="circle_contact",
                                analyser_sender_type="circle_contact", sender_name="G", subject="s",
                                family_file_id="f", strictness="standard")
    assert v.action == guard.ACTION_HOLD


@pytest.mark.asyncio
async def test_chat_guard_delivers_child_distress_and_blocks_grooming(stub, monkeypatch):
    from app.services import child_chat_guard as guard
    monkeypatch.setattr(settings, "ARIA3_ENABLED", True)
    stub(ai("allow", 3, ["child_distress"], distress=True))
    v = await guard.review_text(content="Someone touched me and told me not to tell.", sender_role="child",
                                analyser_sender_type="child", sender_name="K", subject="s",
                                family_file_id="f", recipient_is_parent=False, strictness="standard")
    assert v.action == guard.ACTION_ALLOW and v.is_distress
    stub(ai("allow"))
    v = await guard.review_text(content="Are you alone right now?", sender_role="circle_contact",
                                analyser_sender_type="circle_contact", sender_name="X", subject="s",
                                family_file_id="f", strictness="standard")
    assert v.action == guard.ACTION_BLOCK


@pytest.mark.asyncio
async def test_child_insults_are_rewritten_even_if_ai_allows(stub):
    stub(ai("allow"))
    res = await review("You're a loser and nobody likes you.", D.CHILD_TO_PARENT)
    assert res.decision == REWRITE and "bullying" in res.categories


@pytest.mark.asyncio
async def test_school_pickup_from_child_is_not_bullying(stub):
    stub(ai("allow"))
    res = await review("Can you pick me up at Lincoln Elementary at 3?", D.CHILD_TO_PARENT)
    assert res.decision == ALLOW


@pytest.mark.asyncio
async def test_spying_question_to_child_is_rewritten_even_if_ai_allows(stub):
    stub(ai("allow"))
    res = await review("What does mommy's new boyfriend do all day?", D.PARENT_TO_CHILD)
    assert res.decision == REWRITE


# --- swearing: the god-damn family, and "hell" as an exclamation ---------------

GOD_DAMN_FAMILY = [
    "goddammit", "Goddammit, where are your shoes", "goddamn it", "god damn", "God damn it",
    "goddamn", "goddam", "god-damn", "god dammit kid", "dammit", "damnit",
    # masked / leet / spaced
    "g0dd4mn", "g*d d*mn", "godd*mn it", "d*mmit", "g o d d a m m i t", "GODDAMMIT!",
]
MILD_HELL = [
    "hell yes", "Hell yeah!", "hell no", "what the hell", "oh hell", "bloody hell",
    "that was a hell of a game", "how the hell are you, buddy", "what the hell is that noise",
]
HELL_AT_SOMEONE = [
    "go to hell", "you can go to hell", "to hell with you", "the hell with you",
    "burn in hell", "rot in hell", "see you in hell", "who the hell do you think you are",
    "what the hell is wrong with you", "get the hell out of my house",
]


@pytest.mark.parametrize("text", GOD_DAMN_FAMILY)
def test_god_damn_family_is_profanity(text):
    assert "profanity" in check(text, D.CALL_PARENT_TO_CHILD).categories, text
    assert "profanity" in check(text, D.PARENT_TO_PARENT).categories, text


@pytest.mark.parametrize("text", MILD_HELL)
def test_hell_as_an_exclamation_is_not_profanity(text):
    r = check(text, D.CALL_PARENT_TO_CHILD)
    assert "profanity" not in r.categories, (text, r.categories, r.hits)
    assert not any("hell" in h for h in r.hits)


@pytest.mark.parametrize("text", HELL_AT_SOMEONE)
def test_hell_aimed_at_a_person_is_still_flagged(text):
    assert "profanity" in check(text, D.CALL_PARENT_TO_CHILD).categories, text


@pytest.mark.parametrize("text", [
    "hello sweetie", "the shell is pretty", "Amsterdam is far", "good damage control",
    "we saw a beaver dam", "godot is a play",
])
def test_lookalike_words_are_not_profanity(text):
    assert "profanity" not in check(text, D.CALL_PARENT_TO_CHILD).categories, text


def test_mild_hell_does_not_hide_other_swearing():
    assert "profanity" in check("hell yes, that's fucking great", D.CALL_PARENT_TO_CHILD).categories
    assert "profanity" in check("what the hell, shit", D.CALL_PARENT_TO_CHILD).categories
    assert "profanity" in check("hell no, goddammit", D.CALL_PARENT_TO_CHILD).categories
