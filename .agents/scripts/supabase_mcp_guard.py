#!/usr/bin/env python3
"""Antigravity PreToolUse firewall for supabase_mcp.

Enforces three hard rules before any supabase_mcp call executes:
1. Only read-only tools in ALLOWED_TOOLS may run.
2. All project-scoped tools must target ALLOWED_PROJECT_ID (KKIRI-HITSONG).
3. execute_sql may only run read-only statements with no mutating/admin/file keywords.
"""

from __future__ import annotations

import json
import re
import sys
from typing import Any

TARGET_SERVER = "supabase_mcp"
ALLOWED_PROJECT_ID = "jinythhqgbrklnbabklx"

ALLOWED_TOOLS = frozenset(
    {
        "list_tables",
        "list_extensions",
        "list_migrations",
        "list_edge_functions",
        "get_edge_function",
        "list_branches",
        "get_advisors",
        "get_issues",
        "query_logs",
        "get_project",
        "get_project_url",
        "get_publishable_keys",
        "generate_typescript_types",
        "search_docs",
        "execute_sql",
    }
)

ALLOWED_START_KEYWORDS = frozenset({"SELECT", "WITH", "EXPLAIN", "SHOW", "VALUES"})

FORBIDDEN_KEYWORDS = frozenset(
    {
        "INSERT",
        "UPDATE",
        "DELETE",
        "MERGE",
        "UPSERT",
        "DROP",
        "ALTER",
        "CREATE",
        "TRUNCATE",
        "GRANT",
        "REVOKE",
        "COMMENT",
        "SECURITY",
        "VACUUM",
        "CLUSTER",
        "REINDEX",
        "REFRESH",
        "CALL",
        "DO",
        "COPY",
        "SET",
        "RESET",
        "LOCK",
        "LISTEN",
        "NOTIFY",
        "UNLISTEN",
        "PREPARE",
        "EXECUTE",
        "DEALLOCATE",
        "DISCARD",
        "IMPORT",
        "PG_READ_FILE",
        "PG_READ_BINARY_FILE",
        "PG_LS_DIR",
        "LO_IMPORT",
        "LO_EXPORT",
        "PG_TERMINATE_BACKEND",
        "PG_CANCEL_BACKEND",
    }
)

_DOLLAR_TAG_RE = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$")
_WORD_RE = re.compile(r"\b[A-Za-z_][A-Za-z0-9_]*\b")


def _emit(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))
    sys.stdout.flush()


def _deny(reason: str) -> None:
    _emit({"decision": "deny", "reason": reason})
    sys.exit(0)


def _allow() -> None:
    _emit({"decision": "allow"})
    sys.exit(0)


def _parse_obj(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return {}
        return parsed if isinstance(parsed, dict) else {}
    return {}


def _extract_supabase_call(tool_call: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    name = tool_call.get("name")
    if not isinstance(name, str) or not name:
        return None
    args = _parse_obj(tool_call.get("args"))

    prefix = f"mcp_{TARGET_SERVER}_"
    if name.startswith(prefix):
        return name[len(prefix) :], args

    if name in ("call_mcp_tool", "mcp_tool"):
        server_name = args.get("ServerName") or args.get("serverName")
        if server_name != TARGET_SERVER:
            return None
        tool_name = args.get("ToolName") or args.get("toolName") or ""
        raw_inner = args.get("Arguments")
        if raw_inner is None:
            raw_inner = args.get("arguments")
        return str(tool_name), _parse_obj(raw_inner)

    return None


def _strip_sql(sql: str) -> tuple[str | None, str]:
    """Strip SQL comments, literals, and quoted identifiers, preserving statement boundaries."""
    out: list[str] = []
    i = 0
    n = len(sql)

    while i < n:
        ch = sql[i]

        # Single-line comment: -- ... \n
        if ch == "-" and i + 1 < n and sql[i + 1] == "-":
            out.append(" ")
            i += 2
            while i < n and sql[i] != "\n":
                i += 1
            continue

        # Block comment (supports PostgreSQL nested /* ... */)
        if ch == "/" and i + 1 < n and sql[i + 1] == "*":
            depth = 1
            i += 2
            while i < n and depth > 0:
                if sql[i] == "/" and i + 1 < n and sql[i + 1] == "*":
                    depth += 1
                    i += 2
                elif sql[i] == "*" and i + 1 < n and sql[i + 1] == "/":
                    depth -= 1
                    i += 2
                else:
                    i += 1
            if depth != 0:
                return None, "Unterminated SQL block comment."
            out.append(" ")
            continue

        # Escape string literal: E'...' / e'...'
        if ch in ("E", "e") and i + 1 < n and sql[i + 1] == "'":
            is_word_boundary = i == 0 or not (sql[i - 1].isalnum() or sql[i - 1] == "_")
            if is_word_boundary:
                i += 2
                closed = False
                while i < n:
                    if sql[i] == "\\":
                        i += 2
                        continue
                    if sql[i] == "'":
                        if i + 1 < n and sql[i + 1] == "'":
                            i += 2
                            continue
                        i += 1
                        closed = True
                        break
                    i += 1
                if not closed:
                    return None, "Unterminated SQL escape string literal."
                out.append(" __STR__ ")
                continue

        # Single-quoted string literal: '...'
        if ch == "'":
            i += 1
            closed = False
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                return None, "Unterminated SQL string literal."
            out.append(" __STR__ ")
            continue

        # Double-quoted identifier: "..."
        if ch == '"':
            i += 1
            closed = False
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                return None, "Unterminated SQL quoted identifier."
            out.append(" __IDENT__ ")
            continue

        # Dollar-quoted string literal: $tag$...$tag$
        if ch == "$":
            match = _DOLLAR_TAG_RE.match(sql, i)
            if match:
                tag = match.group(0)
                end_idx = sql.find(tag, match.end())
                if end_idx == -1:
                    return None, "Unterminated SQL dollar-quoted string."
                i = end_idx + len(tag)
                out.append(" __STR__ ")
                continue

        out.append(ch)
        i += 1

    return "".join(out), ""


def _validate_read_only_sql(query: Any) -> str | None:
    if not isinstance(query, str) or not query.strip():
        return "Blocked execute_sql: query must be a non-empty string."

    stripped, err = _strip_sql(query)
    if stripped is None:
        return f"Blocked execute_sql: {err}"

    statements = [stmt.strip() for stmt in stripped.split(";") if stmt.strip()]
    if not statements:
        return "Blocked execute_sql: no executable SQL statement found."

    for stmt in statements:
        first_match = _WORD_RE.search(stmt)
        if not first_match:
            return "Blocked execute_sql: unrecognized SQL statement."
        first_kw = first_match.group(0).upper()
        if first_kw not in ALLOWED_START_KEYWORDS:
            return (
                f"Blocked execute_sql: statement starting with '{first_kw}' is not allowed "
                "(read-only guard permits only SELECT/WITH/EXPLAIN/SHOW/VALUES)."
            )

    for match in _WORD_RE.finditer(stripped):
        word = match.group(0).upper()
        if word in FORBIDDEN_KEYWORDS:
            return f"Blocked execute_sql: forbidden keyword '{word}' detected by read-only guard."

    return None


def main() -> None:
    try:
        raw = sys.stdin.buffer.read().decode("utf-8")
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        _emit({})
        return

    if not isinstance(payload, dict):
        _emit({})
        return

    tool_call = payload.get("toolCall")
    if not isinstance(tool_call, dict):
        _emit({})
        return

    extracted = _extract_supabase_call(tool_call)
    if extracted is None:
        _emit({})
        return

    tool_name, tool_args = extracted

    if tool_name not in ALLOWED_TOOLS:
        _deny(
            f"Blocked supabase_mcp tool '{tool_name}': only read-only tools are permitted "
            "by .agents/hooks.json."
        )

    if tool_name != "search_docs":
        project_id = tool_args.get("project_id")
        if project_id != ALLOWED_PROJECT_ID:
            _deny(
                f"Blocked supabase_mcp tool '{tool_name}': project_id must be "
                f"'{ALLOWED_PROJECT_ID}' (KKIRI-HITSONG)."
            )

    if tool_name == "execute_sql":
        violation = _validate_read_only_sql(tool_args.get("query"))
        if violation:
            _deny(violation)

    _allow()


if __name__ == "__main__":
    main()
