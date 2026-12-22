from enum import StrEnum


class RequestStatus(StrEnum):
    """Статусы обращения. Клиент их не выставляет: меняет только воркер через домен."""

    QUEUED = "queued"
    PROCESSING = "processing"
    DONE = "done"
    FAILED = "failed"
