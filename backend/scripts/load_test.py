#!/usr/bin/env python3
"""
HTTP load test for CRM list + bootstrap endpoints.

  python backend/scripts/load_test.py
  python backend/scripts/load_test.py --workers 30 --requests 600 --base-url http://127.0.0.1:8000

Requires API + Postgres (+ Redis recommended). Uses admin@demo.com (email-only login).
"""
from __future__ import annotations

import argparse
import asyncio
import statistics
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

DEFAULT_BASE = "http://127.0.0.1:8000"
LOGIN_EMAIL = "admin@demo.com"

# Demo staff emails (email-only auth) — used for concurrent login phase.
DEMO_LOGIN_EMAILS = [
    "admin@demo.com",
    "sales@demo.com",
    "pricing@demo.com",
    "boss@demo.com",
    "sales.apac@demo.com",
    "sales.emea@demo.com",
    "pricing.apac@demo.com",
    "pricing.emea@demo.com",
    "admin.ops@demo.com",
    "boss.regional@demo.com",
]

# Mix mirrors real app usage after optimizations (shell-heavy login, then lists).
SCENARIO_WEIGHTS: list[tuple[str, str, int]] = [
    ("GET", "/api/app/shell", 15),
    ("GET", "/api/clients?limit=100&offset=0", 20),
    ("GET", "/api/enquiries?limit=100&offset=0", 20),
    ("GET", "/api/quotations?limit=100&offset=0", 15),
    ("GET", "/api/invoices?limit=100&offset=0", 15),
    ("GET", "/api/shipments?limit=100&offset=0", 10),
    ("GET", "/api/users?category=app&limit=100&offset=0", 5),
]


@dataclass
class Sample:
    path: str
    status: int
    ms: float
    ok: bool


@dataclass
class RunStats:
    label: str
    samples: list[Sample] = field(default_factory=list)

    def add(self, s: Sample) -> None:
        self.samples.append(s)

    def report(self) -> None:
        if not self.samples:
            print(f"\n=== {self.label} === (no samples)")
            return
        ok = [s for s in self.samples if s.ok]
        fail = len(self.samples) - len(ok)
        times = sorted(s.ms for s in ok)
        n = len(times)

        def pct(p: float) -> float:
            if not times:
                return 0.0
            i = min(int(n * p / 100), n - 1)
            return times[i]

        elapsed = max((s.ms for s in self.samples), default=1) / 1000
        rps = len(self.samples) / max(elapsed, 0.001) if self.samples else 0

        print(f"\n=== {self.label} ===")
        print(f"  requests: {len(self.samples)}  ok: {len(ok)}  errors: {fail}")
        if fail:
            err_status: dict[int, int] = {}
            for s in self.samples:
                if not s.ok:
                    err_status[s.status] = err_status.get(s.status, 0) + 1
            print(f"  error statuses: {dict(sorted(err_status.items()))}")
        if times:
            print(f"  latency ms — min: {times[0]:.1f}  p50: {pct(50):.1f}  p95: {pct(95):.1f}  p99: {pct(99):.1f}  max: {times[-1]:.1f}")
            print(f"  mean: {statistics.mean(times):.1f}  stdev: {statistics.pstdev(times):.1f}")
        by_path: dict[str, list[float]] = {}
        for s in ok:
            by_path.setdefault(s.path, []).append(s.ms)
        print("  by endpoint (ok only):")
        for path in sorted(by_path):
            t = sorted(by_path[path])
            print(f"    {path:48} n={len(t):4}  p50={t[len(t)//2]:6.1f}  p95={t[int(len(t)*0.95)]:6.1f}")


async def login(client: httpx.AsyncClient, base: str) -> str:
    r = await client.post(f"{base}/api/auth/login", json={"email": LOGIN_EMAIL}, timeout=120.0)
    r.raise_for_status()
    token = r.json().get("access_token") or r.json().get("accessToken")
    if not token:
        raise RuntimeError(f"login missing token: {r.json()}")
    return token


def pick_endpoint(rng_seed: int, i: int) -> tuple[str, str]:
    total = sum(w for _, _, w in SCENARIO_WEIGHTS)
    x = (rng_seed + i * 7919) % total
    acc = 0
    for method, path, w in SCENARIO_WEIGHTS:
        acc += w
        if x < acc:
            return method, path
    return SCENARIO_WEIGHTS[0][0], SCENARIO_WEIGHTS[0][1]


async def worker(
    client: httpx.AsyncClient,
    base: str,
    headers: dict[str, str],
    n: int,
    start: int,
    stats: RunStats,
) -> None:
    for i in range(n):
        method, path = pick_endpoint(start, i)
        url = f"{base}{path}"
        t0 = time.perf_counter()
        try:
            r = await client.request(method, url, headers=headers)
            ms = (time.perf_counter() - t0) * 1000
            stats.add(Sample(path=path.split("?")[0], status=r.status_code, ms=ms, ok=r.is_success))
        except Exception:
            ms = (time.perf_counter() - t0) * 1000
            stats.add(Sample(path=path.split("?")[0], status=0, ms=ms, ok=False))


async def run_load(
    base: str,
    *,
    workers: int,
    requests_per_worker: int,
    label: str,
) -> RunStats:
    stats = RunStats(label=label)
    limits = httpx.Limits(max_connections=workers + 10, max_keepalive_connections=workers)
    timeout = httpx.Timeout(120.0, connect=30.0)
    async with httpx.AsyncClient(limits=limits, timeout=timeout) as client:
        token = await login(client, base)
        headers = {"Authorization": f"Bearer {token}"}
        # warmup (populate caches)
        await client.get(f"{base}/api/app/shell", headers=headers)
        await client.get(f"{base}/api/clients?limit=200&offset=0", headers=headers)

        t0 = time.perf_counter()
        tasks = [
            worker(client, base, headers, requests_per_worker, start=i * 997, stats=stats)
            for i in range(workers)
        ]
        await asyncio.gather(*tasks)
        wall = (time.perf_counter() - t0) * 1000
        total = workers * requests_per_worker
        print(f"\n[{label}] wall {wall:.0f} ms — {total} requests — {total / (wall / 1000):.1f} req/s aggregate")
    return stats


async def run_concurrent_logins(base: str, *, workers: int, rounds: int) -> RunStats:
    """Many parallel logins (each followed by shell) — simulates morning sign-in burst."""
    stats = RunStats(label="concurrent logins")
    limits = httpx.Limits(max_connections=workers + 10, max_keepalive_connections=workers)
    timeout = httpx.Timeout(120.0, connect=30.0)

    async def one_login(i: int) -> None:
        email = DEMO_LOGIN_EMAILS[i % len(DEMO_LOGIN_EMAILS)]
        async with httpx.AsyncClient(limits=limits, timeout=timeout) as client:
            t0 = time.perf_counter()
            try:
                r = await client.post(f"{base}/api/auth/login", json={"email": email})
                ms = (time.perf_counter() - t0) * 1000
                ok = r.is_success
                stats.add(Sample(path="/api/auth/login", status=r.status_code, ms=ms, ok=ok))
                if ok:
                    token = r.json().get("access_token") or r.json().get("accessToken")
                    if token:
                        t1 = time.perf_counter()
                        sr = await client.get(
                            f"{base}/api/app/shell",
                            headers={"Authorization": f"Bearer {token}"},
                        )
                        sms = (time.perf_counter() - t1) * 1000
                        stats.add(
                            Sample(
                                path="/api/app/shell",
                                status=sr.status_code,
                                ms=sms,
                                ok=sr.is_success,
                            )
                        )
            except Exception:
                ms = (time.perf_counter() - t0) * 1000
                stats.add(Sample(path="/api/auth/login", status=0, ms=ms, ok=False))

    total = workers * rounds
    print(f"\n[concurrent logins] {workers} workers x {rounds} rounds = {total} logins")
    t0 = time.perf_counter()
    await asyncio.gather(*[one_login(i) for i in range(total)])
    wall = (time.perf_counter() - t0) * 1000
    print(f"  wall {wall:.0f} ms — {total / (wall / 1000):.1f} logins/s aggregate")
    return stats


async def run_cursor_stress(base: str, headers: dict[str, str]) -> None:
    """Walk several pages via keyset cursor (shipments)."""
    print("\n=== Cursor pagination stress (shipments) ===")
    path = "/api/shipments?limit=200"
    url = f"{base}{path}"
    pages = 0
    cursor = None
    t0 = time.perf_counter()
    async with httpx.AsyncClient() as client:
        while pages < 8:
            params = "limit=200"
            if cursor:
                params += f"&cursor={cursor}"
            r = await client.get(f"{base}/api/shipments?{params}", headers=headers, timeout=60.0)
            if not r.is_success:
                print(f"  page {pages} failed: {r.status_code}")
                break
            body = r.json()
            items = body.get("items") or []
            pages += 1
            cursor = body.get("nextCursor") or body.get("next_cursor")
            if not cursor or not items:
                break
    ms = (time.perf_counter() - t0) * 1000
    print(f"  pages fetched: {pages}  total: {ms:.0f} ms  avg/page: {ms / max(pages, 1):.1f} ms")


async def main_async(args: argparse.Namespace) -> int:
    base = args.base_url.rstrip("/")
    print(f"Load test -> {base}")
    print(f"  workers={args.workers}  requests/worker={args.requests}  total={args.workers * args.requests}")
    if args.login_workers > 0:
        print(
            f"  login_workers={args.login_workers}  login_rounds={args.login_rounds}  "
            f"total_logins={args.login_workers * args.login_rounds}"
        )

    login_stats = None
    if args.login_workers > 0:
        login_stats = await run_concurrent_logins(
            base,
            workers=args.login_workers,
            rounds=args.login_rounds,
        )
        login_stats.report()

    # Phase 1: warm caches
    warm = await run_load(base, workers=max(4, args.workers // 4), requests_per_worker=max(5, args.requests // 10), label="warm-up")
    warm.report()

    # Phase 2: sustained concurrent load
    hot = await run_load(base, workers=args.workers, requests_per_worker=args.requests, label="sustained load")
    hot.report()

    # Phase 3: cursor walk
    async with httpx.AsyncClient() as client:
        token = await login(client, base)
        headers = {"Authorization": f"Bearer {token}"}
        await run_cursor_stress(base, headers)

    # Pass/fail heuristics for ~1k row demo DB
    ok_samples = [s for s in hot.samples if s.ok]
    if not ok_samples:
        print("\nFAIL: no successful requests")
        return 1
    times = sorted(s.ms for s in ok_samples)
    p95 = times[int(len(times) * 0.95)]
    err_rate = 1 - len(ok_samples) / len(hot.samples)
    if login_stats and login_stats.samples:
        login_ok = [s for s in login_stats.samples if s.ok]
        login_err = 1 - len(login_ok) / len(login_stats.samples)
        login_times = sorted(s.ms for s in login_ok)
        login_p95 = login_times[int(len(login_times) * 0.95)] if login_times else 0
        print("\n=== Concurrent login summary ===")
        print(f"  samples: {len(login_stats.samples)}  error rate: {login_err * 100:.2f}%  p95: {login_p95:.1f} ms")

    print(f"\n=== Assessment (~{args.dataset_label} rows / target prod patterns) ===")
    print(f"  error rate: {err_rate * 100:.2f}%")
    print(f"  p95 latency: {p95:.1f} ms")
    if err_rate > 0.02:
        print("  WARN: error rate > 2%")
    elif p95 > 2000:
        print("  WARN: p95 > 2s — investigate DB/Redis/pool")
    elif p95 > 500:
        print("  OK for staging; tune indexes/cache for stricter prod SLO")
    else:
        print("  OK — within typical interactive UI targets (p95 < 500ms)")
    return 0 if err_rate <= 0.02 and p95 <= 5000 else 1


def main() -> None:
    p = argparse.ArgumentParser(description="CRM API HTTP load test")
    p.add_argument("--base-url", default=DEFAULT_BASE)
    p.add_argument("--workers", type=int, default=25, help="concurrent async workers")
    p.add_argument("--requests", type=int, default=40, help="requests per worker")
    p.add_argument("--login-workers", type=int, default=20, help="parallel login clients (0=skip)")
    p.add_argument("--login-rounds", type=int, default=3, help="login attempts per worker")
    p.add_argument("--dataset-label", default="10k", help="label for report footer")
    args = p.parse_args()
    raise SystemExit(asyncio.run(main_async(args)))


if __name__ == "__main__":
    main()
