import json
import frappe
from frappe import _
from webauthn import (
    generate_registration_options,
    verify_registration_response,
    generate_authentication_options,
    verify_authentication_response,
    options_to_json,
)
from webauthn.helpers import bytes_to_base64url, base64url_to_bytes
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    UserVerificationRequirement,
    PublicKeyCredentialDescriptor,
)

RP_NAME = "DDA IFMIS Portal"


def _get_rp_id():
    host = frappe.request.host.split(":")[0]
    return "localhost" if host == "127.0.0.1" else host


def _get_origin():
    origin = frappe.get_request_header("Origin")
    if origin:
        return origin.rstrip("/")
    return f"{frappe.request.scheme}://{frappe.request.host}"


@frappe.whitelist()
def get_registration_options():
    user = frappe.session.user
    if user == "Guest":
        frappe.throw(_("You must be logged in to register a fingerprint."))

    user_doc = frappe.get_doc("User", user)

    options = generate_registration_options(
        rp_id=_get_rp_id(),
        rp_name=RP_NAME,
        user_id=user.encode("utf-8"),
        user_name=user,
        user_display_name=user_doc.full_name or user,
        authenticator_selection=AuthenticatorSelectionCriteria(
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
    )

    frappe.cache().set_value(
        f"webauthn_reg_{user}",
        bytes_to_base64url(options.challenge),
        expires_in_sec=300,
    )
    return json.loads(options_to_json(options))


@frappe.whitelist()
def verify_registration(credential_json, device_name="My Device"):
    user = frappe.session.user
    if user == "Guest":
        frappe.throw(_("Not authenticated."))

    expected_challenge_b64 = frappe.cache().get_value(f"webauthn_reg_{user}")
    if not expected_challenge_b64:
        frappe.throw(_("Registration session expired. Please try again."))

    verification = verify_registration_response(
        credential=credential_json,
        expected_challenge=base64url_to_bytes(expected_challenge_b64),
        expected_rp_id=_get_rp_id(),
        expected_origin=_get_origin(),
        require_user_verification=False,
    )

    doc = frappe.get_doc({
        "doctype": "FingerPrint User Wise",
        "user": user,
        "credential_id": bytes_to_base64url(verification.credential_id),
        "public_key": bytes_to_base64url(verification.credential_public_key),
        "sign_count": verification.sign_count,
        "device_name": device_name,
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    frappe.cache().delete_value(f"webauthn_reg_{user}")

    return {"status": "success", "message": _("Fingerprint registered successfully.")}


@frappe.whitelist(allow_guest=True)
def get_login_options(email):
    username = frappe.db.get_value("User", {"username": email}, "name") or frappe.db.get_value("User", {"email": email}, "name")

    if not username:
        frappe.throw(_("Invalid user or user disabled."))

    if not frappe.db.get_value("User", username, "enabled"):
        frappe.throw(_("User is disabled. Please contact the administrator."))

    creds = frappe.get_all(
        "FingerPrint User Wise",
        filters={"user": username},
        fields=["credential_id"],
    )
    if not creds:
        frappe.throw(_("No fingerprint registered for this account."))

    allow_credentials = [
        PublicKeyCredentialDescriptor(id=base64url_to_bytes(c.credential_id))
        for c in creds
    ]

    options = generate_authentication_options(
        rp_id=_get_rp_id(),
        allow_credentials=allow_credentials,
        user_verification=UserVerificationRequirement.PREFERRED,
    )

    frappe.cache().set_value(
        f"webauthn_auth_{email}",
        bytes_to_base64url(options.challenge),
        expires_in_sec=300,
    )
    return json.loads(options_to_json(options))


@frappe.whitelist(allow_guest=True)
def verify_login(email, credential_json):
    username = frappe.db.get_value("User", {"email": email}, "name")
    if not username:
        username = frappe.db.get_value("User", {"username": email}, "name")
    if not username:
        frappe.throw(_("Invalid user."))
    if username:
        if not frappe.get_value("User", username, "enabled"):
            frappe.throw(_("User is disabled. Please contact the administrator."))

    expected_challenge_b64 = frappe.cache().get_value(f"webauthn_auth_{email}")
    if not expected_challenge_b64:
        frappe.throw(_("Login challenge expired. Please try again."))

    cred_data = json.loads(credential_json) if isinstance(credential_json, str) else credential_json
    raw_id = cred_data.get("id")

    stored = frappe.db.get_value(
        "FingerPrint User Wise",
        {"user": username, "credential_id": raw_id},
        ["name", "public_key", "sign_count"],
        as_dict=True,
    )
    if not stored:
        frappe.throw(_("Unrecognized fingerprint credential."))

    verification = verify_authentication_response(
        credential=credential_json,
        expected_challenge=base64url_to_bytes(expected_challenge_b64),
        expected_rp_id=_get_rp_id(),
        expected_origin=_get_origin(),
        credential_public_key=base64url_to_bytes(stored.public_key),
        credential_current_sign_count=stored.sign_count,
        require_user_verification=False,
    )

    frappe.db.set_value("FingerPrint User Wise", stored.name, "sign_count", verification.new_sign_count)
    frappe.cache().delete_value(f"webauthn_auth_{email}")

    frappe.local.login_manager.login_as(username)
    frappe.db.commit()

    return {"status": "success", "redirect_to": "/app"}