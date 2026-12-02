from fastapi import APIRouter, Depends
from app.api.deps import CurrentUser, SessionDep, get_current_active_superuser

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/", dependencies=[Depends(get_current_active_superuser)])
def read_users(session: SessionDep):
    return session.exec_all()


@router.delete("/me")
def delete_user_me(session: SessionDep, current_user: CurrentUser):
    session.delete(current_user)
    session.commit()
    return {"ok": True}


@router.patch("/me")
def update_user_me(session: SessionDep, current_user: CurrentUser, body: dict):
    session.add(current_user)
    session.commit()
    return current_user


@router.delete("/{user_id}", dependencies=[Depends(get_current_active_superuser)])
def delete_user(session: SessionDep, user_id: int):
    user = session.get(user_id)
    session.delete(user)
    session.commit()
    return {"ok": True}
