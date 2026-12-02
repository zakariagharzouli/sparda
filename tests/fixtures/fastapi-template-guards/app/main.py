# Shape of the official FastAPI full-stack template (fastapi/full-stack-fastapi-template):
# the prefix comes from settings, the guards come through Annotated aliases and a
# decorator-level dependencies list. Hand-written, no code copied.
from fastapi import FastAPI
from app.api.main import api_router
from app.core.config import settings

app = FastAPI()
app.include_router(api_router, prefix=settings.API_V1_STR)
