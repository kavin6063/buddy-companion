"""Port of tests/backend/git/push.test.ts plus lib.rs's inbox-reader test."""

from __future__ import annotations

from buddy.domain.git.push import MAX_CHEER_CHARS, GitPush, cheer_prompt, drain_new_lines, fallback_cheer, parse_git_push, sanitize_cheer

PUSH = GitPush(repo="buddy", branch="main", remote="origin", commits=3)


def test_accepts_a_hook_payload_and_fills_defaults() -> None:
    assert parse_git_push({"repo": "buddy", "branch": "main"}) == GitPush(repo="buddy", branch="main")
    assert parse_git_push({"repo": "buddy", "branch": "main", "remote": "origin", "commits": 3}) == PUSH


def test_rejects_payloads_missing_fields_or_with_wrong_types() -> None:
    for bad in (
        None,
        {"repo": "buddy"},
        {"repo": "", "branch": "main"},
        {"repo": "buddy", "branch": "main", "commits": "3"},
        {"repo": "b", "branch": "m", "commits": True},
    ):
        assert parse_git_push(bad) is None


def test_the_prompt_mentions_repo_branch_and_commits() -> None:
    p = cheer_prompt(PUSH)
    assert "buddy" in p and "main" in p and "3 commits" in p
    assert "1 commit " in cheer_prompt(GitPush(repo="buddy", branch="main"))


def test_every_preset_is_a_short_cheerful_line() -> None:
    for r in (0, 0.3, 0.6, 0.99):
        t = fallback_cheer(PUSH, lambda r=r: r)
        assert 0 < len(t) <= MAX_CHEER_CHARS
    assert "main" in fallback_cheer(PUSH, lambda: 0)


def test_keeps_the_first_line_and_strips_quotes() -> None:
    assert sanitize_cheer('\n  "Great push! 🎉"\nExtra explanation') == "Great push! 🎉"
    assert sanitize_cheer("") is None
    assert sanitize_cheer('  \n "" ') is None


def test_truncates_very_long_replies() -> None:
    out = sanitize_cheer("a" * 500)
    assert out is not None and len(out) <= MAX_CHEER_CHARS and out.endswith("…")


def test_drains_only_complete_new_lines_and_handles_truncation() -> None:
    lines, off = drain_new_lines(b'{"a":1}\n{"b":2}\npartial', 0)
    assert lines == ['{"a":1}', '{"b":2}']
    lines, off2 = drain_new_lines(b'{"a":1}\n{"b":2}\npartial done\n', off)
    assert lines == ["partial done"]
    lines, _ = drain_new_lines(b'{"c":3}\n', off2)
    assert lines == ['{"c":3}']
