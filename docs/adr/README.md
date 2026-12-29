# Architecture Decision Records

Decisions that are hard to reverse — the data model, public APIs, the configuration format, the security model — are recorded here before they are implemented.

- Records use the [MADR](https://adr.github.io/madr/) format and are numbered: `0001-short-title.md`.
- A record is never edited after it is accepted, except for its status. To change a decision, write a new record that supersedes it and set the old one's status to `superseded by 000N`.
- A record links the issue it came from.

| Record                                                                                        | Status   |
| --------------------------------------------------------------------------------------------- | -------- |
| [0001 Flag configuration format](0001-flag-configuration-format.md)                           | accepted |
| [0002 Bucketing algorithm](0002-bucketing-algorithm.md)                                       | accepted |
| [0003 Evaluation semantics](0003-evaluation-semantics.md)                                     | accepted |
| [0004 Flag key in the configuration](0004-flag-key-in-configuration.md)                       | accepted |
| [0005 Checking a flag's minFormatVersion](0005-min-format-version-check.md)                   | accepted |
| [0006 API keys](0006-api-keys.md)                                                             | accepted |
| [0007 The configuration served to client keys is public](0007-public-client-configuration.md) | accepted |
| [0008 Real-time configuration delivery](0008-real-time-config-delivery.md)                    | accepted |
