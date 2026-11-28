"""Shared rate limiter instance so API routers can declare explicit limits.

The FastAPI app registers this same object in ``app.state.limiter``; keeping it
here avoids routers importing ``main`` (which would be a circular import).
"""

from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import get_settings

limiter = Limiter(key_func=get_remote_address, default_limits=[get_settings().rate_limit])
