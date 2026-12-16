"""Twilio access through Frappe CRM's own Twilio settings, so the account is configured in one place."""

import frappe
from crm.integrations.twilio.api import validate_twilio_request
from crm.integrations.twilio.utils import get_public_url
from twilio.rest import Client


def validate_webhook() -> frappe._dict:
	"""Rejects a request that is not signed with the auth token in CRM Twilio Settings,
	or that comes from another Twilio account. Returns the request's parameters."""
	args = frappe._dict(frappe.form_dict)
	args.pop("cmd", None)
	validate_twilio_request(args)
	return args


def client() -> Client:
	settings = frappe.get_cached_doc("CRM Twilio Settings")
	return Client(settings.account_sid, settings.get_password("auth_token"))


def auth() -> tuple[str, str]:
	settings = frappe.get_cached_doc("CRM Twilio Settings")
	return settings.account_sid, settings.get_password("auth_token")


def webhook_url(method: str) -> str:
	return get_public_url(f"/api/method/{method}")
