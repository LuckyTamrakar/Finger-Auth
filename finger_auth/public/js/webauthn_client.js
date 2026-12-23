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

async function registerFingerprint(deviceName = "Primary Device") {
    setDisplayFrozen(true, "Preparing fingerprint prompt...");

    try {
        const optRes = await frappe.call({
            method: "finger_auth.finger_auths.get_registration_options",
        });
        const options = optRes.message;

        options.challenge = base64URLToBuffer(options.challenge);
        options.user.id = base64URLToBuffer(options.user.id);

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
        const msg =
            err?.name === "NotAllowedError"
                ? "Fingerprint registration was cancelled or timed out."
                : err?.message || "Fingerprint registration failed.";
        frappe.msgprint({
            title: __("Fingerprint Registration"),
            message: msg,
            indicator: "red",
        });
    } finally {
        setDisplayFrozen(false);
    }
}

async function loginWithFingerprint() {
    setDisplayFrozen(true, "Preparing fingerprint login...");

    try {
        const optRes = await frappe.call({
            method: "finger_auth.finger_auths.get_login_options",
        });
        const options = optRes.message;
        const challengeId = options.challenge_id;
        delete options.challenge_id;

        options.challenge = base64URLToBuffer(options.challenge);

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

        setDisplayFrozen(true, "Verifying your account...");
        const loginRes = await frappe.call({
            method: "finger_auth.finger_auths.verify_login",
            args: {
                challenge_id: challengeId,
                credential_json: JSON.stringify(payload),
            },
        });

        if (loginRes.message.status === "success") {
            window.location.href = loginRes.message.redirect_to;
        }
    } finally {
        setDisplayFrozen(false);
    }
}

frappe.ready(() => {
    if (!window.location.pathname.startsWith("/login")) return;

    const $loginBtn = $(".for-login .btn-login");
    if (!$loginBtn.length || $("#btn-fingerprint-login").length) return;

    if (!$("#fp-login-styles").length) {
        $("head").append(`
            <style id="fp-login-styles">
                .fp-divider {
                    display: flex;
                    align-items: center;
                    text-align: center;
                    margin: 14px 0 12px;
                    color: var(--text-muted, #6c7680);
                    font-size: 11px;
                    font-weight: 600;
                    letter-spacing: 0.06em;
                    text-transform: uppercase;
                }
                .fp-divider::before,
                .fp-divider::after {
                    content: "";
                    flex: 1;
                    border-bottom: 1px solid var(--border-color, #d1d8dd);
                }
                .fp-divider::before {
                    margin-right: 10px;
                }
                .fp-divider::after {
                    margin-left: 10px;
                }
                #btn-fingerprint-login {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    width: 100%;
                    padding: 9px 14px;
                    font-size: 13px;
                    font-weight: 600;
                    color: var(--primary, #2490ef);
                    background-color: var(--bg-color, #ffffff);
                    border: 1.5px solid var(--primary, #2490ef);
                    border-radius: var(--border-radius-md, 6px);
                    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
                    transition: all 0.15s ease;
                    cursor: pointer;
                }
                #btn-fingerprint-login:hover:not(:disabled) {
                    background-color: var(--primary, #2490ef);
                    color: #ffffff;
                    box-shadow: 0 3px 8px rgba(36, 144, 239, 0.22);
                    transform: translateY(-1px);
                }
                #btn-fingerprint-login:active:not(:disabled) {
                    transform: translateY(0);
                }
                #btn-fingerprint-login:disabled {
                    opacity: 0.75;
                    cursor: wait;
                }
                #btn-fingerprint-login svg {
                    flex-shrink: 0;
                }
            </style>
        `);
    }

    const fingerprintIcon = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 0 0 8 11a4 4 0 1 1 8 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0 0 15.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 0 0 8 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4" />
        </svg>
    `;

    const defaultBtnHtml = `${fingerprintIcon}<span>Login with Fingerprint</span>`;

    const $fpWrapper = $(`
        <div class="fp-login-container">
            <div class="fp-divider">or</div>
            <button type="button" id="btn-fingerprint-login">
                ${defaultBtnHtml}
            </button>
        </div>
    `);

    const $fpBtn = $fpWrapper.find("#btn-fingerprint-login");
    $loginBtn.after($fpWrapper);

    $fpBtn.on("click", async () => {
        $fpBtn.prop("disabled", true).html(`${fingerprintIcon}<span>Waiting for fingerprint...</span>`);
        try {
            await loginWithFingerprint();
        } catch (err) {
            console.error("Fingerprint login error:", err);
            const msg =
                err?.name === "NotAllowedError"
                    ? "Fingerprint login was cancelled or timed out."
                    : err?.message || "Fingerprint login failed.";
            frappe.msgprint(msg);
        } finally {
            $fpBtn.prop("disabled", false).html(defaultBtnHtml);
        }
    });
});