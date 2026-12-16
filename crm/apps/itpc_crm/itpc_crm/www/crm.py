"""Frappe CRM's /crm page with the SMS tab script added.

Same approach as rtCamp's Frappe CRM XT: this app is installed after `crm`, so this page takes the /crm
route. It renders Frappe CRM's own built page unchanged and adds a <script> and a stylesheet, so
Frappe CRM's core stays as shipped. When Frappe CRM offers a tab hook for form scripts, the tab moves
there and this page goes away.
"""

import frappe
from crm.www.crm import get_context as crm_get_context
from crm.www.crm import get_context_for_dev  # noqa: F401  re-exported for CRM's dev server

no_cache = 1

ASSETS = (
	'<link rel="stylesheet" href="/assets/itpc_crm/css/sms_tab.css">',
	'<script defer src="/assets/itpc_crm/js/sms_tab.js"></script>',
)


def get_context():
	context = crm_get_context()
	with open(frappe.get_app_path("crm", "www", "crm.html"), encoding="utf-8") as f:
		html = frappe.render_template(f.read(), context)
	if "</head>" not in html:
		frappe.throw("Frappe CRM's page has no </head>: the SMS tab cannot be added")
	context.itpc_crm_html = html.replace("</head>", "\n".join(ASSETS) + "\n</head>", 1)
	return context
