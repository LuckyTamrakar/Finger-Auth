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

// Freeze/unfreeze screen overlay (works on both Desk and /login)
function setDisplayFrozen(frozen, message = "Waiting for fingerprint verification...") {
    const overlayId = "fingerprint-freeze-overlay";
    let overlay = document.getElementById(overlayId);

    if (!frozen) {
        if (overlay) overlay.remove();
        return;
    }

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = overlayId;
        overlay.style.cssText = `
            position: fixed;
            inset: 0;
            z-index: 10000;
            background: rgba(15, 23, 42, 0.65);
            backdrop-filter: blur(2px);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            color: #ffffff;
            font-family: inherit;
            gap: 12px;
            user-select: none;
        `;
        overlay.innerHTML = `
            <div style="
                width: 36px;
                height: 36px;
                border: 3px solid rgba(255, 255, 255, 0.3);
                border-top-color: #ffffff;
                border-radius: 50%;
                animation: fp-spin 0.8s linear infinite;
            "></div>
            <div id="${overlayId}-text" style="font-size: 15px; font-weight: 500;"></div>
            <style>
                @keyframes fp-spin { to { transform: rotate(360deg); } }
            </style>
        `;
        document.body.appendChild(overlay);
    }

    const textEl = document.getElementById(`${overlayId}-text`);
    if (textEl) textEl.textContent = message;
}

// Helper to extract readable frappe.throw() messages
function getFrappeErrorMessage(err, fallback = "Operation failed.") {
    try {
        if (err?.responseJSON?._server_messages) {
            const messages = JSON.parse(err.responseJSON._server_messages);
            const parsed = JSON.parse(messages[0]);
            if (parsed?.message) return parsed.message;
        }
    } catch (_) {}

    if (err?.name === "NotAllowedError") {
        return "Fingerprint prompt was cancelled or timed out.";
    }
    return err?.message || fallback;
}

// 1. Call this from a button inside User Profile / Desk when logged in
async function registerFingerprint(deviceName = "Primary Device") {
    setDisplayFrozen(true, "Preparing fingerprint prompt...");

    try {
        const optRes = await frappe.call({
            method: "finger_auth.finger_auths.get_registration_options",
        });
        const options = optRes.message;

        options.challenge = base64URLToBuffer(options.challenge);
        options.user.id = base64URLToBuffer(options.user.id);

        if (options.excludeCredentials) {
            options.excludeCredentials = options.excludeCredentials.map((cred) => ({
                ...cred,
                id: base64URLToBuffer(cred.id),
            }));
        }

        setDisplayFrozen(true, "Complete the fingerprint prompt on your device...");
        const credential = await navigator.credentials.create({ publicKey: options });

        if (!credential) {
            throw new Error("No credential was returned.");
        }

        const payload = {
            id: credential.id,
            rawId: bufferToBase64URL(credential.rawId),
            type: credential.type,
            response: {
                attestationObject: bufferToBase64URL(credential.response.attestationObject),
                clientDataJSON: bufferToBase64URL(credential.response.clientDataJSON),
            },
        };

        setDisplayFrozen(true, "Verifying and saving your device...");
        const verifyRes = await frappe.call({
            method: "finger_auth.finger_auths.verify_registration",
            args: {
                credential_json: JSON.stringify(payload),
                device_name: deviceName,
            },
        });

        frappe.msgprint(verifyRes.message.message);
    } catch (err) {
        console.error("Fingerprint registration error:", err);
        frappe.msgprint({
            title: __("Fingerprint Registration"),
            message: getFrappeErrorMessage(err, __("Fingerprint registration cancelled or failed.")),
            indicator: "red",
        });
    } finally {
        setDisplayFrozen(false);
    }
}

// 2. Call this from the "Login with Fingerprint" button on /login
async function loginWithFingerprint(email) {
    if (!email) {
        frappe.msgprint(__("Please enter your email or username first."));
        return;
    }

    setDisplayFrozen(true, "Checking fingerprint registration...");

    try {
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

        setDisplayFrozen(true, "Scan your fingerprint to sign in...");
        const assertion = await navigator.credentials.get({ publicKey: options });

        if (!assertion) {
            throw new Error("No credential was returned.");
        }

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

        setDisplayFrozen(true, "Verifying your fingerprint...");
        const loginRes = await frappe.call({
            method: "finger_auth.finger_auths.verify_login",
            args: {
                email,
                credential_json: JSON.stringify(payload),
            },
        });

        if (loginRes.message.status === "success") {
            setDisplayFrozen(true, "Login successful! Redirecting...");
            window.location.href = loginRes.message.redirect_to;
        }
    } finally {
        setDisplayFrozen(false);
    }
}

// 3. Inject button on /login page
frappe.ready(() => {
    if (!window.location.pathname.startsWith("/login")) return;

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
            frappe.msgprint({
                title: "Fingerprint Login",
                message: getFrappeErrorMessage(err, "Fingerprint login failed or cancelled."),
                indicator: "red",
            });
        } finally {
            $fpBtn.prop("disabled", false).text("Login with Fingerprint");
        }
    });
});