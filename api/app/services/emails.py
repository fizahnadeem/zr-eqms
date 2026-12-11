"""Sign-in and invitation emails, in English and Arabic. Plain text first; the HTML adds a button.

Every value placed in HTML is escaped. Adapted from the recruitment-screening agent.
"""

from html import escape

from app.adapters.notifier import Message

BRAND = "zircomium EQMS"
DEMO_NOTE = "Demo environment with synthetic data only. · بيئة تجريبية ببيانات اصطناعية فقط."


def _html(title: str, intro: str, intro_ar: str, button: str, url: str, after: str) -> str:
    link = escape(url, quote=True)
    return f"""<!doctype html>
<html><body style="margin:0;background:#fafaf9;font-family:Arial,sans-serif;color:#1c1c1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"
 style="max-width:520px;background:#ffffff;border:1px solid #e4e4e2;border-radius:8px">
<tr><td style="padding:28px">
<p style="font:600 16px Arial,sans-serif;margin:0 0 16px">{escape(BRAND)}</p>
<h1 style="font:600 22px Arial,sans-serif;margin:0 0 12px">{escape(title)}</h1>
<p style="font-size:15px;line-height:1.55;margin:0 0 8px">{escape(intro)}</p>
<p dir="rtl" lang="ar" style="font-size:15px;line-height:1.7;margin:0 0 20px">{escape(intro_ar)}</p>
<a href="{link}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;
 font-weight:bold;font-size:15px;padding:12px 20px;border-radius:6px">{escape(button)}</a>
<p style="font-size:13px;line-height:1.55;color:#5f6368;margin:20px 0 0">{escape(after)}</p>
<p style="font-size:12px;color:#5f6368;margin:12px 0 0;word-break:break-all">{link}</p>
<p style="font-size:12px;color:#b45309;margin:16px 0 0">{escape(DEMO_NOTE)}</p>
</td></tr></table></td></tr></table></body></html>"""


def login_link(to: str, link: str, minutes: int) -> Message:
    intro = f"Use this link within {minutes} minutes to sign in. It works once."
    intro_ar = f"استخدم هذا الرابط خلال {minutes} دقيقة لتسجيل الدخول. يعمل مرة واحدة فقط."
    after = "If you did not ask for this link, ignore this email."
    return Message(
        to=to,
        subject=f"Your sign-in link · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{link}\n\n{after}\n\n{DEMO_NOTE}",
        kind="login_link",
        html=_html("Sign in", intro, intro_ar, "Sign in · تسجيل الدخول", link, after),
    )


def invitation(to: str, university: str, sign_in_url: str) -> Message:
    intro = f"You have been invited to {university} on {BRAND}. Sign in with this email address; no password needed."
    intro_ar = f"تمت دعوتك إلى {university} على {BRAND}. سجّل الدخول بعنوان البريد هذا دون كلمة مرور."
    after = "On the sign-in page we email you a link that works once."
    return Message(
        to=to,
        subject=f"You're invited to {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{sign_in_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="invitation",
        html=_html("You're invited", intro, intro_ar, "Open EQMS · افتح النظام", sign_in_url, after),
    )


def deletion_confirmed(to: str, backups_clear_by: str) -> Message:
    """Sent to the address just erased, once, so the person has a record. Nothing else of theirs is kept."""
    intro = (
        "Your account, the documents you uploaded, their extracted text and their search vectors have been deleted "
        f"from {BRAND}. Backup copies expire automatically by {backups_clear_by}."
    )
    intro_ar = (
        f"تم حذف حسابك والمستندات التي رفعتها ونصوصها المستخرجة ومتجهات البحث الخاصة بها من {BRAND}. "
        f"تنتهي النسخ الاحتياطية تلقائياً بحلول {backups_clear_by}."
    )
    after = "You do not need to do anything. If you did not ask for this, contact your university's QA office."
    return Message(
        to=to,
        subject=f"Your data has been deleted · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{after}\n\n{DEMO_NOTE}",
        kind="deletion_confirmed",
    )


def alert(to: str, subject: str, body: str) -> Message:
    """Operator alert from the VM monitor. The body holds check names and numbers only, never user data."""
    return Message(to=to, subject=f"[EQMS alert] {subject}", body=f"{body}\n\n{BRAND}", kind="alert")


def expiry_reminder(to: str, items: list[tuple[str, str, str]], evidence_url: str) -> Message:
    """items: (code, title, expires_on ISO date). Titles are the uploader's own record names, never document text."""
    lines = "\n".join(f"- {code} · {title} · {expires}" for code, title, expires in items)
    intro = f"{len(items)} evidence document(s) you uploaded expire soon. Upload a new version before the date."
    intro_ar = f"تنتهي صلاحية {len(items)} من مستندات الأدلة التي رفعتها قريباً. ارفع نسخة جديدة قبل التاريخ."
    after = "You receive this once for each expiry date."
    return Message(
        to=to,
        subject=f"Evidence expiring soon · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{lines}\n\n{evidence_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="expiry_reminder",
        html=_html(
            "Evidence expiring soon", intro, intro_ar, "Open evidence · افتح الأدلة", evidence_url, f"{lines}\n{after}"
        ),
    )


def action_reminder(to: str, items: list[tuple[str, str, str]], audits_url: str) -> Message:
    """Phase 11: corrective actions owned by the person that are due soon or overdue. items: (finding code, action
    title, due ISO date). Titles are the action names people typed, never document text."""
    lines = "\n".join(f"- {code} · {title} · {due}" for code, title, due in items)
    intro = (
        f"{len(items)} corrective action(s) you own are due soon or overdue. Record progress and attach the evidence."
    )
    intro_ar = f"{len(items)} من الإجراءات التصحيحية المسندة إليك مستحقة قريباً أو متأخرة. سجّل التقدم وأرفق الدليل."
    after = "You receive this once for each due date. Turn it off in Settings → Notifications (actions due)."
    return Message(
        to=to,
        subject=f"Actions due · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{lines}\n\n{audits_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="action_reminder",
        html=_html("Actions due", intro, intro_ar, "Open actions · افتح الإجراءات", audits_url, f"{lines}\n{after}"),
    )


def access_ending(to: str, last_day: str, university: str, sign_in_url: str) -> Message:
    """Phase 9: sent once, a few days before the person's access ends (their own end or the university's)."""
    intro = f"Your access to {university} on {BRAND} ends after {last_day} (UTC). Ask your administrator to extend it."
    intro_ar = f"ينتهي وصولك إلى {university} على {BRAND} بعد {last_day} (بالتوقيت العالمي). اطلب من المسؤول تمديده."
    after = "You receive this once for each end date."
    return Message(
        to=to,
        subject=f"Your access ends soon · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{sign_in_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="access_ending",
        html=_html("Your access ends soon", intro, intro_ar, "Sign in · تسجيل الدخول", sign_in_url, after),
    )


def invoice(
    to: str, university: str, number: str, amount: str, currency: str, period: str, due_on: str, view_url: str
) -> Message:
    intro = f"Invoice {number} for {university}: {currency} {amount} for {period}. Due {due_on}."
    intro_ar = f"الفاتورة {number} لـ {university}: {amount} {currency} عن الفترة {period}. تاريخ الاستحقاق {due_on}."
    after = "To pay or ask about this invoice, reply to info@zircomium.com. Your invoices are also in Administration."
    return Message(
        to=to,
        subject=f"Invoice {number} · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{view_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="invoice",
        html=_html(f"Invoice {number}", intro, intro_ar, "View invoices · عرض الفواتير", view_url, after),
    )


def sso_link_cleared(to: str, university: str, sign_in_url: str) -> Message:
    """AUTH-3: an administrator cleared the link between this account and the person's university sign-in."""
    intro = (
        f"An administrator of {university} reset the link between your {BRAND} account and your university sign-in. "
        "The next time you sign in with your university, the account is linked again, if your university confirms "
        "your email address."
    )
    intro_ar = (
        f"أعاد أحد مسؤولي {university} ضبط الربط بين حسابك على {BRAND} وتسجيل الدخول الجامعي. "
        "عند تسجيل دخولك التالي عبر جامعتك يُربط الحساب من جديد إذا أكدت جامعتك عنوان بريدك."
    )
    after = "Your role and your access are unchanged. If you did not expect this, contact your university's QA office."
    return Message(
        to=to,
        subject=f"Your university sign-in was reset · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{sign_in_url}\n\n{after}\n\n{DEMO_NOTE}",
        kind="sso_link_cleared",
        html=_html("University sign-in reset", intro, intro_ar, "Sign in · تسجيل الدخول", sign_in_url, after),
    )


def sso_secret_expiring(to: str, university: str, expires_on: str, days_left: int, console_url: str) -> Message:
    """AUTH-3: to the Super Admins, 30 and 7 days before a university's identity-provider client secret ends."""
    intro = (
        f"The single sign-on client secret for {university} ends on {expires_on} ({days_left} days). Ask the "
        "university's IT team for a new secret and enter it in the console, or single sign-on stops working."
    )
    intro_ar = (
        f"ينتهي سر عميل الدخول الموحد لـ {university} في {expires_on} (بعد {days_left} يوماً). اطلب سراً جديداً "
        "من فريق تقنية المعلومات في الجامعة وأدخله في لوحة التحكم، وإلا توقف الدخول الموحد."
    )
    after = "Administrators and external reviewers can still sign in with an emailed link."
    return Message(
        to=to,
        subject=f"Single sign-on secret ends soon: {university} · {BRAND}",
        body=f"{intro}\n{intro_ar}\n\n{console_url}\n\n{after}",
        kind="sso_secret_expiring",
        html=_html("Single sign-on secret ends soon", intro, intro_ar, "Open the console", console_url, after),
    )
