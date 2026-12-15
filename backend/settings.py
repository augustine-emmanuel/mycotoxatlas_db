"""
MycoToxAtlas — shared settings loaded from .env
"""
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    DATABASE_URL: str
    ASYNC_DATABASE_URL: str
    SECRET_KEY:   str
    ALGORITHM:    str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    FRONTEND_BASE_URL: str = "http://mycotoxatlas.org"

    # ORCID OAuth 2.0
    ORCID_CLIENT_ID:     str
    ORCID_CLIENT_SECRET: str
    ORCID_REDIRECT_URI:  str  # e.g. https://mycotoxatlas.org/auth/orcid/callback
    ORCID_SANDBOX:       bool = False  # set True only during local dev/testing

    # SMTP — leave SMTP_HOST blank to disable email sending
    SMTP_HOST: str
    SMTP_PORT: int
    SMTP_USER: str
    SMTP_PASS: str
    SMTP_FROM: str

    # Brevo — leave blank to skip contact sync
    BREVO_API_KEY: str
    BREVO_LIST_ID: int

    EMAIL_BACKEND: str ="brevo"          # or ses, smtp, or "" to disable
    MTA_FROM_EMAIL: str ="noreply@mycotoxatlas.org"
    MTA_FROM_NAME: str ="MycoToxAtlas"
    MTA_REPLY_TO: str ="info@mycotoxatlas.org"
    MTA_SITE_URL: str ="https://mycotoxatlas.org"

    # Only if using SES:
    AWS_SES_REGION: str ="eu-west-1"
    AWS_ACCESS_KEY_ID: str | None = None
    AWS_SECRET_ACCESS_KEY: str | None = None
    AWS_SES_FROM_EMAIL: str ="noreply@mycotoxatlas.org"


    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"
    REDIS_TTL_SHORT: int = 300          # 5 min  — search suggest, autocomplete
    REDIS_TTL_MEDIUM: int = 3600        # 1 hr   — occurrence queries, study lists
    REDIS_TTL_LONG: int = 86400         # 24 hr  — country/toxin/commodity lists

    # Public API
    API_KEY_PREFIX: str = "mta_"        # all keys start with mta_
    API_KEY_SALT: str                    # random secret, add to .env
    
    # Selar
    SELAR_WEBHOOK_SECRET: str           # from Selar dashboard, add to .env
    SELAR_RESEARCHER_PRODUCT_ID: str    # Selar product ID for researcher tier
    SELAR_INSTITUTIONAL_PRODUCT_ID: str # Selar product ID for institutional tier

    # Rate limits (requests per minute)
    RATE_LIMIT_PUBLIC: int = 30
    RATE_LIMIT_RESEARCHER: int = 120
    RATE_LIMIT_INSTITUTIONAL: int = 1000

    # Export
    EXPORT_MAX_ROWS_RESEARCHER: int = 10_000
    EXPORT_MAX_ROWS_INSTITUTIONAL: int = 100_000

    CONTENT_SECURITY_POLICY: str = "; ".join(
        [
            "default-src 'self'",

            "base-uri 'self'",
            
            "connect-src 'self' https://cdnjs.cloudflare.com https://carto.com https://cdn.jsdelivr.net https://unpkg.com https://*.cartocdn.com https://a.basemaps.cartocdn.com https://d.basemaps.cartocdn.com https://pub.orcid.org https://orcid.org https://medium.com https://cdn-images-1.medium.com",

            "font-src 'self' data:",

            "form-action 'self' https://orcid.org",

            "frame-ancestors 'none'",

            "img-src 'self' data: https: https://carto.com https://*.cartocdn.com https://*.tile.openstreetmap.org https://*.medium.com  https://medium.com https://cdn-images-1.medium.com",

            "object-src ",
            "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://unpkg.com https://static.cloudflareinsights.com",
            
            "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://unpkg.com",
        ]
    )

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()