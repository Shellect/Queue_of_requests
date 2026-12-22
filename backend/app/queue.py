from typing import Protocol
from uuid import UUID

from arq import create_pool
from arq.connections import ArqRedis, RedisSettings

from app.config import get_settings

PROCESS_REQUEST_TASK = "process_request"


class QueueUnavailable(Exception):
    """Брокер недоступен: сохранение обращения нужно откатить."""


class QueuePort(Protocol):
    async def enqueue(self, request_id: UUID) -> None:
        """Поставить задачу обработки. Повтор того же id не создаёт вторую задачу."""


class ArqQueue:
    def __init__(self, redis: ArqRedis) -> None:
        self._redis = redis

    async def enqueue(self, request_id: UUID) -> None:
        try:
            # job_id совпадает с id обращения: повторный enqueue того же id
            # не ставит вторую задачу. None означает, что задача уже есть.
            await self._redis.enqueue_job(
                PROCESS_REQUEST_TASK,
                str(request_id),
                _job_id=str(request_id),
            )
        except Exception as exc:
            raise QueueUnavailable("Не удалось поставить задачу в очередь") from exc


async def create_arq_pool() -> ArqRedis:
    settings = get_settings()
    return await create_pool(RedisSettings.from_dsn(settings.REDIS_URL))
