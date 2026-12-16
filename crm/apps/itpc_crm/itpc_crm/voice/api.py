"""Incoming calls forwarded to SAS, the answering service, and logged once in Frappe CRM.

Frappe CRM's own incoming-call handler rings sales staff in the browser. Island Time and Island Life
send every incoming call to SAS instead, so the numbers' voice webhook points here: the call is logged
with CRM's call-log code (linked to the caller's lead or deal) and Twilio dials the business's SAS number.
"""

import frappe
from crm.integrations.twilio.api import create_call_log
from crm.integrations.twilio.twilio_handler import Twilio, TwilioCallDetails
from frappe import _
from frappe.utils import now_datetime
from twilio.twiml.voice_response import Dial, VoiceResponse
from werkzeug.wrappers import Response

from itpc_crm import twilio_account
from itpc_crm.phone import to_e164


@frappe.whitelist(allow_guest=True, methods=["POST"])
def incoming() -> Response:
	"""Twilio "A call comes in" webhook for the business numbers."""
	args = twilio_account.validate_webhook()
	forward_to = sas_number(args.To)
	call_log = create_call_log(TwilioCallDetails(args))
	frappe.db.set_value("CRM Call Log", call_log.name, "forwarded_to", forward_to)

	settings = frappe.get_cached_doc("ITPC Phone Settings")
	twilio = Twilio.connect()
	recording = (
		{
			"record": "record-from-answer-dual",
			"recording_status_callback": twilio.get_recording_status_callback_url(),
			"recording_status_callback_event": "completed",
		}
		if twilio.settings.record_calls
		else {}
	)
	dial = Dial(
		action=twilio_account.webhook_url("itpc_crm.voice.api.dial_status"),
		method="POST",
		timeout=settings.dial_timeout,
		**recording,
	)
	dial.number(forward_to)
	response = VoiceResponse()
	response.append(dial)
	return Response(response.to_xml(), mimetype="text/xml")


@frappe.whitelist(allow_guest=True, methods=["POST"])
def dial_status() -> Response:
	"""Twilio calls this when the forwarded leg to SAS ends: answered, busy, no answer or failed."""
	args = twilio_account.validate_webhook()
	if not frappe.db.exists("CRM Call Log", args.CallSid):
		frappe.throw(_("Call log not found"), frappe.DoesNotExistError)
	status = TwilioCallDetails.get_call_status(args.DialCallStatus)
	frappe.db.set_value(
		"CRM Call Log",
		args.CallSid,
		{
			"status": "Completed" if status == "Answered" else status,
			"duration": int(args.DialCallDuration or 0),
			"end_time": now_datetime(),
		},
	)
	return Response(VoiceResponse().to_xml(), mimetype="text/xml")


def sas_number(called_number: str) -> str:
	called = to_e164(called_number)
	for rule in frappe.get_cached_doc("ITPC Phone Settings").forwarding_rules:
		if to_e164(rule.twilio_number) == called:
			return to_e164(rule.forward_to)
	frappe.throw(_("No SAS forwarding rule for {0} in ITPC Phone Settings").format(called))
