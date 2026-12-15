from html import escape

from fastapi import APIRouter, HTTPException

from app.email_service import send_email
from app.schemas import ContactRequest, ContactResponse
from settings import settings

router = APIRouter(tags=["contact"])



@router.post(
    "/contact",
    response_model=ContactResponse,
)
async def contact(payload: ContactRequest):
    """
    Public contact form.
    """

    if payload.website:
        return ContactResponse(
            success=True,
            message="Thank you."
        )

    institution = payload.institution or "Not provided"

    html = f"""
    <h2>New Contact Form Submission</h2>

    <table cellpadding="8" cellspacing="0" border="1"
           style="border-collapse:collapse;">
        <tr>
            <th align="left">Name</th>
            <td>{escape(payload.name)}</td>
        </tr>

        <tr>
            <th align="left">Email</th>
            <td>{escape(payload.email)}</td>
        </tr>

        <tr>
            <th align="left">Institution</th>
            <td>{escape(institution)}</td>
        </tr>

        <tr>
            <th align="left">Subject</th>
            <td>{escape(payload.subject)}</td>
        </tr>
    </table>

    <br>

    <h3>Message</h3>

    <div style="white-space:pre-wrap;">
    {escape(payload.message)}
    </div>
    """

    text = f"""
New Contact Form Submission

Name:
{payload.name}

Email:
{payload.email}

Institution:
{institution}

Subject:
{payload.subject}

----------------------------

{payload.message}
"""

    sent = send_email(
        to_email=settings.MTA_REPLY_TO,
        to_name="MycoToxAtlas",
        subject=f"[Contact] {payload.subject}",
        html=html,
        text=text,
    )

    if not sent:
        raise HTTPException(
            status_code=500,
            detail="Unable to send your message. Please try again later.",
        )

    return ContactResponse(
        success=True,
        message="Your message has been sent successfully.",
    )