import mimetypes

import frappe
import requests
from crm.api.doc import get_assignees
from crm.fcrm.doctype.crm_notification.crm_notification import notify_user
from crm.integrations.api import find_contact_lead_or_deal_from_number
from frappe import _
from frappe.utils import escape_html, get_url, now_datetime
from twilio.base.exceptions import TwilioRestException
from twilio.twiml.messaging_response import MessagingResponse
from werkzeug.wrappers import Response

from itpc_crm import twilio_account
from itpc_crm.phone import to_e164, to_national
from itpc_crm.sms import opt_out

RECORD_DOCTYPES = ("CRM Lead", "CRM Deal")
REALTIME_EVENT = "itpc_sms"
MESSAGE_FIELDS = [
	"name",
	"direction",
	"status",
	"sent_on",
	"from_number",
	"to_number",
	"body",
	"sent_by",
	"error_code",
	"error_message",
	"reference_doctype",
	"reference_name",
]


# Twilio webhooks. Guest access is required for Twilio to reach them; twilio_account.validate_webhook()
# rejects any request without a valid Twilio signature.


@frappe.whitelist(allow_guest=True, methods=["POST"])
def inbound() -> Response:
	"""Twilio "A message comes in" webhook for the main number."""
	args = twilio_account.validate_webhook()
	if not frappe.db.exists("SMS Message", {"message_sid": args.MessageSid}):
		receive(args)
	return Response(MessagingResponse().to_xml(), mimetype="text/xml")


@frappe.whitelist(allow_guest=True, methods=["POST"])
def status_callback() -> None:
	"""Twilio status callback for texts sent from the CRM."""
	args = twilio_account.validate_webhook()
	name = frappe.db.get_value("SMS Message", {"message_sid": args.MessageSid})
	if not name:
		frappe.throw(_("Text not found"), frappe.DoesNotExistError)
	message = frappe.get_doc("SMS Message", name)
	message.status = twilio_status(args.MessageStatus)
	if args.ErrorCode:
		message.error_code = args.ErrorCode
		if int(args.ErrorCode) == opt_out.UNSUBSCRIBED_RECIPIENT:
			opt_out.opt_out(message.to_number, "Twilio refused send")
	message.save(ignore_permissions=True)
	publish(message)


def receive(args: frappe._dict) -> None:
	sender = args.From
	reference_doctype, reference_name = find_or_create_record(sender)
	message = frappe.get_doc(
		{
			"doctype": "SMS Message",
			"direction": "Incoming",
			"status": "Received",
			"sent_on": now_datetime(),
			"from_number": sender,
			"to_number": args.To,
			"body": args.Body,
			"num_media": int(args.NumMedia or 0),
			"message_sid": args.MessageSid,
			"reference_doctype": reference_doctype,
			"reference_name": reference_name,
		}
	).insert(ignore_permissions=True)
	opt_out.apply_reply(sender, args.Body)
	if message.num_media:
		media = [(args[f"MediaUrl{i}"], args[f"MediaContentType{i}"]) for i in range(message.num_media)]
		frappe.enqueue(
			"itpc_crm.sms.api.save_media", message=message.name, media=media, enqueue_after_commit=True
		)
	notify_assignees(message)
	publish(message)


def find_or_create_record(number: str) -> tuple[str, str]:
	"""The lead or deal for the number; a new lead when the number belongs to no lead or deal."""
	name, doctype = find_contact_lead_or_deal_from_number(number)
	if doctype in RECORD_DOCTYPES:
		return doctype, name

	lead = {"doctype": "CRM Lead", "mobile_no": number, "source": "SMS"}
	if doctype == "Contact":
		contact = frappe.db.get_value("Contact", name, ["first_name", "last_name", "email_id"], as_dict=True)
		lead.update(first_name=contact.first_name, last_name=contact.last_name, email=contact.email_id)
	else:
		lead["first_name"] = to_national(number)
	return "CRM Lead", frappe.get_doc(lead).insert(ignore_permissions=True).name


def save_media(message: str, media: list[tuple[str, str]]) -> None:
	"""Downloads the pictures of an incoming text from Twilio and attaches them, private, to the text."""
	for index, (url, content_type) in enumerate(media):
		response = requests.get(url, auth=twilio_account.auth(), timeout=60)
		response.raise_for_status()
		extension = mimetypes.guess_extension(content_type) or ""
		frappe.get_doc(
			{
				"doctype": "File",
				"file_name": f"{message}-{index + 1}{extension}",
				"attached_to_doctype": "SMS Message",
				"attached_to_name": message,
				"is_private": 1,
				"content": response.content,
			}
		).insert(ignore_permissions=True)
	publish(frappe.get_doc("SMS Message", message))


def notify_assignees(message) -> None:
	label = _("lead") if message.reference_doctype == "CRM Lead" else _("deal")
	notification_text = f"""
		<div class="mb-2 leading-5 text-ink-gray-5">
			<span class="font-medium text-ink-gray-9">{escape_html(to_national(message.from_number))}</span>
			<span>{_("texted in {0}").format(label)}</span>
			<span class="font-medium text-ink-gray-9">{escape_html(message.reference_name)}</span>
		</div>
	"""
	for user in get_assignees(message.reference_doctype, message.reference_name):
		notify_user(
			{
				"owner": message.owner,
				"assigned_to": user,
				"notification_type": "Reply",
				"message": escape_html(message.body or ""),
				"notification_text": notification_text,
				"reference_doctype": "SMS Message",
				"reference_docname": message.name,
				"redirect_to_doctype": message.reference_doctype,
				"redirect_to_docname": message.reference_name,
			}
		)


def publish(message) -> None:
	"""Tells open SMS tabs of the record to reload."""
	frappe.publish_realtime(
		REALTIME_EVENT,
		{"reference_doctype": message.reference_doctype, "reference_name": message.reference_name},
		doctype=message.reference_doctype,
		docname=message.reference_name,
		after_commit=True,
	)


def twilio_status(status: str) -> str:
	return (status or "").replace("_", " ").title()


# Called from the CRM page.


@frappe.whitelist(methods=["POST"])
def send(reference_doctype: str, reference_name: str, body: str = "", file_url: str | None = None) -> dict:
	"""Texts the record's mobile number from the main number."""
	check_record(reference_doctype, reference_name, "write")
	settings = frappe.get_cached_doc("ITPC Phone Settings")
	if not settings.sms_enabled:
		frappe.throw(_("Texting is turned off in ITPC Phone Settings"))
	to_number = recipient(reference_doctype, reference_name)
	if opt_out.is_opted_out(to_number):
		frappe.throw(_("{0} replied STOP and cannot be texted").format(to_national(to_number)))
	body = (body or "").strip()
	media_url = [get_url(public_file(file_url))] if file_url else []
	if not body and not media_url:
		frappe.throw(_("Write a message or add a picture"))

	message = frappe.get_doc(
		{
			"doctype": "SMS Message",
			"direction": "Outgoing",
			"status": "Queued",
			"sent_on": now_datetime(),
			"from_number": settings.sms_number,
			"to_number": to_number,
			"body": body,
			"num_media": len(media_url),
			"sent_by": frappe.session.user,
			"reference_doctype": reference_doctype,
			"reference_name": reference_name,
		}
	).insert(ignore_permissions=True)
	if file_url:
		frappe.get_doc(
			{
				"doctype": "File",
				"file_url": file_url,
				"attached_to_doctype": "SMS Message",
				"attached_to_name": message.name,
				"is_private": 0,
			}
		).insert(ignore_permissions=True)

	try:
		sent = twilio_account.client().messages.create(
			to=to_number,
			from_=settings.sms_number,
			body=body,
			media_url=media_url,
			status_callback=twilio_account.webhook_url("itpc_crm.sms.api.status_callback"),
		)
	except TwilioRestException as error:
		message.status = "Failed"
		message.error_code = str(error.code)
		message.error_message = error.msg
		message.save(ignore_permissions=True)
		if error.code == opt_out.UNSUBSCRIBED_RECIPIENT:
			opt_out.opt_out(to_number, "Twilio refused send")
		publish(message)
		frappe.db.commit()  # keep the failed text on the thread; the throw below rolls back the request
		frappe.throw(_("Twilio did not send the text: {0}").format(error.msg))

	message.message_sid = sent.sid
	message.status = twilio_status(sent.status)
	message.save(ignore_permissions=True)
	publish(message)
	return message.as_dict()


@frappe.whitelist()
def get_thread(reference_doctype: str, reference_name: str) -> dict:
	check_record(reference_doctype, reference_name, "read")
	settings = frappe.get_cached_doc("ITPC Phone Settings")
	mobile_no = frappe.db.get_value(reference_doctype, reference_name, "mobile_no")
	to_number = to_e164(mobile_no) if mobile_no else None
	messages = thread_messages(reference_doctype, reference_name)
	files = frappe.get_all(
		"File",
		filters={"attached_to_doctype": "SMS Message", "attached_to_name": ("in", [m.name for m in messages])},
		fields=["attached_to_name", "file_url", "file_name"],
		order_by="creation asc",
	)
	for message in messages:
		message.media = [f for f in files if f.attached_to_name == message.name]
		message.sent_by_name = frappe.utils.get_fullname(message.sent_by) if message.sent_by else None
	return {
		"enabled": bool(settings.sms_enabled),
		"from_number": settings.sms_number,
		"to_number": to_number,
		"opted_out": bool(to_number and opt_out.is_opted_out(to_number)),
		"saved_replies": frappe.get_all("SMS Saved Reply", fields=["title", "body"], order_by="title asc"),
		"messages": messages,
	}


def thread_messages(reference_doctype: str, reference_name: str) -> list:
	"""Texts of the record; a deal also shows the texts of the lead it was converted from."""
	references = [(reference_doctype, reference_name)]
	if reference_doctype == "CRM Deal":
		lead = frappe.db.get_value("CRM Deal", reference_name, "lead")
		if lead and frappe.has_permission("CRM Lead", "read", lead):
			references.append(("CRM Lead", lead))
	messages = []
	for doctype, name in references:
		messages += frappe.get_all(
			"SMS Message",
			filters={"reference_doctype": doctype, "reference_name": name},
			fields=MESSAGE_FIELDS,
		)
	return sorted(messages, key=lambda m: m.sent_on)


def check_record(reference_doctype: str, reference_name: str, ptype: str) -> None:
	if reference_doctype not in RECORD_DOCTYPES:
		frappe.throw(_("Texts belong to a lead or a deal"))
	frappe.has_permission(reference_doctype, ptype, reference_name, throw=True)


def recipient(reference_doctype: str, reference_name: str) -> str:
	mobile_no = frappe.db.get_value(reference_doctype, reference_name, "mobile_no")
	if not mobile_no:
		frappe.throw(_("Add a mobile number to this {0} first").format(_(reference_doctype)))
	return to_e164(mobile_no)


def public_file(file_url: str) -> str:
	"""Twilio fetches the picture from the site, so it must be a public file."""
	if not frappe.db.exists("File", {"file_url": file_url, "is_private": 0}):
		frappe.throw(_("Pictures sent by text must be uploaded as public files"))
	return file_url
