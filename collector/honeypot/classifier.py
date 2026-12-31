"""Rule-based classification. Deterministic: the same request always gets the same answer.

Every pattern uses bounded repetition only, so a hostile string cannot make matching slow.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import unquote_plus

from .http_parser import Request, extract_credentials, to_text

# Raise this number whenever a rule changes, so old and new logs can be told apart.
RULESET_VERSION = 1

MAX_SCAN_CHARS = 8192

# Highest priority first. A request gets the first category that matched.
CATEGORIES = ("code_injection", "sqli", "path_traversal", "auth_attempt", "scan", "other")


@dataclass(frozen=True)
class Classification:
    category: str
    rules: tuple[str, ...]


def _rule(rule_id: str, category: str, pattern: str) -> tuple[str, str, re.Pattern[str]]:
    return rule_id, category, re.compile(pattern, re.IGNORECASE)


# Matched against the request target and the body.
PAYLOAD_RULES = (
    _rule(
        "shell-command",
        "code_injection",
        r"(?:;|\||&&|`|\$\()\s{0,5}(?:"
        r"(?:wget|curl|tftp|busybox|chmod|nc|ncat|ping|cat|rm|bash|sh|python\d?|perl)\s{1,5}\S"
        r"|(?:id|whoami|uname|ls|pwd)\s{0,3}(?:[;|&`)]|$))",
    ),
    _rule("php-wrapper", "code_injection", r"php://(?:input|filter)|expect://|allow_url_include|auto_prepend_file"),
    _rule(
        "template-expression",
        "code_injection",
        r"\{\{\s{0,3}[\w'\"]{1,20}\s{0,3}[*+]\s{0,3}[\w'\"]{1,20}\s{0,3}\}\}"
        r"|\$\{\s{0,3}\d{1,6}\s{0,3}[*+]\s{0,3}\d{1,6}\s{0,3}\}|<%=",
    ),
    _rule("boolean-condition", "sqli", r"'\s{0,5}(?:or|and)\b|\b(?:or|and)\s{1,5}\d{1,10}\s{0,3}=\s{0,3}\d{1,10}"),
    _rule(
        "sql-statement",
        "sqli",
        r"\binformation_schema\b|\bdrop\s{1,5}table\b|\binsert\s{1,5}into\b|\bxp_cmdshell\b|\border\s{1,5}by\s{1,5}\d",
    ),
    _rule("sql-comment", "sqli", r"'\s{0,5}(?:--|#|/\*)"),
    _rule("dot-dot", "path_traversal", r"(?:^|[/\\=:&?])\.\.(?:[/\\;]|$)|\.\.%(?:c0%af|c1%9c)"),
    _rule(
        "system-file",
        "path_traversal",
        r"/etc/(?:passwd|shadow|hosts|issue)\b|/proc/(?:self|version|cpuinfo)\b|\b(?:boot|win)\.ini\b"
        r"|/web-inf/|[/\\]windows[/\\]system32|file://",
    ),
)

# Matched against the target, the body and the User-Agent / Referer headers. Header text is full of
# harmless ";" and "|", so only patterns that never occur in normal headers belong here.
ANYWHERE_RULES = (
    _rule("jndi-lookup", "code_injection", r"\$\{[^}]{0,40}jndi|\$\{(?:lower|upper|env|::-)"),
    _rule("shellshock", "code_injection", r"\(\)\s{0,3}\{\s{0,3}:"),
    _rule("php-code", "code_injection", r"<\?(?:php|=)|\b(?:base64_decode|shell_exec|passthru)\s{0,3}\("),
    _rule("script-tag", "code_injection", r"<\s{0,3}script\b|javascript:|\bon(?:error|load|click|mouseover)\s{0,3}="),
    _rule("union-select", "sqli", r"\bunion\b.{0,40}?\bselect\b"),
    _rule("time-delay", "sqli", r"\b(?:sleep|pg_sleep|benchmark)\s{0,3}\(|\bwaitfor\s{1,5}delay\b"),
)

PATH_RULES = (
    _rule(
        "sensitive-file",
        "scan",
        r"/\.(?:env|git|svn|hg|aws|ssh|htpasswd|vscode|ds_store)\b|\.(?:sql|bak|old|swp|zip|tar|gz|7z)$"
        r"|/(?:wp-config|id_rsa|phpinfo|config\.(?:php|json|ya?ml))",
    ),
    _rule(
        "admin-panel",
        "scan",
        r"^/{1,3}(?:wp-login|wp-admin|xmlrpc|phpmyadmin|pma|myadmin|adminer|administrator|admin|login|user/login"
        r"|manager/html|solr|jenkins|actuator|console|owa|cgi-bin|boaform|hnap1|vendor/phpunit)\b",
    ),
)

SCANNER_AGENT = re.compile(
    r"zgrab|masscan|nmap|nikto|sqlmap|nuclei|gobuster|dirbuster|wpscan|censys|shodan|expanse"
    r"|python-requests|python-urllib|go-http-client|libwww-perl|^curl/|^wget/",
    re.IGNORECASE,
)
XMLRPC_LOGIN = re.compile(r"wp\.getusersblogs|system\.multicall", re.IGNORECASE)
COMMON_METHODS = frozenset({"GET", "POST", "HEAD", "OPTIONS"})
CONNECTION_PROBLEMS = frozenset({"not-http", "malformed", "no-request", "timeout", "closed-early", "header-too-large"})


def _views(text: str) -> list[str]:
    """The text as sent, decoded once and decoded twice (double encoding is a common disguise)."""
    first = text[:MAX_SCAN_CHARS]
    second = unquote_plus(first)
    third = unquote_plus(second)
    return list(dict.fromkeys((first, second, third)))


def _matches(rules: tuple, views: list[str]) -> list[tuple[str, str]]:
    return [(rule_id, category) for rule_id, category, regex in rules if any(regex.search(view) for view in views)]


def _behaviour(request: Request) -> list[tuple[str, str]]:
    """Rules about what the client did rather than which strings it sent."""
    found: list[tuple[str, str]] = []
    username, password = extract_credentials(request)
    if request.header("authorization").lower().startswith("basic "):
        found.append(("basic-auth", "auth_attempt"))
    elif username is not None or password is not None:
        found.append(("login-form", "auth_attempt"))
    if request.path.lower().endswith("/xmlrpc.php") and XMLRPC_LOGIN.search(to_text(request.body)):
        found.append(("xmlrpc-login", "auth_attempt"))

    if request.method == "CONNECT" or request.target.lower().startswith(("http://", "https://")):
        found.append(("proxy-request", "scan"))
    elif request.method and request.method not in COMMON_METHODS and request.problem not in CONNECTION_PROBLEMS:
        found.append(("unusual-method", "scan"))
    if request.problem in CONNECTION_PROBLEMS:
        found.append((request.problem, "scan"))
    if SCANNER_AGENT.search(request.header("user-agent")):
        found.append(("scanner-agent", "scan"))
    return found


def classify(request: Request) -> Classification:
    payload = _views(request.target + "\n" + to_text(request.body))
    headers = _views(request.header("user-agent") + "\n" + request.header("referer"))
    found = (
        _matches(PAYLOAD_RULES, payload)
        + _matches(ANYWHERE_RULES, payload + headers)
        + _behaviour(request)
        + _matches(PATH_RULES, _views(request.path))
    )
    matched = {category for _, category in found}
    category = next((name for name in CATEGORIES if name in matched), "other")
    return Classification(category, tuple(rule_id for rule_id, _ in found))
