frappe.ui.form.on("User", {
    refresh(frm) {
        // Show only when viewing an existing, saved user (typically your own profile)
        if (!frm.is_new() && frm.doc.name === frappe.session.user) {
            frm.add_custom_button(__("Register Fingerprint"), () => {
                if (typeof registerFingerprint !== "function") {
                    frappe.msgprint(__("WebAuthn client script is not loaded."));
                    return;
                }

                frappe.prompt(
                    {
                        label: __("Device Name"),
                        fieldname: "device_name",
                        fieldtype: "Data",
                        default: navigator.platform || "My Device",
                        reqd: 1,
                    },
                    (values) => {
                        registerFingerprint(values.device_name);
                    },
                    __("Register Fingerprint"),
                    __("Scan & Save")
                );
            }, __("Actions"));
        }
    },
});