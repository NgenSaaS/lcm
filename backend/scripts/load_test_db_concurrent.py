#!/usr/bin/env python3
"""Concurrent DB-level list load (simulates many API workers without HTTP overhead)."""
from __future__ import annotations

import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app.crud import client as client_crud  # noqa: E402
from app.crud import enquiry as enquiry_crud  # noqa: E402
from app.crud import shipment as shipment_crud  # noqa: E402
from app.crud.pagination import DEFAULT_LIST_LIMIT  # noqa: E402
from app.database import SessionLocal  # noqa: E402


def _one_list(which: str) -> float:
    db = SessionLocal()
    try:
        t0 = time.perf_counter()
        if which == "clients":
            client_crud.list_clients_page(db, limit=DEFAULT_LIST_LIMIT, offset=0)
        elif which == "enquiries":
            enquiry_crud.list_enquiries_page(db, limit=DEFAULT_LIST_LIMIT, offset=0)
        else:
            shipment_crud.list_shipments_admin_page(db, limit=DEFAULT_LIST_LIMIT, offset=0)
        return (time.perf_counter() - t0) * 1000
    finally:
        db.close()


def main() -> None:
    workers = 30
    rounds = 3
    tasks = []
    for r in range(rounds):
        for w in range(workers):
            tasks.append(("clients" if w % 3 == 0 else "enquiries" if w % 3 == 1 else "shipments",))

    print(f"DB concurrent load: {len(tasks)} list reads, {workers} logical workers x {rounds} rounds\n")
    t0 = time.perf_counter()
    times: list[float] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [pool.submit(_one_list, which) for which, in tasks]
        for fut in as_completed(futs):
            times.append(fut.result())
    wall = (time.perf_counter() - t0) * 1000
    times.sort()
    n = len(times)
    p50 = times[n // 2]
    p95 = times[int(n * 0.95)]
    print(f"wall: {wall:.0f} ms  throughput: {n / (wall / 1000):.1f} reads/s")
    print(f"per-read ms — p50: {p50:.1f}  p95: {p95:.1f}  max: {times[-1]:.1f}  mean: {sum(times)/n:.1f}")


if __name__ == "__main__":
    main()
