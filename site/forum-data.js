/* Generated from site/data/threads.json by tools/build_site.py. Plain data only; no framework. */
window.ALPHA0_THREADS = [
  {
    "slug": "timeline-holds-drift",
    "title": "Timeline holds drift when I retime a nested comp",
    "room": "Help & Troubleshooting",
    "author": "mira",
    "initials": "MR",
    "color": "#62d7c2",
    "activity": "2h",
    "views": 348,
    "status": "Workaround found",
    "pinned": false,
    "tags": [
      "timeline",
      "nested comps",
      "holds"
    ],
    "op": [
      "I have a 12-frame hold inside a nested comp. When I retime the parent, the child drifts by exactly the hold difference. It looks like the parent is caching the old hold length.",
      "Steps: Artist → new comp → nested comp with a 12-frame hold → retime the parent by +6 frames. The child art is six frames late from that point on. Removing the hold fixes it, but I need the hold for the exposure sheet."
    ],
    "op_code": "Alpha0 0.1.0 · macOS 14.4\nProject: hold-drift.a0\nWorkspace: Artist\nPlayback: 24 fps",
    "op_outro": "Has anyone found a clean workaround? I would rather not flatten the comp before the client review.",
    "replies": [
      {
        "author": "mira",
        "initials": "MR",
        "color": "#62d7c2",
        "role": "Original poster",
        "time": "2h",
        "body": "Nested comp retime is where it falls apart. The parent keeps the old hold length, so the child drifts by exactly the hold difference. Try converting the nested comp to a scene and retiming the scene instead — the hold length is recalculated."
      },
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Member",
        "time": "1h",
        "body": "I can reproduce this on 0.1.0, macOS 14. It is the hold key, not the nested comp itself. If you remove the hold and use a stepped curve, the drift goes away but the exposure sheet loses the hold label."
      },
      {
        "author": "ada",
        "initials": "AR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "48m",
        "body": "Workaround that kept me sane: duplicate the nested comp, retime the duplicate, then swap the layer. Ugly, but the holds survive. Filing it as a bug with a minimal project."
      }
    ]
  },
  {
    "slug": "title-sequence-on-a-train",
    "title": "Show & tell: a title sequence made on a train",
    "room": "Show & Tell",
    "author": "theo",
    "initials": "TH",
    "color": "#62d7c2",
    "activity": "4h",
    "views": 1204,
    "status": "Critique welcome",
    "pinned": false,
    "tags": [
      "titles",
      "process",
      "typography"
    ],
    "op": [
      "Ninety minutes of commuter rail, twice a day, for three weeks: a 40-second title sequence for a friend's short film. Everything drawn in Artist on an iPad, typeset with Type Foundry, graded on my desktop at night. One file, three devices, zero sync anxiety.",
      "The trick that made it work: I keyframed only on the train and graded only at home. The file just kept both halves honest. Full project attached in the reply if anyone wants to pull it apart."
    ],
    "op_code": null,
    "op_outro": "Notes and rail Wi-Fi grievances welcome. Especially notes.",
    "replies": [
      {
        "author": "ada",
        "initials": "AR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "3h",
        "body": "The second card where the line weight breathes with the rail clatter is the best beat. I would lean into that one more — it is the moment the sequence feels alive."
      },
      {
        "author": "rin",
        "initials": "RT",
        "color": "#62d7c2",
        "role": "Member",
        "time": "2h",
        "body": "Which Type Foundry preset is the third title? The tracking reads beautifully at 24 fps — no shimmer at all."
      },
      {
        "author": "theo",
        "initials": "TH",
        "color": "#62d7c2",
        "role": "Author",
        "time": "1h",
        "body": "It is the condensed bench with the rail-spacing table. And yes @ada, more breathing on card two is the note I gave myself too. Version two is coming."
      }
    ]
  },
  {
    "slug": "next-node-pack",
    "title": "What should the next node pack be?",
    "room": "Feature Requests",
    "author": "jun",
    "initials": "JN",
    "color": "#62d7c2",
    "activity": "6h",
    "views": 602,
    "status": "Collecting votes",
    "pinned": false,
    "tags": [
      "nodes",
      "roadmap",
      "discussion"
    ],
    "op": [
      "We get to pick the next first-party node pack. Shortlist from the last survey: a physics-lite pack (wells, wind, collisions), a paper-texture pack (grain, fibres, print wear), or a camera pack (shakes, handheld drift, breathing zooms).",
      "Vote in the replies with the pack name. If you need something none of these cover, describe the shot you cannot finish — a concrete shot beats an abstract feature every time."
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "theo",
        "initials": "TH",
        "color": "#62d7c2",
        "role": "Member",
        "time": "5h",
        "body": "Camera pack. Handheld drift on a locked-off drawing is the cheapest life you can add to a shot, and right now it is all manual noise curves."
      },
      {
        "author": "sol",
        "initials": "SO",
        "color": "#62d7c2",
        "role": "Member",
        "time": "4h",
        "body": "Physics-lite, but only if wells can drive existing layers, not just particles. I want my character's coat to react, not spawn confetti."
      },
      {
        "author": "ada",
        "initials": "AR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "3h",
        "body": "Paper textures, please. Every fake grain pipeline I have built in the graph is slow and ugly. Make it a node and I will never hand-roll it again."
      },
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Author",
        "time": "2h",
        "body": "Noting the pattern: camera and paper are pulling ahead. Wells-driving-layers is a great constraint @sol — passing it to the pack author."
      }
    ]
  },
  {
    "slug": "rig-that-finally-behaves",
    "title": "Small win: a rig that finally behaves",
    "room": "Show & Tell",
    "author": "ada",
    "initials": "AR",
    "color": "#62d7c2",
    "activity": "8h",
    "views": 214,
    "status": "Solved",
    "pinned": false,
    "tags": [
      "rigs",
      "ik",
      "wins"
    ],
    "op": [
      "Six months of fighting the same puppet: the elbow always over-rotated on any pose below the shoulder line. Rebuilt it tonight with Rig Ready's new pin behaviour plus one manual rotation clamp node, and the arm now reads correctly through the entire walk cycle.",
      "The fix was embarrassingly small — clamp the IK solve to the elbow's natural range instead of trusting the solver. Posting because somebody here is probably fighting the same silhouette."
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "dee",
        "initials": "DO",
        "color": "#62d7c2",
        "role": "Member",
        "time": "7h",
        "body": "I fought exactly this on a long-eared character. The clamp node fixed it in a minute. Where was this node six months ago."
      },
      {
        "author": "mira",
        "initials": "MR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "6h",
        "body": "Would you share the clamp values? I keep guessing at the range and half my poses still snap."
      }
    ]
  },
  {
    "slug": "manifest-permissions",
    "title": "Manifest permissions: what “project read” actually means",
    "room": "Plugins & Nodes",
    "author": "kai",
    "initials": "KM",
    "color": "#62d7c2",
    "activity": "yesterday",
    "views": 489,
    "status": "Answered",
    "pinned": false,
    "tags": [
      "manifest",
      "permissions",
      "security"
    ],
    "op": [
      "Writing my first package and the manifest sandbox section is clearer than most, but one line is nagging me: “Read the active project.” Does a panel with that permission see every layer of every comp, or only what it declares?",
      "The docs say the sandbox scopes file reads, but panels feel broader. Before I ship something to the index I want to know exactly what reviewers will flag."
    ],
    "op_code": "{\n  \"name\": \"wip-panel\",\n  \"permissions\": [\"project:read\", \"ui:panel\"],\n  \"version\": \"0.3.0\"\n}",
    "op_outro": "Any first-hand examples of what got rejected in review would help.",
    "replies": [
      {
        "author": "ada",
        "initials": "AR",
        "color": "#62d7c2",
        "role": "Moderator",
        "time": "yesterday",
        "body": "Project-read gives a panel the active document's scene graph through the read API — every layer of the active comp, nothing outside the project, no file system. Declared layer filters are a courtesy to the reader, not an enforcement boundary."
      },
      {
        "author": "kai",
        "initials": "KM",
        "color": "#62d7c2",
        "role": "Author",
        "time": "yesterday",
        "body": "That matches what I saw poking at the sandbox bridge. So reviewers will flag anything that reads more than it uses, even if it is technically allowed. Good to know before submission."
      },
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Member",
        "time": "20h",
        "body": "Node Lint's permission cross-check catches exactly this mismatch before you submit. Saved me one review cycle already.",
        "replyTo": "kai"
      }
    ]
  },
  {
    "slug": "preview-0-1-0-known-issues",
    "title": "Preview build 0.1.0: known issues",
    "room": "Announcements",
    "author": "alpha0",
    "initials": "A0",
    "color": "#62d7c2",
    "activity": "yesterday",
    "views": 906,
    "status": "Tracking",
    "pinned": true,
    "tags": [
      "0.1.0",
      "preview",
      "stability"
    ],
    "op": [
      "The preview is out and the forums are humming. Current known issues we are tracking for the next drop, in the order we are fixing them: nested comp hold drift, iPad colour picker gamma, export preset timebases on PAL projects, and Writer boards losing scroll position after workspace switches.",
      "Everything else reported so far is either fixed in the next build or needs a reproducible project. Post steps, not vibes — it genuinely speeds this up."
    ],
    "op_code": null,
    "op_outro": "This thread stays pinned until the next preview build. Subscribe if you enjoy controlled chaos.",
    "replies": [
      {
        "author": "mira",
        "initials": "MR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "yesterday",
        "body": "Confirming the hold drift report with a minimal project — attached in the bug thread. It is exactly the hold difference, every time."
      },
      {
        "author": "noor",
        "initials": "NO",
        "color": "#62d7c2",
        "role": "Member",
        "time": "22h",
        "body": "iPad gamma is worse on external displays. Same project, built-in screen reads correct, external reads washed. Two repro videos if useful."
      }
    ]
  },
  {
    "slug": "frame-naming-windows",
    "title": "Frame-sequence naming on Windows",
    "room": "Help & Troubleshooting",
    "author": "sol",
    "initials": "SO",
    "color": "#62d7c2",
    "activity": "2d",
    "views": 133,
    "status": "Solved",
    "pinned": false,
    "tags": [
      "export",
      "windows",
      "naming"
    ],
    "op": [
      "Exporting a PNG sequence on Windows produces shot_####.png with the padding I set, but our render farm expects shot.%04d.png. The Linux boxes export it right. Same project, same preset.",
      "Am I missing a preset field, or is the Windows exporter ignoring the separator?"
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Member",
        "time": "2d",
        "body": "Known Windows quirk in the preview: the separator field only accepts # on that build. Use shot.####.png and it round-trips — the farm reads both forms."
      },
      {
        "author": "sol",
        "initials": "SO",
        "color": "#62d7c2",
        "role": "Author",
        "time": "2d",
        "body": "Confirmed. Swapping the separator fixed the farm pickup. Leaving the thread up for the next person who hits it."
      }
    ]
  },
  {
    "slug": "colour-picker-ipad",
    "title": "A bug with the colour picker on iPad",
    "room": "Bug Reports",
    "author": "noor",
    "initials": "NO",
    "color": "#62d7c2",
    "activity": "3d",
    "views": 276,
    "status": "Confirmed",
    "pinned": false,
    "tags": [
      "ipad",
      "colour",
      "gamma"
    ],
    "op": [
      "The iPad colour picker reads roughly a stop brighter than the desktop picker on the same project. A swatch picked as #2b2b2b on the iPad lands as #3d3d3d in the file. Values are not clipped, they are shifted — it smells like a gamma mismatch in the picker's preview path only.",
      "Repro: open any project on iPad, pick a dark grey from the canvas with the eyedropper, compare the resulting swatch on desktop. Two machines, one file, consistent offset."
    ],
    "op_code": "Alpha0 0.1.0 · iPadOS 17.5 (M2)\nCompare: macOS 14.4 desktop\nSwatch delta: consistent +0x12 per channel",
    "op_outro": "Happy to test builds. This one makes colour work on the couch slightly dangerous.",
    "replies": [
      {
        "author": "rin",
        "initials": "RT",
        "color": "#62d7c2",
        "role": "Member",
        "time": "3d",
        "body": "Can confirm the direction of the shift on M1 iPad too. External display makes it worse — the preview path seems to apply display transforms twice.",
        "replyTo": "noor"
      },
      {
        "author": "alpha0",
        "initials": "A0",
        "color": "#62d7c2",
        "role": "Team",
        "time": "2d",
        "body": "Reproduced internally. It is the picker preview applying the display transform twice on iPadOS. Fix is in the next preview drop; the stored values were always correct, so no files are harmed."
      }
    ]
  },
  {
    "slug": "smear-frames-on-threes",
    "title": "Do you shoot smears on twos or threes?",
    "room": "Help & Troubleshooting",
    "author": "dee",
    "initials": "DO",
    "color": "#62d7c2",
    "activity": "3d",
    "views": 158,
    "status": "Discussion",
    "pinned": false,
    "tags": [
      "smears",
      "timing",
      "craft"
    ],
    "op": [
      "Everything I have read says twos, but my fast pans read better on threes — the smear survives as a drawing instead of dissolving into background. Curious what this forum actually does, because the textbooks and my eyes disagree.",
      "Test clip: same pan, one on twos, one on threes, same smear drawing. Threes wins on the projector and loses on the laptop. Is this a refresh-rate thing?"
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "theo",
        "initials": "TH",
        "color": "#62d7c2",
        "role": "Member",
        "time": "3d",
        "body": "Threes for anything above a 8-frame pan, twos for everything else. Your projector result is the tell — smear drawings need dwell time to register at all."
      },
      {
        "author": "ada",
        "initials": "AR",
        "color": "#62d7c2",
        "role": "Member",
        "time": "2d",
        "body": "It is a motion-blur thing: on twos the smear becomes the blur; on threes the smear becomes the shape. Both are correct, they are different films."
      }
    ]
  },
  {
    "slug": "sound-sync-without-timemarks",
    "title": "Sound sync without time marks?",
    "room": "Feature Requests",
    "author": "sol",
    "initials": "SO",
    "color": "#62d7c2",
    "activity": "4d",
    "views": 203,
    "status": "Planned",
    "pinned": false,
    "tags": [
      "audio",
      "sync",
      "feature request"
    ],
    "op": [
      "Right now I drop markers on the timeline where a step lands, then key the character to them by eye. It works, but it is 200 markers per scene and my wrist hates it.",
      "Feature ask: let an audio waveform's transient peaks place time marks automatically — even a rough pass I can clean up beats drawing them. Half the forum animates to music; this would save all of us an afternoon per scene."
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Member",
        "time": "4d",
        "body": "Upvoting with my whole chest. Signal Bed's team already ships transient detection in their mixer node — the plumbing exists."
      },
      {
        "author": "alpha0",
        "initials": "A0",
        "color": "#62d7c2",
        "role": "Team",
        "time": "3d",
        "body": "This is on the board for the next preview cycle: transient-to-marker as a right-click action on any audio layer, with a sensitivity slider. Rough first pass, your cleanup workflow stays."
      }
    ]
  },
  {
    "slug": "prores-aud-drag",
    "title": "Exporting Alpha0 to ProRes for the client's editor",
    "room": "Help & Troubleshooting",
    "author": "tom",
    "initials": "TH",
    "color": "#62d7c2",
    "activity": "5d",
    "views": 121,
    "status": "Solved",
    "pinned": false,
    "tags": [
      "export",
      "prores",
      "pipeline"
    ],
    "op": [
      "Our client's editor lives in a ProRes world and refuses anything else. Export Presets gets me 90% there — the file plays — but their editor claims the alpha channel is straight when it is premultiplied. One toggle somewhere must fix it.",
      "Where does Alpha0 decide the alpha mode on QuickTime containers?"
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "kai",
        "initials": "KM",
        "color": "#62d7c2",
        "role": "Member",
        "time": "5d",
        "body": "In the preset's container section: “Alpha interpretation”. Set it to straight and their editor stops whining. The preview build defaults to premultiplied for ProRes 4444."
      },
      {
        "author": "tom",
        "initials": "TH",
        "color": "#62d7c2",
        "role": "Author",
        "time": "4d",
        "body": "That was it. Added a client preset with straight alpha, saved to the shared library. Closing this out — thanks."
      }
    ]
  },
  {
    "slug": "kerning-tables-in-writer",
    "title": "Loading kerning tables into the Writer font bench",
    "room": "Plugins & Nodes",
    "author": "rin",
    "initials": "RT",
    "color": "#62d7c2",
    "activity": "5d",
    "views": 187,
    "status": "Answered",
    "pinned": false,
    "tags": [
      "type",
      "writer",
      "kerning"
    ],
    "op": [
      "Type Foundry exposes kerning tables to the Artist bench, but Writer's title cards seem to ignore them — pairs like “To” and “Va” open up on boards but sit tight in the animation bench. Same file, same fonts.",
      "Is the Writer bench reading a different table, or am I misconfiguring something?"
    ],
    "op_code": null,
    "op_outro": null,
    "replies": [
      {
        "author": "jun",
        "initials": "JN",
        "color": "#62d7c2",
        "role": "Member",
        "time": "5d",
        "body": "Writer boards use the document's text scale, and Type Foundry's table is authored for the bench scale. There is a “match bench scale” toggle in the font panel's overflow menu — it re-derives the table for board sizes."
      },
      {
        "author": "rin",
        "initials": "RT",
        "color": "#62d7c2",
        "role": "Author",
        "time": "5d",
        "body": "That toggle was exactly it. Boards now match the bench. Filed a note suggesting the panel hint at it, because nobody finds that menu."
      }
    ]
  }
];
