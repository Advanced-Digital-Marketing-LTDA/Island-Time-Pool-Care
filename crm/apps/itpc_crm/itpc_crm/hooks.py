app_name = "itpc_crm"
app_title = "ITPC CRM"
app_publisher = "Advanced Digital Marketing"
app_description = "Two-way SMS and SAS call forwarding for Frappe CRM over Twilio"
app_license = "agpl-3.0"

required_apps = ["crm"]

export_python_type_annotations = True
require_type_annotated_api_methods = True

after_install = "itpc_crm.install.after_install"
after_migrate = "itpc_crm.install.after_migrate"

# Adds the texts to the Activity tab of leads and deals.
override_whitelisted_methods = {
	"crm.api.activities.get_activities": "itpc_crm.sms.activities.get_activities",
}

