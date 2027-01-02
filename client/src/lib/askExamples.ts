/**
 * A made-up record for each question a person can hand something in for (components/asked/Question.tsx). Every name,
 * date and address in them is invented. Each is in the form the engine reads (athena-engine), so it can be asked as
 * it stands, and its answer is marked as one about made-up data.
 */
export const EXAMPLES = {
  "authority": {
    "look_again_after_days": 180,
    "links": [
      {
        "who": "till-robot",
        "may": "can_execute",
        "on": "refunds",
        "origin": "configured",
        "take_back": { "how": "remove the role", "by": "Shop systems" },
        "owner": "Head of payments",
        "looked": { "at": "2026-11-30T09:00:00Z", "by": "Internal audit", "how": "observed" },
        "shown_configured": "role list 12",
        "shown_used": "payment log"
      },
      {
        "who": "report-job",
        "may": "can_replenish",
        "on": "report-key",
        "origin": "configured",
        "take_back": { "how": "stop the schedule", "by": "Data team" },
        "owner": "Data team",
        "looked": { "at": "2026-02-11T09:00:00Z", "by": "Internal audit", "how": "observed" },
        "shown_configured": "schedule 4",
        "shown_used": "run log"
      },
      { "who": "old-importer", "may": "can_administer", "on": "stock", "origin": "configured", "shown_configured": "user list" }
    ]
  },
  "supplier": {
    "schema": "supplier_reach_v1",
    "supplier": "northwind",
    "things": [
      { "id": "northwind", "kind": "principal" },
      { "id": "upload-key", "kind": "credential", "label": "upload key" },
      { "id": "vpn", "kind": "credential", "label": "remote access" },
      { "id": "test-login", "kind": "credential", "label": "test login" }
    ],
    "holds": [
      { "source": "northwind", "target": "upload-key", "kind": "can_assume", "origin": "configured" },
      { "source": "northwind", "target": "vpn", "kind": "can_assume", "origin": "configured" },
      { "source": "northwind", "target": "test-login", "kind": "can_assume", "origin": "configured" }
    ],
    "keys": [
      {
        "thing": "upload-key",
        "ends_at": "2027-06-30T00:00:00Z",
        "tries": [
          { "at": "2026-12-20T10:00:00Z", "worked": true, "record": "check-1" }
        ]
      },
      {
        "thing": "vpn",
        "ends_at": "2026-09-30T00:00:00Z",
        "tries": [
          { "at": "2026-12-20T10:05:00Z", "worked": false, "record": "check-2" }
        ]
      }
    ],
    "contracts": [
      {
        "name": "New shop front",
        "ended_at": "2026-09-30T00:00:00Z",
        "owner": "Purchasing",
        "was_given": [ "upload-key", "vpn" ]
      }
    ]
  },
  "break-in": {
    "taken_over": "anna.k",
    "take_back": { "how": "switch the account off", "by": "IT desk" },
    "since": "2026-12-26T22:00:00Z",
    "things": [
      { "id": "anna.k", "what": "account", "label": "Anna K.'s account" },
      { "id": "report-job", "what": "automation", "label": "nightly report job" },
      {
        "id": "report-key",
        "what": "key",
        "label": "key of the report job",
        "trace": { "where": "when the key was last used" }
      },
      { "id": "mail-app", "what": "app_permission", "label": "mail app she allowed" },
      { "id": "session-1", "what": "session", "label": "signed-in browser" },
      { "id": "crm", "what": "system" },
      { "id": "mail", "what": "system" }
    ],
    "links": [
      {
        "who": "anna.k",
        "may": "can_administer",
        "on": "report-job",
        "origin": "configured",
        "take_back": { "how": "stop the schedule", "by": "Data team" }
      },
      {
        "who": "report-job",
        "may": "can_replenish",
        "on": "report-key",
        "origin": "configured",
        "take_back": { "how": "switch the key off", "by": "Data team" }
      },
      {
        "who": "anna.k",
        "may": "can_delegate",
        "on": "mail-app",
        "origin": "configured",
        "take_back": { "how": "withdraw the permission", "by": null }
      },
      {
        "who": "anna.k",
        "may": "can_assume",
        "on": "session-1",
        "origin": "configured",
        "take_back": { "how": "end every session", "by": "IT desk" }
      },
      { "who": "session-1", "may": "can_execute", "on": "crm", "origin": "configured" },
      { "who": "session-1", "may": "can_execute", "on": "mail", "origin": "configured" },
      { "who": "mail-app", "may": "can_execute", "on": "mail", "origin": "configured" }
    ],
    "tried": [
      { "thing": "anna.k", "system": null, "result": "fails now", "at": "2026-12-27T11:20:00Z", "record": "first check" },
      { "thing": "session-1", "system": "mail", "result": "fails now", "at": "2026-12-27T11:25:00Z", "record": "first check" },
      { "thing": "report-key", "system": null, "result": "fails now", "at": "2026-12-27T11:40:00Z", "record": "first check" },
      { "thing": "anna.k", "system": null, "result": "fails now", "at": "2026-12-27T12:00:00Z", "record": "check" },
      { "thing": "session-1", "system": "mail", "result": "fails now", "at": "2026-12-27T12:05:00Z", "record": "check" },
      { "thing": "session-1", "system": "crm", "result": "still works", "at": "2026-12-27T12:06:00Z", "record": "check" },
      { "thing": "mail-app", "system": "mail", "result": "asked for, not tried", "at": "2026-12-27T12:10:00Z", "record": "check" },
      { "thing": "report-key", "system": null, "result": "fails now", "at": "2026-12-27T12:20:00Z", "record": "check" }
    ]
  },
  "loaded": {
    "may_write": [ "Administrators" ],
    "appeared_after": "2026-11-28T00:00:00Z",
    "belongs": [
      { "path": "C:/Apps/Report/core.dll", "digest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "says": "the maker's list" }
    ],
    "programs": [
      {
        "id": "report-viewer",
        "path": "C:/Apps/Report/viewer.exe",
        "signature": { "result": "holds", "by": "Example Tools Ltd", "checked_by": "endpoint agent", "at": "2026-12-27T09:00:00Z" },
        "answers_for_it": "IT desk",
        "started": { "by": "the account front-desk-3", "record": "start 1" },
        "parts_signed_by": [ "Example Tools Ltd" ],
        "every_load_written_by": "endpoint agent"
      },
      { "id": "backup-job", "path": "/opt/backup/run" }
    ],
    "parts": [
      {
        "program": "report-viewer",
        "path": "C:/Apps/Report/core.dll",
        "digest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "signature": { "result": "holds", "by": "Example Tools Ltd", "checked_by": "endpoint agent", "at": "2026-12-27T09:00:00Z" },
        "folder_written_by": [ "Administrators" ],
        "loaded_at": "2026-12-26T23:00:00Z",
        "first_seen": "2026-06-01T00:00:00Z",
        "record": "load 1"
      },
      {
        "program": "report-viewer",
        "path": "C:/Apps/Report/help.dll",
        "digest": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "signature": { "result": "none", "by": null, "checked_by": "endpoint agent", "at": "2026-12-27T09:00:00Z" },
        "folder_written_by": [ "Everybody" ],
        "loaded_at": "2026-12-26T23:00:00Z",
        "first_seen": "2026-12-26T22:58:00Z",
        "record": "load 2"
      }
    ],
    "did": [
      { "program": "report-viewer", "at": "2026-12-27T03:00:00Z", "did": "connected to", "what": "files.example", "record": "gateway line 4410" }
    ]
  },
  "route-manifest": {
    "verify_again_after_days": 30,
    "routes": [
      {
        "id": "checkout",
        "host": "shop.example",
        "also": [ "2001:db8::1" ],
        "control": "orders from blocked countries are refused",
        "families": [ "ipv4", "ipv6" ],
        "sessions": [ "new", "none" ],
        "platform_lets_past": [
          { "what": "requests of the monitoring service" }
        ],
        "verified": [
          { "family": "ipv4", "session": "none", "result": "holds", "by": "Operations", "at": "2026-12-22T10:00:00Z", "record": "test 31" },
          { "family": "ipv6", "session": "none", "result": "does not hold", "by": "Operations", "at": "2026-12-22T10:05:00Z", "record": "test 32" }
        ]
      }
    ],
    "looks": [
      {
        "kind": "scan",
        "run": "scan-1",
        "looked_from": {
          "at": "2026-12-27T08:00:00Z",
          "host": "shop.example",
          "address_families": { "ipv4": "looked at", "ipv6": "not looked at" },
          "sessions": { "new": "not looked at", "existing": "not looked at", "none": "looked at" },
          "region": null,
          "whole": true
        }
      }
    ]
  },
  "fleet": {
    "fleet": "the shop tills",
    "builds": [ "4.1", "4.2" ],
    "report_due_minutes": 120,
    "expected": [
      { "part": "till-1", "build": "4.2", "identity": "cert-1", "owner": "Shop systems" },
      { "part": "till-2", "build": "4.2", "identity": "cert-2", "owner": "Shop systems" },
      { "part": "till-3", "build": "4.2", "identity": "cert-3", "owner": "Shop systems" },
      { "part": "till-4", "build": "4.2", "identity": "cert-4", "owner": "Shop systems" }
    ],
    "reports": [
      { "part": "till-1", "build": "4.2", "identity": "cert-1", "identity_by": "checked", "at": "2026-12-28T08:30:00Z" },
      { "part": "till-2", "build": "4.1", "identity": "cert-2", "identity_by": "checked", "at": "2026-12-28T08:30:00Z" },
      { "part": "till-3", "build": "4.2", "identity": "cert-1", "identity_by": "checked", "at": "2026-12-28T08:30:00Z" },
      { "part": "till-4", "build": "4.2", "identity": "cert-4", "identity_by": "checked", "at": "2026-12-24T18:00:00Z" }
    ]
  },
  "decoys": {
    "address_is": "peer",
    "decoys": [
      {
        "name": "old backup",
        "kind": "path",
        "value": "/backup/2019.zip",
        "content_bytes": 4096,
        "owner": "IT desk",
        "expected": [
          {
            "who": "the nightly copy",
            "because": "it reads everything",
            "networks": [ "192.0.2.0/28" ]
          }
        ]
      }
    ],
    "log": "192.0.2.3 - - [27/Dec/2026:02:14:00 +0000] \"GET /backup/2019.zip HTTP/1.1\" 200 4096 \"-\" \"curl/8\"\n198.51.100.7 - - [27/Dec/2026:10:14:00 +0000] \"GET /backup/2019.zip HTTP/1.1\" 200 512 \"-\" \"curl/8\"\n198.51.100.7 - - [27/Dec/2026:11:14:00 +0000] \"GET /backup/2019.zip HTTP/1.1\" 200 4096 \"-\" \"curl/8\""
  },
  "timeline": {
    "tool": "a disk reader",
    "made_from": "disk 1",
    "shape": "jsonl",
    "since": "2026-12-26T00:00:00Z",
    "export": "{\"message\":\"help.dll was written\",\"datetime\":\"2026-12-26T22:58:00Z\",\"timestamp_desc\":\"written\"}\n{\"message\":\"viewer.exe was started\",\"datetime\":\"2026-12-26T23:00:00Z\",\"timestamp_desc\":\"started\"}\n{\"message\":\"a line with no time\",\"timestamp_desc\":\"written\"}"
  },
  "assistants": {
    "address_is": "peer",
    "log": "192.0.2.5 - - [27/Dec/2026:10:14:00 +0000] \"GET /shoes HTTP/1.1\" 200 5120 \"-\" \"ShopHelper/2.1\"\n198.51.100.7 - - [27/Dec/2026:10:14:02 +0000] \"GET /shoes HTTP/1.1\" 200 5120 \"-\" \"ShopHelper/2.1\"",
  },
  "looked-for": {
    "site": "shop.example",
    "log": "198.51.100.7 - - [27/Dec/2026:10:14:00 +0000] \"GET /wp-login.php HTTP/1.1\" 404 162 \"-\" \"-\"\n198.51.100.7 - - [27/Dec/2026:10:14:01 +0000] \"GET /backup.zip HTTP/1.1\" 404 162 \"-\" \"-\"",
  },
  /** Lines, sent as they are: the export first, then the firewall's own log. */
  firewall: [
    "{\"schema\": \"firewall_export_v1\", \"vendor\": \"cloudflare\", \"export\": [{\"result\": {\"id\": \"entry-http_request_firewall_custom\", \"name\": \"entry\", \"kind\": \"zone\", \"phase\": \"http_request_firewall_custom\", \"rules\": [{\"id\": \"partner\", \"action\": \"skip\", \"expression\": \"ip.src eq 203.0.113.9\", \"description\": \"partner\", \"enabled\": true, \"action_parameters\": {\"ruleset\": \"current\", \"phases\": [\"http_request_firewall_managed\"]}}, {\"id\": \"admin pages\", \"action\": \"block\", \"expression\": \"http.request.uri.path contains \\\"/admin\\\"\", \"description\": \"admin pages\", \"enabled\": true}, {\"id\": \"watch the search\", \"action\": \"log\", \"expression\": \"http.request.uri.path contains \\\"/search\\\"\", \"description\": \"watch the search\", \"enabled\": true}]}}]}",
    "{\"RayID\": \"ray-1\", \"Action\": \"block\", \"MatchIndex\": 0, \"RuleID\": \"admin pages\", \"ClientRequestPath\": \"/admin\"}",
    "{\"RayID\": \"ray-2\", \"Action\": \"log\", \"MatchIndex\": 0, \"RuleID\": \"watch the search\", \"ClientRequestPath\": \"/admin\"}",
  ].join("\n"),
};
