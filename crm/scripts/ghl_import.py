#!/usr/bin/env python3
"""Copies one GoHighLevel location into Frappe CRM.

What moves, in this order:
  pipelines and stages   -> CRM Deal Status ("<pipeline>: <stage>")
  contacts               -> CRM Lead (contacts without an opportunity)
                            Contact + CRM Organization (contacts with one)
  opportunities          -> CRM Deal, linked to the contact and its organization
  tags                   -> tags on the lead or deal
  custom field values    -> one note per record, "GoHighLevel custom fields"
  notes                  -> FCRM Note on the lead or deal
  SMS history            -> SMS Message on the lead or deal (shows in the Texts tab), pictures as
                            private files on the text
  call history           -> CRM Call Log on the lead or deal (no recordings)
  SMS do-not-disturb     -> SMS Opt Out

Every record created keeps its GoHighLevel ID (ghl_id, or external_id on texts, ghl-<id> on calls), so
the script can be run again: what is already in Frappe CRM is skipped. It writes a report of what moved
and what did not to the file given with --report.

API reference: https://github.com/GoHighLevel/highlevel-api-docs (apps/*.json), base URL
https://services.leadconnectorhq.com. The token is a Private Integration token of the location with
these scopes: contacts.readonly, opportunities.readonly, conversations.readonly,
conversations/message.readonly, locations.readonly, locations/customFields.readonly, users.readonly.

Usage:
  export GHL_TOKEN=... GHL_LOCATION_ID=...
  export FRAPPE_URL=https://crm.example.com FRAPPE_API_KEY=... FRAPPE_API_SECRET=...
  python3 ghl_import.py --business "Island Time" --business-number +18323044099 \
    --report ghl-import-island-time.md
  add --dry-run to read GoHighLevel and print the counts without writing to Frappe CRM.
"""

import argparse
import json
import os
import sys
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import requests

GHL_BASE = "https://services.leadconnectorhq.com"
GHL_VERSION = "2021-07-28"
# The message export endpoint is documented with an older API version.
GHL_EXPORT_VERSION = "2021-04-15"
PAGE = 100

SMS_TYPES = {"TYPE_SMS", "TYPE_CAMPAIGN_SMS", "TYPE_CAMPAIGN_MANUAL_SMS", "TYPE_CUSTOM_SMS", "TYPE_CUSTOM_PROVIDER_SMS"}
CALL_TYPES = {"TYPE_CALL", "TYPE_CAMPAIGN_CALL", "TYPE_CAMPAIGN_MANUAL_CALL", "TYPE_IVR_CALL", "TYPE_CUSTOM_CALL"}
SMS_STATUS = {
	"delivered": "Delivered",
	"read": "Read",
	"sent": "Sent",
	"failed": "Failed",
	"undelivered": "Undelivered",
	"pending": "Queued",
	"queued": "Queued",
	"scheduled": "Scheduled",
	"opt_out": "Failed",
}
CALL_STATUS = {
	"completed": "Completed",
	"answered": "Completed",
	"busy": "Busy",
	"no-answer": "No Answer",
	"failed": "Failed",
	"canceled": "Canceled",
	"voicemail": "No Answer",
	"pending": "Initiated",
}
# One of Frappe CRM's default lost reasons; "Other" requires the notes the script fills in.
LOST_REASON = "Other"


class GHL:
	def __init__(self, token: str, location_id: str):
		self.location_id = location_id
		self.session = requests.Session()
		self.session.headers.update({"Authorization": f"Bearer {token}", "Accept": "application/json"})

	def request(self, method: str, path: str, version: str = GHL_VERSION, **kwargs) -> dict:
		for _attempt in range(6):
			response = self.session.request(
				method, GHL_BASE + path, headers={"Version": version}, timeout=60, **kwargs
			)
			if response.status_code == 429:
				time.sleep(int(response.headers.get("Retry-After", "10")))
				continue
			response.raise_for_status()
			return response.json()
		raise RuntimeError(f"GoHighLevel kept answering 429 for {path}")

	def pipelines(self) -> list[dict]:
		return self.request("GET", "/opportunities/pipelines", params={"locationId": self.location_id})["pipelines"]

	def custom_fields(self) -> dict[str, str]:
		data = self.request("GET", f"/locations/{self.location_id}/customFields")
		return {f["id"]: f["name"] for f in data["customFields"]}

	def user_email(self, user_id: str) -> str | None:
		return self.request("GET", f"/users/{user_id}").get("email")

	def contact_ids(self):
		page = 1
		while True:
			data = self.request(
				"POST",
				"/contacts/search",
				json={"locationId": self.location_id, "page": page, "pageLimit": PAGE},
			)
			contacts = data["contacts"]
			yield from (c["id"] for c in contacts)
			if len(contacts) < PAGE:
				return
			page += 1

	def contact(self, contact_id: str) -> dict:
		return self.request("GET", f"/contacts/{contact_id}")["contact"]

	def notes(self, contact_id: str) -> list[dict]:
		return self.request("GET", f"/contacts/{contact_id}/notes")["notes"]

	def opportunities(self):
		page = 1
		while True:
			data = self.request(
				"GET",
				"/opportunities/search",
				params={"location_id": self.location_id, "limit": PAGE, "page": page},
			)
			yield from data["opportunities"]
			if not data["meta"].get("nextPage"):
				return
			page += 1

	def messages(self, channel: str):
		cursor = None
		while True:
			params = {"locationId": self.location_id, "channel": channel, "limit": PAGE, "sortBy": "createdAt", "sortOrder": "asc"}
			if cursor:
				params["cursor"] = cursor
			data = self.request("GET", "/conversations/messages/export", version=GHL_EXPORT_VERSION, params=params)
			yield from data["messages"]
			cursor = data.get("nextCursor")
			if not cursor:
				return


class Frappe:
	def __init__(self, url: str, key: str, secret: str, dry_run: bool):
		self.url = url.rstrip("/")
		self.dry_run = dry_run
		self.session = requests.Session()
		self.session.headers.update({"Authorization": f"token {key}:{secret}", "Accept": "application/json"})
		self.created = Counter()

	def call(self, method: str, path: str, **kwargs) -> dict:
		response = self.session.request(method, self.url + path, timeout=60, **kwargs)
		if not response.ok:
			raise RuntimeError(f"{method} {path} failed ({response.status_code}): {response.text[:500]}")
		return response.json()

	def find(self, doctype: str, filters: dict) -> str | None:
		data = self.call(
			"GET",
			f"/api/resource/{doctype}",
			params={"filters": json.dumps([[k, "=", v] for k, v in filters.items()]), "fields": '["name"]', "limit_page_length": 1},
		)["data"]
		return data[0]["name"] if data else None

	def insert(self, doctype: str, doc: dict) -> str:
		self.created[doctype] += 1
		if self.dry_run:
			return f"(new {doctype})"
		return self.call("POST", f"/api/resource/{doctype}", json=doc)["data"]["name"]

	def ensure(self, doctype: str, name: str, doc: dict) -> None:
		if self.dry_run or self.call("GET", f"/api/resource/{doctype}", params={"filters": json.dumps([["name", "=", name]])})["data"]:
			return
		self.insert(doctype, doc)

	def attach(self, doctype: str, name: str, file_name: str, content: bytes) -> None:
		"""Uploads a file and attaches it, private, to the record."""
		self.created["File"] += 1
		if self.dry_run:
			return
		self.call(
			"POST",
			"/api/method/upload_file",
			files={"file": (file_name, content)},
			data={"doctype": doctype, "docname": name, "is_private": 1},
		)

	def add_tag(self, doctype: str, name: str, tag: str) -> None:
		if self.dry_run:
			return
		self.call("POST", "/api/method/frappe.desk.doctype.tag.tag.add_tag", json={"tag": tag, "dt": doctype, "dn": name})


@dataclass
class Report:
	business: str
	notes: list[str] = field(default_factory=list)
	skipped: Counter = field(default_factory=Counter)

	def write(self, path: str, frappe: Frappe) -> None:
		lines = [f"# GoHighLevel import: {self.business}", "", "## Created in Frappe CRM", ""]
		lines += [f"- {doctype}: {count}" for doctype, count in sorted(frappe.created.items())] or ["- nothing"]
		lines += ["", "## Already in Frappe CRM, skipped", ""]
		lines += [f"- {what}: {count}" for what, count in sorted(self.skipped.items())] or ["- nothing"]
		lines += [
			"",
			"## Not moved",
			"",
			"- Email conversations: GoHighLevel's message export leaves out email. They stay in GoHighLevel.",
			"- Call recordings and voicemail audio: call logs move without them. They stay in GoHighLevel.",
			"- Facebook, Instagram, Google Business, WhatsApp and web chat messages.",
			"- Appointments, tasks, workflows, campaigns, forms and surveys.",
			"- Original creation dates of contacts, opportunities and notes: Frappe CRM records the import date.",
			"  Texts and calls keep their own dates.",
			"",
		]
		if self.notes:
			lines += ["## Needs a look", ""] + [f"- {n}" for n in self.notes] + [""]
		target = Path(path).resolve()
		if not target.is_relative_to(Path.cwd()):
			raise SystemExit(f"--report must be a file in the current directory or below it, not {path}")
		target.write_text("\n".join(lines), encoding="utf-8")


class Importer:
	def __init__(self, ghl: GHL, frappe: Frappe, report: Report, timezone: ZoneInfo, business_number: str):
		self.ghl = ghl
		self.business_number = business_number
		self.timezone = timezone
		self.frappe = frappe
		self.report = report
		self.stage_status: dict[str, str] = {}
		self.users: dict[str, str | None] = {}
		self.field_names: dict[str, str] = {}
		self.record_of_contact: dict[str, tuple[str, str]] = {}
		self.phone_of_contact: dict[str, str] = {}

	def run(self) -> None:
		self.field_names = self.ghl.custom_fields()
		self.import_pipelines()
		opportunities = defaultdict(list)
		for opportunity in self.ghl.opportunities():
			opportunities[opportunity["contactId"]].append(opportunity)
		for contact_id in self.ghl.contact_ids():
			contact = self.ghl.contact(contact_id)
			self.phone_of_contact[contact_id] = contact.get("phone")
			if opportunities.get(contact_id):
				self.import_contact_with_deals(contact, opportunities[contact_id])
			else:
				self.import_lead(contact)
			self.import_notes(contact_id)
			self.import_opt_out(contact)
		self.import_messages()

	# Pipelines

	def import_pipelines(self) -> None:
		for pipeline in self.ghl.pipelines():
			for position, stage in enumerate(pipeline["stages"], start=1):
				status = f"{pipeline['name']}: {stage['name']}"[:140]
				self.stage_status[stage["id"]] = status
				self.frappe.ensure(
					"CRM Deal Status",
					status,
					{"deal_status": status, "type": "Open" if position == 1 else "Ongoing", "position": 100 + position},
				)

	def deal_status(self, opportunity: dict) -> dict:
		status = opportunity.get("status")
		if status == "won":
			return {"status": "Won"}
		if status in ("lost", "abandoned"):
			return {"status": "Lost", "lost_reason": LOST_REASON, "lost_notes": f"Marked {status} in GoHighLevel"}
		return {"status": self.stage_status[opportunity["pipelineStageId"]]}

	# People

	def owner(self, ghl_user_id: str | None) -> str | None:
		"""The Frappe CRM user with the same email as the GoHighLevel user, if there is one."""
		if not ghl_user_id:
			return None
		if ghl_user_id not in self.users:
			email = self.ghl.user_email(ghl_user_id)
			user = email and self.frappe.find("User", {"name": email})
			if email and not user:
				self.report.notes.append(f"GoHighLevel user {email} has no Frappe CRM user; their records have no owner.")
			self.users[ghl_user_id] = user
		return self.users[ghl_user_id]

	def source(self, contact: dict) -> str | None:
		source = (contact.get("source") or "").strip()[:140]
		if source:
			self.frappe.ensure("CRM Lead Source", source, {"source_name": source})
		return source or None

	def import_lead(self, contact: dict) -> None:
		existing = self.frappe.find("CRM Lead", {"ghl_id": contact["id"]})
		if existing:
			self.report.skipped["leads"] += 1
			self.record_of_contact[contact["id"]] = ("CRM Lead", existing)
			return
		name = self.frappe.insert(
			"CRM Lead",
			{
				"ghl_id": contact["id"],
				"first_name": contact.get("firstName") or contact.get("phone") or contact.get("email") or "GoHighLevel contact",
				"last_name": contact.get("lastName"),
				"email": contact.get("email"),
				"mobile_no": contact.get("phone"),
				"organization": contact.get("companyName"),
				"website": contact.get("website"),
				"source": self.source(contact),
				"lead_owner": self.owner(contact.get("assignedTo")),
			},
		)
		self.record_of_contact[contact["id"]] = ("CRM Lead", name)
		self.after_record(contact, "CRM Lead", name)

	def import_contact_with_deals(self, contact: dict, opportunities: list[dict]) -> None:
		contact_name = self.frappe.find("Contact", {"ghl_id": contact["id"]})
		if contact_name:
			self.report.skipped["contacts"] += 1
		else:
			contact_name = self.frappe.insert(
				"Contact",
				{
					"ghl_id": contact["id"],
					"first_name": contact.get("firstName") or contact.get("phone") or contact.get("email") or "GoHighLevel contact",
					"last_name": contact.get("lastName"),
					"company_name": contact.get("companyName"),
					"email_ids": [{"email_id": contact["email"], "is_primary": 1}] if contact.get("email") else [],
					"phone_nos": [{"phone": contact["phone"], "is_primary_mobile_no": 1}] if contact.get("phone") else [],
				},
			)
		organization = self.organization(contact.get("companyName"))

		# The texts and calls of a contact with several opportunities go on the most recently updated one.
		latest = max(opportunities, key=lambda o: o.get("updatedAt") or "")
		for opportunity in opportunities:
			deal = self.frappe.find("CRM Deal", {"ghl_id": opportunity["id"]})
			if deal:
				self.report.skipped["deals"] += 1
			else:
				deal = self.frappe.insert(
					"CRM Deal",
					{
						"ghl_id": opportunity["id"],
						"organization": organization,
						"contacts": [{"contact": contact_name, "is_primary": 1}],
						"deal_value": opportunity.get("monetaryValue") or 0,
						"deal_owner": self.owner(opportunity.get("assignedTo") or contact.get("assignedTo")),
						"source": self.source(contact),
						**self.deal_status(opportunity),
					},
				)
				self.after_record(contact, "CRM Deal", deal, opportunity.get("name"))
			if opportunity is latest:
				self.record_of_contact[contact["id"]] = ("CRM Deal", deal)

	def organization(self, company: str | None) -> str | None:
		company = (company or "").strip()
		if not company:
			return None
		self.frappe.ensure("CRM Organization", company, {"organization_name": company})
		return company

	def after_record(self, contact: dict, doctype: str, name: str, title: str | None = None) -> None:
		for tag in contact.get("tags") or []:
			self.frappe.add_tag(doctype, name, tag)
		values = [
			(self.field_names.get(f["id"], f["id"]), f.get("value"))
			for f in contact.get("customFields") or []
			if f.get("value") not in (None, "", [])
		]
		if title:
			values.insert(0, ("Opportunity name", title))
		if values:
			rows = "".join(f"<li><strong>{label}</strong>: {value}</li>" for label, value in values)
			self.frappe.insert(
				"FCRM Note",
				{
					"title": "GoHighLevel custom fields",
					"content": f"<ul>{rows}</ul>",
					"reference_doctype": doctype,
					"reference_docname": name,
				},
			)

	def import_notes(self, contact_id: str) -> None:
		doctype, name = self.record_of_contact[contact_id]
		for note in self.ghl.notes(contact_id):
			if self.frappe.find("FCRM Note", {"ghl_id": note["id"]}):
				self.report.skipped["notes"] += 1
				continue
			self.frappe.insert(
				"FCRM Note",
				{
					"ghl_id": note["id"],
					"title": note.get("title") or f"GoHighLevel note, {note.get('dateAdded', '')[:10]}",
					"content": note.get("body") or "",
					"reference_doctype": doctype,
					"reference_docname": name,
				},
			)

	def import_opt_out(self, contact: dict) -> None:
		sms = (contact.get("dndSettings") or {}).get("SMS") or {}
		phone = contact.get("phone")
		if phone and (contact.get("dnd") or sms.get("status") == "active"):
			self.frappe.ensure(
				"SMS Opt Out", phone, {"phone": phone, "source": "GoHighLevel import", "keyword": sms.get("code")}
			)

	# Conversations

	def import_messages(self) -> None:
		for message in self.ghl.messages("SMS"):
			if message.get("messageType") in SMS_TYPES:
				self.import_sms(message)
		for message in self.ghl.messages("Call"):
			if message.get("messageType") in CALL_TYPES:
				self.import_call(message)

	def target(self, message: dict) -> tuple[str, str] | None:
		record = self.record_of_contact.get(message.get("contactId"))
		if not record:
			self.report.skipped["messages of contacts not imported"] += 1
		return record

	def import_sms(self, message: dict) -> None:
		record = self.target(message)
		if not record:
			return
		attachments = message.get("attachments") or []
		name = self.frappe.find("SMS Message", {"external_id": message["id"]})
		if name:
			self.report.skipped["texts"] += 1
			# A run stopped by a failed download left the text without some of its pictures.
			self.import_attachments(message["id"], name, attachments)
			return
		incoming = message.get("direction") == "inbound"
		phone = self.phone_of_contact.get(message["contactId"])
		name = self.frappe.insert(
			"SMS Message",
			{
				"external_id": message["id"],
				"direction": "Incoming" if incoming else "Outgoing",
				"status": "Received" if incoming else SMS_STATUS.get(message.get("status"), "Sent"),
				"sent_on": iso_to_frappe(message["dateAdded"], self.timezone),
				"from_number": phone if incoming else self.business_number,
				"to_number": self.business_number if incoming else phone,
				"body": message.get("body"),
				"num_media": len(attachments),
				"reference_doctype": record[0],
				"reference_name": record[1],
			},
		)
		self.import_attachments(message["id"], name, attachments)

	def import_attachments(self, message_id: str, name: str, attachments: list[str]) -> None:
		"""Attaches each picture of a text that is not yet attached to it, private."""
		for index, url in enumerate(attachments):
			# The file name GoHighLevel stored, prefixed so two texts' "image.jpg" stay apart.
			file_name = f"{message_id}-{index + 1}-{Path(urlparse(url).path).name}"
			attached = {"attached_to_doctype": "SMS Message", "attached_to_name": name, "file_name": file_name}
			if self.frappe.find("File", attached):
				continue
			if self.frappe.dry_run:
				self.frappe.attach("SMS Message", name, file_name, b"")
				continue
			response = requests.get(url, timeout=60)
			response.raise_for_status()
			self.frappe.attach("SMS Message", name, file_name, response.content)

	def import_call(self, message: dict) -> None:
		record = self.target(message)
		if not record:
			return
		call_id = f"ghl-{message['id']}"
		if self.frappe.find("CRM Call Log", {"name": call_id}):
			self.report.skipped["calls"] += 1
			return
		meta = message.get("meta") or {}
		incoming = message.get("direction") == "inbound"
		phone = self.phone_of_contact.get(message["contactId"])
		self.frappe.insert(
			"CRM Call Log",
			{
				"id": call_id,
				"ghl_id": message["id"],
				"type": "Incoming" if incoming else "Outgoing",
				"status": CALL_STATUS.get(meta.get("callStatus"), "Completed"),
				"telephony_medium": "Manual",
				"from": phone if incoming else self.business_number,
				"to": self.business_number if incoming else phone,
				"start_time": iso_to_frappe(message["dateAdded"], self.timezone),
				"duration": int(meta.get("callDuration") or 0),
				"reference_doctype": record[0],
				"reference_docname": record[1],
			},
		)


def iso_to_frappe(value: str, timezone: ZoneInfo) -> str:
	"""GoHighLevel's UTC time (2025-01-31T20:05:09.123Z) in the site's time zone (2025-01-31 14:05:09)."""
	moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
	return moment.astimezone(timezone).strftime("%Y-%m-%d %H:%M:%S")


def main() -> int:
	parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	parser.add_argument("--business", required=True, help='Name used in the report, for example "Island Time"')
	parser.add_argument("--report", required=True, help="Markdown file to write the report to, in the current directory or below it")
	parser.add_argument(
		"--business-number",
		required=True,
		help="The location's GoHighLevel phone number, E.164 (+18323044099): the business side of its texts and calls",
	)
	parser.add_argument("--timezone", default="America/Chicago", help="The Frappe site's time zone (System Settings)")
	parser.add_argument("--dry-run", action="store_true", help="Read GoHighLevel, write nothing to Frappe CRM")
	args = parser.parse_args()

	env = {k: os.environ.get(k) for k in ("GHL_TOKEN", "GHL_LOCATION_ID", "FRAPPE_URL", "FRAPPE_API_KEY", "FRAPPE_API_SECRET")}
	missing = [k for k, v in env.items() if not v]
	if missing:
		print("Set " + ", ".join(missing), file=sys.stderr)
		return 2

	ghl = GHL(env["GHL_TOKEN"], env["GHL_LOCATION_ID"])
	frappe = Frappe(env["FRAPPE_URL"], env["FRAPPE_API_KEY"], env["FRAPPE_API_SECRET"], args.dry_run)
	report = Report(args.business)
	Importer(ghl, frappe, report, ZoneInfo(args.timezone), args.business_number).run()
	report.write(args.report, frappe)
	print(f"Done. Report: {args.report}")
	return 0


if __name__ == "__main__":
	sys.exit(main())
