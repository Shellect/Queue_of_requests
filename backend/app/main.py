from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.requests import router as requests_router
from app.config import get_settings
from app.db import Base, dispose_engine, get_engine
from app.domain.exceptions import InvalidTransition
from app.orm import RequestRow  # noqa: F401  — регистрирует таблицу в metadata


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_settings()  # проверяем конфиг при старте
    # Временная схема до этапа 4: таблицы создаются из metadata.
    # После Alembic create_all будет убран, схема останется только в миграции.
    async with get_engine().begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    yield
    await dispose_engine()


app = FastAPI(title="Очередь обращений", lifespan=lifespan)
app.include_router(requests_router)


@app.exception_handler(InvalidTransition)
async def invalid_transition_handler(_: Request, exc: InvalidTransition) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": str(exc)})


@app.get("/health", tags=["service"])
async def health() -> dict[str, str]:
    return {"status": "ok"}
