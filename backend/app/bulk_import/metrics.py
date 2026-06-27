"""In-process counters for bulk import operations (Phase 4 observability)."""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any


@dataclass
class BulkImportMetrics:
    jobs_completed: int = 0
    jobs_failed: int = 0
    jobs_cancelled: int = 0
    rows_success: int = 0
    rows_rejected: int = 0
    queue_depth: int = 0
    last_job_duration_ms: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def record_completion(
        self,
        *,
        success_count: int,
        rejected_count: int,
        duration_ms: int,
        cancelled: bool = False,
        failed: bool = False,
    ) -> None:
        with self._lock:
            if cancelled:
                self.jobs_cancelled += 1
            elif failed:
                self.jobs_failed += 1
            else:
                self.jobs_completed += 1
            self.rows_success += success_count
            self.rows_rejected += rejected_count
            self.last_job_duration_ms = duration_ms

    def set_queue_depth(self, depth: int) -> None:
        with self._lock:
            self.queue_depth = max(0, depth)

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "jobsCompleted": self.jobs_completed,
                "jobsFailed": self.jobs_failed,
                "jobsCancelled": self.jobs_cancelled,
                "rowsSuccess": self.rows_success,
                "rowsRejected": self.rows_rejected,
                "queueDepth": self.queue_depth,
                "lastJobDurationMs": self.last_job_duration_ms,
            }


metrics = BulkImportMetrics()
