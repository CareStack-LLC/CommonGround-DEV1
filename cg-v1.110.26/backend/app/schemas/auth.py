"""Authentication schemas."""

from datetime import date
from typing import Optional
from pydantic import BaseModel, EmailStr, Field, field_validator
from app.utils.sanitize import sanitize_text, validate_phone


class RegisterRequest(BaseModel):
    """User registration request."""

    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    phone: Optional[str] = Field(None, max_length=20)
    subscription_price_id: Optional[str] = Field(None, max_length=100)
    # Preferred over subscription_price_id: the backend resolves the price for
    # the Stripe account in use, so the frontend never hardcodes price ids.
    plan_code: Optional[str] = Field(None, pattern="^(web_starter|plus|complete)$")
    billing_cycle: Optional[str] = Field(None, pattern="^(monthly|annual|annually|month|year)$")
    # Age gate: the parent confirms they are 18+ and gives a date of birth.
    # The date is checked and discarded; only the attestation time is stored.
    age_attested: bool = False
    date_of_birth: Optional[date] = None

    @field_validator('password')
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        """Validate password meets security requirements."""
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        if len(v) > 128:
            raise ValueError('Password must be less than 128 characters')

        # Check for at least one letter and one number
        has_letter = any(c.isalpha() for c in v)
        has_number = any(c.isdigit() for c in v)

        if not has_letter:
            raise ValueError('Password must contain at least one letter')
        if not has_number:
            raise ValueError('Password must contain at least one number')

        return v

    @field_validator('first_name', 'last_name')
    @classmethod
    def sanitize_names(cls, v: str) -> str:
        """Sanitize name fields for XSS protection."""
        if not v or not v.strip():
            raise ValueError('Name cannot be empty')
        sanitized = sanitize_text(v, max_length=100)
        if not sanitized:
            raise ValueError('Name is empty after sanitization')
        # Ensure name is reasonable length
        if len(sanitized) < 1:
            raise ValueError('Name must be at least 1 character')
        return sanitized

    @field_validator('phone')
    @classmethod
    def validate_phone_number(cls, v: Optional[str]) -> Optional[str]:
        """Validate phone number format if provided."""
        if v is None or not v.strip():
            return None
        try:
            return validate_phone(v)
        except ValueError as e:
            raise ValueError(f'Invalid phone number: {str(e)}')


class LoginRequest(BaseModel):
    """Login request."""

    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class LoginResponse(BaseModel):
    """Login response with tokens."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: "UserResponse"
    checkout_url: Optional[str] = None


class UserResponse(BaseModel):
    """Basic user response."""

    id: str
    email: str
    email_verified: bool
    first_name: str
    last_name: str
    is_admin: bool = False

    class Config:
        from_attributes = True


class PasswordResetRequest(BaseModel):
    """Request to initiate password reset."""

    email: EmailStr


class PasswordResetConfirm(BaseModel):
    """Confirm password reset with token."""

    token: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator('new_password')
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        """Validate password meets security requirements."""
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        if len(v) > 128:
            raise ValueError('Password must be less than 128 characters')

        has_letter = any(c.isalpha() for c in v)
        has_number = any(c.isdigit() for c in v)

        if not has_letter:
            raise ValueError('Password must contain at least one letter')
        if not has_number:
            raise ValueError('Password must contain at least one number')

        return v


class OAuthSyncRequest(BaseModel):
    """
    Request to sync OAuth user with backend.

    Called after successful OAuth authentication (Google, Apple, etc.)
    to create or update the user in our database.
    """

    access_token: str = Field(..., min_length=1, description="Supabase access token from OAuth session")
    supabase_id: str = Field(..., min_length=1, description="Supabase user ID")
    email: EmailStr = Field(..., description="User's email from OAuth provider")
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(default="", max_length=100)
    avatar_url: Optional[str] = Field(None, max_length=500)
    # Required only when this sync creates a new account (see RegisterRequest).
    age_attested: bool = False
    date_of_birth: Optional[date] = None

    @field_validator('first_name', 'last_name')
    @classmethod
    def sanitize_names(cls, v: str) -> str:
        """Sanitize name fields for XSS protection."""
        if v is None:
            return ""
        if not v.strip():
            return v
        return sanitize_text(v, max_length=100) or v
