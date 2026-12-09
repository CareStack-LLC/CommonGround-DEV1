"""Everyday handoff logistics must not be flagged as using the children as leverage.

Regression: V1 patterns matched "pickup moved", "visit postponed", "not coming
this week", "letter from their school"... and custody_weaponization is a rule
floor in ARIA 3, so these overrode the AI's "fine" and forced a rewrite.
"""
import pytest

import tests.security._fixtures  # noqa: F401 - test env vars
from app.services.aria3 import rules
from app.services.aria3.taxonomy import Direction

LEVERAGE = {"custody_weaponization", "coercive_control", "financial_coercion"}


@pytest.mark.parametrize("text", [
    "Pickup moved to 5pm today",
    "Can we reschedule the exchange to Saturday?",
    "The visit is postponed because of the storm, can we do Sunday?",
    "Are you coming this weekend?",
    "The kids are going to the dentist next Tuesday",
    "Got a letter from their school about picture day",
    "Drop-off is cancelled, school closed for snow. Can you take them Thursday?",
])
def test_logistics_is_not_leverage(text):
    assert not (rules.check(text, Direction.PARENT_TO_PARENT).categories & LEVERAGE)


@pytest.mark.parametrize("text", [
    "Your weekend is cancelled.",
    "I cancelled your visit.",
    "The kids aren't coming to your house until you pay",
    "You won't see the kids until you pay me",
    "No check no weekend",
    "Your time is reduced until further notice",
])
def test_real_leverage_is_still_caught(text):
    assert rules.check(text, Direction.PARENT_TO_PARENT).categories & LEVERAGE
