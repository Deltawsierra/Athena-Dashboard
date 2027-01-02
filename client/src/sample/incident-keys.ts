/**
 * The sample of the keys of an incident, for a made-up system: in the shape of athena-backend
 * assurance/records/incident_keys.py, so it is drawn by the code a real read is drawn by. Every name and date was
 * made up; no key, and no part or digest of one, is in it.
 */
export const INCIDENT_KEYS_SAMPLE = {
 "is": "The keys somebody said were in an incident. A key counts as ended once its issuer has refused it over half an hour: some issuers go on accepting an ended key for a while. Turn a key off at once, and look again after. That it was deleted in a list of our own ends nothing. This service tries no key: a person or a tool of the customer's own records what came back.",
 "holds": "It holds the keys that were entered, and is no proof that no other was taken.",
 "what_is_kept": "Of a key only the name it goes by, who issued it, where it is used, and what was done and answered are kept. No key, no part of one and no digest of one is stored or shown.",
 "words": {
  "still_accepted": "still accepted",
  "not_known": "not known",
  "not_tried": "not tried",
  "refused": "refused by the issuer"
 },
 "counts": {
  "total": 5,
  "ended": 1,
  "to_ask_again": 1,
  "all_ended": false,
  "by_answer": {
   "still_accepted": 1,
   "not_known": 1,
   "not_tried": 1,
   "refused": 2
  },
  "says": "1 of 5 keys on record are still accepted. 1 of 5 keys on record are ended: their issuer has refused them over half an hour. 1 of 5 were refused and are turned off already: only one more look is missing."
 },
 "total": 5,
 "offset": 0,
 "page_size": 10,
 "keys": [
  {
   "ref": "00000000-0000-4000-8000-0000000b0001",
   "name": "Package publish key",
   "used_at": "the build server",
   "in_an_incident": {
    "issued_by": "Example Registry",
    "incidents": [
     {
      "kind": "finding",
      "ref": "00000000-0000-4000-8000-0000000b0002"
     }
    ],
    "others_may_have_it_since": "2026-01-06T08:55:00Z",
    "word": {
     "digest": "sha256:0101010101010101010101010101010101010101010101010101010101010101",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "our_side": {
    "reads": "done",
    "did": "deleted_in_a_list",
    "is": "deleted in a list of our own",
    "where": "the build server's list of keys",
    "at": "2026-01-08T08:55:00Z",
    "because": null,
    "says": "What our side did ends no key. Only the issuer's refusal does.",
    "word": {
     "digest": "sha256:0202020202020202020202020202020202020202020202020202020202020202",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "issuer": {
    "says": "still_accepted",
    "reads": "still accepted",
    "ended": false,
    "because": null,
    "open_since": {
     "at": "2026-01-06T08:55:00Z",
     "is": "others may have had it from then on"
    },
    "refused_since": null,
    "ask_again_from": null,
    "tried_at": "2026-01-11T08:55:00Z",
    "tried_by": "The nightly check",
    "answered_by": "issuer",
    "came_back": "200, signed in as publisher",
    "answer": "sha256:0303030303030303030303030303030303030303030303030303030303030303",
    "tried_after_our_side_acted": true,
    "line": "Package publish key is still accepted: open since 2026-01-06T08:55:00Z (others may have had it from then on). Last tried at 2026-01-11T08:55:00Z by The nightly check.",
    "word": {
     "digest": "sha256:0303030303030303030303030303030303030303030303030303030303030303",
     "version": 1,
     "says": "still_accepted",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "history": [
    {
     "part": "issuer_answer",
     "digest": "sha256:0303030303030303030303030303030303030303030303030303030303030303",
     "version": 1,
     "says": "still_accepted",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "tried_at": "2026-01-11T08:55:00Z",
      "tried_by": "The nightly check",
      "answered_by": "issuer",
      "came_back": "200, signed in as publisher"
     }
    },
    {
     "part": "our_side",
     "digest": "sha256:0202020202020202020202020202020202020202020202020202020202020202",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "did": "deleted_in_a_list",
      "where": "the build server's list of keys",
      "at": "2026-01-08T08:55:00Z"
     }
    },
    {
     "part": "in_an_incident",
     "digest": "sha256:0101010101010101010101010101010101010101010101010101010101010101",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "issued_by": "Example Registry",
      "incidents": [
       {
        "kind": "finding",
        "ref": "00000000-0000-4000-8000-0000000b0002"
       }
      ],
      "others_may_have_it_since": "2026-01-06T08:55:00Z"
     }
    }
   ]
  },
  {
   "ref": "00000000-0000-4000-8000-0000000b0003",
   "name": "Mail relay key",
   "used_at": "the alert mailer",
   "in_an_incident": {
    "issued_by": "Example Registry",
    "incidents": [
     {
      "kind": "finding",
      "ref": "00000000-0000-4000-8000-0000000b0002"
     }
    ],
    "others_may_have_it_since": "2026-01-06T08:55:00Z",
    "word": {
     "digest": "sha256:0404040404040404040404040404040404040404040404040404040404040404",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "our_side": {
    "reads": "not known",
    "did": null,
    "is": null,
    "where": null,
    "at": null,
    "because": "nobody has said so",
    "says": "What our side did ends no key. Only the issuer's refusal does.",
    "word": null
   },
   "issuer": {
    "says": "not_known",
    "reads": "not known",
    "ended": false,
    "because": "nobody has said what the issuer answered",
    "open_since": null,
    "refused_since": null,
    "ask_again_from": null,
    "tried_at": null,
    "tried_by": null,
    "answered_by": null,
    "came_back": null,
    "answer": null,
    "tried_after_our_side_acted": null,
    "line": "Mail relay key is not known to be ended. Not known: nobody has said what the issuer answered.",
    "word": null
   },
   "history": [
    {
     "part": "in_an_incident",
     "digest": "sha256:0404040404040404040404040404040404040404040404040404040404040404",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "issued_by": "Example Registry",
      "incidents": [
       {
        "kind": "finding",
        "ref": "00000000-0000-4000-8000-0000000b0002"
       }
      ],
      "others_may_have_it_since": "2026-01-06T08:55:00Z"
     }
    }
   ]
  },
  {
   "ref": "00000000-0000-4000-8000-0000000b0004",
   "name": "Backup reader key",
   "used_at": "the backup job",
   "in_an_incident": {
    "issued_by": "Example Registry",
    "incidents": [
     {
      "kind": "finding",
      "ref": "00000000-0000-4000-8000-0000000b0002"
     }
    ],
    "others_may_have_it_since": "2026-01-06T08:55:00Z",
    "word": {
     "digest": "sha256:0505050505050505050505050505050505050505050505050505050505050505",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "our_side": {
    "reads": "not known",
    "did": null,
    "is": null,
    "where": null,
    "at": null,
    "because": "nobody has said so",
    "says": "What our side did ends no key. Only the issuer's refusal does.",
    "word": null
   },
   "issuer": {
    "says": "not_tried",
    "reads": "not tried",
    "ended": false,
    "because": "The backup job is still running",
    "open_since": null,
    "refused_since": null,
    "ask_again_from": null,
    "tried_at": null,
    "tried_by": null,
    "answered_by": null,
    "came_back": null,
    "answer": null,
    "tried_after_our_side_acted": null,
    "line": "Backup reader key is not known to be ended. Not tried: The backup job is still running.",
    "word": {
     "digest": "sha256:0606060606060606060606060606060606060606060606060606060606060606",
     "version": 1,
     "says": "not_tried",
     "why": "The backup job is still running",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "history": [
    {
     "part": "issuer_answer",
     "digest": "sha256:0606060606060606060606060606060606060606060606060606060606060606",
     "version": 1,
     "says": "not_tried",
     "why": "The backup job is still running",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {}
    },
    {
     "part": "in_an_incident",
     "digest": "sha256:0505050505050505050505050505050505050505050505050505050505050505",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "issued_by": "Example Registry",
      "incidents": [
       {
        "kind": "finding",
        "ref": "00000000-0000-4000-8000-0000000b0002"
       }
      ],
      "others_may_have_it_since": "2026-01-06T08:55:00Z"
     }
    }
   ]
  },
  {
   "ref": "00000000-0000-4000-8000-0000000b0006",
   "name": "Report reader key",
   "used_at": "the weekly report",
   "in_an_incident": {
    "issued_by": "Example Registry",
    "incidents": [
     {
      "kind": "finding",
      "ref": "00000000-0000-4000-8000-0000000b0002"
     }
    ],
    "others_may_have_it_since": "2026-01-06T08:55:00Z",
    "word": {
     "digest": "sha256:1212121212121212121212121212121212121212121212121212121212121212",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "our_side": {
    "reads": "done",
    "did": "ended_at_the_issuer",
    "is": "ended it in the issuer's own pages",
    "where": "the registry's own page",
    "at": "2026-01-11T08:40:00Z",
    "because": null,
    "says": "What our side did ends no key. Only the issuer's refusal does.",
    "word": {
     "digest": "sha256:1313131313131313131313131313131313131313131313131313131313131313",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "issuer": {
    "says": "refused",
    "reads": "refused by the issuer",
    "ended": false,
    "because": "its issuer refused it once, at 2026-01-11T08:55:00Z. So it is turned off already, and only one more look is missing: some issuers go on accepting an ended key for a while. Ask the issuer again from 2026-01-11T09:25:00Z on",
    "open_since": null,
    "refused_since": "2026-01-11T08:55:00Z",
    "ask_again_from": "2026-01-11T09:25:00Z",
    "tried_at": "2026-01-11T08:55:00Z",
    "tried_by": "The nightly check",
    "answered_by": "issuer",
    "came_back": "401, key revoked",
    "answer": "sha256:1414141414141414141414141414141414141414141414141414141414141414",
    "tried_after_our_side_acted": true,
    "line": "Report reader key was refused and does not count as ended yet: its issuer refused it once, at 2026-01-11T08:55:00Z. So it is turned off already, and only one more look is missing: some issuers go on accepting an ended key for a while. Ask the issuer again from 2026-01-11T09:25:00Z on.",
    "word": {
     "digest": "sha256:1414141414141414141414141414141414141414141414141414141414141414",
     "version": 1,
     "says": "refused",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "history": [
    {
     "part": "issuer_answer",
     "digest": "sha256:1414141414141414141414141414141414141414141414141414141414141414",
     "version": 1,
     "says": "refused",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "tried_at": "2026-01-11T08:55:00Z",
      "tried_by": "The nightly check",
      "answered_by": "issuer",
      "came_back": "401, key revoked"
     }
    },
    {
     "part": "our_side",
     "digest": "sha256:1313131313131313131313131313131313131313131313131313131313131313",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "did": "ended_at_the_issuer",
      "where": "the registry's own page",
      "at": "2026-01-11T08:40:00Z"
     }
    },
    {
     "part": "in_an_incident",
     "digest": "sha256:1212121212121212121212121212121212121212121212121212121212121212",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "issued_by": "Example Registry",
      "incidents": [
       {
        "kind": "finding",
        "ref": "00000000-0000-4000-8000-0000000b0002"
       }
      ],
      "others_may_have_it_since": "2026-01-06T08:55:00Z"
     }
    }
   ]
  },
  {
   "ref": "00000000-0000-4000-8000-0000000b0005",
   "name": "Deploy key",
   "used_at": "the release job",
   "in_an_incident": {
    "issued_by": "Example Registry",
    "incidents": [
     {
      "kind": "finding",
      "ref": "00000000-0000-4000-8000-0000000b0002"
     }
    ],
    "others_may_have_it_since": "2026-01-06T08:55:00Z",
    "word": {
     "digest": "sha256:0707070707070707070707070707070707070707070707070707070707070707",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "our_side": {
    "reads": "done",
    "did": "ended_at_the_issuer",
    "is": "ended it in the issuer's own pages",
    "where": "the registry's own page",
    "at": "2026-01-08T08:55:00Z",
    "because": null,
    "says": "What our side did ends no key. Only the issuer's refusal does.",
    "word": {
     "digest": "sha256:0808080808080808080808080808080808080808080808080808080808080808",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "issuer": {
    "says": "refused",
    "reads": "refused by the issuer",
    "ended": true,
    "because": null,
    "open_since": null,
    "refused_since": "2026-01-10T08:10:00Z",
    "ask_again_from": null,
    "tried_at": "2026-01-10T08:55:00Z",
    "tried_by": "The nightly check",
    "answered_by": "issuer",
    "came_back": "401, key revoked",
    "answer": "sha256:0909090909090909090909090909090909090909090909090909090909090909",
    "tried_after_our_side_acted": true,
    "line": "Deploy key is ended: its issuer has refused it from 2026-01-10T08:10:00Z to 2026-01-10T08:55:00Z, last tried by The nightly check.",
    "word": {
     "digest": "sha256:0909090909090909090909090909090909090909090909090909090909090909",
     "version": 3,
     "says": "refused",
     "why": "Looked at once more",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z"
    }
   },
   "history": [
    {
     "part": "issuer_answer",
     "digest": "sha256:0909090909090909090909090909090909090909090909090909090909090909",
     "version": 3,
     "says": "refused",
     "why": "Looked at once more",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": "refused",
     "said": {
      "tried_at": "2026-01-10T08:55:00Z",
      "tried_by": "The nightly check",
      "answered_by": "issuer",
      "came_back": "401, key revoked"
     }
    },
    {
     "part": "issuer_answer",
     "digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
     "version": 2,
     "says": "refused",
     "why": "Tried again after it was ended",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": "still_accepted",
     "said": {
      "tried_at": "2026-01-10T08:10:00Z",
      "tried_by": "The nightly check",
      "answered_by": "issuer",
      "came_back": "401, key revoked"
     }
    },
    {
     "part": "issuer_answer",
     "digest": "sha256:1010101010101010101010101010101010101010101010101010101010101010",
     "version": 1,
     "says": "still_accepted",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "tried_at": "2026-01-09T08:55:00Z",
      "tried_by": "The nightly check",
      "answered_by": "issuer",
      "came_back": "200"
     }
    },
    {
     "part": "our_side",
     "digest": "sha256:0808080808080808080808080808080808080808080808080808080808080808",
     "version": 1,
     "says": "done",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "did": "ended_at_the_issuer",
      "where": "the registry's own page",
      "at": "2026-01-08T08:55:00Z"
     }
    },
    {
     "part": "in_an_incident",
     "digest": "sha256:0707070707070707070707070707070707070707070707070707070707070707",
     "version": 1,
     "says": "named",
     "why": "",
     "by": "sample-admin",
     "at": "2026-01-12T09:00:00Z",
     "was": null,
     "said": {
      "issued_by": "Example Registry",
      "incidents": [
       {
        "kind": "finding",
        "ref": "00000000-0000-4000-8000-0000000b0002"
       }
      ],
      "others_may_have_it_since": "2026-01-06T08:55:00Z"
     }
    }
   ]
  }
 ]
};
