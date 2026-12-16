import frappe
import phonenumbers
from frappe import _
from phonenumbers import PhoneNumberFormat

# Both businesses are in the Houston area: numbers typed without a country code are US numbers.
REGION = "US"


def to_e164(number: str) -> str:
	"""The number in E.164 (+18323044099), the format Twilio sends and expects."""
	try:
		parsed = phonenumbers.parse(number, REGION)
	except phonenumbers.NumberParseException:
		frappe.throw(_("{0} is not a phone number").format(frappe.bold(number)))
	if not phonenumbers.is_valid_number(parsed):
		frappe.throw(_("{0} is not a valid phone number").format(frappe.bold(number)))
	return phonenumbers.format_number(parsed, PhoneNumberFormat.E164)


def to_national(number: str) -> str:
	"""(832) 304-4099 for a US number, the international format for any other."""
	parsed = phonenumbers.parse(number, REGION)
	fmt = PhoneNumberFormat.NATIONAL if parsed.country_code == 1 else PhoneNumberFormat.INTERNATIONAL
	return phonenumbers.format_number(parsed, fmt)
