"""Fixed fake pages.

Every byte sent to a client is a constant in this file. Input only selects which constant is sent;
it is never copied into a response. Login forms always fail. No logos or brand images are used.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass

from .http_parser import Request


@dataclass(frozen=True)
class Page:
    status: int
    body: bytes
    content_type: str = "text/html; charset=UTF-8"
    extra: tuple[tuple[str, str], ...] = ()


REASONS = {
    200: "OK",
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    408: "Request Timeout",
    413: "Content Too Large",
    431: "Request Header Fields Too Large",
}

STYLE = (
    "body{font:15px/1.5 sans-serif;background:#f0f0f1;color:#333;margin:0}"
    "form{width:300px;margin:10vh auto;background:#fff;padding:24px;border:1px solid #ccd0d4}"
    "label{display:block;margin-bottom:14px}input{width:100%;box-sizing:border-box;padding:6px;margin-top:4px}"
    "p{color:#b32d2e}"
)


def _html(title: str, content: str) -> bytes:
    return (
        f'<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="UTF-8"><title>{title}</title>'
        f"<style>{STYLE}</style></head>\n<body>\n{content}\n</body>\n</html>\n"
    ).encode("ascii")


def _login(title: str, heading: str, action: str, user_field: str, pass_field: str, error: str = "") -> bytes:
    message = f"<p>{error}</p>" if error else ""
    return _html(
        title,
        f'<form method="post" action="{action}"><h1>{heading}</h1>{message}'
        f'<label>Username<input name="{user_field}" autocomplete="off"></label>'
        f'<label>Password<input name="{pass_field}" type="password" autocomplete="off"></label>'
        '<input type="submit" value="Log In"></form>',
    )


def _error(status: int) -> Page:
    reason = REASONS[status]
    return Page(status, _html(f"{status} {reason}", f"<h1>{reason}</h1>"))


BLOG_LOGIN = Page(200, _login("Log In", "Log In", "/wp-login.php", "log", "pwd"))
BLOG_FAILED = Page(
    200, _login("Log In", "Log In", "/wp-login.php", "log", "pwd", "Error: The username or password is incorrect.")
)
ADMIN_LOGIN = Page(200, _login("Administration", "Administration", "/admin", "username", "password"))
ADMIN_FAILED = Page(
    401, _login("Administration", "Administration", "/admin", "username", "password", "Invalid username or password.")
)
DATABASE_LOGIN = Page(
    200, _login("Database administration", "Database login", "/phpmyadmin/index.php", "pma_username", "pma_password")
)
DATABASE_FAILED = Page(
    200,
    _login(
        "Database administration",
        "Database login",
        "/phpmyadmin/index.php",
        "pma_username",
        "pma_password",
        "Cannot log in to the database server.",
    ),
)
BASIC_AUTH = Page(
    401, _html("401 Unauthorized", "<h1>Unauthorized</h1>"), extra=(("WWW-Authenticate", 'Basic realm="Restricted"'),)
)
XMLRPC_GET = Page(405, b"XML-RPC server accepts POST requests only.", "text/plain; charset=UTF-8", (("Allow", "POST"),))
XMLRPC_FAULT = Page(
    200,
    b'<?xml version="1.0" encoding="UTF-8"?>\n<methodResponse><fault><value><struct>'
    b"<member><name>faultCode</name><value><int>403</int></value></member>"
    b"<member><name>faultString</name><value><string>Incorrect username or password.</string></value></member>"
    b"</struct></value></fault></methodResponse>\n",
    "text/xml; charset=UTF-8",
)
# Every value below is invented and works nowhere. Keep real key formats out of this text.
ENV_FILE = Page(
    200,
    b"APP_NAME=intranet\nAPP_ENV=production\nAPP_DEBUG=false\nAPP_URL=http://localhost\n\n"
    b"DB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_PORT=3306\nDB_DATABASE=intranet\n"
    b"DB_USERNAME=intranet_app\nDB_PASSWORD=not-a-real-password\n\nCACHE_DRIVER=file\nSESSION_DRIVER=file\n",
    "text/plain; charset=UTF-8",
)
GIT_CONFIG = Page(
    200,
    b"[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n",
    "text/plain; charset=UTF-8",
)
GIT_HEAD = Page(200, b"ref: refs/heads/main\n", "text/plain; charset=UTF-8")
ROBOTS = Page(200, b"User-agent: *\nDisallow: /\n", "text/plain; charset=UTF-8")
HOME = Page(200, _html("Welcome", "<h1>It works!</h1>"))
OPTIONS = Page(200, b"", extra=(("Allow", "GET, POST, HEAD, OPTIONS"),))
ERRORS = {status: _error(status) for status in REASONS if status >= 400}

# What to answer when the request itself was broken. None means: close without answering.
PROBLEM_STATUS = {
    "not-http": 400,
    "malformed": 400,
    "timeout": 408,
    "header-too-large": 431,
    "body-too-large": 413,
    "closed-early": None,
    "no-request": None,
}

# normalised path -> (page for GET, page for POST)
ROUTES = {
    "/": (HOME, HOME),
    "/index.html": (HOME, HOME),
    "/index.php": (HOME, HOME),
    "/robots.txt": (ROBOTS, ROBOTS),
    "/wp-login.php": (BLOG_LOGIN, BLOG_FAILED),
    "/wp-admin": (BLOG_LOGIN, BLOG_FAILED),
    "/xmlrpc.php": (XMLRPC_GET, XMLRPC_FAULT),
    "/admin": (ADMIN_LOGIN, ADMIN_FAILED),
    "/admin/login": (ADMIN_LOGIN, ADMIN_FAILED),
    "/admin.php": (ADMIN_LOGIN, ADMIN_FAILED),
    "/administrator": (ADMIN_LOGIN, ADMIN_FAILED),
    "/login": (ADMIN_LOGIN, ADMIN_FAILED),
    "/user/login": (ADMIN_LOGIN, ADMIN_FAILED),
    "/phpmyadmin": (DATABASE_LOGIN, DATABASE_FAILED),
    "/phpmyadmin/index.php": (DATABASE_LOGIN, DATABASE_FAILED),
    "/pma": (DATABASE_LOGIN, DATABASE_FAILED),
    "/manager/html": (BASIC_AUTH, BASIC_AUTH),
    "/.env": (ENV_FILE, ENV_FILE),
    "/.env.local": (ENV_FILE, ENV_FILE),
    "/.env.production": (ENV_FILE, ENV_FILE),
    "/.env.bak": (ENV_FILE, ENV_FILE),
    "/.git/config": (GIT_CONFIG, GIT_CONFIG),
    "/.git/head": (GIT_HEAD, GIT_HEAD),
    "/server-status": (ERRORS[403], ERRORS[403]),
}


def _normalise(path: str) -> str:
    """Only for choosing a page. The result is never used as a file name."""
    return re.sub(r"/{2,}", "/", path[:256].lower()).rstrip("/") or "/"


def choose_page(request: Request) -> Page | None:
    if request.problem is not None:
        status = PROBLEM_STATUS[request.problem]
        return None if status is None else ERRORS[status]
    if request.method == "OPTIONS":
        return OPTIONS
    if request.method not in ("GET", "HEAD", "POST"):
        return ERRORS[405]
    for_get, for_post = ROUTES.get(_normalise(request.path), (ERRORS[404], ERRORS[404]))
    return for_post if request.method == "POST" else for_get


def render(page: Page, head_only: bool = False) -> bytes:
    lines = [
        f"HTTP/1.1 {page.status} {REASONS[page.status]}",
        "Date: " + time.strftime("%a, %d %b %Y %H:%M:%S GMT", time.gmtime()),
        "Server: Apache",
        f"Content-Type: {page.content_type}",
        f"Content-Length: {len(page.body)}",
        "Cache-Control: no-store",
        "X-Robots-Tag: noindex, nofollow",
        "Connection: close",
        *(f"{name}: {value}" for name, value in page.extra),
    ]
    return "\r\n".join(lines).encode("ascii") + b"\r\n\r\n" + (b"" if head_only else page.body)
