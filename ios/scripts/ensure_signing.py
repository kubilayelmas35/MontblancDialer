"""Create the App Store bundle ids and provisioning profiles, then save the profiles for Xcode."""
import base64
import json
import os
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

import jwt

APP_BUNDLE = "one.callin.dialer"
LIVE_BUNDLE = "one.callin.dialer.live"
ACTIVITY_BUNDLE = "one.callin.dialer.activity"
WATCH_BUNDLE = "one.callin.dialer.watchkitapp"
DIST_TYPES = {"IOS_DISTRIBUTION", "DISTRIBUTION"}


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
    source = os.environ["APP_STORE_CONNECT_PRIVATE_KEY"].strip()
    print("asc key prefix", source[:6].replace("\n", " "))
    raw = read_secret(source)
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
            raw = res.read().decode()
            return res.status, json.loads(raw or "{}")
    except urllib.error.HTTPError as err:
        detail = err.read().decode()
        print(err.code, detail[:1500])
        try:
            return err.code, json.loads(detail or "{}")
        except json.JSONDecodeError:
            return err.code, {}


def norm(value):
    return "".join(ch for ch in value.upper() if ch in "0123456789ABCDEF").lstrip("0") or "0"


def local_serials():
    blob = subprocess.check_output(["security", "find-certificate", "-a", "-p"], text=True)
    pems = []
    current = []
    for line in blob.splitlines(True):
        current.append(line)
        if "END CERTIFICATE" in line:
            pems.append("".join(current))
            current = []
    serials = set()
    for pem in pems:
        proc = subprocess.run(
            ["openssl", "x509", "-noout", "-serial"],
            input=pem,
            text=True,
            capture_output=True,
        )
        if proc.returncode == 0 and "=" in proc.stdout:
            serials.add(norm(proc.stdout.split("=", 1)[1]))
    print("local certificate serials", len(serials))
    return serials


def distribution_certificate(serials):
    status, found = api("GET", "/v1/certificates?limit=200")
    if status != 200:
        raise SystemExit(f"could not list certificates ({status})")
    matches = []
    for item in found.get("data", []):
        attrs = item.get("attributes", {})
        if attrs.get("certificateType") not in DIST_TYPES:
            continue
        if norm(attrs.get("serialNumber", "")) in serials:
            matches.append(item)
    if not matches:
        print("no distribution certificate on this machine matches App Store Connect")
        for item in found.get("data", []):
            attrs = item.get("attributes", {})
            print(attrs.get("certificateType"), attrs.get("name"), attrs.get("serialNumber"))
        raise SystemExit(1)
    matches.sort(key=lambda item: item["attributes"].get("expirationDate", ""))
    chosen = matches[-1]
    print("using certificate", chosen["attributes"].get("name"), chosen["id"])
    return chosen["id"]


def ensure_bundle(identifier, name):
    query = urllib.parse.urlencode({"filter[identifier]": identifier, "limit": 1})
    status, found = api("GET", "/v1/bundleIds?" + query)
    if status == 200 and found.get("data"):
        print("bundle exists", identifier)
        return found["data"][0]["id"]
    status, created = api(
        "POST",
        "/v1/bundleIds",
        {
            "data": {
                "type": "bundleIds",
                "attributes": {
                    "identifier": identifier,
                    "name": name,
                    "platform": "IOS",
                },
            }
        },
    )
    if status == 201:
        print("bundle created", identifier)
        return created["data"]["id"]
    status, found = api("GET", "/v1/bundleIds?" + query)
    if status == 200 and found.get("data"):
        return found["data"][0]["id"]
    raise SystemExit(f"could not register {identifier} ({status})")


def profiles_for(identifier):
    query = urllib.parse.urlencode(
        {
            "filter[profileType]": "IOS_APP_STORE",
            "include": "bundleId,certificates",
            "limit": 200,
        }
    )
    status, found = api("GET", "/v1/profiles?" + query)
    if status != 200:
        raise SystemExit(f"could not list profiles ({status})")
    included = {item["id"]: item for item in found.get("included", []) if item["type"] == "bundleIds"}
    chosen = []
    for item in found.get("data", []):
        bundle = item.get("relationships", {}).get("bundleId", {}).get("data", {})
        bundle_item = included.get(bundle.get("id"))
        if bundle_item and bundle_item["attributes"].get("identifier") == identifier:
            chosen.append(item)
    return chosen


def save_profile(profile_id):
    status, full = api("GET", f"/v1/profiles/{profile_id}")
    if status != 200:
        raise SystemExit(f"could not download profile {profile_id} ({status})")
    attrs = full["data"]["attributes"]
    folder = os.path.expanduser("~/Library/MobileDevice/Provisioning Profiles")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, attrs["uuid"] + ".mobileprovision")
    with open(path, "wb") as handle:
        handle.write(base64.b64decode(attrs["profileContent"]))
    print("profile saved", attrs.get("name"), path)
    return path


def ensure_push(bundle_resource_id):
    status, found = api("GET", f"/v1/bundleIds/{bundle_resource_id}/bundleIdCapabilities")
    if status == 200 and any(item["attributes"].get("capabilityType") == "PUSH_NOTIFICATIONS" for item in found.get("data", [])):
        print("push capability present")
        return
    status, _ = api(
        "POST",
        "/v1/bundleIdCapabilities",
        {
            "data": {
                "type": "bundleIdCapabilities",
                "attributes": {"capabilityType": "PUSH_NOTIFICATIONS"},
                "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": bundle_resource_id}}},
            }
        },
    )
    if status != 201:
        raise SystemExit(f"could not enable push ({status})")
    print("push capability enabled")


def has_push(profile_id):
    status, full = api("GET", f"/v1/profiles/{profile_id}")
    if status != 200:
        return False
    return b"aps-environment" in base64.b64decode(full["data"]["attributes"]["profileContent"])


def ensure_profile(name, bundle_resource_id, certificate_id, identifier, push=False):
    existing = profiles_for(identifier)
    for item in existing:
        certs = item.get("relationships", {}).get("certificates", {}).get("data", [])
        if any(cert.get("id") == certificate_id for cert in certs) and item["attributes"].get("profileState") == "ACTIVE":
            if push and not has_push(item["id"]):
                print("profile lacks push entitlement")
                continue
            return save_profile(item["id"])
    for item in existing:
        print("replacing profile", item["id"])
        api("DELETE", f"/v1/profiles/{item['id']}")
    status, created = api(
        "POST",
        "/v1/profiles",
        {
            "data": {
                "type": "profiles",
                "attributes": {"name": name, "profileType": "IOS_APP_STORE"},
                "relationships": {
                    "bundleId": {"data": {"type": "bundleIds", "id": bundle_resource_id}},
                    "certificates": {"data": [{"type": "certificates", "id": certificate_id}]},
                },
            }
        },
    )
    if status != 201:
        raise SystemExit(f"could not create profile {name} ({status})")
    print("profile created", name)
    return save_profile(created["data"]["id"])


def main():
    certificate_id = distribution_certificate(local_serials())
    app_bundle = ensure_bundle(APP_BUNDLE, "callin one")
    live_bundle = ensure_bundle(LIVE_BUNDLE, "callin one live")
    ensure_push(app_bundle)
    ensure_profile("callin one App Store", app_bundle, certificate_id, APP_BUNDLE, push=True)
    ensure_profile("callin one Live App Store", live_bundle, certificate_id, LIVE_BUNDLE)
    activity_bundle = ensure_bundle(ACTIVITY_BUNDLE, "callin one activity")
    ensure_profile("callin one Activity App Store", activity_bundle, certificate_id, ACTIVITY_BUNDLE)
    watch_bundle = ensure_bundle(WATCH_BUNDLE, "callin one watch")
    ensure_profile("callin one Watch App Store", watch_bundle, certificate_id, WATCH_BUNDLE)


if __name__ == "__main__":
    main()
