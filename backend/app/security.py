from __future__ import annotations

import html
import ipaddress
import os
import re
import time
from collections import defaultdict, deque
from html.parser import HTMLParser
from threading import Lock
from typing import Iterable
from urllib.parse import urlparse

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.models import User, UserRole
from settings import settings

_SAFE_URL_SCHEMES = {"http", "https", "mailto"}
_TEXT_FIELDS = {"title", "body", "media_label", "name", "summary"}
_URL_FIELDS = {"href", "image_url"}


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    host = forwarded or (request.client.host if request.client else "unknown")
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return host or "unknown"


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        

        csp = settings.CONTENT_SECURITY_POLICY

        self._headers = {
            "Content-Security-Policy": csp,
            "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Cross-Origin-Opener-Policy": "same-origin",
        }

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        for key, value in self._headers.items():
            response.headers[key] = value
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, limit: int = 120, window_seconds: int = 60):
        super().__init__(app)
        self.limit = limit
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if request.method == "OPTIONS" or not path.startswith("/api/"):
            return await call_next(request)

        burst_limit = self.limit
        if path.startswith("/api/v1/auth/"):
            burst_limit = min(self.limit, 20)

        key = f"{client_ip(request)}:{path}:{request.method}"
        now = time.time()

        with self._lock:
            bucket = self._hits[key]
            cutoff = now - self.window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= burst_limit:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Too many requests. Please slow down and try again shortly."},
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(burst_limit)
        return response


class _HTMLSanitizer(HTMLParser):
    allowed_tags = {
        "a",
        "b",
        "blockquote",
        "br",
        "code",
        "em",
        "h1",
        "h2",
        "h3",
        "h4",
        "hr",
        "li",
        "ol",
        "p",
        "pre",
        "strong",
        "ul",
    }
    allowed_attrs = {"a": {"href", "target", "rel"}}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag not in self.allowed_tags:
            return
        cleaned_attrs: list[str] = []
        for name, value in attrs:
            if name not in self.allowed_attrs.get(tag, set()) or value is None:
                continue
            if name == "href":
                safe_url = sanitize_url(value)
                if not safe_url:
                    continue
                cleaned_attrs.append(f' href="{html.escape(safe_url, quote=True)}"')
            elif name == "target":
                if value == "_blank":
                    cleaned_attrs.append(' target="_blank"')
            elif name == "rel":
                cleaned_attrs.append(' rel="noopener noreferrer"')
        if tag == "a" and not any(attr.startswith(" href=") for attr in cleaned_attrs):
            return
        self.parts.append(f"<{tag}{''.join(cleaned_attrs)}>")

    def handle_endtag(self, tag: str) -> None:
        if tag in self.allowed_tags:
            self.parts.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        self.parts.append(html.escape(data))

    def handle_entityref(self, name: str) -> None:
        self.parts.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        self.parts.append(f"&#{name};")


def sanitize_html_fragment(value: str | None) -> str:
    if not value:
        return ""
    stripped = re.sub(r"(?is)<(script|style).*?>.*?</\1>", "", value)
    parser = _HTMLSanitizer()
    parser.feed(stripped)
    parser.close()
    cleaned = "".join(parser.parts)
    return cleaned.strip()


def sanitize_url(value: str | None) -> str | None:
    if not value:
        return None
    candidate = value.strip()
    if not candidate:
        return None
    parsed = urlparse(candidate)
    if parsed.scheme and parsed.scheme.lower() not in _SAFE_URL_SCHEMES:
        return None
    if candidate.lower().startswith(("javascript:", "data:", "vbscript:")):
        return None
    return candidate


def sanitize_content_item(payload: dict, html_fields: Iterable[str] = ()) -> dict:
    clean: dict = {}
    html_fields = set(html_fields)
    for key, value in payload.items():
        if value is None:
            clean[key] = None
        elif key in html_fields:
            clean[key] = sanitize_html_fragment(str(value))
        elif key in _TEXT_FIELDS:
            clean[key] = html.escape(str(value).strip())
        elif key in _URL_FIELDS:
            clean[key] = sanitize_url(str(value))
        else:
            clean[key] = value
    return clean


def require_roles(current_user: User, *roles: UserRole) -> User:
    if current_user.role not in roles:
        raise HTTPException(status_code=403, detail="You do not have permission to access this resource")
    return current_user
