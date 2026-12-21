"""Requests for tests that call a route's function directly instead of through a client."""

from starlette.requests import Request


def from_nobody() -> Request:
    """A request with no admin header. With no nickname beside it, it comes from "Friend",
    who made every song that names no maker."""
    return Request({"type": "http", "headers": []})
