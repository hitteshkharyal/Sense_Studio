import asyncio
import math
from collections import deque
from time import monotonic

from fastapi import HTTPException, Request

_WINDOWS = {
    "api": (120, 60),
    "login": (10, 60),
    "auth_otp": (10, 3600),
    "training": (5, 60),
}
_buckets: dict[tuple[str, str], deque[float]] = {}
_lock = asyncio.Lock()
_last_cleanup = 0.0


async def enforce_api_rate_limit(request: Request) -> None:
    if not request.url.path.startswith("/api/") or request.method == "OPTIONS":
        return

    client_ip = request.client.host if request.client else "unknown"
    path = request.url.path
    groups = ["api"]
    if path == "/api/auth/login":
        groups.append("login")
    elif path in {
        "/api/auth/register/request-otp",
        "/api/auth/password-reset/request-otp",
    }:
        groups.append("auth_otp")
    elif path.endswith(("/train", "/train-multimodal")):
        groups.append("training")

    now = monotonic()
    async with _lock:
        global _last_cleanup
        if now - _last_cleanup >= 60 or len(_buckets) > 5000:
            for key, bucket in list(_buckets.items()):
                while bucket and now - bucket[0] >= 3600:
                    bucket.popleft()
                if not bucket:
                    del _buckets[key]
            _last_cleanup = now

        for group in groups:
            limit, window = _WINDOWS[group]
            key = (client_ip, group)
            bucket = _buckets.setdefault(key, deque())
            while bucket and now - bucket[0] >= window:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, math.ceil(window - (now - bucket[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Too many requests. Please try again later.",
                    headers={"Retry-After": str(retry_after)},
                )

        for group in groups:
            _buckets[(client_ip, group)].append(now)
