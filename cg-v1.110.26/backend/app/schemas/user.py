"""User schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


class UserProfileResponse(BaseModel):
    """User profile response."""

    id: str
    user_id: str
    first_name: str
    last_name: str
    preferred_name: Optional[str]
    email: str
    phone: Optional[str]
    avatar_url: Optional[str]
    timezone: str
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    zip_code: Optional[str] = None
    subscription_tier: str
    subscription_status: str
    created_at: datetime
    is_professional: bool = False
    is_admin: bool = False

    class Config:
        from_attributes = True


class UserProfileUpdate(BaseModel):
    """User profile update request."""

    first_name: Optional[str] = Field(None, max_length=100)
    last_name: Optional[str] = Field(None, max_length=100)
    preferred_name: Optional[str] = Field(None, max_length=100)
    phone: Optional[str] = Field(None, max_length=20)
    timezone: Optional[str] = Field(None, max_length=50)
    address_line1: Optional[str] = Field(None, max_length=200)
    address_line2: Optional[str] = Field(None, max_length=200)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=50)
    zip_code: Optional[str] = Field(None, max_length=20)

    @field_validator('first_name', 'last_name', 'preferred_name', 'city', 'state', 'address_line1', 'address_line2', mode='before')
    @classmethod
    def sanitize_fields(cls, v):
        if v is None:
            return v
        from app.utils.sanitize import sanitize_text
        return sanitize_text(v, max_length=200)


class NotificationPreferences(BaseModel):
    """Notification preferences: one email and one push toggle per category.

    Categories: messages, schedule (events/swaps), exchanges (handoffs),
    payments (ClearFund), agreements, kidspace (child), aria (weekly digest
    and tips), marketing. ``*_court`` is accepted for older clients and
    ignored. A child's help alert is always delivered.
    """

    email_messages: bool = True
    email_schedule: bool = True
    email_exchanges: bool = True
    email_payments: bool = True
    email_agreements: bool = True
    email_kidspace: bool = True
    email_aria: bool = True
    email_marketing: bool = True
    email_court: bool = True

    push_messages: bool = True
    push_schedule: bool = True
    push_exchanges: bool = True
    push_payments: bool = True
    push_agreements: bool = True
    push_kidspace: bool = True
    push_aria: bool = True
    push_marketing: bool = True
    push_court: bool = True


class NotificationPreferencesResponse(NotificationPreferences):
    """Notification preferences response."""

    class Config:
        from_attributes = True


class PasswordChangeRequest(BaseModel):
    """Password change request."""

    current_password: str = Field(..., min_length=8)
    new_password: str = Field(..., min_length=8)


class PasswordChangeResponse(BaseModel):
    """Password change response."""

    message: str
    success: bool


class PrivacySettings(BaseModel):
    """Privacy settings for communication features."""

    read_receipts: bool = True
    typing_indicator: bool = True
    last_seen: bool = True
    analytics_enabled: bool = True
    crash_reporting: bool = True


class PrivacySettingsResponse(PrivacySettings):
    """Privacy settings response."""

    class Config:
        from_attributes = True


class AcceptTermsRequest(BaseModel):
    """Request to accept terms of service and privacy policy."""

    terms_version: str = Field(..., max_length=20, examples=["2026.1"])
    privacy_version: str = Field(..., max_length=20, examples=["2026.1"])


class AcceptTermsResponse(BaseModel):
    """Response after accepting terms."""

    accepted: bool
    accepted_at: datetime


class DataExportResponse(BaseModel):
    """Response containing exported user data."""

    profile: dict
    subscription: dict
    login_history: dict
    family_file_metadata: list
    privacy_settings: dict
    notification_preferences: dict
    exported_at: datetime


class DeletionRequestResponse(BaseModel):
    """Response after requesting account deletion."""

    deletion_scheduled: bool
    deletion_date: str
