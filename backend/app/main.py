from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_settings()  # проверяем конфиг при старте, не подключаясь к БД и Redis
    yield


app = FastAPI(title="Очередь обращений", lifespan=lifespan)


@app.get("/health", tags=["service"])
async def health() -> dict[str, str]:
    return {"status": "ok"}
