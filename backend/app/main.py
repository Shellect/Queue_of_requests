from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.requests import router as requests_router
from app.config import get_settings
from app.db import dispose_engine
from app.domain.exceptions import InvalidTransition


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_settings()  # проверяем конфиг при старте; схема накатывается Alembic отдельно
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
