# The shape of the official FastAPI template that 0.74.0 could not see: the route's only
# protection is a decorator-level dependency, which the compiler did not read as a guard.
from fastapi import FastAPI, APIRouter, Depends
from app.core.config import settings


def get_current_active_superuser(): ...


router = APIRouter()


@router.get("/users/", dependencies=[Depends(get_current_active_superuser)])
def read_users():
    return []


app = FastAPI()
app.include_router(router, prefix=settings.API_V1_STR)
