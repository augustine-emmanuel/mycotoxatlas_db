from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from jose import jwt, JWTError
from datetime import datetime

from app.database import get_db
from app.models import User, UserRole
from app.security import require_roles
from app.schemas import UserResponse, UserUpdate
from settings import settings

router = APIRouter()
security = HTTPBearer()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is deactivated")
    if not user.is_verified:
        raise HTTPException(status_code=403, detail="Please confirm your email before continuing")
    return user


def get_optional_user(
    credentials: HTTPAuthorizationCredentials = Depends(HTTPBearer(auto_error=False)),
    db: Session = Depends(get_db),
) -> User | None:
    if not credentials:
        return None
    try:
        payload = jwt.decode(credentials.credentials, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = payload.get("sub")
        user = (
            db.query(User)
            .filter(User.id == user_id, User.is_active == True, User.is_verified == True)
            .first()
        )
        return user
    except Exception:
        return None


@router.get("/", response_model=list[UserResponse])
def list_users(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    return db.query(User).order_by(User.created_at.desc()).all()


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_me(data: UserUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    previous_newsletter_opt_in = current_user.newsletter_opt_in
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(current_user, field, value)
    current_user.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(current_user)
    if not previous_newsletter_opt_in and current_user.newsletter_opt_in:
        from app.routers.auth import sync_brevo_contact

        sync_brevo_contact(current_user)
    return current_user


@router.patch("/{user_id}/role")
def update_role(user_id: str, data: dict, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    if str(current_user.id) == user_id:
        raise HTTPException(status_code=400, detail="Cannot change your own role")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    role_str = data.get("role", "")
    try:
        user.role = UserRole(role_str)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid role: {role_str}")
    db.commit()
    return {"message": f"Role updated to {role_str}"}


@router.delete("/{user_id}")
def deactivate_user(user_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.is_active = False
    db.commit()
    return {"message": "User deactivated"}


@router.post("/{user_id}/reactivate")
def reactivate_user(user_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.is_active = True
    db.commit()
    return {"message": "User reactivated"}
