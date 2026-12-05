"""
Supabase client configuration.
"""

import httpx
from supabase import create_client, Client
from supabase.lib.client_options import SyncClientOptions

from app.core.config import settings

# supabase-py's default HTTP timeout is 5s. When Supabase Auth is slow (seen
# 2026-12-04: 11-30s responses) every sign-in failed with ReadTimeout -> 500.
# Give Supabase longer, but bounded; callers run these sync calls off the event
# loop (see services/auth.py).
SUPABASE_HTTP_TIMEOUT = httpx.Timeout(25.0, connect=10.0)


def _options() -> SyncClientOptions:
    return SyncClientOptions(httpx_client=httpx.Client(timeout=SUPABASE_HTTP_TIMEOUT))


def get_supabase_client() -> Client:
    """
    Create and return a Supabase client instance.

    Returns:
        Client: Configured Supabase client
    """
    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_ANON_KEY,
        options=_options(),
    )


def get_supabase_admin_client() -> Client:
    """
    Create and return a Supabase admin client with service role key.

    Use this for admin operations that bypass RLS policies.

    Returns:
        Client: Configured Supabase admin client
    """
    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_SERVICE_KEY,
        options=_options(),
    )


# Global client instance (use sparingly, prefer get_supabase_client() for dependency injection)
supabase: Client = get_supabase_client()
supabase_admin: Client = get_supabase_admin_client()
