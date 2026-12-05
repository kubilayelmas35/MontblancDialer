"""Create the App Store Connect app record if it is not there yet."""
import json
import os
import time
import urllib.error
import urllib.request

import jwt

BUNDLE = "one.callin.dialer"
NAME = "callin.one"
SKU = "callin-one-ios"
LOCALE = "tr"


def read_secret(raw):
    raw = raw.strip().strip('"').strip("'")
    for prefix in ("@file://", "@file:", "file://", "file:", "@"):
        if raw.startswith(prefix):
            raw = raw[len(prefix):]
            break
    if raw.startswith("/") and os.path.isfile(raw):
        with open(raw, encoding="utf-8") as handle:
            raw = handle.read()
    return raw.replace("\\n", "\n")


def private_key():
    raw = read_secret(os.environ["APP_STORE_CONNECT_PRIVATE_KEY"])
    if "BEGIN PRIVATE KEY" not in raw and "BEGIN EC PRIVATE KEY" not in raw:
        raw = "-----BEGIN PRIVATE KEY-----\n" + raw.strip() + "\n-----END PRIVATE KEY-----"
    return raw


def token():
    now = int(time.time())
    payload = {
        "iss": os.environ["APP_STORE_CONNECT_ISSUER_ID"],
        "iat": now,
        "exp": now + 600,
        "aud": "appstoreconnect-v1",
    }
    return jwt.encode(
        payload,
        private_key(),
        algorithm="ES256",
        headers={"kid": os.environ["APP_STORE_CONNECT_KEY_IDENTIFIER"], "typ": "JWT"},
    )


def api(method, path, body=None):
    req = urllib.request.Request(
        "https://api.appstoreconnect.apple.com" + path,
        data=None if body is None else json.dumps(body).encode(),
        method=method,
        headers={
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req) as res:
            return res.status, json.loads(res.read().decode() or "{}")
    except urllib.error.HTTPError as err:
        detail = err.read().decode()
        print(err.code, detail[:1200])
        return err.code, {}


def main():
    status, found = api("GET", f"/v1/apps?filter[bundleId]={BUNDLE}&limit=1")
    if status == 200 and found.get("data"):
        print("app exists", found["data"][0]["id"])
        return
    status, bundles = api("GET", f"/v1/bundleIds?filter[identifier]={BUNDLE}&limit=1")
    if status != 200 or not bundles.get("data"):
        raise SystemExit(f"bundle id {BUNDLE} is not registered yet ({status})")
    bundle_id = bundles["data"][0]["id"]
    status, created = api(
        "POST",
        "/v1/apps",
        {
            "data": {
                "type": "apps",
                "attributes": {
                    "bundleId": BUNDLE,
                    "name": NAME,
                    "primaryLocale": LOCALE,
                    "sku": SKU,
                },
                "relationships": {
                    "bundleId": {"data": {"type": "bundleIds", "id": bundle_id}}
                },
            }
        },
    )
    if status in (403, 409):
        print("app record not created yet", status)
        return
    if status != 201:
        raise SystemExit(f"could not create app ({status})")
    print("app ready", created.get("data", {}).get("id", status))


if __name__ == "__main__":
    main()
