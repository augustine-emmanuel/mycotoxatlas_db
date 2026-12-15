from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.services import get_leaderboard
from app.routers.users import get_current_user
from app.models import User

router = APIRouter()


@router.get("/")
def leaderboard(period: str = "all", limit: int = 10, db: Session = Depends(get_db)):
    """Public leaderboard of opted-in contributors. No auth required."""
    return get_leaderboard(db, period=period, limit=limit)


@router.patch("/opt-in")
def toggle_leaderboard(show: bool, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.show_on_leaderboard = show
    db.commit()
    return {"show_on_leaderboard": show}
