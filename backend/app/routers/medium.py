from fastapi import APIRouter
from datetime import datetime, timedelta
import feedparser
import httpx

router = APIRouter()

MEDIUM_RSS = "https://medium.com/feed/@mycotoxatlas"

# simple in-memory cache
CACHE = {
    "posts": [],
    "expires": datetime.min
}


@router.get("/medium-posts")
async def get_medium_posts():

    # return cached posts if still valid
    if datetime.utcnow() < CACHE["expires"]:
        return {
            "status": "ok",
            "posts": CACHE["posts"]
        }

    try:

        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(MEDIUM_RSS)

        feed = feedparser.parse(response.text)

        posts = []

        for entry in feed.entries[:6]:

            posts.append({
                "title": entry.get("title", "Untitled"),
                "link": entry.get("link", "#"),
                "published": entry.get("published", ""),
                "summary": entry.get("summary", "")
            })

        # update cache
        CACHE["posts"] = posts
        CACHE["expires"] = datetime.utcnow() + timedelta(minutes=30)

        return {
            "status": "ok",
            "posts": posts
        }

    except Exception as e:

        return {
            "status": "error",
            "message": str(e),
            "posts": []
        }