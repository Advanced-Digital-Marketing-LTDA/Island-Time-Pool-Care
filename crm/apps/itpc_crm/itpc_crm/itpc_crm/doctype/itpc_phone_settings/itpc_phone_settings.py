import frappe
from frappe import _
from frappe.model.document import Document

from itpc_crm.phone import to_e164


class ITPCPhoneSettings(Document):
	def validate(self):
		if self.sms_number:
			self.sms_number = to_e164(self.sms_number)
		seen = set()
		for rule in self.forwarding_rules:
			rule.twilio_number = to_e164(rule.twilio_number)
			rule.forward_to = to_e164(rule.forward_to)
			if rule.twilio_number in seen:
				frappe.throw(_("{0} has more than one forwarding rule").format(rule.twilio_number))
			seen.add(rule.twilio_number)
