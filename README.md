# Frappe / ERPNext Fingerprint (WebAuthn) Login

A custom passwordless biometric login integration for Frappe/ERPNext (`finger_auth`). It supports built-in device sensors (Windows Hello, Touch ID, Android/iPhone biometrics) as well as cross-device passkeys (phone QR code).

---

## Features

- Register one or more biometric devices per user directly from the **User** form in Desk.
- Authenticate on `/login` using a fingerprint / passkey without typing a password.
- Cryptographic challenge-response verification stored temporarily in Redis cache (5-minute TTL).
- Replay/clone detection via authenticator `sign_count` tracking.
- Compatible with Frappe's standard `LoginManager` (`login_as`) and `on_session_creation` hooks.

---

## Prerequisites

- **Frappe / ERPNext** with a custom app (`finger_auth`).
- **HTTPS** in production (browsers treat `http://localhost:<port>` as a secure context for local development).
- **Domain name or `localhost`** (raw IP addresses such as `127.0.0.1` or `192.168.x.x` are rejected by WebAuthn).

---

## Installation & Setup

### 1. Install the Python dependency
Install `webauthn` inside your bench virtual environment:

```bash
./env/bin/pip install webauthn