// Base64URL helpers for WebAuthn ArrayBuffer conversion
console.log("WebAuthn client script loaded.");
const bufferToBase64URL = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let str = "";
    for (const charCode of bytes) str += String.fromCharCode(charCode);
    return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
};

const base64URLToBuffer = (base64URL) => {
    const base64 = base64URL.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + "=".repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
};

// 1. Call this from a button inside User Profile / Desk when logged in
async function registerFingerprint(deviceName = "Primary Device") {
    const optRes = await frappe.call({
        method: "finger_auth.finger_auths.get_registration_options",
    });
    const options = optRes.message;

    options.challenge = base64URLToBuffer(options.challenge);
    options.user.id = base64URLToBuffer(options.user.id);

    // Triggers OS fingerprint prompt
    const credential = await navigator.credentials.create({ publicKey: options });

    const payload = {
        id: credential.id,
        rawId: bufferToBase64URL(credential.rawId),
        type: credential.type,
        response: {
            attestationObject: bufferToBase64URL(credential.response.attestationObject),
            clientDataJSON: bufferToBase64URL(credential.response.clientDataJSON),
        },
    };

    const verifyRes = await frappe.call({
        method: "finger_auth.finger_auths.verify_registration",
        args: {
            credential_json: JSON.stringify(payload),
            device_name: deviceName,
        },
    });

    frappe.msgprint(verifyRes.message.message);
}

// 2. Call this from a "Login with Fingerprint" button on the /login 
console.log("Login page detected. Adding fingerprint login button.");
frappe.ready(() => {
    if (window.location.pathname !== "/login") return;
    console.log("Login page detected. Adding fingerprint login button.");
    const $loginBtn = $(".for-login .btn-login");
    if (!$loginBtn.length || $("#btn-fingerprint-login").length) return;

    const $fpBtn = $(`
        <button type="button" id="btn-fingerprint-login" class="btn btn-sm btn-default btn-block mt-2">
            Login with Fingerprint
        </button>
    `);

    $loginBtn.after($fpBtn);

    $fpBtn.on("click", async () => {
        const email = $("#login_email").val()?.trim();
        if (!email) {
            frappe.msgprint("Please enter your email or username first.");
            $("#login_email").focus();
            return;
        }

        $fpBtn.prop("disabled", true).text("Waiting for fingerprint...");
        try {
            await loginWithFingerprint(email);
        } catch (err) {
            console.error("Fingerprint login error:", err);
            frappe.msgprint(err.message || "Fingerprint login failed or cancelled.");
        } finally {
            $fpBtn.prop("disabled", false).text("Login with Fingerprint");
        }
    });
});
async function loginWithFingerprint(email) {
    if (!email) {
        frappe.msgprint("Please enter your email or username first.");
        return;
    }

    const optRes = await frappe.call({
        method: "finger_auth.finger_auths.get_login_options",
        args: { email },
    });
    const options = optRes.message;

    options.challenge = base64URLToBuffer(options.challenge);
    options.allowCredentials = options.allowCredentials.map((cred) => ({
        ...cred,
        id: base64URLToBuffer(cred.id),
    }));

    // Triggers OS fingerprint prompt
    const assertion = await navigator.credentials.get({ publicKey: options });

    const payload = {
        id: assertion.id,
        rawId: bufferToBase64URL(assertion.rawId),
        type: assertion.type,
        response: {
            authenticatorData: bufferToBase64URL(assertion.response.authenticatorData),
            clientDataJSON: bufferToBase64URL(assertion.response.clientDataJSON),
            signature: bufferToBase64URL(assertion.response.signature),
            userHandle: assertion.response.userHandle
                ? bufferToBase64URL(assertion.response.userHandle)
                : null,
        },
    };

    const loginRes = await frappe.call({
        method: "finger_auth.finger_auths.verify_login",
        args: {
            email,
            credential_json: JSON.stringify(payload),
        },
    });

    if (loginRes.message.status === "success") {
        window.location.href = loginRes.message.redirect_to;
    }
}
