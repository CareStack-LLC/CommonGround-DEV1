"""
Tests for Smart Custody Services (Phase 2 Logic)
"""

import pytest
from datetime import datetime
from unittest.mock import AsyncMock, MagicMock
from app.services.smart_interpreter import SmartInterpreterService

@pytest.mark.asyncio
async def test_smart_interpreter_parsing():
    # Setup
    interpreter = SmartInterpreterService(db=MagicMock())
    
    # Test 1: Week On Week Off
    content_wowo = "We will have alternating weeks schedule."
    result_wowo = await interpreter._parse_schedule(content_wowo)
    assert result_wowo["type"] == "schedule_pattern"
    assert result_wowo["cycle_length_days"] == 14
    assert len(result_wowo["sequence"]) == 14
    assert result_wowo["sequence"][0]["custodian_id"] == "parent_a"
    assert result_wowo["sequence"][7]["custodian_id"] == "parent_b"

    # Test 2: 2-2-3
    content_223 = "We follow a 2-2-3 schedule."
    result_223 = await interpreter._parse_schedule(content_223)
    assert result_223["type"] == "schedule_pattern"
    assert result_223["cycle_length_days"] == 14
    assert result_223["sequence"][0]["custodian_id"] == "parent_a"   # Day 1 (2)
    assert result_223["sequence"][2]["custodian_id"] == "parent_b"   # Day 3 (2)
    assert result_223["sequence"][4]["custodian_id"] == "parent_a"   # Day 5 (3)
