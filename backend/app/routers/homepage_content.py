import json
import os

from fastapi import APIRouter, Depends, HTTPException

from app.models import User, UserRole
from app.security import require_roles, sanitize_content_item
from app.routers.users import get_current_user
from app.schemas import HomepageContentResponse, HomepageContentUpdate

router = APIRouter()

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
_CONFIG_PATH = os.path.join(_ROOT, "backend", "homepage_content.json")
_DEFAULT_CONTENT = {
    "ads": [
        {
            "slot": "hero",
            "title": "Media slot 1440 x 320",
            "body": "Supports still images, partner campaigns, sponsored calls for data, or rotating collaborator media.",
            "media_label": "Homepage billboard",
            "image_url": "https://i.im.ge/eGT9up/acemf--ad.png",
            "href": None,
        },
        {
            "slot": "sidebar",
            "title": "Sidebar card 400 x 280",
            "body": "Useful for calls to action, funding announcements, or featured institutions.",
            "media_label": "Sidebar feature",
            "image_url": "https://i.im.ge/eGQWNq/ACEMFS_BUILDING.jpg",
            "href": None,
        },
    ],
    "collaborators": [
        {"name": "Collaborator Logo", "href": None, "image_url": None},
        {"name": "Research Lab", "href": None, "image_url": None},
        {"name": "University Partner", "href": None, "image_url": None},
        {"name": "Funding Body", "href": None, "image_url": None},
        {"name": "Regulatory Agency", "href": None, "image_url": None},
        {"name": "Technical Sponsor", "href": None, "image_url": None},
    ],
}


def _load_content() -> dict:
    if not os.path.exists(_CONFIG_PATH):
        _save_content(_DEFAULT_CONTENT)
        return json.loads(json.dumps(_DEFAULT_CONTENT))

    with open(_CONFIG_PATH, "r", encoding="utf-8") as fh:
        data = json.load(fh)

    ads = data.get("ads") if isinstance(data, dict) else None
    collaborators = data.get("collaborators") if isinstance(data, dict) else None
    if not isinstance(ads, list) or not isinstance(collaborators, list):
        return json.loads(json.dumps(_DEFAULT_CONTENT))

    return {
        "ads": [sanitize_content_item(item) for item in ads],
        "collaborators": [sanitize_content_item(item) for item in collaborators],
    }


def _save_content(data: dict) -> None:
    os.makedirs(os.path.dirname(_CONFIG_PATH), exist_ok=True)
    with open(_CONFIG_PATH, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)


def _require_admin(current_user: User) -> None:
    require_roles(current_user, UserRole.admin, UserRole.superadmin)


@router.get("/public", response_model=HomepageContentResponse)
def get_public_content():
    return _load_content()


@router.get("/", response_model=HomepageContentResponse)
def get_admin_content(current_user: User = Depends(get_current_user)):
    _require_admin(current_user)
    return _load_content()


@router.put("/", response_model=HomepageContentResponse)
def update_content(
    payload: HomepageContentUpdate,
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)
    data = {
        "ads": [sanitize_content_item(item) for item in payload.model_dump()["ads"]],
        "collaborators": [sanitize_content_item(item) for item in payload.model_dump()["collaborators"]],
    }
    _save_content(data)
    return data
