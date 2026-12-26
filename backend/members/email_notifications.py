from django.conf import settings

from .email_backend import BrevoTemplateEmailMessage


ADMIN_ACCOUNT_CREATED_TEMPLATE_ID = 4


def send_admin_account_created_email(user, temporary_password):
    first_name = user.first_name.strip() or "there"
    login_url = settings.FRONTEND_URL.rstrip("/")
    message = BrevoTemplateEmailMessage(
        subject="Your FGC Olugoke admin account",
        body=(
            f"Hello {first_name},\n\n"
            "Your admin account has been created. "
            f"Account email: {user.email}\n"
            f"Temporary password: {temporary_password}\n\n"
            f"Sign in here: {login_url}\n"
            "You will be required to set a new password after signing in.\n"
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[user.email],
        template_id=ADMIN_ACCOUNT_CREATED_TEMPLATE_ID,
        template_params={
            "FIRSTNAME": first_name,
            "EMAIL": user.email,
            "TEMPORARY_PASSWORD": temporary_password,
            "LOGIN_URL": login_url,
        },
    )
    return message.send(fail_silently=False)
