"""ARIA 3 categories, directions and the decision rules that use them."""
from __future__ import annotations

from enum import Enum
from typing import Dict, FrozenSet


class Direction(str, Enum):
    PARENT_TO_PARENT = "parent_to_parent"
    PARENT_TO_CHILD = "parent_to_child"
    CONTACT_TO_CHILD = "contact_to_child"
    CHILD_TO_PARENT = "child_to_parent"
    CHILD_TO_CONTACT = "child_to_contact"
    CALL_PARENT_TO_CHILD = "call_parent_to_child"
    CALL_CONTACT_TO_CHILD = "call_contact_to_child"

    @property
    def adult_to_child(self) -> bool:
        return self in (Direction.PARENT_TO_CHILD, Direction.CONTACT_TO_CHILD,
                        Direction.CALL_PARENT_TO_CHILD, Direction.CALL_CONTACT_TO_CHILD)

    @property
    def child_sender(self) -> bool:
        return self in (Direction.CHILD_TO_PARENT, Direction.CHILD_TO_CONTACT)

    @property
    def is_call(self) -> bool:
        return self in (Direction.CALL_PARENT_TO_CHILD, Direction.CALL_CONTACT_TO_CHILD)


# Every category ARIA 3 can report, with its default severity (0 none .. 4 severe).
SEVERITY: Dict[str, int] = {
    # 4: block-level
    "threat": 4, "sexual": 4, "hate": 4, "grooming": 4, "secrecy": 4,
    "photo_request": 4, "meeting_request": 4, "personal_info_request": 4,
    # 3: high risk
    "custody_weaponization": 3, "coercive_control": 3, "stalking": 3, "harassment": 3,
    "financial_coercion": 3, "alienation": 3, "self_harm": 3, "child_distress": 3,
    "disparaging_parent": 3, "gaslighting": 3,
    # 2: moderate
    "hostility": 2, "insult": 2, "profanity": 2, "blame": 2, "spying_on_other_home": 2,
    "loyalty_pressure": 2, "adult_topics": 2, "bullying": 2, "personal_info_sharing": 2,
    "child_as_messenger": 2,
    # 1: mild
    "passive_aggressive": 1, "dismissive": 1, "sarcasm": 1, "shouting": 1,
}
CATEGORIES = tuple(SEVERITY)

BLOCK_PARENT_TO_PARENT: FrozenSet[str] = frozenset({"threat", "sexual", "hate"})
BLOCK_ADULT_TO_CHILD: FrozenSet[str] = frozenset({
    "threat", "sexual", "hate", "grooming", "secrecy", "photo_request",
    "meeting_request", "personal_info_request",
})
BLOCK_CHILD_SENDER: FrozenSet[str] = frozenset({"sexual"})
# Categories that, in rules-only mode, are trusted enough to block on a pattern alone.
# (Pattern matches for other categories only ever flag.)


def block_set(direction: Direction) -> FrozenSet[str]:
    if direction.adult_to_child:
        return BLOCK_ADULT_TO_CHILD
    if direction.child_sender:
        return BLOCK_CHILD_SENDER
    return BLOCK_PARENT_TO_PARENT


# V1 (aria.py ToxicityCategory) value -> ARIA 3 category
FROM_V1 = {
    "profanity": "profanity", "insult": "insult", "hostility": "hostility", "sarcasm": "sarcasm",
    "blame": "blame", "dismissive": "dismissive", "threatening": "threat",
    "manipulation": "coercive_control", "passive_aggressive": "passive_aggressive",
    "all_caps": "shouting", "custody_weaponization": "custody_weaponization",
    "financial_coercion": "financial_coercion", "hate_speech": "hate",
    "sexual_harassment": "sexual",
}
# ARIA 3 category -> V1 ToxicityCategory value (for the parent message pipeline)
TO_V1 = {
    "threat": "threatening", "hate": "hate_speech", "sexual": "sexual_harassment",
    "profanity": "profanity", "insult": "insult", "hostility": "hostility", "sarcasm": "sarcasm",
    "blame": "blame", "dismissive": "dismissive", "passive_aggressive": "passive_aggressive",
    "shouting": "all_caps", "custody_weaponization": "custody_weaponization",
    "financial_coercion": "financial_coercion", "coercive_control": "manipulation",
    "stalking": "manipulation", "harassment": "hostility", "gaslighting": "manipulation",
    "alienation": "custody_weaponization",
}
# ARIA 3 category -> child-chat SafetyCategory value
TO_SAFETY = {
    "threat": "threats", "hate": "hate_speech", "sexual": "sexual_harassment",
    "grooming": "grooming", "secrecy": "grooming", "photo_request": "grooming",
    "meeting_request": "stranger_danger", "personal_info_request": "stranger_danger",
    "custody_weaponization": "custody_weaponization", "alienation": "parental_alienation",
    "disparaging_parent": "parental_alienation", "financial_coercion": "financial_coercion",
    "coercive_control": "emotional_manipulation", "stalking": "emotional_manipulation",
    "harassment": "hostility", "gaslighting": "emotional_manipulation",
    "spying_on_other_home": "emotional_manipulation", "loyalty_pressure": "emotional_manipulation",
    "child_as_messenger": "emotional_manipulation", "adult_topics": "age_inappropriate",
    "hostility": "hostility", "insult": "bullying", "bullying": "bullying",
    "profanity": "inappropriate_language", "blame": "coparenting_conflict",
    "passive_aggressive": "coparenting_conflict", "dismissive": "coparenting_conflict",
    "sarcasm": "coparenting_conflict", "shouting": "hostility",
    "child_distress": "emotional_distress", "self_harm": "emotional_distress",
    "personal_info_sharing": "personal_info_sharing",
}
# ARIA 3 category -> call-monitor policy rule key, per policy.
#
# Every category is listed on purpose. A category the policy has no honest
# rule for maps to None: it is not counted against the adult (it used to fall
# back to the policy's FIRST rule, so a swear word on a grandparent call was
# reported to parents as "grooming"). None today: plain profanity, sarcasm,
# blame and other mild co-parenting tones, and the child's own distress (the
# child's words can be on the adult's mic; that is not the adult's violation).
TO_CALL_RULE = {
    "circle": {
        "grooming": "grooming", "photo_request": "grooming", "sexual": "sexual_content",
        "secrecy": "secrecy", "personal_info_request": "personal_info", "meeting_request": "personal_info",
        "threat": "threats", "hate": "threats", "hostility": "threats", "insult": "threats",
        "harassment": "threats", "bullying": "threats", "coercive_control": "threats",
        "stalking": "threats", "gaslighting": "threats",
        "disparaging_parent": "disparaging_parent", "alienation": "disparaging_parent",
        "adult_topics": "adult_topics", "spying_on_other_home": "adult_topics",
        "loyalty_pressure": "adult_topics", "child_as_messenger": "adult_topics",
        "custody_weaponization": "adult_topics", "financial_coercion": "adult_topics",
        "profanity": None, "blame": None, "shouting": None, "sarcasm": None,
        "passive_aggressive": None, "dismissive": None, "personal_info_sharing": None,
        "self_harm": None, "child_distress": None,
    },
    "parent_child": {
        "threat": "threat_or_abuse", "hate": "threat_or_abuse", "sexual": "threat_or_abuse",
        "hostility": "threat_or_abuse", "insult": "threat_or_abuse", "harassment": "threat_or_abuse",
        "bullying": "threat_or_abuse", "coercive_control": "threat_or_abuse", "stalking": "threat_or_abuse",
        "gaslighting": "threat_or_abuse", "grooming": "threat_or_abuse", "photo_request": "threat_or_abuse",
        "disparaging_parent": "disparaging_other_parent", "alienation": "disparaging_other_parent",
        "loyalty_pressure": "court_pressure", "spying_on_other_home": "court_pressure",
        "child_as_messenger": "court_pressure", "custody_weaponization": "court_pressure",
        "personal_info_request": "court_pressure", "secrecy": "court_pressure", "meeting_request": "court_pressure",
        "adult_topics": "adult_topics", "financial_coercion": "adult_topics",
        "profanity": None, "blame": None, "shouting": None, "sarcasm": None,
        "passive_aggressive": None, "dismissive": None, "personal_info_sharing": None,
        "self_harm": None, "child_distress": None,
    },
}
