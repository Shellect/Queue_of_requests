from enum import StrEnum


class RequestStatus(StrEnum):
    """Статусы обращения. Любая смена идёт через доменную матрицу переходов."""

    QUEUED = "queued"
    PROCESSING = "processing"
    DONE = "done"
    FAILED = "failed"
