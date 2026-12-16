"""Custom fields, the "Text" header buttons and records the app needs. Runs on install and on every migrate,
so a deploy brings an existing site up to date."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

# Frappe CRM form script class (named after the doctype without spaces) that adds a "Text" button to the
# record's header. It opens the Texts tab drawn by public/js/sms_tab.js.
TEXT_BUTTON_SCRIPT = """class {class_name} {{
	onLoad() {{
		this.actions = [
			...(this.actions || []),
			{{
				label: 'Text',
				icon: 'message-square',
				onClick: () => window.dispatchEvent(new CustomEvent('itpc-sms:open')),
			}},
		]
	}}
}}
"""

# GoHighLevel IDs, so the import script can be run again without duplicating records.
GHL_ID = {
	"fieldname": "ghl_id",
	"fieldtype": "Data",
	"label": "GoHighLevel ID",
	"read_only": 1,
	"unique": 1,
	"no_copy": 1,
	"hidden": 1,
}

CUSTOM_FIELDS = {
	"CRM Call Log": [
		{
			"fieldname": "sas_section",
			"fieldtype": "Section Break",
			"label": "SAS",
			"insert_after": "links",
		},
		{
			"fieldname": "forwarded_to",
			"fieldtype": "Data",
			"label": "Forwarded To",
			"options": "Phone",
			"read_only": 1,
			"insert_after": "sas_section",
		},
		{
			"fieldname": "sas_outcome",
			"fieldtype": "Select",
			"label": "SAS Outcome",
			"options": "\nMessage taken\nAppointment booked\nTransferred to staff\nCaller hung up\nSpam\nOther",
			"insert_after": "forwarded_to",
		},
		{
			"fieldname": "sas_notes",
			"fieldtype": "Small Text",
			"label": "SAS Notes",
			"insert_after": "sas_outcome",
		},
		{**GHL_ID, "insert_after": "sas_notes"},
	],
	"CRM Lead": [{**GHL_ID, "insert_after": "facebook"}],
	"CRM Deal": [{**GHL_ID, "insert_after": "closed_date"}],
	"Contact": [{**GHL_ID, "insert_after": "company_name"}],
	"CRM Organization": [{**GHL_ID, "insert_after": "facebook"}],
	"FCRM Note": [{**GHL_ID, "insert_after": "reference_docname"}],
}


def after_install():
	after_migrate()


def after_migrate():
	create_custom_fields(CUSTOM_FIELDS, update=True)
	for doctype in ("CRM Lead", "CRM Deal"):
		set_form_script(doctype)
	if not frappe.db.exists("CRM Lead Source", "SMS"):
		frappe.get_doc({"doctype": "CRM Lead Source", "source_name": "SMS"}).insert(ignore_permissions=True)


def set_form_script(doctype: str):
	name = f"ITPC Text Button - {doctype}"
	script = TEXT_BUTTON_SCRIPT.format(class_name=doctype.replace(" ", ""))
	values = {"dt": doctype, "view": "Form", "enabled": 1, "is_standard": 0, "script": script}
	if frappe.db.exists("CRM Form Script", name):
		frappe.db.set_value("CRM Form Script", name, values)
	else:
		frappe.get_doc({"doctype": "CRM Form Script", "name": name, **values}).insert(
			ignore_permissions=True, set_name=name
		)
