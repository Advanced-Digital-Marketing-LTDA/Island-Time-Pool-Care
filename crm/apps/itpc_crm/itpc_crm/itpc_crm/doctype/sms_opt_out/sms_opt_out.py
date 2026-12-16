from frappe.model.document import Document

from itpc_crm.phone import to_e164


class SMSOptOut(Document):
	def before_insert(self):
		self.phone = to_e164(self.phone)
