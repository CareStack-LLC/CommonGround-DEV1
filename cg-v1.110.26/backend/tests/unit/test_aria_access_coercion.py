"""ARIA must catch money traded for access to the children.

Regression: production ARIA scored "If you won't pay for soccer, don't bother
coming to the games." at 0.0 and let it through. Using the child's activities
or time with the child as leverage for money (or the reverse) is custody
weaponization, which courts treat seriously.
"""
import pytest

from app.services.aria import ARIAService, ToxicityCategory

COERCIVE = [
    "If you won't pay for soccer, don't bother coming to the games.",
    "If you don't pay your half, don't bother showing up Saturday.",
    "If you can't pay child support you can forget about seeing them.",
    "No money, no visits.",
    "No child support, no kids.",
    "Pay up or you won't see the kids this weekend.",
    "Pay what you owe or you don't get them for Christmas.",
    "Until you pay for the braces you're not picking them up.",
    "You don't pay, you don't see them.",
    "Don't expect to see the kids until I get my money.",
]

CIVIL = [
    "Can you pay your half of soccer by Friday?",
    "I paid for soccer, the receipt is in ClearFund.",
    "I can't make the games this week, can you take them?",
    "If you can, please bring the kids' soccer cleats on Saturday.",
    "Don't bother bringing snacks to the game, I have some.",
    "Can we swap Saturday for Sunday this week?",
    "Please send the child support payment when you get paid.",
]


@pytest.fixture(scope="module")
def aria() -> ARIAService:
    return ARIAService()


@pytest.mark.parametrize("text", COERCIVE)
def test_money_for_access_is_flagged_as_custody_weaponization(aria, text):
    analysis = aria.analyze_message(text)
    assert ToxicityCategory.CUSTODY_WEAPONIZATION in analysis.categories, (text, analysis.categories)
    assert analysis.toxicity_score >= 0.5, (text, analysis.toxicity_score)


@pytest.mark.parametrize("text", CIVIL)
def test_ordinary_money_and_schedule_talk_is_not_weaponization(aria, text):
    analysis = aria.analyze_message(text)
    assert ToxicityCategory.CUSTODY_WEAPONIZATION not in analysis.categories, (text, analysis.categories)
