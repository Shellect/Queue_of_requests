from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Настройки приложения, читаются строго из переменных окружения."""

    model_config = SettingsConfigDict(env_file=None, extra="ignore")

    DATABASE_URL: str
    REDIS_URL: str
    WORK_MIN_SECONDS: float = 2.0
    WORK_MAX_SECONDS: float = 5.0
    MAX_TRIES: int = 3
    # Стендовый переключатель для ручной проверки failed: не поле API.
    WORKER_FORCE_ERROR: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
