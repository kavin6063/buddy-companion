"""The activity sampler over an in-memory database with a controllable clock, the overview the Developer tab reads, the route
and the attention report that feeds it."""

from __future__ import annotations

import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from buddy.apps.activity.service import ActivityService
from buddy.apps.companion.nudges import NudgeService, OverlayAttention
from buddy.clock import FrozenClock, local
from buddy.config import Settings
from buddy.events import EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.activity import ActivityRepo
from buddy.infrastructure.db.repositories.companion import NudgeLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.main import create_app
from tests.apps.companion.test_companion import RecordingHub
from tests.apps.sensing.test_sensing import FakeNudges


class Mono:
    """A monotonic clock the test advances by hand."""

    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t

    def tick(self, s: float = 10) -> None:
        self.t += s


@pytest.fixture
def mono() -> Mono:
    return Mono()


@pytest.fixture
def nudges() -> FakeNudges:
    return FakeNudges()


@pytest.fixture
def repo(db: Database) -> ActivityRepo:
    return ActivityRepo(db)


@pytest.fixture
def svc(nudges: FakeNudges, repo: ActivityRepo, clock: FrozenClock, mono: Mono) -> ActivityService:
    return ActivityService(nudges, repo, clock, mono)  # type: ignore[arg-type]


def day_of(repo: ActivityRepo, day: str) -> tuple[int, int]:
    (d,) = [x for x in repo.list_from(day) if x.day == day]
    return d.active_s, d.coding_s


class TestSampling:
    def test_the_first_look_only_sets_the_baseline_then_each_gap_is_credited(self, svc: ActivityService, repo: ActivityRepo, mono: Mono) -> None:
        svc.sample()
        assert repo.list_from("0000") == []
        for _ in range(3):
            mono.tick()
            svc.sample()
        assert day_of(repo, "2026-10-24") == (30, 0)

    def test_coding_time_is_credited_only_while_a_coding_app_is_in_front(self, svc: ActivityService, nudges: FakeNudges, repo: ActivityRepo, mono: Mono) -> None:
        svc.sample()
        mono.tick()
        svc.sample()
        nudges.attention = OverlayAttention(coding=True)
        mono.tick()
        svc.sample()
        assert day_of(repo, "2026-10-24") == (20, 10)

    def test_stepping_away_or_hiding_the_overlay_credits_nothing(self, svc: ActivityService, nudges: FakeNudges, repo: ActivityRepo, mono: Mono) -> None:
        svc.sample()
        nudges.attention = OverlayAttention(idle_s=300, coding=True)
        mono.tick()
        svc.sample()
        nudges.attention = OverlayAttention(visible=False)
        mono.tick()
        svc.sample()
        assert repo.list_from("0000") == []

    def test_a_stale_report_credits_nothing_and_the_return_needs_a_new_baseline(self, svc: ActivityService, nudges: FakeNudges, repo: ActivityRepo, mono: Mono) -> None:
        svc.sample()
        nudges.stale = True  # the overlay closed or is reloading
        mono.tick(600)
        svc.sample()
        nudges.stale = False
        mono.tick()
        svc.sample()  # back: nothing to measure the gap from
        assert repo.list_from("0000") == []
        mono.tick()
        svc.sample()
        assert day_of(repo, "2026-10-24") == (10, 0)

    def test_a_long_gap_between_looks_is_capped(self, svc: ActivityService, repo: ActivityRepo, mono: Mono) -> None:
        svc.sample()
        mono.tick(3600)
        svc.sample()
        assert day_of(repo, "2026-10-24") == (30, 0)

    def test_time_lands_on_the_logical_day_which_starts_at_four(self, svc: ActivityService, repo: ActivityRepo, clock: FrozenClock, mono: Mono) -> None:
        svc.sample()
        clock.set(local(2026, 10, 25, 3, 59))
        mono.tick()
        svc.sample()
        clock.set(local(2026, 10, 25, 4, 0))
        mono.tick()
        svc.sample()
        assert day_of(repo, "2026-10-24") == (10, 0) and day_of(repo, "2026-10-25") == (10, 0)

    def test_first_and_last_seen_are_kept(self, svc: ActivityService, repo: ActivityRepo, clock: FrozenClock, mono: Mono) -> None:
        svc.sample()
        mono.tick()
        svc.sample()
        first = repo.list_from("0000")[0].first_seen_at
        clock.set(local(2026, 10, 24, 11))
        mono.tick()
        svc.sample()
        (d,) = repo.list_from("0000")
        assert d.first_seen_at == first and d.last_seen_at is not None and first is not None and d.last_seen_at > first


class TestOverview:
    def seed(self, repo: ActivityRepo) -> None:
        for day, active, coding in [("2026-08-01", 3600, 0), ("2026-10-22", 7200, 3600), ("2026-10-23", 1800, 0), ("2026-10-24", 600, 600)]:
            repo.add(day, active, coding, 1)

    def test_shape_totals_streaks_and_the_window(self, svc: ActivityService, repo: ActivityRepo) -> None:
        self.seed(repo)
        o = svc.overview(30)
        assert o["todayKey"] == "2026-10-24" and o["trackingSince"] == "2026-08-01"
        assert [d["day"] for d in o["days"]] == ["2026-10-22", "2026-10-23", "2026-10-24"]  # August is outside 30 days
        assert o["days"][0] == {"day": "2026-10-22", "activeS": 7200, "codingS": 3600, "firstSeenAt": 1, "lastSeenAt": 1}
        assert o["totals"] == {"activeS": 13200, "codingS": 4200, "daysVisited": 4, "codingDays": 2}  # all time, not just the window
        assert o["streak"] == {"current": 3, "longest": 3}
        assert len(o["thresholds"]["active"]) == 3 and len(o["thresholds"]["coding"]) == 3

    def test_an_empty_database_gives_an_empty_overview(self, svc: ActivityService) -> None:
        o = svc.overview(371)
        assert o["days"] == [] and o["trackingSince"] is None and o["streak"] == {"current": 0, "longest": 0}
        assert o["totals"]["activeS"] == 0

    def test_wipe_forgets_everything(self, svc: ActivityService, repo: ActivityRepo) -> None:
        self.seed(repo)
        svc.wipe()
        assert svc.overview(30)["days"] == []


class TestAttentionReport:
    @pytest.fixture
    def real(self, db: Database, bus: EventBus) -> NudgeService:
        return NudgeService(RecordingHub(), bus, NudgeLogRepo(db), ConfigRepo(db))  # type: ignore[arg-type]

    def test_no_report_means_nothing_to_sample(self, real: NudgeService) -> None:
        assert real.fresh_overlay() is None

    def test_the_coding_flag_arrives_and_a_partial_report_keeps_it(self, real: NudgeService) -> None:
        real.report_attention({"idleS": 3, "visible": True, "coding": True})
        r = real.fresh_overlay()
        assert r is not None and r.coding and r.idle_s == 3
        real.report_attention({"idleS": 9})
        r2 = real.fresh_overlay()
        assert r2 is not None and r2.coding and r2.idle_s == 9

    def test_a_stale_report_is_none_not_an_active_looking_default(self, real: NudgeService, monkeypatch: pytest.MonkeyPatch) -> None:
        import buddy.apps.companion.nudges as mod

        real.report_attention({"idleS": 0})
        base = mod.time.monotonic()
        monkeypatch.setattr(mod.time, "monotonic", lambda: base + mod.ATTENTION_TTL_S + 1)
        assert real.fresh_overlay() is None
        assert real.overlay().visible is True  # the old accessor still hands back a neutral report: why the tracker doesn't use it


@pytest.fixture
def client() -> Iterator[TestClient]:
    app = create_app(Settings(home=Path(tempfile.mkdtemp())), token="secret")
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


class TestRoute:
    def test_overview_over_http_and_the_window_is_clamped(self, client: TestClient) -> None:
        r = client.get("/activity/overview").json()
        assert set(r) == {"todayKey", "trackingSince", "days", "totals", "streak", "thresholds"}
        assert client.get("/activity/overview?days=1").status_code == 200
        assert client.get("/activity/overview?days=100000").status_code == 200

    def test_the_privacy_wipe_clears_activity_too(self, client: TestClient) -> None:
        from buddy import container

        container.get().activity._repo.add("2026-10-24", 600, 0, 1)
        assert client.get("/activity/overview").json()["totals"]["activeS"] == 600
        assert client.post("/tier2/wipe").status_code == 204
        assert client.get("/activity/overview").json()["totals"]["activeS"] == 0

    def test_it_runs_as_a_background_service(self) -> None:
        # main.py starts exactly Container.loops(); the sampler has to be in it
        from buddy import container

        c = container.init(Settings(home=Path(tempfile.mkdtemp())))
        assert c.activity in c.loops()
