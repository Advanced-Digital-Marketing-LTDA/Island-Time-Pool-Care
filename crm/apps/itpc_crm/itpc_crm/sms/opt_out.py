"""STOP and START replies.

Twilio blocks texts to a number that replied with an opt-out keyword and answers it itself, so the
records here mirror Twilio's list: they show staff who opted out and stop a send before Twilio refuses it.
Keywords are Twilio's defaults: a reply counts only when it is the keyword alone, in any letter case.
https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out
"""

import frappe
from frappe.utils import now_datetime

OPT_OUT_KEYWORDS = frozenset({"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"})
OPT_IN_KEYWORDS = frozenset({"START", "UNSTOP", "YES"})

# Twilio's error when a message is sent to a number that has opted out.
UNSUBSCRIBED_RECIPIENT = 21610


def keyword(body: str | None) -> str:
	return (body or "").strip().upper()


def apply_reply(phone: str, body: str | None) -> None:
	word = keyword(body)
	if word in OPT_OUT_KEYWORDS:
		opt_out(phone, "Reply keyword", word)
	elif word in OPT_IN_KEYWORDS and frappe.db.exists("SMS Opt Out", phone):
		frappe.delete_doc("SMS Opt Out", phone, ignore_permissions=True)


def opt_out(phone: str, source: str, word: str | None = None) -> None:
	if frappe.db.exists("SMS Opt Out", phone):
		return
	frappe.get_doc(
		{
			"doctype": "SMS Opt Out",
			"phone": phone,
			"opted_out_on": now_datetime(),
			"source": source,
			"keyword": word,
		}
	).insert(ignore_permissions=True)


def is_opted_out(phone: str) -> bool:
	return bool(frappe.db.exists("SMS Opt Out", phone))
